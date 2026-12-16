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
  { pattern: /(^|\.)tt\.site$/i, platform: 'tiktok' },
  { pattern: /(^|\.)capcut\.(com|net)$/i, platform: 'capcut' },
  { pattern: /(^|\.)alightcreative\.com$/i, platform: 'alight-motion' },
  { pattern: /(^|\.)alight\.link$/i, platform: 'alight-motion' },
  { pattern: /(^|\.)alight\.page\.link$/i, platform: 'alight-motion' },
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
const SOURCE_URL_TTL_MS = 24 * 60 * 60 * 1000;

export function saveTemplateSourceUrl(templateId: string, presetUrl: string): void {
  if (typeof window === 'undefined' || !templateId || !presetUrl) return;
  const payload = JSON.stringify({ url: presetUrl, savedAt: Date.now() });
  try {
    localStorage.setItem(`${SOURCE_URL_PREFIX}${templateId}`, payload);
  } catch {
    // Ignore storage errors
  }
  try {
    sessionStorage.setItem(`${SOURCE_URL_PREFIX}${templateId}`, payload);
  } catch {
    // Ignore storage errors
  }
}

function readSourceUrlFromStore(store: Storage, key: string): string | null {
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { url?: string; savedAt?: number };
    if (!parsed.url || (parsed.savedAt && Date.now() - parsed.savedAt > SOURCE_URL_TTL_MS)) {
      store.removeItem(key);
      return null;
    }
    return parsed.url;
  } catch {
    return null;
  }
}

export function loadTemplateSourceUrl(templateId: string): string | null {
  if (typeof window === 'undefined' || !templateId) return null;
  const key = `${SOURCE_URL_PREFIX}${templateId}`;
  return (
    readSourceUrlFromStore(localStorage, key) ??
    readSourceUrlFromStore(sessionStorage, key)
  );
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

export function isImportTerminalSuccess(data: Pick<ImportPresetResponse, 'status'>): boolean {
  return data.status === 'exists' || data.status === 'done' || data.status === 'ready';
}

export function isImportTerminalFailure(data: Pick<ImportPresetResponse, 'status'>): boolean {
  return data.status === 'failed' || data.status === 'error';
}

export function isImportConflictError(status: number, message: string): boolean {
  if (status === 409) return true;
  return /already\s+(?:being\s+)?submitted|sudah\s+(?:di)?submit|duplicate|already\s+in\s+queue|masih\s+diproses/i.test(
    message,
  );
}

export function translateImportStep(step?: string, position?: number): string {
  if (!step && position && position > 0) {
    return `Menunggu antrean impor #${position}…`;
  }
  switch (step) {
    case 'Importing template':
      return 'Mengunduh data template…';
    case 'Reading the project':
      return 'Membaca susunan proyek…';
    case 'Building template':
    case 'Preparing template':
    case 'Compiling effects':
      return 'Menyiapkan proyek & efek template…';
    case 'Checking fonts':
    case 'Finding fonts':
      return 'Memeriksa font template…';
    default:
      return step || 'Menyiapkan template di server…';
  }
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
  if (!initial) return false;
  if (initial.state === 'done') return true;
  if (initial.state !== 'queued' && initial.state !== 'running') {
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
  return /already\s+(?:being\s+)?submitted|sudah\s+(?:di)?submit|duplicate|already\s+in\s+queue|masih\s+diproses|timed out|timeout|failed to fetch|load failed|network/i.test(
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
        try {
          return await submitOnce(retryKey);
        } catch (retryErr) {
          clearStoredResolveKey(normalizedUrl);
          throw retryErr;
        }
      }
    }
    clearStoredResolveKey(normalizedUrl);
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

const inFlightImports = new Map<string, Promise<ImportPresetResponse>>();

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('Import cancelled.');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('Import cancelled.'));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function confirmUnlockCookie(
  presetUrl: string,
  signal?: AbortSignal,
): Promise<ImportPresetResponse | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (signal?.aborted) return null;
    try {
      const confirmRes = await fetch('/api/imports', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: presetUrl }),
        signal,
      });
      const confirmData = (await confirmRes.json().catch(() => null)) as ImportPresetResponse | null;
      if (
        confirmRes.ok &&
        confirmData &&
        isImportTerminalSuccess(confirmData) &&
        (confirmData.template || confirmData.templates?.length)
      ) {
        return confirmData;
      }
      if (confirmRes.status === 409 || confirmRes.status === 429 || confirmRes.status >= 502) {
        await sleepWithAbort(1500 + attempt * 700, signal);
        continue;
      }
      return null;
    } catch {
      if (attempt < 3 && !signal?.aborted) {
        await sleepWithAbort(1200, signal).catch(() => {});
        continue;
      }
      return null;
    }
  }
  return null;
}

