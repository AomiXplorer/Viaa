'use client';

import { useState, type RefObject } from 'react';
import {
  Link2,
  Loader2,
  ArrowRight,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import {
  importPresetLink,
  resolveVideoLink,
  validateAndDetectUrl,
} from '@/lib/api/videoResolver';
import { getTemplateCoverUrl } from '@/lib/api/videoMetadata';
import type {
  ResolveLinkResponse,
  ResolveQueueStatus,
  ResolvedPreset,
} from '@/lib/api/types';
import { TypeGarden } from './TypeGarden';

interface LinkResolverHeroProps {
  inputRef: RefObject<HTMLInputElement | null>;
  onOpenTemplate: (templateId: string) => void;
}

const SAMPLE_TIKTOK_URL = 'https://vt.tiktok.com/ZSGPR3TK9/';

export function LinkResolverHero({ inputRef, onOpenTemplate }: LinkResolverHeroProps) {
  const [urlInput, setUrlInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [queueStatus, setQueueStatus] = useState<ResolveQueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<ResolveLinkResponse | null>(null);

  const handleResolve = async (targetUrl?: string) => {
    const candidate = (targetUrl ?? urlInput).trim();
    const check = validateAndDetectUrl(candidate);
    if (!check.valid) {
      setError(check.error || 'Tautan tidak valid.');
      setResolved(null);
      return;
    }

    setError(null);
    setResolving(true);
    setQueueStatus(null);
    setResolved(null);

    try {
      const data = await resolveVideoLink(check.normalizedUrl, {
        onQueueUpdate: (q) => setQueueStatus(q),
      });

      if (!data.presets?.length && !data.external_links?.length) {
        setError('Preset CapCut atau Alight Motion tidak ditemukan pada tautan ini.');
      }
      setResolved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses tautan.');
    } finally {
      setResolving(false);
      setQueueStatus(null);
    }
  };

  const handleSelectPreset = async (preset: ResolvedPreset) => {
    setError(null);
    setImportingId(preset.id);
    try {
      const imp = await importPresetLink(preset.link, resolved?.post || null);
      const targetId = imp.template || preset.existing_template?.id;
      if (!targetId) {
        throw new Error('Template gagal dimuat.');
      }
      onOpenTemplate(targetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka template di editor.');
    } finally {
      setImportingId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleResolve();
  };

  const handleUseSample = () => {
    setUrlInput(SAMPLE_TIKTOK_URL);
    void handleResolve(SAMPLE_TIKTOK_URL);
  };

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative border-b border-[var(--anime-rule)] bg-[var(--anime-night)] pt-6 pb-8 sm:pt-10 sm:pb-12"
    >
      <div className="mx-auto max-w-[1248px] px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          {/* Left column: TypeGarden + Link Input */}
          <div className="lg:col-span-7 min-w-0">
            <TypeGarden />

            <p className="mt-3 max-w-lg text-sm sm:text-base text-[var(--anime-muted)]">
              Tempel link TikTok, CapCut, atau Alight Motion untuk langsung ganti foto dan ekspor MP4.
            </p>

            {/* Link resolver form */}
            <form onSubmit={handleSubmit} className="mt-6 max-w-xl">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] p-1.5 focus-within:border-[var(--anime-accent-ink)] transition-colors">
                <div className="flex flex-1 items-center gap-2.5 px-3 min-w-0">
                  <Link2 className="h-4 w-4 text-[var(--anime-muted)] shrink-0" aria-hidden="true" />
                  <input
                    ref={inputRef}
                    id="video-link-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://vt.tiktok.com/..."
                    aria-label="Tautan video atau template"
                    className="w-full min-h-[40px] bg-transparent py-1.5 text-sm text-[var(--anime-ink)] placeholder:text-[var(--anime-muted)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={resolving}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[var(--anime-mint)] px-5 py-2 text-sm font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {resolving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>
                        {queueStatus && queueStatus.position > 0
                          ? `Antrean #${queueStatus.position}`
                          : 'Memproses…'}
                      </span>
                    </>
                  ) : (
                    <span>Buka Template</span>
                  )}
                </button>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[var(--anime-muted)]">
                <span>TikTok · CapCut · Alight Motion</span>
                <button
                  type="button"
                  onClick={handleUseSample}
                  disabled={resolving}
                  className="font-semibold text-[var(--anime-accent-ink)] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  Contoh link
                </button>
              </div>
            </form>

            {/* Error state */}
            {error && (
              <div
                role="alert"
                className="mt-4 flex max-w-xl items-start gap-2.5 rounded-lg border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] px-3.5 py-2.5 text-xs text-[var(--anime-error)]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {/* Resolved Result */}
            {resolved && (
              <div
                data-testid="resolved-result-panel"
                className="mt-5 max-w-xl rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4"
              >
                {resolved.post && (
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--anime-rule)]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[var(--anime-muted)]">
                        <span className="capitalize font-semibold text-[var(--anime-ink)]">
                          {resolved.post.platform}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{resolved.post.author}</span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-[var(--anime-ink)] line-clamp-2">
                        {resolved.post.title}
                      </p>
                    </div>
                    {resolved.post.url && (
                      <a
                        href={resolved.post.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label="Lihat video asli"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--anime-rule)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)] shrink-0"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                {resolved.presets?.length > 0 && (
                  <div className="mt-3 space-y-2.5">
                    {resolved.presets.map((preset) => {
                      const templateId = preset.existing_template?.id;
                      const isBusy = importingId === preset.id;
                      return (
                        <div
                          key={preset.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-night)] p-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {templateId && (
                              <div className="h-12 w-9 overflow-hidden rounded border border-[var(--anime-rule)] bg-[var(--anime-raised)] shrink-0">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={getTemplateCoverUrl(templateId)}
                                  alt={preset.title}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                            )}
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-[var(--anime-ink)] truncate">
                                {preset.title}
                              </h3>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--anime-muted)]">
                                <span>
                                  {preset.app === 'alight-motion' ? 'Alight Motion' : 'CapCut'}
                                </span>
                                {preset.existing_template?.ratio && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {preset.existing_template.ratio}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSelectPreset(preset)}
                            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-[var(--anime-mint)] px-4 py-2 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                <span>Membuka…</span>
                              </>
                            ) : (
                              <>
                                <span>Edit Foto</span>
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right column: Aomi Mascot illustration (from AomiXplorer/Scraper) */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <figure className="relative flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/mascot/aomi-complete.webp"
                alt="Maskot Aomi berjaket mint dengan pita pink"
                width={410}
                height={615}
                className="aomi-mascot-mask h-[280px] sm:h-[360px] lg:h-[420px] w-auto object-contain select-none"
              />
              <figcaption className="mt-1 border-l-2 border-[var(--anime-rose)] pl-3 text-xs text-[var(--anime-muted)] self-end">
                <span className="block font-semibold text-[var(--anime-rose-ink)]">Aomi</span>
                <span>Viaa Studio</span>
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </section>
  );
}
