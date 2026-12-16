import { NextRequest, NextResponse } from 'next/server';
import { buildUpstreamUrl, fetchWithBackoff } from '@/lib/proxy/upstream';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(_req: NextRequest) {
  try {
    const res = await fetchWithBackoff(
      buildUpstreamUrl('/api/healthz'),
      { method: 'GET', cache: 'no-store' },
      { timeoutMs: 5000, maxRetries: 1 },
    );
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(
      {
        ok: true,
        proxy: 'viaa',
        upstream: data,
      },
      {
        status: res.ok ? 200 : 502,
        headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' },
      },
    );
  } catch {
    return NextResponse.json(
      { ok: false, proxy: 'viaa', error: 'Upstream reference API unreachable' },
      {
        status: 503,
        headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' },
      },
    );
  }
}
