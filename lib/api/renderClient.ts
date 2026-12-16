import {
  buildAmSlotMap,
  buildCapCutDraftWithSlots,
  isAlightMotionJob,
} from './editorConfig';
import {
  registerUpstreamExportJob,
  reportUpstreamExportProgress,
} from './renderStatus';
import type {
  ExportResolutionOption,
  RenderPhase,
  SlotMediaState,
  TemplateJobPayload,
} from './types';

export const REFERENCE_RELEASE = '8e30618f7374e7037073f9e45f7f402d77e233fe';
export const MAX_EXPORT_FPS = 60;

export interface ComputedExportConfig {
  outW: number;
  outH: number;
  outFps: number;
  vBitrate: number;
  aBitrate: number;
  keyFrameInterval: number;
  estLabel: string;
}

export function getAvailableResolutions(
  width: number,
  height: number,
  isAm: boolean,
): ExportResolutionOption[] {
  const w = Math.max(2, width || 1080);
  const h = Math.max(2, height || 1920);
  const shortEdge = Math.min(w, h);
  const opts: ExportResolutionOption[] = [];

  if (isAm || shortEdge >= 720) {
    const scale = 720 / shortEdge;
    opts.push({
      label: '720p HD',
      shortEdge: 720,
      width: Math.max(2, Math.round(w * scale) & ~1),
      height: Math.max(2, Math.round(h * scale) & ~1),
    });
  }
  if (isAm || shortEdge >= 1080) {
    const scale = 1080 / shortEdge;
    opts.push({
      label: '1080p Full HD',
      shortEdge: 1080,
      width: Math.max(2, Math.round(w * scale) & ~1),
      height: Math.max(2, Math.round(h * scale) & ~1),
    });
  }
  if (shortEdge !== 720 && shortEdge !== 1080) {
    opts.push({
      label: `Source (${w}×${h})`,
      shortEdge,
      width: w & ~1,
      height: h & ~1,
    });
  }
  return opts;
}

export function computeExportConfig(params: {
  width: number;
  height: number;
  sourceFps: number;
  durationS: number;
  isAm: boolean;
  hasAudio?: boolean;
  targetShortEdge?: number;
  targetFps?: number;
}): ComputedExportConfig {
  const target = params.targetShortEdge ?? 1080;
  const short = Math.max(2, Math.min(params.width || 1080, params.height || 1920));
  const scale = target && (target < short || params.isAm) ? target / short : 1;
  const outW = Math.max(2, Math.round((params.width || 1080) * scale) & ~1);
  const outH = Math.max(2, Math.round((params.height || 1920) * scale) & ~1);

  const rawFps = Math.max(1, Math.round(params.sourceFps || 30));
  const desiredFps = params.targetFps || rawFps;
  const outFps = Math.max(24, Math.min(MAX_EXPORT_FPS, desiredFps));

  const areaFactor = Math.pow((outW * outH) / (1080 * 1080), 0.72);
  const fpsFactor = Math.pow(Math.max(24, outFps) / 30, 0.6);
  const vBitrate = Math.round(
    Math.max(2_000_000, Math.min(18_000_000, 5_300_000 * areaFactor * fpsFactor)),
  );
  const aBitrate = 192_000;
  const keyFrameInterval = 5;

  const dur = Math.max(1, params.durationS || 15);
  const estBytes = ((vBitrate * 1.02 + (params.hasAudio !== false ? aBitrate : 0)) * dur) / 8;
  const estMb = estBytes / 1_048_576;
  const estLabel =
    estMb < 1 ? `~${Math.max(100, Math.round(estBytes / 1024))} KB` : `~${estMb.toFixed(1)} MB`;

  return { outW, outH, outFps, vBitrate, aBitrate, keyFrameInterval, estLabel };
}

export async function probeWebCodecsSupport(
  width: number,
  height: number,
  fps: number,
): Promise<{ supported: boolean; reason?: string }> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return {
      supported: false,
      reason:
        'This browser does not support WebCodecs VideoEncoder. Use Chrome, Edge, or Safari 16.4+ to run the reference MP4 renderer.',
    };
  }
  const codecs = ['avc1.64002a', 'avc1.42002a', 'avc1.4d402a', 'avc1.42001f'];
  for (const codec of codecs) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width: width & ~1,
        height: height & ~1,
        bitrate: 5_000_000,
        framerate: Math.min(30, fps),
      });
      if (check?.supported) return { supported: true };
    } catch {
      // try next profile
    }
  }
  return {
    supported: false,
    reason: 'Hardware/software H.264 WebCodecs encoder is unavailable on this browser.',
  };
}

