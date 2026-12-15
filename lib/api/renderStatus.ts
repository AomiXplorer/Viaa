import type { RenderJobState, RenderPhase } from './types';

const RENDER_STORAGE_KEY = 'viaa:active-render-job';

export function saveRenderJobState(state: RenderJobState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!state) {
      localStorage.removeItem(RENDER_STORAGE_KEY);
      return;
    }
    // Never serialize blob: URLs across full page reloads since object URLs do not survive reload
    const serializable: RenderJobState = {
      ...state,
      videoUrl: state.videoUrl?.startsWith('blob:') ? undefined : state.videoUrl,
    };
    localStorage.setItem(RENDER_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRenderJobState(templateId?: string): RenderJobState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(RENDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RenderJobState;
    if (templateId && parsed.templateId !== templateId) return null;
    // Expire entries older than 12 hours
    if (Date.now() - parsed.startedAt > 12 * 60 * 60 * 1000) {
      localStorage.removeItem(RENDER_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearRenderJobState(): void {
  saveRenderJobState(null);
}

/**
 * Registers an export job on the reference backend (`POST /api/t/:id/exports`)
 * and returns the backend-issued job ID (or null if backend rejects/offline).
 */
export async function registerUpstreamExportJob(
  templateId: string,
  payload: {
    width: number;
    height: number;
    fps: number;
    device: 'mobile' | 'desktop';
    requested: { width: number; height: number; fps: number };
  },
  signal?: AbortSignal,
): Promise<string | null> {
  const proposedId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : undefined;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`/api/t/${encodeURIComponent(templateId)}/exports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          id: proposedId,
          telemetry: 1,
          link_browser: true,
        }),
        signal,
      });
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { id?: string };
        return json.id || proposedId || null;
      }
      if (res.status < 500 && res.status !== 429) {
        return null;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
  }
  return null;
}

/**
 * Reports real rendering checkpoints or terminal state (`completed` / `failed`) to
 * `POST /api/t/:id/exports/:exportId` on the reference backend with bounded exponential backoff.
 */
export async function reportUpstreamExportProgress(
  templateId: string,
  exportJobId: string,
  update: {
    status: 'progress' | 'completed' | 'failed';
    stage: RenderPhase | string;
    progress: number;
    durationMs: number;
    seq: number;
    errorMessage?: string;
  },
): Promise<boolean> {
  if (!exportJobId) return false;
  const endpoint = `/api/t/${encodeURIComponent(templateId)}/exports/${encodeURIComponent(exportJobId)}`;
  const mappedStatus = update.status;
  const mappedStage =
    update.stage === 'encoding' || update.status === 'completed'
      ? 'muxing'
      : update.stage === 'rendering'
        ? 'frames'
        : update.stage === 'preparing'
          ? 'assets'
          : 'preparing';
  const pageState =
    typeof document !== 'undefined' && document.hidden ? 'hidden' : 'visible';

  const body = {
    status: mappedStatus,
    seq: Math.max(1, update.seq),
    stage: mappedStage,
    progress: Math.max(
      0,
      Math.min(mappedStatus === 'completed' ? 100 : 99, Math.round(update.progress)),
    ),
    attempt: 1,
    page_state: pageState,
    context_lost: false,
    paused: false,
    duration_ms: Math.max(1, Math.round(update.durationMs)),
    ...(update.errorMessage ? { error: update.errorMessage } : {}),
  };

  for (let retry = 0; retry < 2; retry++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: update.status !== 'progress',
      });
      if (res.ok) return true;
      if (res.status < 500 && res.status !== 429) return false;
    } catch {
      // retry transient network failure
    }
    await new Promise((r) => setTimeout(r, 400 * Math.pow(2, retry)));
  }
  return false;
}
