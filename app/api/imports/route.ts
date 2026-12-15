import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';

export async function POST(req: NextRequest) {
  let body: { url?: string };
  const raw = await req.text();
  try {
    body = JSON.parse(raw) as { url?: string };
  } catch {
    return NextResponse.json({ error: 'Malformed JSON body' }, { status: 400 });
  }

  if (!body.url || !/^https?:\/\//i.test(body.url)) {
    return NextResponse.json({ error: 'Valid preset URL is required' }, { status: 400 });
  }

  const forwardReq = new NextRequest(req.url, {
    method: 'POST',
    headers: req.headers,
    body: raw,
  });

  return proxyToUpstream(forwardReq, '/api/imports', {
    timeoutMs: 30_000,
    maxRetries: 1,
    rateLimit: 40,
  });
}