// Runtime dynamic ES module import bypassing Next.js bundler
const importRuntimeModule = async <T = Record<string, unknown>>(path: string): Promise<T> => {
  const url = `${window.location.origin}${path}`;
  return (await import(/* webpackIgnore: true */ url)) as T;
};

export interface AmLiveSession {
  durationUs: number;
  play: () => void;
  pause: () => void;
  seek: (us: number) => Promise<void>;
  isPlaying: () => boolean;
  setSize: (w: number, h: number) => void;
  setAudioState?: (opts: { volume?: number; muted?: boolean }) => void;
  updateSlots?: (slotFiles: Map<string, unknown>) => Promise<void>;
  exportMp4?: (
    settings: Record<string, unknown>,
  ) => Promise<{ file?: Blob; blob?: Blob; bytes?: number | Uint8Array }>;
  dispose: () => Promise<void> | void;
}

export interface AmEngineModule {
  openAmSession: (
    canvas: HTMLCanvasElement,
    scene: Record<string, unknown>,
    opts: Record<string, unknown>,
  ) => Promise<AmLiveSession>;
  exportAmMp4: (
    scene: Record<string, unknown>,
    opts: Record<string, unknown>,
  ) => Promise<{ file?: Blob; blob?: Blob; bytes?: number | Uint8Array }>;
  withExportGpuRecovery: <T>(
    fn: (recovering: boolean) => Promise<T>,
    opts: Record<string, unknown>,
  ) => Promise<T>;
}

export interface CapCutEngineModule {
  loadEngine: (opts?: { canvas?: HTMLCanvasElement }) => Promise<unknown>;
  openDraft: (
    engine: unknown,
    draft: Record<string, unknown>,
    opts: Record<string, unknown>,
  ) => Promise<{
    width: number;
    height: number;
    durationUs: number;
    preview: { state: number; play: () => void; pause: () => void; seekTime: (us: number) => Promise<void> };
    destroy: () => Promise<void>;
  }>;
  isolatedSession: (draft: Record<string, unknown>, opts: Record<string, unknown>) => Promise<unknown>;
  exportMp4: (
    session: unknown,
    opts: Record<string, unknown>,
  ) => Promise<{ blob?: Blob; bytes?: Uint8Array }>;
}

