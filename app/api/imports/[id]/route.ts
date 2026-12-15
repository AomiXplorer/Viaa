import { NextRequest } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return proxyToUpstream(req, `/api/imports/${encodeURIComponent(id)}`, {
    timeoutMs: 12_000,
    maxRetries: 2,
  });
}
