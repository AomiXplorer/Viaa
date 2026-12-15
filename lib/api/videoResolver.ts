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
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as ResolveQueueStatus;
  } catch {
    return null;
  }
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

  const key = generateResolveKey();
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
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: validation.normalizedUrl, key }),
      signal: options.signal,
    });

    const data = (await res.json().catch(() => ({}))) as ResolveLinkResponse & {
      message?: string;
    };

    if (!res.ok) {
      if (res.status === 429) {
        throw new Error('Rate limit reached. Please wait a few seconds before trying again.');
      }
      if (res.status === 404) {
        throw new Error('Video not found or removed on the source platform.');
      }
      throw new Error(data.error || data.message || `Link resolver failed (HTTP ${res.status}).`);
    }

    return data;
  } finally {
    stopped = true;
    clearInterval(pollTimer);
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
    return await pollImportJob(data.id, signal);
  }

  return data;
}

export async function pollImportJob(
  importId: string,
  signal?: AbortSignal,
): Promise<ImportPresetResponse> {
  const maxAttempts = 40;
  for (let i = 0; i < maxAttempts; i++) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    await new Promise((r) => setTimeout(r, Math.min(3000, 1000 + i * 250)));

    const res = await fetch(`/api/imports/${encodeURIComponent(importId)}`, {
      cache: 'no-store',
      signal,
    });
    if (res.status === 404) {
      throw new Error('Import job expired or was not found.');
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
  throw new Error('Template import timed out.');
}