export function createTemplateAssetFetchers(templateId: string, job: TemplateJobPayload) {
  const base = `/api/t/${encodeURIComponent(templateId)}`;
  const ver = job.assetVersion;

  const createAmPackFetcher = (reload = false) => {
    if (!job.amPack?.count) return null;
    let cached: Promise<Map<string, { bytes: Uint8Array; mime: string }> | null> | null = null;
    return () => {
      if (!cached || reload) {
        const vq = job.amPack?.version ? `?v=${encodeURIComponent(job.amPack.version)}` : '';
        cached = Promise.all([
          importRuntimeModule<{
            parseAmPack: (buf: ArrayBuffer) => Map<string, { bytes: Uint8Array; mime: string }>;
          }>(`/releases/${REFERENCE_RELEASE}/am/assets.js?v=20261216-orientation1`),
          fetch(`${base}/am-pack${vq}`, {
            cache: 'no-store',
            credentials: 'same-origin',
          }),
        ])
          .then(async ([assetsMod, r]) => {
            if (!r.ok) return null;
            return assetsMod.parseAmPack(await r.arrayBuffer());
          })
          .catch(() => null);
      }
      return cached;
    };
  };

  const fetchAmAsset = (rel: string, init?: RequestInit) => {
    const cleanRel = rel.split('/').map(encodeURIComponent).join('/');
    const vq = ver ? `?v=${encodeURIComponent(ver)}` : '';
    return fetch(`${base}/am/${cleanRel}${vq}`, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  };

  const resolveAmVideoUrl = (rel: string) => {
    const cleanRel = rel.split('/').map(encodeURIComponent).join('/');
    const vq = ver ? `?v=${encodeURIComponent(ver)}` : '';
    return `${base}/am/${cleanRel}${vq}`;
  };

  const resolveFontUrl = (key: string) => `${base}/font/${encodeURIComponent(key)}`;

  const mediaCache = new Map<string, Promise<Blob>>();
  const fetchCapCutMedia = (mid: string) => {
    if (!mediaCache.has(mid)) {
      const vq = ver ? `?v=${encodeURIComponent(ver)}` : '';
      mediaCache.set(
        mid,
        fetch(`${base}/media/${encodeURIComponent(mid)}${vq}`, {
          cache: 'no-store',
          credentials: 'same-origin',
        }).then((r) => {
          if (!r.ok) throw new Error(`Media ${mid}: HTTP ${r.status}`);
          return r.blob();
        }),
      );
    }
    return mediaCache.get(mid)!;
  };

  const fetchEffects = async (signal?: AbortSignal) => {
    const v = job.effectsVersion || '1';
    const r = await fetch(`${base}/effects?v=${encodeURIComponent(v)}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    if (!r.ok) return null;
    return r.json();
  };

  const fetchEffectFile = async (index: number, rel: string, signal?: AbortSignal) => {
    const r = await fetch(`${base}/effect/${index}/${rel}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    if (!r.ok) throw new Error(`Effect file ${index}/${rel}: HTTP ${r.status}`);
    return r;
  };

  return {
    createAmPackFetcher,
    fetchAmAsset,
    resolveAmVideoUrl,
    resolveFontUrl,
    fetchCapCutMedia,
    fetchEffects,
    fetchEffectFile,
  };
}

export async function loadReferenceAmEngine(): Promise<AmEngineModule> {
  return importRuntimeModule<AmEngineModule>(`/releases/${REFERENCE_RELEASE}/am/engine.js`);
}

export async function loadReferenceCapCutEngine(): Promise<CapCutEngineModule> {
  return importRuntimeModule<CapCutEngineModule>(
    `/releases/${REFERENCE_RELEASE}/capcut/engine.js?v=20261214-capcut-restore`,
  );
}

export interface RunRenderCallbacks {
  onJobRegistered?: (jobId: string | null) => void;
  onProgress: (phase: RenderPhase, progressPct: number | null, label: string) => void;
  onPreviewFrame?: (src: HTMLCanvasElement) => void;
}

export async function executeReferenceRender(params: {
  templateId: string;
  job: TemplateJobPayload;
  files: Map<string, SlotMediaState>;
  placeholders: Map<string, Blob>;
  textOverrides: Map<string, string>;
  config: ComputedExportConfig;
  signal: AbortSignal;
  amSession?: AmLiveSession | null;
  callbacks: RunRenderCallbacks;
}): Promise<{ mp4Blob: Blob; jobId: string | null }> {
  const {
    templateId,
    job,
    files,
    placeholders,
    textOverrides,
    config,
    signal,
    amSession,
    callbacks,
  } = params;
  const startedAt = performance.now();
  let seq = 0;

  // 1. Check WebCodecs support before starting
  const support = await probeWebCodecsSupport(config.outW, config.outH, config.outFps);
  if (!support.supported) {
    throw new Error(support.reason || 'Browser ini belum mendukung WebCodecs VideoEncoder.');
  }

  // 2. Register export run ID on reference backend (`POST /api/t/:id/exports`)
  callbacks.onProgress('registering', null, 'Menyiapkan proses ekspor…');
  const isMobile =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
  const jobId = await registerUpstreamExportJob(
    templateId,
    {
      width: config.outW,
      height: config.outH,
      fps: config.outFps,
      device: isMobile ? 'mobile' : 'desktop',
      requested: { width: config.outW, height: config.outH, fps: config.outFps },
    },
    signal,
  );
  callbacks.onJobRegistered?.(jobId);

  const fetchers = createTemplateAssetFetchers(templateId, job);
  let lastReportAt = 0;

  const reportProgress = (stage: RenderPhase, pct: number) => {
    const now = performance.now();
    if (jobId && now - lastReportAt > 2500) {
      lastReportAt = now;
      void reportUpstreamExportProgress(templateId, jobId, {
        status: 'progress',
        stage,
        progress: pct,
        durationMs: now - startedAt,
        seq: ++seq,
      });
    }
  };

  try {
    callbacks.onProgress('preparing', 2, 'Mempersiapkan aset template…');

    let result: { file?: Blob; blob?: Blob; bytes?: number | Uint8Array };
    const isAm = isAlightMotionJob(job);

    if (isAm) {
      const amEngine = await loadReferenceAmEngine();
      const slotFiles = buildAmSlotMap(job, files);

      result = await amEngine.withExportGpuRecovery(
        async (recovering: boolean) => {
          signal.throwIfAborted();
          const exportOpts = {
            width: config.outW,
            height: config.outH,
            fps: config.outFps,
            bitrate: config.vBitrate,
            audioBitrate: config.aBitrate,
            keyFrameInterval: config.keyFrameInterval,
            latencyMode: 'quality',
            compatible: true,
            diskOutput: isMobile,
            signal,
            recovering,
            onStage: (stage: string) => {
              const phase: RenderPhase = stage === 'assets' ? 'preparing' : 'rendering';
              callbacks.onProgress(phase, null, 'Memproses video…');
            },
            onProgress: (p: number) => {
              const pct = Math.min(100, Math.max(0, Math.round(p * 1000) / 10));
              const phase: RenderPhase = pct >= 92 ? 'encoding' : 'rendering';
              callbacks.onProgress(phase, pct, `Merender · ${pct.toFixed(0)}%`);
              reportProgress(phase, pct);
            },
          };

          // Reuse active WebGL2 session when available so mobile never allocates dual WebGL2 contexts
          if (amSession?.exportMp4 && !recovering) {
            return amSession.exportMp4(exportOpts);
          }

          return amEngine.exportAmMp4(job.scene || {}, {
            ...exportOpts,
            fetchPack: fetchers.createAmPackFetcher(recovering),
            fetchAsset: (rel: string, init?: RequestInit) =>
              fetchers.fetchAmAsset(rel, { ...init, signal }),
            resolveVideoUrl: fetchers.resolveAmVideoUrl,
            resolveFontUrl: fetchers.resolveFontUrl,
            slotFiles,
            textOverrides,
            onPreviewFrame: !isMobile
              ? (src: HTMLCanvasElement) => callbacks.onPreviewFrame?.(src)
              : undefined,
          });
        },
        {
          signal,
          onRetry: () => {
            callbacks.onProgress('preparing', 0, 'Memulihkan GPU…');
          },
        },
      );
    } else {
      // CapCut template: load VESDK engine + LV draft + audio mixer
      const ccEngine = await loadReferenceCapCutEngine();
      const { draft, blobs } = buildCapCutDraftWithSlots(job, files, placeholders, textOverrides);
      const fetchMedia = async (mid: string) =>
        blobs.has(mid) ? blobs.get(mid)! : fetchers.fetchCapCutMedia(mid);

      let audioMixPromise: Promise<unknown> | null = null;
      try {
        const audioMod = await importRuntimeModule<{
          mixDraftAudio: (
            d: Record<string, unknown>,
            fm: (id: string) => Promise<Blob>,
            r?: { startUs: number; endUs?: number },
          ) => Promise<unknown>;
        }>(`/releases/${REFERENCE_RELEASE}/capcut/audio.js`);
        audioMixPromise = audioMod
          .mixDraftAudio(draft, fetchMedia, { startUs: 0 })
          .catch(() => null);
      } catch {
        audioMixPromise = null;
      }

      const session = await ccEngine.isolatedSession(draft, {
        fetchMedia,
        fetchEffects: () => fetchers.fetchEffects(signal),
        fetchEffectFile: (i: number, rel: string) => fetchers.fetchEffectFile(i, rel, signal),
        fps: config.outFps,
        warm: false,
        renderConfig: { disableIdbCache: true },
      });

      try {
        result = await ccEngine.exportMp4(session, {
          width: config.outW,
          height: config.outH,
          fps: config.outFps,
          bitrate: config.vBitrate,
          audioBitrate: config.aBitrate,
          keyFrameInterval: config.keyFrameInterval,
          stream: !isMobile,
          compatible: true,
          diskOutput: isMobile,
          fastRecovery: true,
          previewIntervalMs: isMobile ? 450 : 180,
          signal,
          mixAudio: async () => (audioMixPromise ? await audioMixPromise : null),
          onProgress: (p: number) => {
            const pct = Math.min(100, Math.max(0, Math.round(p * 1000) / 10));
            const phase: RenderPhase = pct >= 92 ? 'encoding' : 'rendering';
            callbacks.onProgress(phase, pct, `Merender · ${pct.toFixed(0)}%`);
            reportProgress(phase, pct);
          },
          onPreviewFrame: !isMobile
            ? (src: HTMLCanvasElement) => callbacks.onPreviewFrame?.(src)
            : undefined,
        });
      } finally {
        const destroyFn = (session as { destroy?: () => Promise<void> }).destroy;
        if (typeof destroyFn === 'function') {
          await destroyFn().catch(() => {});
        }
      }
    }

    const mp4Blob =
      result.file instanceof Blob
        ? result.file
        : result.blob instanceof Blob
          ? result.blob
          : result.bytes instanceof Uint8Array
            ? new Blob([new Uint8Array(result.bytes)], { type: 'video/mp4' })
            : null;

    if (!mp4Blob || mp4Blob.size === 0) {
      throw new Error('Reference renderer finished without producing a valid MP4 file.');
    }

    if (jobId) {
      void reportUpstreamExportProgress(templateId, jobId, {
        status: 'completed',
        stage: 'completed',
        progress: 100,
        durationMs: performance.now() - startedAt,
        seq: ++seq,
      });
    }

    return { mp4Blob, jobId };
  } catch (err) {
    if (jobId) {
      void reportUpstreamExportProgress(templateId, jobId, {
        status: 'failed',
        stage: 'failed',
        progress: 0,
        durationMs: performance.now() - startedAt,
        seq: ++seq,
        errorMessage: err instanceof Error ? err.message : 'Export failed',
      });
    }
    throw err;
  }
}
