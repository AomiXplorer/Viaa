import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (!path || path.length < 2) {
    return NextResponse.json({ error: 'Invalid release asset path' }, { status: 400 });
  }

  // Validate release hash and prevent traversal
  const releaseHash = path[0];
  if (!/^[a-f0-9]{7,64}$/i.test(releaseHash)) {
    return NextResponse.json({ error: 'Invalid release identifier' }, { status: 400 });
  }

  for (const seg of path) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('..') || seg.includes('\\')) {
      return NextResponse.json({ error: 'Invalid path segment' }, { status: 400 });
    }
  }

  const upstreamPath = `/releases/${path.map(encodeURIComponent).join('/')}`;
  return proxyToUpstream(req, upstreamPath, {
    timeoutMs: 45_000,
    maxRetries: 2,
    isReleaseAsset: true,
    rateLimit: 600,
  });
}
