import { NextRequest } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return proxyToUpstream(req, `/api/imports/${encodeURIComponent(id)}`, {
    timeoutMs: 12_000,
    maxRetries: 2,
    cacheControl: 'private, no-store, no-cache, must-revalidate',
    forwardUnlockCookie: false,
  });
}
