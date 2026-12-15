'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Crop,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  AlertCircle,
  CheckCircle2,
  Images,
} from 'lucide-react';
import {
  fetchTemplateJob,
  fetchTemplateMetadata,
  getTemplateCoverUrl,
  getTemplatePreviewVideoUrl,
  getTemplateSlotMediaUrl,
} from '@/lib/api/videoMetadata';
import {
  computeCenterCrop,
  decodeOrConvertPhoto,
  renderCroppedPhotoBlob,
} from '@/lib/api/photoUpload';
import {
  buildAmSlotMap,
  isAlightMotionJob,
  loadEditorSnapshot,
  saveEditorSnapshot,
  swapSlotMediaMap,
} from '@/lib/api/editorConfig';
import {
  computeExportConfig,
  createTemplateAssetFetchers,
  executeReferenceRender,
  getAvailableResolutions,
  loadReferenceAmEngine,
  loadReferenceCapCutEngine,
} from '@/lib/api/renderClient';
import {
  clearRenderJobState,
  loadRenderJobState,
  saveRenderJobState,
} from '@/lib/api/renderStatus';
import {
  createDownloadableVideo,
  revokeDownloadableVideo,
  triggerVideoDownload,
  type DownloadableVideoInfo,
} from '@/lib/api/downloadClient';
import type {
  CropBox,
  RenderJobState,
  RenderPhase,
  SlotMediaState,
  TemplateJobPayload,
  TemplateMetadata,
  TemplateSlot,
} from '@/lib/api/types';
import { PhotoCropModal } from './PhotoCropModal';

interface TemplateEditorStudioProps {
  templateId: string;
  onClose?: () => void;
}

