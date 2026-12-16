import type { MetadataRoute } from 'next';
import { buildUpstreamUrl } from '@/lib/proxy/upstream';
import { getSiteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

interface UpstreamCatalogItem {
  id: string;
}

interface UpstreamCatalogPage {
  items?: UpstreamCatalogItem[];
  next?: string | null;
}

async function fetchTemplateIdsForSitemap(maxPages = 5): Promise<string[]> {
  const ids: string[] = [];
  const seen = new Set<string>();
  const upstreamOrigin = new URL(buildUpstreamUrl('/')).origin;
  let cursor: string | null = null;
  const deadline = Date.now() + 6500;

  for (let page = 0; page < maxPages; page++) {
    if (Date.now() > deadline) break;
    try {
      const qs = new URLSearchParams({ kind: 'all' });
      if (cursor) qs.set('cursor', cursor);

      const url = buildUpstreamUrl('/api/templates', `?${qs.toString()}`);
      const res = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
        headers: {
          Accept: 'application/json',
          Origin: upstreamOrigin,
          Referer: `${upstreamOrigin}/`,
          'User-Agent': 'ViaaSitemapBot/1.0 (+https://viaa-eight.vercel.app)',
        },
      });
      if (!res.ok) break;

      const data = (await res.json()) as UpstreamCatalogPage;
      for (const item of data.items || []) {
        if (item?.id && !seen.has(item.id)) {
          seen.add(item.id);
          ids.push(item.id);
        }
      }
      if (!data.next) break;
      cursor = data.next;
    } catch {
      break;
    }
  }

  return ids;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();
  const templateIds = await fetchTemplateIdsForSitemap();

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    ...templateIds.map((id) => ({
      url: `${siteUrl}/t/${encodeURIComponent(id)}`,
      lastModified: now,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
  ];

  return entries;
}
