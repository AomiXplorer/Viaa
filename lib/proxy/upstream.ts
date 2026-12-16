import { NextRequest, NextResponse } from 'next/server';
import {
  extractNamedCookies,
  mergeUnlockTokens,
  parseGuestToken,
  parseUnlockTokens,
  selectUnlockTokens,
  splitSetCookieHeader,
} from './unlockTokens';

const ALLOWED_UPSTREAM_ORIGIN =
  process.env.TEMPLATEVIRAL_API_BASE?.replace(/\/+$/, '') || 'https://templateviral.web.id';

export const DEFAULT_RELEASE_HASH =
  process.env.TEMPLATEVIRAL_RELEASE || '2303f2da52b5233e65f3a972db914ce0cfee0b18';

const COOKIE_BRIDGE_NAME = 'tv_unlocked';
const UPSTREAM_COOKIE_NAME = 'templateviral_unlocked';
const GUEST_COOKIE_BRIDGE_NAME = 'tv_guest';
const UPSTREAM_GUEST_COOKIE_NAME = 'templateviral_guest';
const NO_STORE_HEADER = 'private, no-store, no-cache, must-revalidate';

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

/**
 * Upstream reads only the first `templateviral_unlocked` cookie, so a request
 * forwards the single token that belongs to the template it asks for.
 */
export function extractUnlockedCookieFromRequest(
  req: NextRequest,
  templateId?: string,
): string | null {
  const stored = parseUnlockTokens(req.cookies.get(COOKIE_BRIDGE_NAME)?.value);
  const selected = selectUnlockTokens(stored, templateId);
  if (selected.length === 0) return null;
  return selected.map((token) => `${UPSTREAM_COOKIE_NAME}=${token.value}`).join('; ');
}

export function extractGuestCookieFromRequest(req: NextRequest): string | null {
  const token = parseGuestToken(req.cookies.get(GUEST_COOKIE_BRIDGE_NAME)?.value);
  return token ? `${UPSTREAM_GUEST_COOKIE_NAME}=${token}` : null;
}

/** `/api/t/<id>/...` carries the template the request needs unlocked. */
export function templateIdFromUpstreamPath(upstreamPath: string): string | undefined {
  const match = /^\/api\/t\/([^/]+)/.exec(upstreamPath);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}

export function parseUpstreamUnlockedCookies(setCookieHeaders: string[]): string[] {
  return extractNamedCookies(setCookieHeaders, UPSTREAM_COOKIE_NAME);
}

export function parseUpstreamGuestCookie(setCookieHeaders: string[]): string | null {
  const values = extractNamedCookies(setCookieHeaders, UPSTREAM_GUEST_COOKIE_NAME);
  for (let i = values.length - 1; i >= 0; i--) {
    const valid = parseGuestToken(values[i]);
    if (valid) return valid;
  }
  return null;
}

function getAllSetCookies(headers: Headers): string[] {
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === 'function') {
    const list = getSetCookie.call(headers);
    if (Array.isArray(list) && list.length > 0) return list;
  }
  return splitSetCookieHeader(headers.get('set-cookie'));
}

function isHttpsRequest(req: NextRequest): boolean {
  const xfProto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  if (xfProto) return xfProto === 'https';
  return req.nextUrl.protocol === 'https:';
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
      const res = await fetch(url, {
        ...init,
        cache: init.cache ?? 'no-store',
        signal,
      });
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
    forwardUnlockCookie?: boolean;
    forwardGuestCookie?: boolean;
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
          'Cache-Control': NO_STORE_HEADER,
          Pragma: 'no-cache',
        },
      },
    );
  }

  let targetUrl: string;
  try {
    targetUrl = buildUpstreamUrl(upstreamPath, req.nextUrl.search);
  } catch {
    return NextResponse.json(
      { error: 'Invalid resource path' },
      { status: 400, headers: { 'Cache-Control': NO_STORE_HEADER } },
    );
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

  const cookieParts: string[] = [];
  if (options.forwardGuestCookie !== false && !options.isReleaseAsset) {
    const guestCookie = extractGuestCookieFromRequest(req);
    if (guestCookie) {
      cookieParts.push(guestCookie);
    }
  }

  const targetTemplateId = templateIdFromUpstreamPath(upstreamPath);
  if (options.forwardUnlockCookie !== false && targetTemplateId) {
    const upstreamCookie = extractUnlockedCookieFromRequest(req, targetTemplateId);
    if (upstreamCookie) {
      cookieParts.push(upstreamCookie);
    }
  }

  if (cookieParts.length > 0) {
    headers.set('cookie', cookieParts.join('; '));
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
        cache: 'no-store',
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
      {
        status: isTimeout ? 504 : 502,
        headers: {
          'Cache-Control': NO_STORE_HEADER,
          Pragma: 'no-cache',
        },
      },
    );
  }

  const resHeaders = new Headers();
  const hasEncoding = Boolean(upstreamRes.headers.get('content-encoding'));
  const passthroughHeaders = [
    'content-type',
    ...(hasEncoding ? [] : ['content-length']),
    'content-range',
    'accept-ranges',
    'x-unzipped-length',
    'x-transfer-length',
  ];
  for (const h of passthroughHeaders) {
    const val = upstreamRes.headers.get(h);
    if (val) resHeaders.set(h, val);
  }

  // Never cache errors or user-unlocked responses; only immutable release/blob assets cache safely on 2xx
  if (upstreamRes.status >= 400) {
    resHeaders.set('cache-control', NO_STORE_HEADER);
    resHeaders.set('pragma', 'no-cache');
    resHeaders.set('expires', '0');
    resHeaders.set('vary', 'Cookie');
  } else if (options.isReleaseAsset) {
    resHeaders.set('cache-control', 'public, max-age=86400, immutable');
  } else if (options.cacheControl) {
    resHeaders.set('cache-control', options.cacheControl);
    resHeaders.set('vary', 'Cookie');
  } else {
    resHeaders.set('cache-control', NO_STORE_HEADER);
    resHeaders.set('pragma', 'no-cache');
    resHeaders.set('vary', 'Cookie');
  }

  // Required when running under COOP/COEP
  resHeaders.set('cross-origin-resource-policy', 'same-origin');
  resHeaders.set('x-content-type-options', 'nosniff');

  const setCookies = getAllSetCookies(upstreamRes.headers);
  const newlyUnlocked = parseUpstreamUnlockedCookies(setCookies);
  const newGuestToken = parseUpstreamGuestCookie(setCookies);

  const response = new NextResponse(upstreamRes.body, {
    status: upstreamRes.status,
    headers: resHeaders,
  });

  const secureCookie = isHttpsRequest(req);

  if (newlyUnlocked.length > 0) {
    const existingTokens = parseUnlockTokens(req.cookies.get(COOKIE_BRIDGE_NAME)?.value);
    const merged = mergeUnlockTokens(existingTokens, newlyUnlocked);
    response.cookies.set(COOKIE_BRIDGE_NAME, merged.map((token) => token.value).join(','), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
      secure: secureCookie,
    });
  }

  if (newGuestToken) {
    response.cookies.set(GUEST_COOKIE_BRIDGE_NAME, newGuestToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      secure: secureCookie,
    });
  }

  return response;
}
