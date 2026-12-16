import type { Metadata } from 'next';
import { ViaaAppShell } from '@/components/ViaaAppShell';
import { buildUpstreamUrl } from '@/lib/proxy/upstream';
import { OG_IMAGE_PATH, SITE_DESCRIPTION, SITE_NAME } from '@/lib/site';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface TemplateMetaResponse {
  title?: string;
  app?: 'alight-motion' | 'capcut';
  slots?: number;
  ratio?: string;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  let meta: TemplateMetaResponse | null = null;

  try {
    const url = buildUpstreamUrl(`/api/t/${encodeURIComponent(id)}/meta`);
    const upstreamOrigin = new URL(url).origin;
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
      headers: {
        Accept: 'application/json',
        Origin: upstreamOrigin,
        Referer: `${upstreamOrigin}/`,
      },
    });
    if (res.ok) {
      meta = (await res.json()) as TemplateMetaResponse;
    }
  } catch {
    // Fallback cleanly to generic metadata when upstream times out
  }

  const appLabel = meta?.app === 'capcut' ? 'CapCut' : 'Alight Motion';
  const title = meta?.title
    ? `${meta.title} (${appLabel})`
    : `Editor Template ${SITE_NAME}`;
  const description = meta?.title
    ? `Pakai template ${meta.title} (${appLabel}${meta.slots ? `, ${meta.slots} foto` : ''}) dengan fotomu sendiri dan ekspor MP4 di ${SITE_NAME}.`
    : SITE_DESCRIPTION;
  const canonicalPath = `/t/${encodeURIComponent(id)}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: `${title} — ${SITE_NAME}`,
      description,
      url: canonicalPath,
      siteName: SITE_NAME,
      type: 'website',
      images: [
        {
          url: OG_IMAGE_PATH,
          width: 1200,
          height: 630,
          alt: `${title} — ${SITE_NAME}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} — ${SITE_NAME}`,
      description,
      images: [OG_IMAGE_PATH],
    },
  };
}

export default async function TemplateStudioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViaaAppShell initialTemplateId={id} />;
}
