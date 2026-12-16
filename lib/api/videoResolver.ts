import type {
  ImportPresetResponse,
  ResolveLinkResponse,
  ResolveQueueStatus,
  ResolvedPost,
  SourcePlatform,
} from './types';

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl: string;
  platform: SourcePlatform;
  error?: string;
}

const SUPPORTED_HOSTS: Array<{ pattern: RegExp; platform: SourcePlatform }> = [
  { pattern: /(^|\.)tiktok\.com$/i, platform: 'tiktok' },
  { pattern: /(^|\.)capcut\.com$/i, platform: 'capcut' },
  { pattern: /(^|\.)alightcreative\.com$/i, platform: 'alight-motion' },
  { pattern: /(^|\.)alight\.link$/i, platform: 'alight-motion' },
  { pattern: /(^|\.)youtube\.com$/i, platform: 'youtube' },
  { pattern: /(^|\.)youtu\.be$/i, platform: 'youtube' },
];

export function validateAndDetectUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      platform: 'unknown',
      error: 'Please paste a TikTok, CapCut, Alight Motion, or YouTube link.',
    };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      platform: 'unknown',
      error: 'Invalid URL format. Check the link and try again.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: '',
      platform: 'unknown',
      error: 'Only http and https URLs are supported.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const matched = SUPPORTED_HOSTS.find((item) => item.pattern.test(host));
  if (!matched) {
    return {
      valid: false,
      normalizedUrl: parsed.toString(),
      platform: 'unknown',
      error: 'Unsupported link. Use a TikTok, CapCut, Alight Motion, or YouTube URL.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    platform: matched.platform,
  };
}

const SOURCE_URL_PREFIX = 'viaa:source:';
const RESOLVE_KEY_PREFIX = 'viaa:resolve-key:';