function fmtTimecode(us: number): string {
  const totalSec = Math.max(0, Math.floor((us || 0) / 1e6));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TemplateEditorStudio({ templateId, onClose }: TemplateEditorStudioProps) {
  const [meta, setMeta] = useState<TemplateMetadata | null>(null);
  const [job, setJob] = useState<TemplateJobPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Slot media state
  const [slotFiles, setSlotFiles] = useState<Map<string, SlotMediaState>>(new Map());
  const [defaultThumbs, setDefaultThumbs] = useState<Map<string, string>>(new Map());
  const [defaultBlobs, setDefaultBlobs] = useState<Map<string, Blob>>(new Map());
  const [textOverrides, setTextOverrides] = useState<Map<string, string>>(new Map());
  const [uploadingSlotKey, setUploadingSlotKey] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);

  // Crop modal state
  const [cropTarget, setCropTarget] = useState<{
    slot: TemplateSlot;
    index: number;
    entry: SlotMediaState;
  } | null>(null);

  // Live preview playback state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const amSessionRef = useRef<{
    durationUs: number;
    play: () => void;
    pause: () => void;
    seek: (us: number) => Promise<void>;
    isPlaying: () => boolean;
    setAudioState?: (v: number, m: boolean) => void;
    updateSlots?: (m: Map<string, unknown>) => Promise<void>;
    dispose: () => Promise<void> | void;
  } | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [previewFallbackVideo, setPreviewFallbackVideo] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [nowUs, setNowUs] = useState(0);
  const [durationUs, setDurationUs] = useState(0);

  // Export settings & monitoring state
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [selectedShortEdge, setSelectedShortEdge] = useState<number>(1080);
  const [selectedFps, setSelectedFps] = useState<number>(30);
  const [renderState, setRenderState] = useState<RenderJobState | null>(null);
  const [recoveredNotice, setRecoveredNotice] = useState<string | null>(null);
  const [downloadInfo, setDownloadInfo] = useState<DownloadableVideoInfo | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const exportPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const batchFileInputRef = useRef<HTMLInputElement | null>(null);

  // Cleanup object URLs & active session on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      if (amSessionRef.current) {
        void amSessionRef.current.dispose();
        amSessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      revokeDownloadableVideo(downloadInfo);
    };
  }, [downloadInfo]);

  // Recover previous render job state from localStorage across page reloads
  useEffect(() => {
    const saved = loadRenderJobState(templateId);
    if (!saved) return;
    queueMicrotask(() => {
      if (
        saved.phase === 'registering' ||
        saved.phase === 'preparing' ||
        saved.phase === 'rendering' ||
        saved.phase === 'encoding'
      ) {
        setRecoveredNotice(
          `Previous render job ${saved.jobId ? `(${saved.jobId.slice(0, 8)}…) ` : ''}was interrupted by page refresh. Your editor settings remain intact—click Export MP4 to restart rendering.`,
        );
        saveRenderJobState({ ...saved, phase: 'failed', error: 'Interrupted by page refresh' });
      } else {
        setRenderState(saved);
      }
    });
  }, [templateId]);

  // Load template metadata, job payload, and default slot previews
  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();

    async function load() {
      setLoading(true);
      setLoadError(null);
      setPreviewReady(false);
      setPreviewFallbackVideo(false);

      try {
        const [m, j] = await Promise.all([
          fetchTemplateMetadata(templateId, ctrl.signal),
          fetchTemplateJob(templateId, ctrl.signal),
        ]);
        if (cancelled) return;
        setMeta(m);
        setJob(j);

        const isAm = isAlightMotionJob(j);
        const dur = Math.round((j.meta?.duration_s || m.duration_s || 15) * 1e6);
        setDurationUs(dur);

        // Initialize FPS & resolution options from template metadata
        const srcFps = Math.max(24, Math.min(60, Math.round(j.meta?.fps || 30)));
        setSelectedFps(srcFps >= 50 ? 60 : 30);
        const resOpts = getAvailableResolutions(
          j.meta?.width || m.width,
          j.meta?.height || m.height,
          isAm,
        );
        const defaultRes = resOpts.find((o) => o.shortEdge === 1080) || resOpts[0];
        if (defaultRes) setSelectedShortEdge(defaultRes.shortEdge);

        // Restore persisted text overrides if any
        const snapshot = loadEditorSnapshot(templateId);
        const initTexts = new Map<string, string>();
        for (const t of j.texts || []) {
          initTexts.set(t.id, snapshot?.texts?.[t.id] ?? t.text ?? t.default ?? '');
        }
        setTextOverrides(initTexts);

        // Fetch default thumbnail URLs for each slot
        const thumbMap = new Map<string, string>();
        const blobMap = new Map<string, Blob>();
        await Promise.all(
          (j.slots || []).map(async (s) => {
            const mediaId = s.preview_id || s.materials?.[0] || '';
            const url = getTemplateSlotMediaUrl(
              templateId,
              mediaId,
              j.assetVersion,
              isAm,
              s.am_key,
            );
            try {
              const r = await fetch(url, { signal: ctrl.signal });
              if (r.ok) {
                const b = await r.blob();
                blobMap.set(s.key, b);
                thumbMap.set(s.key, URL.createObjectURL(b));
              }
            } catch {
              // ignore individual default slot preview failure
            }
          }),
        );
        if (!cancelled) {
          setDefaultBlobs(blobMap);
          setDefaultThumbs(thumbMap);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to load template project.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [templateId]);

  // Boot live reference preview engine once template finishes loading and canvas is mounted
  useEffect(() => {
    if (loading || !job || !canvasRef.current) return;
    let disposed = false;

    async function bootPreview() {
      if (!job || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const isAm = isAlightMotionJob(job);
      const fetchers = createTemplateAssetFetchers(templateId, job);
      const w = job.meta?.width || meta?.width || 1080;
      const h = job.meta?.height || meta?.height || 1920;
      const scale = Math.min(1, 720 / Math.max(w, h));
      const pw = Math.max(2, Math.round(w * scale) & ~1);
      const ph = Math.max(2, Math.round(h * scale) & ~1);

      try {
        if (isAm) {
          const amEngine = await loadReferenceAmEngine();
          const session = await amEngine.openAmSession(canvas, job.scene || {}, {
            fetchAsset: (rel: string, init?: RequestInit) => fetchers.fetchAmAsset(rel, init),
            fetchOriginal: (rel: string, init?: RequestInit) => fetchers.fetchAmAsset(rel, init),
            fetchPack: fetchers.createAmPackFetcher(false),
            resolveVideoUrl: fetchers.resolveAmVideoUrl,
            resolveFontUrl: fetchers.resolveFontUrl,
            slotFiles: buildAmSlotMap(job, slotFiles),
            textOverrides,
            previewWidth: pw,
            previewHeight: ph,
            muted,
            volume: muted ? 0 : volume,
            onTime: (us: number) => {
              if (!disposed) setNowUs(us);
            },
            onEnded: () => {
              if (!disposed) setPlaying(false);
            },
          });

          if (disposed) {
            await session.dispose();
            return;
          }
          amSessionRef.current = session;
          setDurationUs(session.durationUs);
          await session.seek(0).catch(() => {});
          if (!disposed) setPreviewReady(true);
        } else {
          // For CapCut templates, probe VESDK availability; fallback cleanly to preview MP4 if WASM restricted
          const ccEngine = await loadReferenceCapCutEngine();
          const engine = await ccEngine.loadEngine({ canvas });
          const session = await ccEngine.openDraft(engine, job.draft || {}, {
            fetchMedia: fetchers.fetchCapCutMedia,
            fetchEffects: () => fetchers.fetchEffects(),
            fetchEffectFile: (i: number, rel: string) => fetchers.fetchEffectFile(i, rel),
            previewWidth: pw,
            previewHeight: ph,
          });
          if (disposed) {
            await session.destroy();
            return;
          }
          amSessionRef.current = {
            durationUs: session.durationUs,
            play: () => session.preview.play(),
            pause: () => session.preview.pause(),
            seek: (us: number) => session.preview.seekTime(us),
            isPlaying: () => session.preview.state === 1,
            dispose: () => session.destroy(),
          };
          setDurationUs(session.durationUs);
          await session.preview.seekTime(0).catch(() => {});
          if (!disposed) setPreviewReady(true);
        }
      } catch {
        if (!disposed) {
          setPreviewFallbackVideo(true);
        }
      }
    }

    void bootPreview();

    return () => {
      disposed = true;
      if (amSessionRef.current) {
        void amSessionRef.current.dispose();
        amSessionRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, job, templateId]);

  // Persist editor snapshot whenever slots/texts change
  useEffect(() => {
    if (!job) return;
    const crops: Record<string, CropBox> = {};
    for (const [k, v] of slotFiles.entries()) {
      crops[k] = v.crop;
    }
    const texts: Record<string, string> = {};
    for (const [k, v] of textOverrides.entries()) {
      texts[k] = v;
    }
    saveEditorSnapshot({
      templateId,
      slotOrder: (job.slots || []).map((s) => s.key),
      crops,
      texts,
      updatedAt: Date.now(),
    });
  }, [job, slotFiles, textOverrides, templateId]);

  const syncLivePreviewSlots = useCallback(
    async (nextFiles: Map<string, SlotMediaState>) => {
      if (!job || !amSessionRef.current?.updateSlots || !isAlightMotionJob(job)) return;
      try {
        await amSessionRef.current.updateSlots(buildAmSlotMap(job, nextFiles));
      } catch {
        // non-fatal preview sync warning
      }
    },
    [job],
  );

  const assignPhotoToSlot = async (slot: TemplateSlot, file: File) => {
    setUploadingSlotKey(slot.key);
    setEditorError(null);
    try {
      const decoded = await decodeOrConvertPhoto(file);
      const initialCrop = computeCenterCrop(
        decoded.width,
        decoded.height,
        slot.width || 1080,
        slot.height || 1920,
      );
      const rendered = await renderCroppedPhotoBlob(
        decoded.blob,
        initialCrop,
        slot.width || 1080,
        slot.height || 1920,
      );
      const objectUrl = URL.createObjectURL(rendered.blob);

      setSlotFiles((prev) => {
        const next = new Map(prev);
        const old = next.get(slot.key);
        if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
        next.set(slot.key, {
          slotKey: slot.key,
          fileName: file.name,
          mimeType: rendered.blob.type,
          width: rendered.width,
          height: rendered.height,
          objectUrl,
          blob: rendered.blob,
          origBlob: decoded.blob,
          crop: initialCrop,
          isCustom: true,
        });
        void syncLivePreviewSlots(next);
        return next;
      });
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Failed to load photo.');
    } finally {
      setUploadingSlotKey(null);
    }
  };

  const handleSlotFileInput = async (
    targetSlot: TemplateSlot,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await assignPhotoToSlot(targetSlot, file);
  };

  const handleBatchFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !job?.slots?.length) return;
    for (let i = 0; i < Math.min(files.length, job.slots.length); i++) {
      await assignPhotoToSlot(job.slots[i], files[i]);
    }
  };

  const handleRemoveSlotPhoto = (slotKey: string) => {
    setSlotFiles((prev) => {
      const next = new Map(prev);
      const old = next.get(slotKey);
      if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
      next.delete(slotKey);
      void syncLivePreviewSlots(next);
      return next;
    });
  };

  const handleMoveSlot = (index: number, direction: -1 | 1) => {
    if (!job?.slots) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= job.slots.length) return;
    const keyA = job.slots[index].key;
    const keyB = job.slots[targetIndex].key;
    setSlotFiles((prev) => {
      const next = swapSlotMediaMap(job.slots, prev, keyA, keyB);
      void syncLivePreviewSlots(next);
      return next;
    });
  };

  const handleOpenCrop = async (slot: TemplateSlot, index: number) => {
    setEditorError(null);
    const existing = slotFiles.get(slot.key);
    if (existing) {
      // Probe orig dimensions safely
      const bmp = await createImageBitmap(existing.origBlob);
      const entry = { ...existing, width: bmp.width, height: bmp.height };
      bmp.close();
      setCropTarget({ slot, index, entry });
      return;
    }

    // Allow cropping even the default slot photo
    const defBlob = defaultBlobs.get(slot.key);
    if (!defBlob) {
      setEditorError(`Upload a photo to Slot ${index + 1} first before cropping.`);
      return;
    }
    const bmp = await createImageBitmap(defBlob);
    const w = bmp.width;
    const h = bmp.height;
    bmp.close();
    const crop = computeCenterCrop(w, h, slot.width || 1080, slot.height || 1920);
    setCropTarget({
      slot,
      index,
      entry: {
        slotKey: slot.key,
        fileName: `slot-${index + 1}.jpg`,
        mimeType: defBlob.type || 'image/jpeg',
        width: w,
        height: h,
        objectUrl: defaultThumbs.get(slot.key) || '',
        blob: defBlob,
        origBlob: defBlob,
        crop,
        isCustom: false,
      },
    });
  };

  const handleApplyCrop = (res: {
    croppedBlob: Blob;
    width: number;
    height: number;
    crop: CropBox;
  }) => {
    if (!cropTarget) return;
    const { slot, entry } = cropTarget;
    const newUrl = URL.createObjectURL(res.croppedBlob);
    setSlotFiles((prev) => {
      const next = new Map(prev);
      const old = next.get(slot.key);
      if (old?.objectUrl && old.objectUrl !== defaultThumbs.get(slot.key)) {
        URL.revokeObjectURL(old.objectUrl);
      }
      next.set(slot.key, {
        ...entry,
        blob: res.croppedBlob,
        width: res.width,
        height: res.height,
        crop: res.crop,
        objectUrl: newUrl,
        isCustom: true,
      });
      void syncLivePreviewSlots(next);
      return next;
    });
    setCropTarget(null);
  };

  const exportConfig = useMemo(() => {
    if (!job || !meta) return null;
    return computeExportConfig({
      width: job.meta?.width || meta.width,
      height: job.meta?.height || meta.height,
      sourceFps: job.meta?.fps || 30,
      durationS: job.meta?.duration_s || meta.duration_s,
      isAm: isAlightMotionJob(job),
      targetShortEdge: selectedShortEdge,
      targetFps: selectedFps,
    });
  }, [job, meta, selectedShortEdge, selectedFps]);

  const resolutionOptions = useMemo(() => {
    if (!job || !meta) return [];
    return getAvailableResolutions(
      job.meta?.width || meta.width,
      job.meta?.height || meta.height,
      isAlightMotionJob(job),
    );
  }, [job, meta]);

  const handleStartExport = async () => {
    if (!job || !meta || !exportConfig) return;
    setExportSheetOpen(false);
    setRecoveredNotice(null);
    setEditorError(null);
    revokeDownloadableVideo(downloadInfo);
    setDownloadInfo(null);

    if (amSessionRef.current && playing) {
      amSessionRef.current.pause();
      setPlaying(false);
    }

    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;

    const initialRender: RenderJobState = {
      jobId: null,
      templateId,
      templateTitle: meta.title,
      engine: isAlightMotionJob(job) ? 'am' : 'capcut',
      phase: 'registering',
      progress: null,
      stageLabel: 'Submitting export request to reference API…',
      width: exportConfig.outW,
      height: exportConfig.outH,
      fps: exportConfig.outFps,
      vBitrate: exportConfig.vBitrate,
      aBitrate: exportConfig.aBitrate,
      estLabel: exportConfig.estLabel,
      startedAt: Date.now(),
    };
    setRenderState(initialRender);
    saveRenderJobState(initialRender);

    try {
      const { mp4Blob, jobId } = await executeReferenceRender({
        templateId,
        job,
        files: slotFiles,
        placeholders: defaultBlobs,
        textOverrides,
        config: exportConfig,
        signal: ctrl.signal,
        callbacks: {
          onJobRegistered: (id) => {
            setRenderState((prev) => {
              if (!prev) return prev;
              const next = { ...prev, jobId: id };
              saveRenderJobState(next);
              return next;
            });
          },
          onProgress: (phase: RenderPhase, pct: number | null, label: string) => {
            setRenderState((prev) => {
              if (!prev) return prev;
              const next: RenderJobState = {
                ...prev,
                phase,
                progress: pct,
                stageLabel: label,
              };
              saveRenderJobState(next);
              return next;
            });
          },
          onPreviewFrame: (srcCanvas) => {
            const target = exportPreviewCanvasRef.current;
            if (!target) return;
            if (target.width !== srcCanvas.width || target.height !== srcCanvas.height) {
              target.width = srcCanvas.width;
              target.height = srcCanvas.height;
            }
            const ctx = target.getContext('2d');
            ctx?.drawImage(srcCanvas, 0, 0);
          },
        },
      });

      const dl = createDownloadableVideo(mp4Blob, meta.title);
      setDownloadInfo(dl);
      setRenderState((prev) => {
        const done: RenderJobState = {
          ...(prev || initialRender),
          jobId: jobId ?? prev?.jobId ?? null,
          phase: 'completed',
          progress: 100,
          stageLabel: 'MP4 export complete',
          completedAt: Date.now(),
          videoUrl: dl.objectUrl,
          fileSizeBytes: dl.sizeBytes,
        };
        saveRenderJobState(done);
        return done;
      });
    } catch (err) {
      const isAbort =
        ctrl.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const errMsg = isAbort
        ? 'Export was cancelled.'
        : isOffline
          ? 'Internet connection lost while loading assets.'
          : err instanceof Error
            ? err.message
            : 'Rendering failed.';

      setRenderState((prev) => {
        const failed: RenderJobState = {
          ...(prev || initialRender),
          phase: isOffline ? 'offline' : 'failed',
          stageLabel: errMsg,
          error: errMsg,
        };
        saveRenderJobState(failed);
        return failed;
      });
    }
  };

  const handleTogglePlay = () => {
    const s = amSessionRef.current;
    if (!s) return;
    if (s.isPlaying()) {
      s.pause();
      setPlaying(false);
    } else {
      s.play();
      setPlaying(true);
    }
  };

  const handleSeek = async (us: number) => {
    setNowUs(us);
    await amSessionRef.current?.seek(us);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    amSessionRef.current?.setAudioState?.(volume * volume, nextMuted);
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    const nextMuted = val === 0 ? true : false;
    if (val > 0 && muted) setMuted(false);
    amSessionRef.current?.setAudioState?.(val * val, nextMuted);
  };

  const slots = job?.slots || [];
  const customCount = slots.filter((s) => slotFiles.has(s.key)).length;
  const isRendering =
    renderState?.phase === 'registering' ||
    renderState?.phase === 'preparing' ||
    renderState?.phase === 'rendering' ||
    renderState?.phase === 'encoding';

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 text-center">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#d4ff2b]" aria-hidden="true" />
        <p className="mt-4 text-sm font-medium text-white">
          Loading template project from reference API…
        </p>
        <p className="mt-1 text-xs text-zinc-400 font-mono">Template #{templateId}</p>
      </div>
    );
  }

  if (loadError || !meta || !job) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-2xl border border-red-500/30 bg-[#121215] p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-red-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-white">Template Unavailable</h2>
          <p className="mt-1.5 text-sm text-zinc-300">
            {loadError || 'Unable to load template metadata.'}
          </p>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="mt-5 rounded-lg bg-[#d4ff2b] px-4 py-2 text-xs font-semibold text-[#09090a] cursor-pointer"
            >
              Back to templates
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 py-6">
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close editor"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-[#121215] text-zinc-300 hover:text-white cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-white truncate">
              {meta.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
              <span>{isAlightMotionJob(job) ? 'Alight Motion' : 'CapCut'}</span>
              <span aria-hidden="true">·</span>
              <span>{meta.ratio}</span>
              <span aria-hidden="true">·</span>
              <span>
                {job.meta?.width || meta.width}×{job.meta?.height || meta.height}
              </span>
              <span aria-hidden="true">·</span>
              <span>{slots.length} photos</span>
            </div>
          </div>
        </div>

        <div className="relative flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isRendering}
            onClick={() => setExportSheetOpen((o) => !o)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#d4ff2b] px-5 py-2.5 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isRendering ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  {renderState?.progress !== null && renderState?.progress !== undefined
                    ? `Rendering ${renderState.progress.toFixed(0)}%`
                    : 'Rendering…'}
                </span>
              </>
            ) : (
              <>
                <Film className="h-4 w-4" aria-hidden="true" />
                <span>Export MP4</span>
              </>
            )}
          </button>

          {/* Export Settings Popover */}
          {exportSheetOpen && exportConfig && (
            <div
              role="dialog"
              aria-label="Export settings"
              className="absolute right-0 top-full mt-2 z-30 w-80 rounded-2xl border border-white/14 bg-[#141418] p-4 shadow-2xl"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <h2 className="text-sm font-semibold text-white">Export MP4</h2>
                <button
                  type="button"
                  onClick={() => setExportSheetOpen(false)}
                  aria-label="Close export settings"
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-3 space-y-4">
                {resolutionOptions.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-zinc-400 mb-2">Resolution</p>
                    <div className="grid grid-cols-2 gap-2">
                      {resolutionOptions.map((opt) => (
                        <button
                          key={opt.shortEdge}
                          type="button"
                          onClick={() => setSelectedShortEdge(opt.shortEdge)}
                          className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                            selectedShortEdge === opt.shortEdge
                              ? 'border-[#d4ff2b] bg-[#d4ff2b]/10 text-white'
                              : 'border-white/10 bg-[#09090a] text-zinc-400 hover:text-white'
                          }`}
                        >
                          <div className="font-semibold">{opt.label}</div>
                          <div className="font-mono text-[11px] opacity-75 tabular-nums">
                            {opt.width}×{opt.height}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <p className="text-xs font-medium text-zinc-400 mb-2">Frame rate</p>
                  <div className="grid grid-cols-2 gap-2">
                    {[30, 60].map((fpsVal) => (
                      <button
                        key={fpsVal}
                        type="button"
                        onClick={() => setSelectedFps(fpsVal)}
                        className={`rounded-lg border px-3 py-2 text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                          selectedFps === fpsVal
                            ? 'border-[#d4ff2b] bg-[#d4ff2b]/10 text-white font-semibold'
                            : 'border-white/10 bg-[#09090a] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {fpsVal} fps
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-zinc-400 pt-2 border-t border-white/10 font-mono tabular-nums">
                  <span>Estimated size</span>
                  <span className="text-white">{exportConfig.estLabel}</span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleStartExport()}
                  className="w-full rounded-lg bg-[#d4ff2b] py-2.5 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] cursor-pointer"
                >
                  Start Render
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Notices & Errors */}
      {recoveredNotice && (
        <div
          role="status"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-950/25 px-4 py-3 text-xs text-amber-200"
        >
          <span>{recoveredNotice}</span>
          <button
            type="button"
            onClick={() => {
              setRecoveredNotice(null);
              clearRenderJobState();
            }}
            className="text-amber-300 underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {editorError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-950/25 px-4 py-3 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
          <span>{editorError}</span>
        </div>
      )}

      {/* Main 2-column Studio Workspace */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Preview & Transport */}
        <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#121215] p-4">
          <div
            style={{
              aspectRatio: `${job.meta?.width || meta.width || 9} / ${job.meta?.height || meta.height || 16}`,
              height:
                (job.meta?.height || meta.height || 16) > (job.meta?.width || meta.width || 9)
                  ? 'min(520px, 64vh)'
                  : 'auto',
              width:
                (job.meta?.height || meta.height || 16) > (job.meta?.width || meta.width || 9)
                  ? 'auto'
                  : '100%',
            }}
            className="relative mx-auto flex items-center justify-center overflow-hidden rounded-xl bg-[#09090a] border border-white/8 max-w-full"
          >
            {previewFallbackVideo ? (
              meta.preview ? (
                <video
                  src={getTemplatePreviewVideoUrl(templateId, {
                    previewVersion: meta.preview_v,
                    av1: meta.preview_av1,
                  })}
                  poster={getTemplateCoverUrl(templateId, meta.preview_v)}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="relative h-full w-full flex flex-col items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={getTemplateCoverUrl(templateId, meta.preview_v)}
                    alt={meta.title}
                    className="h-full w-full object-cover opacity-50"
                  />
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 p-4 text-center">
                    <p className="text-xs font-medium text-white">
                      Interactive preview unavailable in this browser
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-300">
                      Replace &amp; crop your photos on the right, then click Export MP4.
                    </p>
                  </div>
                </div>
              )
            ) : (
              <>
                <canvas
                  ref={canvasRef}
                  data-testid="studio-preview-canvas"
                  className="h-full w-full object-contain"
                />
                {!previewReady && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#09090a]/85 p-6 text-center">
                    <Loader2
                      className="h-6 w-6 animate-spin text-[#d4ff2b]"
                      aria-hidden="true"
                    />
                    <p className="mt-2.5 text-xs text-zinc-300">
                      Initializing reference preview engine…
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Live Export Canvas Overlay when rendering */}
            {isRendering && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-5 text-center">
                <canvas
                  ref={exportPreviewCanvasRef}
                  className="max-h-[340px] max-w-full rounded-lg border border-white/15 mb-4"
                />
                <p className="text-xs font-medium text-white">
                  {renderState?.stageLabel}
                </p>
                {renderState?.jobId && (
                  <p className="mt-1 text-[11px] font-mono text-zinc-400">
                    Job ID: {renderState.jobId}
                  </p>
                )}
                {renderState?.progress !== null && renderState?.progress !== undefined && (
                  <div className="mt-3 w-full max-w-xs h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-[#d4ff2b] transition-all duration-150"
                      style={{ width: `${renderState.progress}%` }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="mt-4 rounded-lg border border-white/20 px-3 py-1.5 text-xs text-zinc-300 hover:text-white cursor-pointer"
                >
                  Cancel render
                </button>
              </div>
            )}
          </div>

          {/* Transport controls */}
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="font-mono text-xs text-zinc-400 tabular-nums">
                {fmtTimecode(nowUs)} · {fmtTimecode(durationUs)}
              </div>

              <button
                type="button"
                disabled={!previewReady || isRendering}
                onClick={handleTogglePlay}
                aria-label={playing ? 'Pause preview' : 'Play preview'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#09090a] hover:bg-[#d4ff2b] disabled:opacity-40 transition-colors cursor-pointer"
              >
                {playing ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 ml-0.5" aria-hidden="true" />
                )}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={muted ? 'Unmute preview' : 'Mute preview'}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Preview volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="w-16 accent-[#d4ff2b] cursor-pointer"
                />
              </div>
            </div>

            <input
              type="range"
              aria-label="Timeline playhead"
              disabled={!previewReady || durationUs <= 0}
              min={0}
              max={Math.max(1, durationUs)}
              value={Math.min(nowUs, durationUs)}
              onChange={(e) => void handleSeek(Number(e.target.value))}
              className="w-full accent-[#d4ff2b] cursor-pointer disabled:opacity-40"
            />
          </div>
        </div>

        {/* Right: Photo Slots Editor, Text Overrides, & Render Output */}
        <div className="lg:col-span-7 space-y-6">
          {/* Completed MP4 Result & Download Card */}
          {renderState?.phase === 'completed' && downloadInfo && (
            <div
              data-testid="render-completed-panel"
              className="rounded-2xl border border-[#d4ff2b]/40 bg-[#121215] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-[#d4ff2b]" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Video Ready for Download
                    </h2>
                    <p className="text-xs text-zinc-400 font-mono tabular-nums">
                      {downloadInfo.fileName} · {downloadInfo.sizeLabel} · {renderState.width}×
                      {renderState.height} · {renderState.fps}fps
                      {renderState.jobId ? ` · Job ${renderState.jobId.slice(0, 8)}` : ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => triggerVideoDownload(downloadInfo)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#d4ff2b] px-4 py-2 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] cursor-pointer"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download MP4</span>
                </button>
              </div>

              <div className="mt-4 flex justify-center rounded-xl bg-[#09090a] p-3 border border-white/8">
                <video
                  data-testid="exported-video-preview"
                  src={downloadInfo.objectUrl}
                  controls
                  playsInline
                  className="max-h-[340px] w-auto rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Render Error Card */}
          {(renderState?.phase === 'failed' ||
            renderState?.phase === 'timeout' ||
            renderState?.phase === 'offline') && (
            <div
              role="alert"
              className="rounded-2xl border border-red-500/35 bg-red-950/25 p-4 flex items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-white">Export Failed</h3>
                  <p className="mt-1 text-xs text-red-200">{renderState.error}</p>
                  {renderState.jobId && (
                    <p className="mt-1 text-[11px] font-mono text-red-300/80">
                      Job ID: {renderState.jobId}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleStartExport()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500/15 shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* Photo Slots Manager (single-level cards, hairline header divider) */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div>
                <h2 className="text-sm font-semibold text-white">Photo Slots</h2>
                <p className="text-xs text-zinc-400 tabular-nums">
                  {customCount} of {slots.length} replaced · Upload, crop, zoom, or reorder slots
                </p>
              </div>
              <button
                type="button"
                onClick={() => batchFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/14 bg-[#121215] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-[#d4ff2b] cursor-pointer"
              >
                <Images className="h-3.5 w-3.5 text-[#d4ff2b]" aria-hidden="true" />
                <span>Batch upload photos</span>
              </button>
            </div>

            <input
              ref={batchFileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleBatchFileChange}
              className="hidden"
            />

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {slots.map((slot, index) => {
                const entry = slotFiles.get(slot.key);
                const thumbUrl = entry?.objectUrl || defaultThumbs.get(slot.key);
                const isBusy = uploadingSlotKey === slot.key;
                const fileInputId = `slot-upload-input-${index + 1}`;

                return (
                  <div
                    key={slot.key}
                    data-testid={`slot-card-${index + 1}`}
                    className="rounded-xl border border-white/10 bg-[#121215] p-3 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white font-mono tabular-nums">
                        Slot {index + 1}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                        {slot.width}×{slot.height}
                        {entry?.isCustom ? ' · Edited' : ''}
                      </span>
                    </div>

                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-white/8 bg-[#09090a]">
                      {thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumbUrl}
                          alt={`Slot ${index + 1} photo`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                          Default slot
                        </div>
                      )}
                      {isBusy && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                          <Loader2 className="h-5 w-5 animate-spin text-[#d4ff2b]" />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        id={fileInputId}
                        type="file"
                        accept="image/*"
                        aria-label={`Upload file for slot ${index + 1}`}
                        onChange={(e) => void handleSlotFileInput(slot, e)}
                        className="sr-only"
                      />
                      <label
                        htmlFor={fileInputId}
                        aria-label={`${entry ? 'Replace' : 'Upload'} photo for slot ${index + 1}`}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/8 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/14 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{entry ? 'Replace' : 'Upload'}</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleOpenCrop(slot, index)}
                        aria-label={`Crop and zoom slot ${index + 1}`}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#d4ff2b] cursor-pointer"
                      >
                        <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Crop</span>
                      </button>

                      {entry && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSlotPhoto(slot.key)}
                          aria-label={`Remove custom photo from slot ${index + 1}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {slots.length > 1 && (
                      <div className="flex items-center justify-between pt-1.5 border-t border-white/8 text-[11px] text-zinc-400">
                        <span>Reorder</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => handleMoveSlot(index, -1)}
                            aria-label={`Move slot ${index + 1} earlier`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={index === slots.length - 1}
                            onClick={() => handleMoveSlot(index, 1)}
                            aria-label={`Move slot ${index + 1} later`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Text Overrides (only if template defines editable texts) */}
          {job.texts && job.texts.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#121215] p-5">
              <h2 className="text-sm font-semibold text-white">Template Text Layers</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Customize caption layers included in the template project.
              </p>
              <div className="mt-3 space-y-3">
                {job.texts.map((item, idx) => (
                  <div key={item.id}>
                    <label
                      htmlFor={`text-layer-${item.id}`}
                      className="block text-xs text-zinc-400 mb-1"
                    >
                      {item.label || `Text ${idx + 1}`}
                    </label>
                    <input
                      id={`text-layer-${item.id}`}
                      type="text"
                      value={textOverrides.get(item.id) ?? item.text ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTextOverrides((prev) => {
                          const next = new Map(prev);
                          next.set(item.id, val);
                          return next;
                        });
                      }}
                      className="w-full rounded-lg border border-white/12 bg-[#09090a] px-3 py-2 text-xs text-white focus:border-[#d4ff2b] focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Crop / Zoom / Position Modal */}
      {cropTarget && (
        <PhotoCropModal
          key={cropTarget.slot.key}
          open={true}
          slotIndex={cropTarget.index}
          slotWidth={cropTarget.slot.width || 1080}
          slotHeight={cropTarget.slot.height || 1920}
          sourceBlob={cropTarget.entry.origBlob}
          sourceWidth={cropTarget.entry.width}
          sourceHeight={cropTarget.entry.height}
          initialCrop={cropTarget.entry.crop}
          onCancel={() => setCropTarget(null)}
          onApply={handleApplyCrop}
        />
      )}
    </div>
  );
}
