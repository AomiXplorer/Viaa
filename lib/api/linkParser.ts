import type { TemplateApp } from './types';

/**
 * Link classification for the two different upstream flows:
 *
 * - `template` → a CapCut template or Alight Motion preset link. These go
 *   straight to `POST /api/imports` and never touch the video resolver.
 * - `social`   → a TikTok / YouTube video post. These are scanned with
 *   `POST /api/resolve-link` to find presets linked inside the post.
 *
 * Sending a template link to the resolver is what produced the old
 * "Paste a valid TikTok or YouTube video link." error, so the kind is decided
 * here, once, before any network call.
 */
export type LinkKind = 'template' | 'social';

export type SocialPlatform = 'tiktok' | 'youtube';

export interface ParsedLink {
  kind: LinkKind;
  /** URL that should be sent upstream (already canonicalised when possible). */
  url: string;
  app?: TemplateApp;
  platform?: SocialPlatform;
  /**
   * Set when the link is recognised but still in a short/incomplete form that
   * the upstream importer cannot read (for example an Alight Motion share link
   * without its `/p/<project>` segment).
   */
  incomplete?: TemplateApp;
  /** The URL as it appeared after normalisation, useful for debugging. */
  normalized: string;
}

const ZERO_WIDTH = /[\u00AD\u034F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g;
const EMOJI_RUN =
  /(?:\p{Extended_Pictographic}|\u{1F3FB}-\u{1F3FF}|\u200D|\uFE0F)+/gu;
const BARE_URL = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s"'<>]*/i;
const CAPCUT_NUMERIC_ID = /^\d{15,25}$/;

/** Cleans pasted text the way the reference client does (full-width chars, emoji, "dot" words). */
export function normalizeLinkText(input: string): string {
  const base = String(input ?? '')
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .replace(/[。．｡·•∙․﹒]/g, '.')
    .replace(/[／⁄∕]/g, '/')
    .replace(/[：∶]/g, ':')
    .trim();

  return base
    .replace(/\s*[([{<]\s*(?:dot|titik|ttk)\s*[)\]}>]\s*/gi, '.')
    .replace(/(?<=[a-z0-9])\s+(?:dot|titik|ttk)\s+(?=[a-z0-9])/gi, '.')
    .replace(EMOJI_RUN, '')
    .replace(/\.{2,}/g, '.')
    .replace(/\.\s*\//g, '/')
    .replace(/\/\s*\./g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pulls the first usable URL out of free-form pasted text. */
export function extractLink(input: string): string | null {
  const text = normalizeLinkText(input);
  if (!text) return null;

  const match = BARE_URL.exec(text);
  const candidate = match ? match[0].replace(/[.,;!?'")\]}>…]+$/, '') : text;
  if (!/[a-z0-9-]+\.[a-z]{2,}/i.test(candidate)) return null;
  return candidate;
}

function capcutNumericId(url: URL): string | null {
  const fromPath = /(?:template-detail|templates?)\/(?:[^/]*\/)?(\d{15,25})/.exec(url.pathname);
  if (fromPath) return fromPath[1];
  const params = ['templateId', 'template_id', 'create_id'];
  for (const key of params) {
    const value = url.searchParams.get(key);
    if (value && CAPCUT_NUMERIC_ID.test(value)) return value;
  }
  return null;
}

/**
 * Classifies a single URL. Returns `null` when the host is not something Viaa
 * can work with at all.
 */
export function classifyLink(input: string): ParsedLink | null {
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname || '/';
  const normalized = parsed.toString();

  // ---- CapCut -------------------------------------------------------------
  if (/(^|\.)capcut\.(com|net)$/.test(host)) {
    const id = capcutNumericId(parsed);
    if (id) {
      return {
        kind: 'template',
        app: 'capcut',
        url: `https://www.capcut.com/template-detail/${id}`,
        normalized,
      };
    }
    if (path.length > 2) {
      return { kind: 'template', app: 'capcut', url: normalized, incomplete: 'capcut', normalized };
    }
    return null;
  }

  // ---- Alight Motion ------------------------------------------------------
  if (host === 'alight.link' || host === 'alight.page.link') {
    if (path.length < 3) return null;
    return {
      kind: 'template',
      app: 'alight-motion',
      url: normalized,
      incomplete: 'alight-motion',
      normalized,
    };
  }

  const projectSegment = /\/share\/u\/[A-Za-z0-9_-]+\/p\/[A-Za-z0-9_-]+/.exec(path);
  if (projectSegment) {
    return {
      kind: 'template',
      app: 'alight-motion',
      url: `https://${parsed.hostname.toLowerCase()}${path.slice(
        0,
        projectSegment.index + projectSegment[0].length,
      )}`,
      normalized,
    };
  }

  if (/(^|\.)alightcreative\.com$/.test(host) && /^\/am\/share\/u\/[A-Za-z0-9_-]+/.test(path)) {
    return {
      kind: 'template',
      app: 'alight-motion',
      url: normalized,
      incomplete: 'alight-motion',
      normalized,
    };
  }

  // ---- TikTok -------------------------------------------------------------
  const shortTikTokHost = ['vt.tiktok.com', 'vm.tiktok.com', 'vt.tt.site', 'vm.tt.site'];
  if (
    shortTikTokHost.includes(host) ||
    ((host === 'tiktok.com' || host === 'm.tiktok.com' || host === 'tt.site') &&
      /^\/t\/[A-Za-z0-9_-]+/i.test(path)) ||
    (host === 'tt.site' && /^\/[A-Za-z0-9_-]{4,}/i.test(path))
  ) {
    return { kind: 'social', platform: 'tiktok', url: normalized, normalized };
  }

  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const video = /\/(?:@([^/]+)\/)?(?:video|photo|v)\/(\d{15,25})/i.exec(path);
    if (video) {
      return {
        kind: 'social',
        platform: 'tiktok',
        url: video[1]
          ? `https://www.tiktok.com/@${video[1].replace(/^@/, '')}/video/${video[2]}`
          : `https://www.tiktok.com/video/${video[2]}`,
        normalized,
      };
    }
    const id = parsed.searchParams.get('item_id') || parsed.searchParams.get('aweme_id');
    if (id && CAPCUT_NUMERIC_ID.test(id)) {
      return {
        kind: 'social',
        platform: 'tiktok',
        url: `https://www.tiktok.com/video/${id}`,
        normalized,
      };
    }
  }

  // ---- YouTube ------------------------------------------------------------
  if (host === 'youtu.be') {
    const id = /^\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(path);
    if (id) {
      return {
        kind: 'social',
        platform: 'youtube',
        url: `https://www.youtube.com/watch?v=${id[1]}`,
        normalized,
      };
    }
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    const v = parsed.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) {
      return {
        kind: 'social',
        platform: 'youtube',
        url: `https://www.youtube.com/watch?v=${v}`,
        normalized,
      };
    }
    const shorts = /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(path);
    if (shorts) {
      return {
        kind: 'social',
        platform: 'youtube',
        url: `https://www.youtube.com/watch?v=${shorts[1]}`,
        normalized,
      };
    }
  }

  return null;
}

/** Normalises pasted text and classifies whatever link it contains. */
export function parseTemplateLink(input: string): ParsedLink | null {
  const link = extractLink(input);
  if (!link) return null;
  return classifyLink(link);
}

/** True when the value is a CapCut template or Alight Motion preset link. */
export function isPresetLink(input: string): boolean {
  return parseTemplateLink(input)?.kind === 'template';
}

/**
 * The upstream API answers in English with generic copy. These are the
 * messages worth translating so the UI can explain what to do next.
 */
const LINK_GUIDANCE: Record<TemplateApp, string> = {
  'alight-motion':
    'Tautan Alight Motion ini belum lengkap. Buka proyeknya di aplikasi, tekan Share, lalu salin tautan yang memuat /share/u/…/p/… .',
  capcut:
    'Tautan pendek CapCut belum bisa dibaca. Buka templatenya di CapCut, tekan Share, lalu salin tautan /template-detail/<id>.',
};

export function localizeUpstreamError(
  message: string | undefined,
  fallback?: string,
  hint?: TemplateApp,
): string {
  const text = (message || '').trim();
  if (!text) {
    return (
      fallback ??
      (hint
        ? LINK_GUIDANCE[hint]
        : 'Tautan belum dikenali. Pastikan tautan template disalin lengkap dari aplikasinya.')
    );
  }
  if (/paste a valid tiktok or youtube video link/i.test(text)) {
    return 'Tautan ini bukan video TikTok/YouTube. Tempel tautan template CapCut atau Alight Motion langsung di kolom Cari.';
  }
  if (/paste a tiktok, youtube, capcut, or alight motion link/i.test(text)) {
    return hint ? LINK_GUIDANCE[hint] : 'Tautan belum dikenali. Pastikan tautan template disalin lengkap dari aplikasinya.';
  }
  if (/already\s+(?:being\s+)?submitted|sudah\s+(?:di)?submit|duplicate|already\s+in\s+queue|masih\s+diproses/i.test(text)) {
    return 'Template atau video ini masih diproses di antrean server. Tunggu beberapa detik lalu coba lagi.';
  }
  if (/no such import|import expired/i.test(text)) {
    return 'Antrean impor sudah kedaluwarsa. Tempel ulang tautan templatenya untuk mencoba lagi.';
  }
  if (/could not import this template/i.test(text)) {
    return 'Template ini tidak bisa diimpor. Periksa kembali tautan dari CapCut atau Alight Motion lalu coba lagi.';
  }
  if (/failed to fetch|load failed|networkerror|network request failed|timed out|timeout|unable to reach/i.test(text)) {
    return 'Koneksi ke server sedang lambat atau terputus. Coba klik lagi sebentar.';
  }
  if (/rate limit|too many requests/i.test(text)) {
    return 'Terlalu banyak permintaan. Tunggu beberapa detik lalu coba lagi.';
  }
  if (/not found|expired/i.test(text)) {
    return 'Template tidak ditemukan atau tautannya belum terbaca lengkap. Coba salin ulang tautannya.';
  }
  return text;
}
