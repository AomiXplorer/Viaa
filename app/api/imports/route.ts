import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';
import { parseTemplateLink } from '@/lib/api/linkParser';

export async function POST(req: NextRequest) {
  let body: { url?: string; source_post?: unknown };
  const raw = await req.text();
  try {
    body = JSON.parse(raw) as { url?: string; source_post?: unknown };
  } catch {
    return NextResponse.json({ error: 'Malformed JSON body' }, { status: 400 });
  }

  if (!body.url) {
    return NextResponse.json({ error: 'Tautan template wajib diisi.' }, { status: 400 });
  }

  const link = parseTemplateLink(body.url);
  if (!link) {
    return NextResponse.json(
      {
        error:
          'Tautan tidak dikenali. Pakai tautan template CapCut atau preset Alight Motion.',
      },
      { status: 400 },
    );
  }
  if (link.kind === 'social') {
    return NextResponse.json(
      {
        error:
          'Itu tautan video. Tempel di kolom Cari supaya Viaa memindai preset di dalamnya dulu.',
      },
      { status: 400 },
    );
  }

  const forwardReq = new NextRequest(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify({ ...body, url: link.url }),
  });

  return proxyToUpstream(forwardReq, '/api/imports', {
    timeoutMs: 30_000,
    maxRetries: 1,
    rateLimit: 40,
  });
}
