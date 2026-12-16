import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_UPSTREAM_ORIGIN =
  process.env.TEMPLATEVIRAL_API_BASE?.replace(/\/+$/, '') || 'https://templateviral.web.id';

export const DEFAULT_RELEASE_HASH =
  process.env.TEMPLATEVIRAL_RELEASE || '2303f2da52b5233e65f3a972db914ce0cfee0b18';

const COOKIE_BRIDGE_NAME = 'tv_unlocked';
const UPSTREAM_COOKIE_NAME = 'templateviral_unlocked';

// Bounded sliding-window rate limiter to prevent memory leaks and abuse
interface RateWindow {
  count: number;
  resetAt: number;
}
const MAX_RATE_ENTRIES = 2000;
const rateStore = new Map<string, RateWindow>();

export function checkRateLimit(
  clientKey: string,
  limit = 120,
  windowMs = 60_000,
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  // Each limit gets its own bucket. Without this, a grid of 24 cover images
  // would drain the much smaller resolver/import budget for the same visitor.
  const bucketKey = `${clientKey}:${limit}:${windowMs}`;
  if (rateStore.size >= MAX_RATE_ENTRIES) {
    // Prune expired entries first, then oldest if still full
    for (const [k, v] of rateStore.entries()) {
      if (v.resetAt <= now) rateStore.delete(k);
    }
    if (rateStore.size >= MAX_RATE_ENTRIES) {
      const oldestKey = rateStore.keys().next().value;
      if (oldestKey) rateStore.delete(oldestKey);
    }
  }

  const existing = rateStore.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + windowMs };
    rateStore.set(bucketKey, fresh);
    return { allowed: true, remaining: limit - 1, resetAt: fresh.resetAt };
  }

  existing.count += 1;
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
  };
}

export function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'anonymous';
}

export function buildUpstreamUrl(upstreamPath: string, search = ''): string {
  // Strictly lock origin to ALLOWED_UPSTREAM_ORIGIN; block path traversal or protocol-relative URLs
  const cleanPath = upstreamPath.startsWith('/') ? upstreamPath : `/${upstreamPath}`;
  if (cleanPath.includes('..') || cleanPath.startsWith('//')) {
    throw new Error('Invalid upstream path');
  }
  const url = new URL(`${cleanPath}${search}`, ALLOWED_UPSTREAM_ORIGIN);
  if (url.origin !== new URL(ALLOWED_UPSTREAM_ORIGIN).origin) {
    throw new Error('Upstream origin mismatch');
  }
  return url.toString();
}

export function extractUnlockedCookieFromRequest(req: NextRequest): string | null {
  const bridge = req.cookies.get(COOKIE_BRIDGE_NAME)?.value;
  if (!bridge) return null;
  // Support multiple unlocked tokens separated by comma (each token like id.hmac or hex)
  const sanitized = bridge
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[a-zA-Z0-9_.:-]+$/.test(s))
    .slice(-20);
  if (sanitized.length === 0) return null;
  return sanitized.map((v) => `${UPSTREAM_COOKIE_NAME}=${v}`).join('; ');
}

export function parseUpstreamUnlockedCookies(setCookieHeaders: string[]): string[] {
  const found: string[] = [];
  for (const header of setCookieHeaders) {
    const match = header.match(/templateviral_unlocked=([^;\s]+)/);
    if (match?.[1] && /^[a-zA-Z0-9_.:-]+$/.test(match[1])) {
      found.push(match[1]);
    }
  }
  return found;
}

