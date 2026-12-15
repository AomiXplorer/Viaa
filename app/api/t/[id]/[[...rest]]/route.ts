import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

function sanitizeSegments(segments: string[]): string[] | null {
  for (const s of segments) {
    if (!s || s === '.' || s === '..' || s.includes('..') || s.includes('\\')) {
      return null;
    }
  }
  return segments;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; rest?: string[] }> },
) {
  const { id, rest = [] } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: 'Invalid template ID' }, { status: 400 });
  }

  const safeRest = sanitizeSegments(rest);
  if (!safeRest) {
    return NextResponse.json({ error: 'Invalid asset path' }, { status: 400 });
  }

  const suffix = safeRest.length ? `/${safeRest.map(encodeURIComponent).join('/')}` : '';
  const isImmutableAsset =
    safeRest[0] === 'am-pack' ||
    safeRest[0] === 'am' ||
    safeRest[0] === 'media' ||
    safeRest[0] === 'font' ||
    safeRest[0] === 'effect' ||
    safeRest[0] === 'cover' ||
    safeRest[0] === 'preview';

  return proxyToUpstream(req, `/api/t/${encodeURIComponent(id)}${suffix}`, {
    timeoutMs: 45_000,
    maxRetries: 2,
    cacheControl: isImmutableAsset ? 'public, max-age=3600' : 'private, no-store',
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; rest?: string[] }> },
) {
  const { id, rest = [] } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: 'Invalid template ID' }, { status: 400 });
  }

  const safeRest = sanitizeSegments(rest);
  if (!safeRest || safeRest[0] !== 'exports') {
    return NextResponse.json({ error: 'Unsupported template mutation' }, { status: 403 });
  }

  const suffix = `/${safeRest.map(encodeURIComponent).join('/')}`;
  return proxyToUpstream(req, `/api/t/${encodeURIComponent(id)}${suffix}`, {
    timeoutMs: 15_000,
    maxRetries: 1,
    rateLimit: 120,
  });
}
