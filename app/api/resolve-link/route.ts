import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';
import { validateAndDetectUrl } from '@/lib/api/videoResolver';

export async function POST(req: NextRequest) {
  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  let parsed: { url?: string; key?: string };
  try {
    parsed = JSON.parse(rawText) as { url?: string; key?: string };
  } catch {
    return NextResponse.json({ error: 'Malformed JSON payload' }, { status: 400 });
  }

  const check = validateAndDetectUrl(parsed.url || '');
  if (!check.valid) {
    return NextResponse.json({ error: check.error || 'Invalid video URL' }, { status: 400 });
  }

  // Re-construct sanitized request body so upstream receives normalized safe URL
  const sanitizedReq = new NextRequest(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify({
      url: check.normalizedUrl,
      key: typeof parsed.key === 'string' ? parsed.key.slice(0, 64) : undefined,
    }),
  });

  return proxyToUpstream(sanitizedReq, '/api/resolve-link', {
    timeoutMs: 30_000,
    maxRetries: 1,
    rateLimit: 40,
  });
}
