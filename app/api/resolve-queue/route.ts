import { NextRequest } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  return proxyToUpstream(req, '/api/resolve-queue', {
    timeoutMs: 10_000,
    maxRetries: 1,
    rateLimit: 180,
    cacheControl: 'private, no-store, no-cache, must-revalidate',
    forwardUnlockCookie: false,
  });
}
