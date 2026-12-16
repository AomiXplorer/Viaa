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

async function fetchTemplateIdsForSitemap(maxPages = 2): Promise<string[]> {
  const ids: string[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    try {
      const qs = new URLSearchParams({
        kind: 'all',
        limit: '100',
      });
      if (cursor) qs.set('cursor', cursor);

      const url = buildUpstreamUrl('/api/templates', `?${qs.toString()}`);
      const res = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(3500),
        headers: {
          Accept: 'application/json',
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
