'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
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
  TemplateHttpError,
} from '@/lib/api/videoMetadata';
import {
  importPresetLink,
  loadTemplateSourceUrl,
  resolveVideoLink,
  saveTemplateSourceUrl,
} from '@/lib/api/videoResolver';
import { localizeUpstreamError, parseTemplateLink } from '@/lib/api/linkParser';
import {
  computeCenterCrop,
  decodeOrConvertPhoto,
  probeOrConvertVideo,
  renderCroppedPhotoBlob,
  validateMediaFile,
} from '@/lib/api/photoUpload';
import {
  buildAmSlotMap,
  buildCapCutDraftWithSlots,
  computeSlotDurationSec,
  isAlightMotionJob,
  loadEditorSnapshot,
  pruneStaleEditorSnapshots,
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
  type AmLiveSession,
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
import { VideoEditModal } from './VideoEditModal';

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
  const router = useRouter();
  const [meta, setMeta] = useState<TemplateMetadata | null>(null);
  const [job, setJob] = useState<TemplateJobPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  // Slot media state
  const [slotFiles, setSlotFiles] = useState<Map<string, SlotMediaState>>(new Map());
  const [defaultThumbs, setDefaultThumbs] = useState<Map<string, string>>(new Map());
  const [defaultBlobs, setDefaultBlobs] = useState<Map<string, Blob>>(new Map());
  const [textOverrides, setTextOverrides] = useState<Map<string, string>>(new Map());
  const [uploadingSlotKey, setUploadingSlotKey] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [editorNotice, setEditorNotice] = useState<string | null>(null);

  // Crop / Video edit modal state
  const [cropTarget, setCropTarget] = useState<{
    slot: TemplateSlot;
    index: number;
    entry: SlotMediaState;
  } | null>(null);
  const [videoEditTarget, setVideoEditTarget] = useState<{
    slot: TemplateSlot;
    index: number;
    entry: SlotMediaState;
    slotDurationSec: number;
  } | null>(null);

  // Live preview playback state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const amSessionRef = useRef<AmLiveSession | null>(null);
  const capcutEngineRef = useRef<unknown>(null);
  const fetchersRef = useRef<ReturnType<typeof createTemplateAssetFetchers> | null>(null);
  const capcutSyncChainRef = useRef<Promise<void>>(Promise.resolve());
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

  // Throttle refs to prevent main-thread lag during mobile export
  const lastUiProgressAtRef = useRef(0);
  const lastPhaseRef = useRef<RenderPhase | null>(null);
  const lastPersistAtRef = useRef(0);

  const batchFileInputRef = useRef<HTMLInputElement | null>(null);

  // Pause background live preview while an editor modal is open
  useEffect(() => {
    if ((cropTarget || videoEditTarget) && amSessionRef.current?.isPlaying()) {
      amSessionRef.current.pause();
      setPlaying(false);
    }
  }, [cropTarget, videoEditTarget]);

  // Close export modal with Escape
  useEffect(() => {
    if (!exportSheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportSheetOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exportSheetOpen]);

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
          'Proses ekspor sebelumnya terhenti saat halaman dimuat ulang. Klik Export MP4 untuk mengulang.',
        );
        saveRenderJobState({ ...saved, phase: 'failed', error: 'Terhenti saat halaman dimuat ulang' });
      } else {
        setRenderState(saved);
      }
    });
  }, [templateId]);

  // Load template metadata, job payload, and default slot previews
  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    pruneStaleEditorSnapshots();

    async function fetchMetaAndJobWithAutoUnlock(): Promise<[TemplateMetadata, TemplateJobPayload]> {
      const fetchPair = () =>
        Promise.all([
          fetchTemplateMetadata(templateId, ctrl.signal),
          fetchTemplateJob(templateId, ctrl.signal),
        ]);

      try {
        return await fetchPair();
      } catch (err) {
        const isNotFound =
          err instanceof TemplateHttpError && err.status === 404;
        if (!isNotFound || ctrl.signal.aborted) {
          throw err;
        }

        const sourceUrl = loadTemplateSourceUrl(templateId);
        if (sourceUrl) {
          await importPresetLink(sourceUrl, null, { signal: ctrl.signal });
          for (const delay of [300, 900]) {
            await new Promise((r) => setTimeout(r, delay));
            if (ctrl.signal.aborted) throw err;
            try {
              return await fetchPair();
            } catch (retryErr) {
              const stillNotFound =
                retryErr instanceof TemplateHttpError && retryErr.status === 404;
              if (!stillNotFound || ctrl.signal.aborted) throw retryErr;
            }
          }
        }

        // Brief fallback wait in case upstream just finished writing the project payload
        await new Promise((r) => setTimeout(r, 800));
        if (ctrl.signal.aborted) throw err;
        return await fetchPair();
      }
    }

    async function load() {
      setLoading(true);
      setLoadError(null);
      setPreviewReady(false);
      setPreviewFallbackVideo(false);

      try {
        const [m, j] = await fetchMetaAndJobWithAutoUnlock();
        if (cancelled) return;
        setMeta(m);
        setJob(j);

        const isAm = isAlightMotionJob(j);
        const dur = Math.round((j.meta?.duration_s || m.duration_s || 15) * 1e6);
        setDurationUs(dur);

        const srcFps = Math.max(24, Math.min(60, Math.round(j.meta?.fps || 30)));
        setSelectedFps(srcFps >= 50 ? 60 : 30);
        const resOpts = getAvailableResolutions(
          j.meta?.width || m.width,
          j.meta?.height || m.height,
          isAm,
        );
        const defaultRes = resOpts.find((o) => o.shortEdge === 1080) || resOpts[0];
        if (defaultRes) setSelectedShortEdge(defaultRes.shortEdge);

        const snapshot = loadEditorSnapshot(templateId);
        const initTexts = new Map<string, string>();
        for (const t of j.texts || []) {
          initTexts.set(t.id, snapshot?.texts?.[t.id] ?? t.text ?? t.default ?? '');
        }
        setTextOverrides(initTexts);
        setLoading(false);

        // Fetch default slot thumbnails progressively in background so studio opens immediately
        void Promise.all(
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
              const r = await fetch(url, {
                cache: 'no-store',
                credentials: 'same-origin',
                signal: ctrl.signal,
              });
              if (r.ok && !cancelled) {
                const b = await r.blob();
                if (cancelled) return;
                const thumbUrl = URL.createObjectURL(b);
                setDefaultBlobs((prev) => {
                  const next = new Map(prev);
                  next.set(s.key, b);
                  return next;
                });
                setDefaultThumbs((prev) => {
                  const next = new Map(prev);
                  next.set(s.key, thumbUrl);
                  return next;
                });
              }
            } catch {
              // ignore individual default slot preview failure
            }
          }),
        );
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            localizeUpstreamError(
              err instanceof Error ? err.message : undefined,
              'Gagal memuat template.',
            ),
          );
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [templateId, reloadNonce]);

  // Boot live reference preview engine once template finishes loading and canvas is mounted
  useEffect(() => {
    if (loading || !job || !canvasRef.current) return;
    let disposed = false;

    async function bootPreview() {
      if (!job || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const isAm = isAlightMotionJob(job);
      const fetchers = createTemplateAssetFetchers(templateId, job);
      fetchersRef.current = fetchers;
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
          const ccEngine = await loadReferenceCapCutEngine();
          const engine = await ccEngine.loadEngine({ canvas });
          capcutEngineRef.current = engine;
          const { draft, blobs } = buildCapCutDraftWithSlots(
            job,
            slotFiles,
            defaultBlobs,
            textOverrides,
          );
          const session = await ccEngine.openDraft(engine, draft, {
            fetchMedia: (mid: string) =>
              blobs.has(mid) ? Promise.resolve(blobs.get(mid)!) : fetchers.fetchCapCutMedia(mid),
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
            setSize: () => {},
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
      capcutEngineRef.current = null;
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
    async (nextFiles: Map<string, SlotMediaState>, nextTexts: Map<string, string> = textOverrides) => {
      if (!job) return;
      if (isAlightMotionJob(job)) {
        if (!amSessionRef.current?.updateSlots) return;
        try {
          await amSessionRef.current.updateSlots(buildAmSlotMap(job, nextFiles));
        } catch {
          // non-fatal preview sync warning
        }
        return;
      }

      // CapCut: serialize reload onto capcutSyncChainRef so updated photos, trimmed videos, & crops render cleanly
      const engine = capcutEngineRef.current;
      const fetchers = fetchersRef.current;
      if (!engine || !fetchers) return;

      capcutSyncChainRef.current = capcutSyncChainRef.current.then(async () => {
        try {
          const prevSession = amSessionRef.current;
          if (prevSession) {
            amSessionRef.current = null;
            await prevSession.dispose();
          }
          const ccEngine = await loadReferenceCapCutEngine();
          const { draft, blobs } = buildCapCutDraftWithSlots(job, nextFiles, defaultBlobs, nextTexts);
          const w = job.meta?.width || meta?.width || 1080;
          const h = job.meta?.height || meta?.height || 1920;
          const scale = Math.min(1, 720 / Math.max(w, h));
          const pw = Math.max(2, Math.round(w * scale) & ~1);
          const ph = Math.max(2, Math.round(h * scale) & ~1);
          const session = await ccEngine.openDraft(engine, draft, {
            fetchMedia: (mid: string) =>
              blobs.has(mid) ? Promise.resolve(blobs.get(mid)!) : fetchers.fetchCapCutMedia(mid),
            fetchEffects: () => fetchers.fetchEffects(),
            fetchEffectFile: (i: number, rel: string) => fetchers.fetchEffectFile(i, rel),
            previewWidth: pw,
            previewHeight: ph,
          });
          amSessionRef.current = {
            durationUs: session.durationUs,
            play: () => session.preview.play(),
            pause: () => session.preview.pause(),
            seek: (us: number) => session.preview.seekTime(us),
            isPlaying: () => session.preview.state === 1,
            setSize: () => {},
            dispose: () => session.destroy(),
          };
          setDurationUs(session.durationUs);
          await session.preview.seekTime(0).catch(() => {});
          setPreviewReady(true);
        } catch {
          // non-fatal CapCut preview resync warning
        }
      });
      await capcutSyncChainRef.current;
    },
    [job, defaultBlobs, textOverrides, meta],
  );

  const prepareMediaEntry = async (
    slot: TemplateSlot,
    slotIndex: number,
    file: File,
  ): Promise<{
    entry: SlotMediaState;
    slotDurSec: number;
    shouldOpenVideoEditor: boolean;
    shortWarning: string | null;
  }> => {
    const validation = validateMediaFile(file);
    if (!validation.valid || !validation.kind) {
      throw new Error(validation.error || 'Format media tidak didukung.');
    }
    const slotW = slot.width || 1080;
    const slotH = slot.height || 1920;
    const slotDurSec = computeSlotDurationSec(job, slot);

    if (validation.kind === 'video') {
      const probed = await probeOrConvertVideo(file);
      const initialCrop = computeCenterCrop(probed.width, probed.height, slotW, slotH);
      const objectUrl = URL.createObjectURL(probed.blob);
      const entry: SlotMediaState = {
        slotKey: slot.key,
        kind: 'video',
        fileName: file.name,
        mimeType: probed.mimeType || file.type || 'video/mp4',
        width: probed.width,
        height: probed.height,
        durationUs: probed.durationUs,
        trimStartSec: 0,
        volume: 0,
        objectUrl,
        blob: probed.blob,
        origBlob: probed.blob,
        crop: initialCrop,
        isCustom: true,
      };
      const vidS = probed.durationUs > 0 ? probed.durationUs / 1e6 : 0;
      const isShort = vidS > 0 && vidS < slotDurSec - 0.05;
      const isLong = vidS > 0 && vidS > slotDurSec + 0.35;
      const shortWarning = isShort
        ? `Video Slot ${slotIndex + 1} (${vidS.toFixed(1)} dtk) lebih pendek dari durasi slot (${slotDurSec.toFixed(1)} dtk) — sisa ${(slotDurSec - vidS).toFixed(1)} dtk akan tampil kosong.`
        : null;
      return {
        entry,
        slotDurSec,
        shouldOpenVideoEditor: isShort || isLong,
        shortWarning,
      };
    }

    const decoded = await decodeOrConvertPhoto(file);
    const initialCrop = computeCenterCrop(decoded.width, decoded.height, slotW, slotH);
    const rendered = await renderCroppedPhotoBlob(decoded.blob, initialCrop, slotW, slotH);
    const objectUrl = URL.createObjectURL(rendered.blob);
    const entry: SlotMediaState = {
      slotKey: slot.key,
      kind: 'photo',
      fileName: file.name,
      mimeType: rendered.blob.type,
      width: rendered.width,
      height: rendered.height,
      objectUrl,
      blob: rendered.blob,
      origBlob: decoded.blob,
      crop: initialCrop,
      isCustom: true,
    };
    return {
      entry,
      slotDurSec,
      shouldOpenVideoEditor: false,
      shortWarning: null,
    };
  };

  const assignMediaToSlot = async (slot: TemplateSlot, slotIndex: number, file: File) => {
    setUploadingSlotKey(slot.key);
    setEditorError(null);
    setEditorNotice(null);
    try {
      const prepared = await prepareMediaEntry(slot, slotIndex, file);
      setSlotFiles((prev) => {
        const next = new Map(prev);
        const old = next.get(slot.key);
        if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
        next.set(slot.key, prepared.entry);
        void syncLivePreviewSlots(next);
        return next;
      });
      if (prepared.shortWarning) {
        setEditorNotice(prepared.shortWarning);
      }
      if (prepared.shouldOpenVideoEditor) {
        setVideoEditTarget({
          slot,
          index: slotIndex,
          entry: prepared.entry,
          slotDurationSec: prepared.slotDurSec,
        });
      }
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Gagal memuat foto atau video.');
    } finally {
      setUploadingSlotKey(null);
    }
  };

  const handleSlotFileInput = async (
    targetSlot: TemplateSlot,
    slotIndex: number,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await assignMediaToSlot(targetSlot, slotIndex, file);
  };

  const handleBatchFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !job?.slots?.length) return;
    setEditorError(null);
    setEditorNotice(null);

    const updates = new Map<string, SlotMediaState>();
    let shortCount = 0;
    let firstVideoEdit: {
      slot: TemplateSlot;
      index: number;
      entry: SlotMediaState;
      slotDurationSec: number;
    } | null = null;
    const count = Math.min(files.length, job.slots.length);

    for (let i = 0; i < count; i++) {
      const slot = job.slots[i];
      setUploadingSlotKey(slot.key);
      try {
        const prepared = await prepareMediaEntry(slot, i, files[i]);
        updates.set(slot.key, prepared.entry);
        if (prepared.shortWarning) shortCount += 1;
        if (!firstVideoEdit && count === 1 && prepared.shouldOpenVideoEditor) {
          firstVideoEdit = {
            slot,
            index: i,
            entry: prepared.entry,
            slotDurationSec: prepared.slotDurSec,
          };
        }
      } catch (err) {
        setEditorError(err instanceof Error ? err.message : `Gagal memuat media untuk Slot ${i + 1}.`);
      }
    }
    setUploadingSlotKey(null);

    if (updates.size > 0) {
      setSlotFiles((prev) => {
        const next = new Map(prev);
        for (const [k, entry] of updates.entries()) {
          const old = next.get(k);
          if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
          next.set(k, entry);
        }
        void syncLivePreviewSlots(next);
        return next;
      });
      if (shortCount > 0) {
        setEditorNotice(
          `${shortCount} video lebih pendek dari durasi slot — ketuk Edit pada slot video untuk menyesuaikan.`,
        );
      }
      if (firstVideoEdit) {
        setVideoEditTarget(firstVideoEdit);
      }
    }
  };

  const handleRemoveSlotPhoto = (slotKey: string) => {
    setSlotFiles((prev) => {
      const next = new Map(prev);
      const old = next.get(slotKey);
      if (old?.objectUrl && old.objectUrl !== defaultThumbs.get(slotKey)) {
        URL.revokeObjectURL(old.objectUrl);
      }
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

  const handleOpenMediaEdit = async (slot: TemplateSlot, index: number) => {
    setEditorError(null);
    const slotDurSec = computeSlotDurationSec(job, slot);
    const existing = slotFiles.get(slot.key);
    if (existing) {
      if (existing.kind === 'video' || existing.mimeType.startsWith('video/')) {
        setVideoEditTarget({ slot, index, entry: existing, slotDurationSec: slotDurSec });
        return;
      }
      const bmp = await createImageBitmap(existing.origBlob);
      const entry = { ...existing, width: bmp.width, height: bmp.height };
      bmp.close();
      setCropTarget({ slot, index, entry });
      return;
    }

    const defBlob = defaultBlobs.get(slot.key);
    if (!defBlob) {
      setEditorError(`Upload foto atau video ke Slot ${index + 1} terlebih dahulu.`);
      return;
    }

    if (defBlob.type.startsWith('video/')) {
      try {
        const probed = await probeOrConvertVideo(
          new File([defBlob], `slot-${index + 1}.mp4`, { type: defBlob.type }),
        );
        const crop = computeCenterCrop(
          probed.width,
          probed.height,
          slot.width || 1080,
          slot.height || 1920,
        );
        const url = defaultThumbs.get(slot.key) || URL.createObjectURL(probed.blob);
        setVideoEditTarget({
          slot,
          index,
          slotDurationSec: slotDurSec,
          entry: {
            slotKey: slot.key,
            kind: 'video',
            fileName: `slot-${index + 1}.mp4`,
            mimeType: probed.mimeType || 'video/mp4',
            width: probed.width,
            height: probed.height,
            durationUs: probed.durationUs,
            trimStartSec: 0,
            volume: 0,
            objectUrl: url,
            blob: probed.blob,
            origBlob: probed.blob,
            crop,
            isCustom: false,
          },
        });
      } catch (err) {
        setEditorError(err instanceof Error ? err.message : 'Gagal membuka editor video.');
      }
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
        kind: 'photo',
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
        kind: 'photo',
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

  const handleApplyVideoEdit = (res: {
    crop: CropBox;
    trimStartSec: number;
    volume: number;
  }) => {
    if (!videoEditTarget) return;
    const { slot, index, entry, slotDurationSec: slotDurSec } = videoEditTarget;
    const objectUrl = entry.objectUrl || URL.createObjectURL(entry.blob);
    setSlotFiles((prev) => {
      const next = new Map(prev);
      next.set(slot.key, {
        ...entry,
        kind: 'video',
        crop: res.crop,
        trimStartSec: res.trimStartSec,
        volume: res.volume,
        objectUrl,
        isCustom: true,
      });
      void syncLivePreviewSlots(next);
      return next;
    });
    const vidS = entry.durationUs ? entry.durationUs / 1e6 : 0;
    if (vidS > 0 && vidS < slotDurSec - 0.05) {
      setEditorNotice(
        `Video Slot ${index + 1} (${vidS.toFixed(1)} dtk) lebih pendek dari durasi slot (${slotDurSec.toFixed(1)} dtk) — sisa ${(slotDurSec - vidS).toFixed(1)} dtk akan tampil kosong.`,
      );
    } else {
      setEditorNotice(null);
    }
    setVideoEditTarget(null);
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

    // Yield one frame so the export sheet closes cleanly before starting GPU work
    await new Promise((r) => setTimeout(r, 24));

    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;
    lastUiProgressAtRef.current = 0;
    lastPhaseRef.current = 'registering';
    lastPersistAtRef.current = Date.now();

    const initialRender: RenderJobState = {
      jobId: null,
      templateId,
      templateTitle: meta.title,
      engine: isAlightMotionJob(job) ? 'am' : 'capcut',
      phase: 'registering',
      progress: null,
      stageLabel: 'Menyiapkan ekspor…',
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
        amSession: isAlightMotionJob(job) ? amSessionRef.current : null,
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
            const now = performance.now();
            const phaseChanged = phase !== lastPhaseRef.current;
            // Throttle React state updates (~5fps) so touch scroll & navigation never lag on mobile
            if (!phaseChanged && now - lastUiProgressAtRef.current < 200) {
              return;
            }
            lastUiProgressAtRef.current = now;
            lastPhaseRef.current = phase;

            setRenderState((prev) => {
              if (!prev) return prev;
              const next: RenderJobState = {
                ...prev,
                phase,
                progress: pct,
                stageLabel: label,
              };
              const wallNow = Date.now();
              if (phaseChanged || wallNow - lastPersistAtRef.current >= 2500) {
                lastPersistAtRef.current = wallNow;
                saveRenderJobState(next);
              }
              return next;
            });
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
          stageLabel: 'Video siap diunduh',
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
        ? 'Ekspor dibatalkan.'
        : isOffline
          ? 'Koneksi terputus saat memuat aset.'
          : err instanceof Error
            ? err.message
            : 'Gagal merender video.';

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
    amSessionRef.current?.setAudioState?.({ volume: volume * volume, muted: nextMuted });
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    const nextMuted = val === 0;
    if (val > 0 && muted) setMuted(false);
    amSessionRef.current?.setAudioState?.({ volume: val * val, muted: nextMuted });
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
        <Loader2
          className="mx-auto h-8 w-8 animate-spin text-[var(--anime-accent-ink)]"
          aria-hidden="true"
        />
        <p className="mt-4 text-sm font-semibold text-[var(--anime-ink)]">Memuat template…</p>
      </div>
    );
  }

  const handleInlineUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recovering) return;
    setRecoveryError(null);

    const parsed = parseTemplateLink(recoveryInput.trim());
    if (!parsed) {
      setRecoveryError(
        'Tempel tautan Alight Motion, CapCut, TikTok, atau YouTube yang valid.',
      );
      return;
    }

    setRecovering(true);
    try {
      let targetUrl = parsed.url;
      let fallbackExistingId: string | undefined;
      if (parsed.kind === 'social') {
        const resolved = await resolveVideoLink(parsed.url);
        const match =
          resolved.presets?.find((p) => String(p.existing_template?.id) === templateId) ||
          resolved.presets?.[0];
        if (!match?.link) {
          throw new Error('Tidak menemukan tautan preset dari video tersebut.');
        }
        targetUrl = match.link;
        if (match.existing_template?.id) {
          fallbackExistingId = String(match.existing_template.id);
        }
      }

      const imported = await importPresetLink(targetUrl);
      const unlockedIds = [
        ...(imported.template ? [String(imported.template)] : []),
        ...(imported.templates?.map((t) => String(t.id)) || []),
      ];
      if (!unlockedIds.length && fallbackExistingId) {
        unlockedIds.push(fallbackExistingId);
      }
      if (!unlockedIds.length) {
        throw new Error('Template dari tautan tersebut belum tersedia.');
      }

      for (const id of unlockedIds) {
        saveTemplateSourceUrl(id, targetUrl);
      }
      setRecoveryInput('');

      if (unlockedIds.includes(templateId)) {
        setReloadNonce((n) => n + 1);
      } else {
        router.push(`/t/${unlockedIds[0]}`);
      }
    } catch (err) {
      setRecoveryError(
        localizeUpstreamError(
          err instanceof Error ? err.message : undefined,
          'Gagal membuka ulang template dari tautan tersebut.',
          parsed.kind === 'template' ? parsed.app : undefined,
        ),
      );
    } finally {
      setRecovering(false);
    }
  };

  if (loadError || !meta || !job) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-xl border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[var(--anime-error)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--anime-ink)]">
            Template Tidak Tersedia
          </h2>
          <p className="mt-1.5 text-sm text-[var(--anime-error)]">
            {loadError || 'Gagal memuat data template.'}
          </p>

          <form onSubmit={handleInlineUnlock} className="mt-5 text-left">
            <label
              htmlFor="recovery-link-input"
              className="mb-1.5 block text-xs font-medium text-[var(--anime-secondary)]"
            >
              Tempel ulang tautan template atau video asalnya untuk membuka:
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="recovery-link-input"
                type="text"
                inputMode="url"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="https://alightcreative.com/am/share/..."
                className="min-h-[44px] flex-1 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-3 text-sm text-[var(--anime-ink)] placeholder:text-[var(--anime-muted)] focus:border-[var(--anime-accent-ink)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={recovering}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--anime-mint)] px-4 py-2 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] disabled:opacity-60 cursor-pointer"
              >
                {recovering ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Membuka…</span>
                  </>
                ) : (
                  <span>Buka Tautan</span>
                )}
              </button>
            </div>
            {recoveryError && (
              <p role="alert" className="mt-2 text-xs text-[var(--anime-error)]">
                {recoveryError}
              </p>
            )}
          </form>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-4 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:border-[var(--anime-accent-ink)] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Coba Muat Ulang</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-4 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:border-[var(--anime-accent-ink)] cursor-pointer"
              >
                Kembali
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1248px] px-4 sm:px-6 py-6">
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[var(--anime-rule)]">
        <div className="flex items-center gap-3 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup editor"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)] cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-[var(--anime-ink)] truncate">
              {meta.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--anime-muted)] font-mono tabular-nums">
              <span>{isAlightMotionJob(job) ? 'Alight Motion' : 'CapCut'}</span>
              <span aria-hidden="true">·</span>
              <span>{meta.ratio}</span>
              <span aria-hidden="true">·</span>
              <span>{slots.length} slot</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={isRendering}
          onClick={() => setExportSheetOpen(true)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--anime-mint)] px-5 py-2.5 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isRendering ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                {renderState?.progress !== null && renderState?.progress !== undefined
                  ? `Merender ${renderState.progress.toFixed(0)}%`
                  : 'Merender…'}
              </span>
            </>
          ) : (
            <>
              <Film className="h-4 w-4" aria-hidden="true" />
              <span>Export MP4</span>
            </>
          )}
        </button>
      </div>

      {/* Notices & Errors */}
      {recoveredNotice && (
        <div
          role="status"
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] px-4 py-3 text-xs text-[var(--anime-ink)]"
        >
          <span>{recoveredNotice}</span>
          <button
            type="button"
            onClick={() => {
              setRecoveredNotice(null);
              clearRenderJobState();
            }}
            className="font-semibold text-[var(--anime-accent-ink)] underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {editorNotice && (
        <div
          role="status"
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] px-4 py-3 text-xs text-[var(--anime-ink)]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="h-4 w-4 text-[var(--anime-accent-ink)] shrink-0" aria-hidden="true" />
            <span>{editorNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setEditorNotice(null)}
            className="font-semibold text-[var(--anime-accent-ink)] underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {editorError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2.5 rounded-lg border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] px-4 py-3 text-xs text-[var(--anime-error)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{editorError}</span>
        </div>
      )}

      {/* Main 2-column Studio Workspace */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Preview & Transport */}
        <div className="lg:col-span-5 rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4">
          <div
            style={{
              aspectRatio: `${job.meta?.width || meta.width || 9} / ${job.meta?.height || meta.height || 16}`,
              height:
                (job.meta?.height || meta.height || 16) > (job.meta?.width || meta.width || 9)
                  ? 'min(500px, 60vh)'
                  : 'auto',
              width:
                (job.meta?.height || meta.height || 16) > (job.meta?.width || meta.width || 9)
                  ? 'auto'
                  : '100%',
            }}
            className="relative mx-auto flex items-center justify-center overflow-hidden rounded-lg bg-[var(--anime-night)] border border-[var(--anime-rule)] max-w-full"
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
                      Ganti &amp; atur foto atau video di sebelah kanan lalu klik Export MP4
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
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 p-6 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-[var(--anime-accent-ink)]" aria-hidden="true" />
                    <p className="mt-2 text-xs text-white/90">Memuat pratinjau…</p>
                  </div>
                )}
              </>
            )}

            {/* Non-blocking lightweight export overlay bar (keeps mobile touch scroll completely free) */}
            {isRendering && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 bg-gradient-to-t from-black/90 via-black/75 to-transparent p-4 text-center">
                <p className="text-xs font-semibold text-white">{renderState?.stageLabel}</p>
                {renderState?.progress !== null && renderState?.progress !== undefined && (
                  <div className="w-full max-w-[220px] h-1.5 rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full w-full origin-left bg-[var(--anime-accent-ink)] transition-transform duration-150"
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, renderState.progress / 100))})`,
                      }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="pointer-events-auto mt-1 min-h-[36px] rounded-md border border-white/25 bg-black/50 px-3 py-1 text-xs font-medium text-white hover:bg-black/80 cursor-pointer"
                >
                  Batalkan
                </button>
              </div>
            )}
          </div>

          {/* Transport controls */}
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="font-mono text-xs text-[var(--anime-muted)] tabular-nums">
                {fmtTimecode(nowUs)} / {fmtTimecode(durationUs)}
              </div>

              <button
                type="button"
                disabled={!previewReady || isRendering}
                onClick={handleTogglePlay}
                aria-label={playing ? 'Jeda pratinjau' : 'Putar pratinjau'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--anime-mint)] text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] disabled:opacity-40 transition-colors cursor-pointer"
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
                  aria-label={muted ? 'Aktifkan suara' : 'Bisukan suara'}
                  className="text-[var(--anime-muted)] hover:text-[var(--anime-ink)] cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume pratinjau"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="w-16 accent-[var(--anime-accent-ink)] cursor-pointer"
                />
              </div>
            </div>

            <input
              type="range"
              aria-label="Timeline video"
              disabled={!previewReady || durationUs <= 0 || isRendering}
              min={0}
              max={Math.max(1, durationUs)}
              value={Math.min(nowUs, durationUs)}
              onChange={(e) => void handleSeek(Number(e.target.value))}
              className="w-full accent-[var(--anime-accent-ink)] cursor-pointer disabled:opacity-40"
            />
          </div>
        </div>

        {/* Right: Photo Slots Editor, Text Overrides, & Render Output */}
        <div className="lg:col-span-7 space-y-6">
          {/* Completed MP4 Result & Download Card */}
          {renderState?.phase === 'completed' && downloadInfo && (
            <div
              data-testid="render-completed-panel"
              className="rounded-xl border border-[var(--anime-accent-ink)] bg-[var(--anime-paper)] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--anime-rule)]">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className="h-5 w-5 text-[var(--anime-accent-ink)]"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--anime-ink)]">
                      Video Siap Diunduh
                    </h2>
                    <p className="text-xs text-[var(--anime-muted)] font-mono tabular-nums">
                      {downloadInfo.sizeLabel} · {renderState.width}×{renderState.height} ·{' '}
                      {renderState.fps}fps
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => triggerVideoDownload(downloadInfo)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--anime-mint)] px-4 py-2 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] cursor-pointer"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Unduh MP4</span>
                </button>
              </div>

              <div className="mt-4 flex justify-center rounded-lg bg-[var(--anime-night)] p-3 border border-[var(--anime-rule)]">
                <video
                  data-testid="exported-video-preview"
                  src={downloadInfo.objectUrl}
                  controls
                  playsInline
                  className="max-h-[340px] w-auto rounded-md"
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
              className="rounded-xl border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] p-4 flex items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="h-5 w-5 text-[var(--anime-error)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="text-sm font-semibold text-[var(--anime-ink)]">Ekspor Gagal</h3>
                  <p className="mt-1 text-xs text-[var(--anime-error)]">{renderState.error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleStartExport()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--anime-error)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--anime-ink)] hover:bg-[var(--anime-paper)] shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba lagi</span>
              </button>
            </div>
          )}

          {/* Media Slots Manager */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--anime-rule)]">
              <div>
                <h2 className="text-sm font-semibold text-[var(--anime-ink)]">Slot Media</h2>
                <p className="text-xs text-[var(--anime-muted)] tabular-nums">
                  {customCount} dari {slots.length} slot diganti
                </p>
              </div>
              <button
                type="button"
                onClick={() => batchFileInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] px-3.5 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:bg-[var(--anime-raised)] cursor-pointer"
              >
                <Images className="h-3.5 w-3.5 text-[var(--anime-accent-ink)]" aria-hidden="true" />
                <span>Upload sekaligus</span>
              </button>
            </div>

            <input
              ref={batchFileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleBatchFileChange}
              className="hidden"
            />

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {slots.map((slot, index) => {
                const entry = slotFiles.get(slot.key);
                const isVideoEntry = Boolean(
                  entry && (entry.kind === 'video' || entry.mimeType.startsWith('video/')),
                );
                const thumbUrl = entry?.objectUrl || defaultThumbs.get(slot.key);
                const slotDurSec = computeSlotDurationSec(job, slot);
                const vidDurSec = entry?.durationUs ? entry.durationUs / 1e6 : 0;
                const isShortVideo =
                  isVideoEntry && vidDurSec > 0 && vidDurSec < slotDurSec - 0.05;
                const isBusy = uploadingSlotKey === slot.key;
                const fileInputId = `slot-upload-input-${index + 1}`;

                return (
                  <div
                    key={slot.key}
                    data-testid={`slot-card-${index + 1}`}
                    className="rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-3 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--anime-ink)] font-mono tabular-nums">
                        Slot {index + 1}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--anime-muted)] tabular-nums">
                        {slot.width}×{slot.height} · {slotDurSec.toFixed(1)}s
                      </span>
                    </div>

                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-night)]">
                      {thumbUrl ? (
                        isVideoEntry ? (
                          <video
                            src={`${thumbUrl}#t=${(entry?.trimStartSec || 0).toFixed(2)}`}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumbUrl}
                            alt={`Media slot ${index + 1}`}
                            className="h-full w-full object-cover"
                          />
                        )
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-[var(--anime-muted)]">
                          Default
                        </div>
                      )}
                      {isVideoEntry && (
                        <div
                          className={`pointer-events-none absolute left-1.5 bottom-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            isShortVideo
                              ? 'bg-[var(--anime-error-wash)] text-[var(--anime-error)] border border-[var(--anime-error)]/40'
                              : 'bg-black/75 text-white'
                          }`}
                        >
                          <Film className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {vidDurSec > 0 ? `${vidDurSec.toFixed(1)}s` : 'Video'}
                            {isShortVideo ? '!' : ''}
                          </span>
                        </div>
                      )}
                      {isBusy && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                          <Loader2 className="h-5 w-5 animate-spin text-[var(--anime-accent-ink)]" />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        id={fileInputId}
                        type="file"
                        accept="image/*,video/*"
                        aria-label={`Upload media slot ${index + 1}`}
                        onChange={(e) => void handleSlotFileInput(slot, index, e)}
                        className="sr-only"
                      />
                      <label
                        htmlFor={fileInputId}
                        aria-label={`${entry ? 'Ganti' : 'Upload'} media slot ${index + 1}`}
                        className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--anime-mint)] px-2.5 py-1.5 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{entry ? 'Ganti' : 'Upload'}</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleOpenMediaEdit(slot, index)}
                        aria-label={isVideoEntry ? `Edit video slot ${index + 1}` : `Crop slot ${index + 1}`}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-night)] px-2.5 py-1.5 text-xs font-semibold text-[var(--anime-ink)] hover:bg-[var(--anime-raised)] cursor-pointer"
                      >
                        {isVideoEntry ? (
                          <Film className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isVideoEntry ? 'Edit' : 'Crop'}</span>
                      </button>

                      {entry && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSlotPhoto(slot.key)}
                          aria-label={`Hapus media slot ${index + 1}`}
                          className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-night)] text-[var(--anime-muted)] hover:text-[var(--anime-error)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {slots.length > 1 && (
                      <div className="flex items-center justify-between pt-1.5 border-t border-[var(--anime-rule)] text-[11px] text-[var(--anime-muted)]">
                        <span>Urutan</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => handleMoveSlot(index, -1)}
                            aria-label={`Geser slot ${index + 1} ke kiri`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--anime-rule)] bg-[var(--anime-night)] hover:text-[var(--anime-ink)] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={index === slots.length - 1}
                            onClick={() => handleMoveSlot(index, 1)}
                            aria-label={`Geser slot ${index + 1} ke kanan`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--anime-rule)] bg-[var(--anime-night)] hover:text-[var(--anime-ink)] disabled:opacity-30 cursor-pointer"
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

          {/* Text Overrides */}
          {job.texts && job.texts.length > 0 && (
            <div className="rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-5">
              <h2 className="text-sm font-semibold text-[var(--anime-ink)]">Teks Template</h2>
              <div className="mt-3 space-y-3">
                {job.texts.map((item, idx) => (
                  <div key={item.id}>
                    <label
                      htmlFor={`text-layer-${item.id}`}
                      className="block text-xs text-[var(--anime-muted)] mb-1"
                    >
                      {item.label || `Teks ${idx + 1}`}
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
                      className="w-full min-h-[40px] rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-night)] px-3 py-2 text-xs text-[var(--anime-ink)] focus:border-[var(--anime-accent-ink)] focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Responsive Export Settings Modal / Mobile Bottom-Sheet (never clips off left/right edges) */}
      {exportSheetOpen && exportConfig && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[var(--ui-backdrop)] backdrop-blur-sm p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExportSheetOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pengaturan Ekspor MP4"
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-night)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--anime-rule)]">
              <h2 className="text-base font-semibold text-[var(--anime-ink)]">Pengaturan Ekspor</h2>
              <button
                type="button"
                onClick={() => setExportSheetOpen(false)}
                aria-label="Tutup pengaturan ekspor"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--anime-rule)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {resolutionOptions.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-[var(--anime-muted)] mb-2">Resolusi</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {resolutionOptions.map((opt) => (
                      <button
                        key={opt.shortEdge}
                        type="button"
                        onClick={() => setSelectedShortEdge(opt.shortEdge)}
                        className={`min-h-[54px] rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          selectedShortEdge === opt.shortEdge
                            ? 'border-[var(--anime-accent-ink)] bg-[var(--anime-wash)] text-[var(--anime-ink)]'
                            : 'border-[var(--anime-rule)] bg-[var(--anime-paper)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)]'
                        }`}
                      >
                        <div className="font-semibold">{opt.label}</div>
                        <div className="font-mono text-[11px] opacity-80 tabular-nums">
                          {opt.width}×{opt.height}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-[var(--anime-muted)] mb-2">Frame rate</p>
                <div className="grid grid-cols-2 gap-2.5">
                  {[30, 60].map((fpsVal) => (
                    <button
                      key={fpsVal}
                      type="button"
                      onClick={() => setSelectedFps(fpsVal)}
                      className={`min-h-[44px] rounded-lg border px-3 py-2 text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                        selectedFps === fpsVal
                          ? 'border-[var(--anime-accent-ink)] bg-[var(--anime-wash)] text-[var(--anime-ink)] font-semibold'
                          : 'border-[var(--anime-rule)] bg-[var(--anime-paper)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)]'
                      }`}
                    >
                      {fpsVal} fps
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[var(--anime-muted)] pt-3 border-t border-[var(--anime-rule)] font-mono tabular-nums">
                <span>Perkiraan ukuran</span>
                <span className="font-semibold text-[var(--anime-ink)]">{exportConfig.estLabel}</span>
              </div>

              <button
                type="button"
                onClick={() => void handleStartExport()}
                className="w-full min-h-[46px] rounded-lg bg-[var(--anime-mint)] py-2.5 text-sm font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] cursor-pointer"
              >
                Mulai Render
              </button>
            </div>
          </div>
        </div>
      )}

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

      {/* Video Crop / Slip-Trim / Volume Modal */}
      {videoEditTarget && (
        <VideoEditModal
          key={videoEditTarget.slot.key}
          open={true}
          slotIndex={videoEditTarget.index}
          slotWidth={videoEditTarget.slot.width || 1080}
          slotHeight={videoEditTarget.slot.height || 1920}
          slotDurationSec={videoEditTarget.slotDurationSec}
          sourceBlob={videoEditTarget.entry.origBlob}
          sourceWidth={videoEditTarget.entry.width}
          sourceHeight={videoEditTarget.entry.height}
          sourceDurationUs={videoEditTarget.entry.durationUs || 0}
          initialCrop={videoEditTarget.entry.crop}
          initialTrimStartSec={videoEditTarget.entry.trimStartSec ?? 0}
          initialVolume={videoEditTarget.entry.volume ?? 0}
          onCancel={() => setVideoEditTarget(null)}
          onApply={handleApplyVideoEdit}
        />
      )}
    </div>
  );
}