export interface ImportPresetOptions {
  signal?: AbortSignal;
  onStatusChange?: (statusText: string) => void;
}

export async function importPresetLink(
  presetUrl: string,
  sourcePost?: ResolvedPost | null,
  signalOrOptions?: AbortSignal | ImportPresetOptions,
): Promise<ImportPresetResponse> {
  const options: ImportPresetOptions =
    signalOrOptions && 'aborted' in signalOrOptions
      ? { signal: signalOrOptions }
      : signalOrOptions || {};
  const { signal, onStatusChange } = options;

  // Deduplicate simultaneous imports of the exact same URL in this tab
  const existing = inFlightImports.get(presetUrl);
  if (existing && !signal) {
    return existing;
  }

  const runImport = async (): Promise<ImportPresetResponse> => {
    const payload = sourcePost ? { url: presetUrl, source_post: sourcePost } : { url: presetUrl };
    const maxConflictRetries = 12;

    for (let attempt = 0; attempt <= maxConflictRetries; attempt++) {
      if (signal?.aborted) throw new Error('Import cancelled.');

      const res = await fetch('/api/imports', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });

      const data = (await res.json().catch(() => ({}))) as ImportPresetResponse & {
        message?: string;
      };

      if (!res.ok) {
        const errMsg = data.error || data.message || `Template import failed (HTTP ${res.status}).`;

        // Upstream returns 409 "This template is already being submitted." while an
        // identical import is currently building. If it returned an id, poll it;
        // otherwise wait with backoff until the in-flight build completes.
        if (isImportConflictError(res.status, errMsg) && attempt < maxConflictRetries) {
          if (data.id) {
            onStatusChange?.('Menunggu proses impor yang sedang berjalan…');
            const completed = await pollImportJob(data.id, signal, onStatusChange);
            rememberImportedTemplates(presetUrl, completed);
            if (completed.template) {
              const confirmed = await confirmUnlockCookie(presetUrl, signal);
              if (confirmed) {
                rememberImportedTemplates(presetUrl, confirmed);
                return confirmed;
              }
            }
            return completed;
          }

          if (data.template || data.templates?.length) {
            rememberImportedTemplates(presetUrl, data);
            return data;
          }

          onStatusChange?.('Template sedang diproses di server, menunggu selesai…');
          const waitMs = Math.min(3500, 2000 + attempt * 350);
          await sleepWithAbort(waitMs, signal);
          continue;
        }

        if ((res.status === 429 || res.status >= 502) && attempt < 2) {
          await sleepWithAbort(1500 + attempt * 800, signal);
          continue;
        }

        throw new Error(errMsg);
      }

      // If queued/building/processing, poll /api/imports/:id until upstream finishes writing the project files
      if (!isImportTerminalSuccess(data) && data.id) {
        onStatusChange?.(translateImportStep(data.step, data.position));
        const completed = await pollImportJob(data.id, signal, onStatusChange);
        rememberImportedTemplates(presetUrl, completed);

        // Follow-up POST after job finishes guarantees upstream issues Set-Cookie unlock
        if (completed.template) {
          const confirmed = await confirmUnlockCookie(presetUrl, signal);
          if (confirmed) {
            rememberImportedTemplates(presetUrl, confirmed);
            return confirmed;
          }
        }
        return completed;
      }

      rememberImportedTemplates(presetUrl, data);
      return data;
    }

    throw new Error('Template sedang diproses di antrean server. Tunggu beberapa detik lalu coba lagi.');
  };

  const promise = runImport().finally(() => {
    if (inFlightImports.get(presetUrl) === promise) {
      inFlightImports.delete(presetUrl);
    }
  });
  inFlightImports.set(presetUrl, promise);
  return promise;
}

export async function pollImportJob(
  importId: string,
  signal?: AbortSignal,
  onStatusChange?: (statusText: string) => void,
): Promise<ImportPresetResponse> {
  const maxAttempts = 45;
  let notFoundRetries = 0;
  for (let i = 0; i < maxAttempts; i++) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    await sleepWithAbort(Math.min(2500, 900 + i * 200), signal);

    const res = await fetch(`/api/imports/${encodeURIComponent(importId)}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    if (res.status === 404) {
      if (notFoundRetries < 2) {
        notFoundRetries += 1;
        await sleepWithAbort(800, signal);
        continue;
      }
      throw new Error('Antrean impor tidak ditemukan atau sudah kedaluwarsa.');
    }
    if (!res.ok) continue;

    const data = (await res.json()) as ImportPresetResponse;
    if (isImportTerminalFailure(data)) {
      throw new Error(data.error || 'Template import failed.');
    }
    if (isImportTerminalSuccess(data)) {
      return data;
    }
    onStatusChange?.(translateImportStep(data.step, data.position));
  }
  throw new Error('Waktu tunggu impor template habis. Silakan coba lagi.');
}