export async function fetchWithBackoff(
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; maxRetries?: number; retryOnMethods?: string[] } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxRetries = options.maxRetries ?? 2;
  const retryMethods = options.retryOnMethods ?? ['GET', 'HEAD'];
  const method = (init.method || 'GET').toUpperCase();
  const canRetry = retryMethods.includes(method);

  let lastError: unknown;
  for (let attempt = 0; attempt <= (canRetry ? maxRetries : 0); attempt++) {
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const res = await fetch(url, { ...init, signal });
      if (canRetry && (res.status === 429 || res.status >= 502) && attempt < maxRetries) {
        const delayMs = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (!canRetry || attempt >= maxRetries) throw err;
      const delayMs = 300 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Upstream request failed');
}

export async function proxyToUpstream(
  req: NextRequest,
  upstreamPath: string,
  options: {
    timeoutMs?: number;
    maxRetries?: number;
    cacheControl?: string;
    isReleaseAsset?: boolean;
    rateLimit?: number;
  } = {},
): Promise<NextResponse> {
  const ip = getClientIp(req);
  const rl = checkRateLimit(ip, options.rateLimit ?? 240, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please wait a moment and try again.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))),
        },
      },
    );
  }

  let targetUrl: string;
  try {
    targetUrl = buildUpstreamUrl(upstreamPath, req.nextUrl.search);
  } catch {
    return NextResponse.json({ error: 'Invalid resource path' }, { status: 400 });
  }

  const headers = new Headers();
  const accept = req.headers.get('accept');
  if (accept) headers.set('accept', accept);
  const contentType = req.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const range = req.headers.get('range');
  if (range) headers.set('range', range);

  // Forward reference origin/referer cleanly for upstream compatibility
  headers.set('origin', ALLOWED_UPSTREAM_ORIGIN);
  headers.set('referer', `${ALLOWED_UPSTREAM_ORIGIN}/`);

  const upstreamCookie = extractUnlockedCookieFromRequest(req);
  if (upstreamCookie) {
    headers.set('cookie', upstreamCookie);
  }

  let body: ArrayBuffer | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    body = await req.arrayBuffer();
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetchWithBackoff(
      targetUrl,
      {
        method: req.method,
        headers,
        body,
        redirect: 'follow',
      },
      {
        timeoutMs: options.timeoutMs ?? 25_000,
        maxRetries: options.maxRetries ?? 2,
      },
    );
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return NextResponse.json(
      {
        error: isTimeout
          ? 'Upstream reference server timed out. Please retry.'
          : 'Unable to reach reference API server.',
      },
      { status: isTimeout ? 504 : 502 },
    );
  }

  const resHeaders = new Headers();
  const passthroughHeaders = [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'x-unzipped-length',
    'x-transfer-length',
  ];
  for (const h of passthroughHeaders) {
    const val = upstreamRes.headers.get(h);
    if (val) resHeaders.set(h, val);
  }

  if (options.cacheControl) {
    resHeaders.set('cache-control', options.cacheControl);
  } else if (options.isReleaseAsset) {
    resHeaders.set('cache-control', 'public, max-age=86400, immutable');
  } else {
    resHeaders.set('cache-control', 'private, no-store');
  }

  // Required when running under COOP/COEP
  resHeaders.set('cross-origin-resource-policy', 'same-origin');
  resHeaders.set('x-content-type-options', 'nosniff');

  // Bridge any Set-Cookie: templateviral_unlocked into our own HttpOnly cookie
  const getSetCookie = (upstreamRes.headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const setCookies = typeof getSetCookie === 'function' ? getSetCookie.call(upstreamRes.headers) : [];
  const newlyUnlocked = parseUpstreamUnlockedCookies(setCookies);

  const response = new NextResponse(upstreamRes.body, {
    status: upstreamRes.status,
    headers: resHeaders,
  });

  if (newlyUnlocked.length > 0) {
    const prev = req.cookies.get(COOKIE_BRIDGE_NAME)?.value || '';
    const merged = Array.from(
      new Set([
        ...prev.split(',').map((s) => s.trim()).filter(Boolean),
        ...newlyUnlocked,
      ]),
    ).slice(-20);
    response.cookies.set(COOKIE_BRIDGE_NAME, merged.join(','), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
      secure: process.env.NODE_ENV === 'production',
    });
  }

  return response;
}
