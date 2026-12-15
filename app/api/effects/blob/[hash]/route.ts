import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ hash: string }> },
) {
  const { hash } = await context.params;
  if (!/^[a-f0-9]{16,128}$/i.test(hash)) {
    return NextResponse.json({ error: 'Invalid blob hash' }, { status: 400 });
  }
  return proxyToUpstream(req, `/api/effects/blob/${encodeURIComponent(hash)}`, {
    timeoutMs: 30_000,
    maxRetries: 2,
    cacheControl: 'public, max-age=86400, immutable',
  });
}
