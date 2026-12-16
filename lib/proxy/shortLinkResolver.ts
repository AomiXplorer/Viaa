import { parseTemplateLink, type ParsedLink } from '@/lib/api/linkParser';

const REDIRECT_ALLOWLIST = [
  /(^|\.)capcut\.(com|net)$/i,
  /(^|\.)alightcreative\.com$/i,
  /^alight\.link$/i,
  /^alight\.page\.link$/i,
];

function isAllowlistedTemplateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  return REDIRECT_ALLOWLIST.some((pattern) => pattern.test(host));
}

function extractTemplateUrlFromHtml(html: string): string | null {
  const capcutMatch = html.match(/https?:\/\/(?:www\.)?capcut\.(?:com|net)\/(?:template-detail|templates?)\/\d{15,25}/i);
  if (capcutMatch?.[0]) return capcutMatch[0];

  const amMatch = html.match(/https?:\/\/(?:[a-z0-9-]+\.)?alightcreative\.com\/am\/share\/u\/[A-Za-z0-9_-]+\/p\/[A-Za-z0-9_-]+/i);
  if (amMatch?.[0]) return amMatch[0];

  const metaRefresh = html.match(/content=["']\d+;\s*url=([^"']+)["']/i);
  if (metaRefresh?.[1]) return metaRefresh[1];

  return null;
}

/**
 * Expands short CapCut (`/t/...`) or Alight Motion (`alight.link/...`, `alight.page.link/...`)
 * redirects strictly across allowlisted domains so upstream receives the canonical template link.
 */
export async function expandShortTemplateLink(link: ParsedLink): Promise<ParsedLink> {
  if (!link.incomplete) return link;

  let currentUrl = link.url;
  for (let hop = 0; hop < 4; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      break;
    }

    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !isAllowlistedTemplateHost(parsed.hostname)
    ) {
      break;
    }

    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        headers: {
          'user-agent':
            'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(7_000),
      });

      const location = res.headers.get('location');
      if (location && res.status >= 300 && res.status < 400) {
        const nextUrl = new URL(location, parsed).toString();
        const nextParsedUrl = new URL(nextUrl);
        if (!isAllowlistedTemplateHost(nextParsedUrl.hostname)) {
          break;
        }
        const reclassified = parseTemplateLink(nextUrl);
        if (reclassified && reclassified.kind === 'template' && !reclassified.incomplete) {
          return reclassified;
        }
        currentUrl = nextUrl;
        continue;
      }

      if (res.ok) {
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('text/html')) {
          const text = (await res.text()).slice(0, 48_000);
          const embedded = extractTemplateUrlFromHtml(text);
          if (embedded) {
            const reclassified = parseTemplateLink(embedded);
            if (reclassified && reclassified.kind === 'template' && !reclassified.incomplete) {
              return reclassified;
            }
          }
        }
      }
      break;
    } catch {
      break;
    }
  }

  return link;
}
