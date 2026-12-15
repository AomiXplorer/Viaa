import { NextRequest } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function GET(req: NextRequest) {
  return proxyToUpstream(req, '/api/resolve-queue', {
    timeoutMs: 10_000,
    maxRetries: 1,
    rateLimit: 180,
  });
}
