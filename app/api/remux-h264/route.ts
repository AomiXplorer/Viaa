import { NextRequest, NextResponse } from 'next/server';
import {
  buildUpstreamUrl,
  checkRateLimit,
  fetchWithBackoff,
  getClientIp,
} from '@/lib/proxy/upstream';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`${ip}:remux`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded for remux requests.' },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))) },
      },
    );
  }

  try {
    const body = await req.arrayBuffer();
    if (!body.byteLength || body.byteLength > 150 * 1024 * 1024) {
      return NextResponse.json({ error: 'Invalid video payload size' }, { status: 400 });
    }

    const upstream = await fetchWithBackoff(
      buildUpstreamUrl('/api/remux-h264'),
      {
        method: 'POST',
        headers: {
          'Content-Type': req.headers.get('content-type') || 'video/mp4',
        },
        body,
      },
      { timeoutMs: 120_000 },
    );

    const out = await upstream.arrayBuffer();
    return new NextResponse(out, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'video/mp4',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Remux proxy error' },
      { status: 502 },
    );
  }
}