export function saveTemplateSourceUrl(templateId: string, presetUrl: string): void {
  if (typeof window === 'undefined' || !templateId || !presetUrl) return;
  try {
    sessionStorage.setItem(
      `${SOURCE_URL_PREFIX}${templateId}`,
      JSON.stringify({ url: presetUrl, savedAt: Date.now() }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadTemplateSourceUrl(templateId: string): string | null {
  if (typeof window === 'undefined' || !templateId) return null;
  try {
    const raw = sessionStorage.getItem(`${SOURCE_URL_PREFIX}${templateId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { url?: string; savedAt?: number };
    if (!parsed.url || (parsed.savedAt && Date.now() - parsed.savedAt > 6 * 60 * 60 * 1000)) {
      sessionStorage.removeItem(`${SOURCE_URL_PREFIX}${templateId}`);
      return null;
    }
    return parsed.url;
  } catch {
    return null;
  }
}

function getOrReuseResolveKey(normalizedUrl: string): string {
  if (typeof window === 'undefined') return generateResolveKey();
  try {
    const storageKey = `${RESOLVE_KEY_PREFIX}${normalizedUrl}`;
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as { key?: string; at?: number };
      if (parsed.key && parsed.at && Date.now() - parsed.at < 90_000) {
        return parsed.key;
      }
    }
    const fresh = generateResolveKey();
    sessionStorage.setItem(storageKey, JSON.stringify({ key: fresh, at: Date.now() }));
    return fresh;
  } catch {
    return generateResolveKey();
  }
}

function clearStoredResolveKey(normalizedUrl: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(`${RESOLVE_KEY_PREFIX}${normalizedUrl}`);
  } catch {
    // ignore
  }
}

function rotateStoredResolveKey(normalizedUrl: string): string {
  clearStoredResolveKey(normalizedUrl);
  return getOrReuseResolveKey(normalizedUrl);
}

export function generateResolveKey(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export async function pollResolveQueue(
  key: string,
  signal?: AbortSignal,
): Promise<ResolveQueueStatus | null> {
  try {
    const res = await fetch(`/api/resolve-queue?key=${encodeURIComponent(key)}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as ResolveQueueStatus;
  } catch {
    return null;
  }
}

async function waitForQueueToFinish(
  key: string,
  onQueueUpdate?: (status: ResolveQueueStatus) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  const initial = await pollResolveQueue(key, signal);
  if (initial) onQueueUpdate?.(initial);
  if (!initial || (initial.state !== 'queued' && initial.state !== 'running')) {
    return false;
  }

  for (let i = 0; i < 20; i++) {
    if (signal?.aborted) return false;
    await new Promise((r) => setTimeout(r, 1800));
    const status = await pollResolveQueue(key, signal);
    if (!status) break;
    onQueueUpdate?.(status);
    if (status.state !== 'queued' && status.state !== 'running') {
      return status.state === 'done';
    }
  }
  return false;
}

function isQueueConflictOrNetworkFailure(status: number, message: string): boolean {
  if (status === 409 || status === 502 || status === 504) return true;
  return /already submitted|sudah submit|duplicate|already in queue|masih diproses|timed out|timeout|failed to fetch|load failed|network/i.test(
    message,
  );
}

export async function resolveVideoLink(
  url: string,
  options: {
    onQueueUpdate?: (status: ResolveQueueStatus) => void;
    signal?: AbortSignal;
  } = {},
): Promise<ResolveLinkResponse> {
  const validation = validateAndDetectUrl(url);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid URL');
  }

  const normalizedUrl = validation.normalizedUrl;

  const submitOnce = async (key: string): Promise<ResolveLinkResponse> => {
    let stopped = false;
    const pollTimer = setInterval(() => {
      if (stopped) return;
      pollResolveQueue(key, options.signal).then((q) => {
        if (q && !stopped) options.onQueueUpdate?.(q);
      });
    }, 1500);

    try {
      const res = await fetch('/api/resolve-link', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: normalizedUrl, key }),
        signal: options.signal,
      });

      const data = (await res.json().catch(() => ({}))) as ResolveLinkResponse & {
        message?: string;
      };

      if (!res.ok) {
        if (res.status === 429) {
          throw Object.assign(
            new Error('Terlalu banyak permintaan. Tunggu beberapa detik lalu coba lagi.'),
            { status: 429 },
          );
        }
        if (res.status === 404) {
          throw Object.assign(
            new Error('Video tidak ditemukan atau telah dihapus dari platform asalnya.'),
            { status: 404 },
          );
        }
        const msg = data.error || data.message || `Link resolver failed (HTTP ${res.status}).`;
        throw Object.assign(new Error(msg), { status: res.status });
      }

      clearStoredResolveKey(normalizedUrl);
      return data;
    } finally {
      stopped = true;
      clearInterval(pollTimer);
    }
  };

  const primaryKey = getOrReuseResolveKey(normalizedUrl);
  try {
    return await submitOnce(primaryKey);
  } catch (err) {
    if (options.signal?.aborted) throw err;
    const status = (err as { status?: number })?.status ?? 0;
    const msg = err instanceof Error ? err.message : String(err || '');

    if (isQueueConflictOrNetworkFailure(status, msg)) {
      // If upstream is still running our earlier attempt in queue, wait for completion then fetch cleanly
      const finished = await waitForQueueToFinish(primaryKey, options.onQueueUpdate, options.signal);
      if (finished) {
        return await submitOnce(primaryKey);
      }

      // Otherwise rotate key after a brief pause and try once more before surfacing an error
      await new Promise((r) => setTimeout(r, 2200));
      if (!options.signal?.aborted) {
        const retryKey = rotateStoredResolveKey(normalizedUrl);
        return await submitOnce(retryKey);
      }
    }
    throw err;
  }
}

function rememberImportedTemplates(presetUrl: string, data: ImportPresetResponse): void {
  if (data.template) saveTemplateSourceUrl(data.template, presetUrl);
  if (data.templates?.length) {
    for (const item of data.templates) {
      if (item.id) saveTemplateSourceUrl(item.id, presetUrl);
    }
  }
}

export async function importPresetLink(
  presetUrl: string,
  sourcePost?: ResolvedPost | null,
  signal?: AbortSignal,
): Promise<ImportPresetResponse> {
  const payload = sourcePost ? { url: presetUrl, source_post: sourcePost } : { url: presetUrl };
  const res = await fetch('/api/imports', {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as ImportPresetResponse;
  if (!res.ok) {
    throw new Error(data.error || `Template import failed (HTTP ${res.status}).`);
  }

  // If queued, poll /api/imports/:id until ready
  if ((data.status === 'queued' || data.status === 'processing') && data.id) {
    const completed = await pollImportJob(data.id, signal);
    rememberImportedTemplates(presetUrl, completed);

    // Trigger fast follow-up POST when queued job finishes so upstream guarantees Set-Cookie unlock
    if (completed.template) {
      try {
        const confirmRes = await fetch('/api/imports', {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: presetUrl }),
          signal,
        });
        if (confirmRes.ok) {
          const confirmData = (await confirmRes.json().catch(() => null)) as ImportPresetResponse | null;
          if (confirmData && (confirmData.template || confirmData.templates?.length)) {
            rememberImportedTemplates(presetUrl, confirmData);
            return confirmData;
          }
        }
      } catch {
        // Keep the polled completion payload if confirmation call fails
      }
    }
    return completed;
  }

  rememberImportedTemplates(presetUrl, data);
  return data;
}

export async function pollImportJob(
  importId: string,
  signal?: AbortSignal,
): Promise<ImportPresetResponse> {
  const maxAttempts = 40;
  let notFoundRetries = 0;
  for (let i = 0; i < maxAttempts; i++) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    await new Promise((r) => setTimeout(r, Math.min(3000, 1000 + i * 250)));

    const res = await fetch(`/api/imports/${encodeURIComponent(importId)}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    if (res.status === 404) {
      if (notFoundRetries < 1) {
        notFoundRetries += 1;
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw new Error('Antrean impor tidak ditemukan atau sudah kedaluwarsa.');
    }
    if (!res.ok) continue;

    const data = (await res.json()) as ImportPresetResponse;
    if (data.status === 'failed') {
      throw new Error(data.error || 'Template import failed.');
    }
    if (data.template || data.status === 'exists' || data.status === 'done' || data.status === 'ready') {
      return data;
    }
  }
  throw new Error('Waktu tunggu impor template habis. Silakan coba lagi.');
}
