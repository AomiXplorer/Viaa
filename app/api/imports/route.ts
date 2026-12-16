import { NextRequest, NextResponse } from 'next/server';
import { proxyToUpstream } from '@/lib/proxy/upstream';
import { parseTemplateLink } from '@/lib/api/linkParser';
import { expandShortTemplateLink } from '@/lib/proxy/shortLinkResolver';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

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

  const parsedLink = parseTemplateLink(body.url);
  if (!parsedLink) {
    return NextResponse.json(
      {
        error:
          'Tautan tidak dikenali. Pakai tautan template CapCut atau preset Alight Motion.',
      },
      { status: 400 },
    );
  }
  if (parsedLink.kind === 'social') {
    return NextResponse.json(
      {
        error:
          'Itu tautan video. Tempel di kolom Cari supaya Viaa memindai preset di dalamnya dulu.',
      },
      { status: 400 },
    );
  }

  const link = parsedLink.incomplete ? await expandShortTemplateLink(parsedLink) : parsedLink;

  const forwardReq = new NextRequest(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify({ ...body, url: link.url }),
  });

  return proxyToUpstream(forwardReq, '/api/imports', {
    timeoutMs: 45_000,
    maxRetries: 0,
    rateLimit: 40,
    cacheControl: 'private, no-store, no-cache, must-revalidate',
    forwardUnlockCookie: false,
  });
}
