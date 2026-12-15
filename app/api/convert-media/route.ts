import { NextRequest } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function POST(req: NextRequest) {
  return proxyToUpstream(req, '/api/convert-media', {
    timeoutMs: 45_000,
    maxRetries: 0,
    rateLimit: 30,
  });
}
