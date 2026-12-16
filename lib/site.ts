export const AOMIX_WHATSAPP_URL = 'https://whatsapp.com/channel/0029Vb8AgskLY6dCvnTjxU3c';

export const SITE_NAME = 'Viaa';
export const SITE_TITLE = 'Viaa — Bikin Template Video Alight Motion & CapCut';
export const SITE_DESCRIPTION =
  'Tempel link CapCut, Alight Motion, TikTok, atau YouTube lalu ganti dengan fotomu sendiri dan ekspor video MP4 HD di Viaa.';
export const OG_IMAGE_PATH = '/og-banner.png';
export const FALLBACK_SITE_URL = 'https://viaa-eight.vercel.app';

export function getSiteUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    FALLBACK_SITE_URL,
  ];

  for (const raw of candidates) {
    if (!raw || raw === 'MY_APP_URL') continue;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
  }
  return FALLBACK_SITE_URL;
}
