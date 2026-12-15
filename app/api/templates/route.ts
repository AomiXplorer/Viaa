import { NextRequest } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function GET(req: NextRequest) {
  return proxyToUpstream(req, '/api/templates', {
    timeoutMs: 15_000,
    maxRetries: 2,
    cacheControl: 'public, max-age=30, stale-while-revalidate=60',
  });
}
