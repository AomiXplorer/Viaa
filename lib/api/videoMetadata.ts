import type {
  TemplateJobPayload,
  TemplateMetadata,
  TemplatesCatalogResponse,
} from './types';

export type CatalogKind = 'all' | 'alight-motion' | 'capcut';

export class TemplateHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'TemplateHttpError';
    this.status = status;
  }
}

export async function fetchTemplatesCatalog(params: {
  kind?: CatalogKind;
  query?: string;
  cursor?: string | null;
  seed?: number;
  signal?: AbortSignal;
}): Promise<TemplatesCatalogResponse> {
  const qs = new URLSearchParams();
  if (params.kind && params.kind !== 'all') {
    qs.set('app', params.kind);
  } else {
    qs.set('kind', 'all');
  }
  if (params.seed !== undefined) qs.set('seed', String(params.seed));
  if (params.query?.trim()) qs.set('q', params.query.trim());
  if (params.cursor) qs.set('cursor', params.cursor);

  const res = await fetch(`/api/templates?${qs.toString()}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: params.signal,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new TemplateHttpError(
      err.error || `Failed to load templates (HTTP ${res.status}).`,
      res.status,
    );
  }

  return (await res.json()) as TemplatesCatalogResponse;
}

export async function fetchTemplateMetadata(
  id: string,
  signal?: AbortSignal,
): Promise<TemplateMetadata> {
  const res = await fetch(`/api/t/${encodeURIComponent(id)}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  });

  if (res.status === 404) {
    throw new TemplateHttpError(
      'Template tidak ditemukan atau tautannya sudah kedaluwarsa. Tempel ulang tautan template dari aplikasinya.',
      404,
    );
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new TemplateHttpError(
      err.error || `Failed to load template metadata (HTTP ${res.status}).`,
      res.status,
    );
  }

  return (await res.json()) as TemplateMetadata;
}

export async function fetchTemplateJob(
  id: string,
  signal?: AbortSignal,
): Promise<TemplateJobPayload> {
  const res = await fetch(`/api/t/${encodeURIComponent(id)}/job`, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  });

  if (res.status === 404) {
    throw new TemplateHttpError(
      'Data proyek template tidak bisa dibuka. Tempel ulang tautan template untuk membukanya lagi.',
      404,
    );
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new TemplateHttpError(
      err.error || `Failed to load template project (HTTP ${res.status}).`,
      res.status,
    );
  }

  return (await res.json()) as TemplateJobPayload;
}

export function getTemplateCoverUrl(id: string, previewVersion?: string): string {
  const base = `/api/t/${encodeURIComponent(id)}/cover`;
  return previewVersion ? `${base}?v=${encodeURIComponent(previewVersion)}` : base;
}

export function getTemplatePreviewVideoUrl(
  id: string,
  options: { previewVersion?: string; av1?: boolean } = {},
): string {
  const qs = new URLSearchParams();
  if (options.av1) qs.set('codec', 'av1');
  if (options.previewVersion) qs.set('v', options.previewVersion);
  const str = qs.toString();
  return `/api/t/${encodeURIComponent(id)}/preview${str ? `?${str}` : ''}`;
}

export function getTemplateSlotMediaUrl(
  templateId: string,
  mediaId: string,
  assetVersion?: string,
  isAm = false,
  amKey?: string,
): string {
  const ver = assetVersion ? `?v=${encodeURIComponent(assetVersion)}` : '';
  if (isAm && amKey) {
    const safeRel = amKey
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    return `/api/t/${encodeURIComponent(templateId)}/am/${safeRel}${ver}`;
  }
  return `/api/t/${encodeURIComponent(templateId)}/media/${encodeURIComponent(mediaId)}${ver}`;
}
