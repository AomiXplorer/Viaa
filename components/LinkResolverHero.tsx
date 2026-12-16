'use client';

import { useState, type RefObject } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Link2,
  Loader2,
  ArrowRight,
  AlertCircle,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import {
  importPresetLink,
  resolveVideoLink,
} from '@/lib/api/videoResolver';
import { localizeUpstreamError, parseTemplateLink } from '@/lib/api/linkParser';
import { getTemplateCoverUrl } from '@/lib/api/videoMetadata';
import type {
  ResolveLinkResponse,
  ResolveQueueStatus,
  ResolvedPreset,
} from '@/lib/api/types';
import { TypeGarden } from './TypeGarden';
import { TemplateCover } from './TemplateCover';

interface LinkResolverHeroProps {
  inputRef: RefObject<HTMLInputElement | null>;
  onOpenTemplate: (templateId: string) => void;
}

const SAMPLE_TEMPLATE_URL = 'https://www.capcut.com/template-detail/7367646061826936085';

type Stage = 'idle' | 'searching' | 'importing';

interface TemplateVariant {
  id: string;
  title: string;
  ratio?: string;
}

type ResultState =
  | { kind: 'template'; title?: string; templates: TemplateVariant[] }
  | { kind: 'social'; data: ResolveLinkResponse }
  | null;

export function LinkResolverHero({ inputRef, onOpenTemplate }: LinkResolverHeroProps) {
  const [urlInput, setUrlInput] = useState('');
  const [stage, setStage] = useState<Stage>('idle');
  const [importingId, setImportingId] = useState<string | null>(null);
  const [queueStatus, setQueueStatus] = useState<ResolveQueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResultState>(null);
  const reduceMotion = useReducedMotion();

  const busy = stage !== 'idle';

  const handleResolve = async (targetUrl?: string) => {
    const candidate = (targetUrl ?? urlInput).trim();
    setError(null);
    setResult(null);
    setQueueStatus(null);

    const link = parseTemplateLink(candidate);
    if (!link) {
      setError(
        'Tautan belum dikenali. Tempel tautan template CapCut, preset Alight Motion, atau video TikTok/YouTube.',
      );
      inputRef.current?.focus();
      return;
    }

    setUrlInput(candidate);

    // Template links (CapCut / Alight Motion) are imported directly. Only
    // TikTok / YouTube posts need the resolver scan.
    if (link.kind === 'template') {
      setStage('importing');
      try {
        const imported = await importPresetLink(link.url);
        const variants: TemplateVariant[] = imported.templates?.length
          ? imported.templates
          : imported.template
            ? [{ id: imported.template, title: imported.title || 'Template', ratio: undefined }]
            : [];

        if (!variants.length) {
          throw new Error(
            imported.error ||
              'Template tidak ditemukan. Pastikan tautan dibuka dari aplikasi Alight Motion atau CapCut.',
          );
        }
        if (variants.length === 1) {
          onOpenTemplate(variants[0].id);
          return;
        }
        setResult({ kind: 'template', title: imported.title, templates: variants });
      } catch (err) {
        setError(
          localizeUpstreamError(
            err instanceof Error ? err.message : undefined,
            undefined,
            link.app,
          ),
        );
      } finally {
        setStage('idle');
      }
      return;
    }

    setStage('searching');
    try {
      const data = await resolveVideoLink(link.url, { onQueueUpdate: setQueueStatus });
      if (!data.presets?.length) {
        setError(
          'Tidak ada preset CapCut atau Alight Motion di tautan itu. Coba tautan video lain, atau tempel tautan templatenya langsung.',
        );
      }
      setResult({ kind: 'social', data });
    } catch (err) {
      setError(
        localizeUpstreamError(
          err instanceof Error ? err.message : undefined,
          'Gagal memindai tautan. Coba lagi sebentar.',
        ),
      );
    } finally {
      setStage('idle');
      setQueueStatus(null);
    }
  };

  const handleSelectPreset = async (preset: ResolvedPreset) => {
    setError(null);
    setImportingId(preset.id);
    try {
      const imported = await importPresetLink(
        preset.link,
        result?.kind === 'social' ? result.data.post || null : null,
      );
      const targetId = imported.template || preset.existing_template?.id;
      if (!targetId) {
        throw new Error('Template gagal dimuat.');
      }
      onOpenTemplate(targetId);
    } catch (err) {
      setError(
        localizeUpstreamError(
          err instanceof Error ? err.message : undefined,
          'Gagal membuka template di editor.',
        ),
      );
    } finally {
      setImportingId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void handleResolve();
  };

  const handleUseSample = () => {
    setUrlInput(SAMPLE_TEMPLATE_URL);
    void handleResolve(SAMPLE_TEMPLATE_URL);
  };

  const buttonLabel =
    stage === 'importing'
      ? 'Menyiapkan…'
      : queueStatus && queueStatus.position > 0
        ? `Antrean #${queueStatus.position}`
        : 'Mencari…';

  const stageLabel =
    stage === 'importing'
      ? 'Membuka template dan menyiapkan editor…'
      : stage === 'searching'
        ? 'Memindai video untuk preset CapCut & Alight Motion…'
        : '';

  return (
    <section
      aria-labelledby="hero-heading"
      className="border-b border-[var(--anime-rule)] bg-[var(--anime-night)]"
    >
      <div className="mx-auto max-w-[1248px] px-4 pb-12 pt-7 sm:px-6 sm:pb-16 sm:pt-10">
        <div className="grid grid-cols-1 items-start gap-9 lg:grid-cols-12 lg:gap-10">
          {/* Left: headline + resolver */}
          <div className="min-w-0 lg:col-span-7">
            <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.22em] text-[var(--anime-muted)]">
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--anime-accent-ink)]"
              />
              TemplateViral · Alight Motion &amp; CapCut
            </p>

            <div className="mt-2">
              <TypeGarden />
            </div>

            <p className="mt-3 max-w-xl text-[13.5px] leading-relaxed text-[var(--anime-secondary)] sm:text-[15px]">
              Tempel tautan template Alight Motion atau CapCut, atau tautan video TikTok/YouTube
              yang memuat presetnya. Viaa langsung menyiapkan editor foto dan ekspor MP4.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 sm:mt-7">
              <div
                className={`relative overflow-hidden rounded-xl border bg-[var(--anime-paper)] p-2.5 transition-colors sm:p-3 ${
                  busy
                    ? 'border-[var(--anime-accent-ink)]'
                    : 'border-[var(--anime-rule)] focus-within:border-[var(--anime-accent-ink)]'
                }`}
              >
                {busy && <span className="viaa-sweep" aria-hidden="true" />}

                <div className="flex items-center justify-between gap-3 px-1.5 pb-2.5">
                  <label
                    htmlFor="video-link-input"
                    className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[var(--anime-muted)]"
                  >
                    Tautan template
                  </label>
                  <span className="truncate font-mono text-[10.5px] text-[var(--anime-muted)]">
                    TikTok · CapCut · Alight Motion
                  </span>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex min-h-[52px] flex-1 items-center gap-3 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-night)] px-3.5 transition-colors focus-within:border-[var(--anime-accent-ink)]">
                    <Link2
                      className="h-4 w-4 shrink-0 text-[var(--anime-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      ref={inputRef}
                      id="video-link-input"
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://alightcreative.com/am/share/u/…/p/…"
                      aria-label="Tautan template atau video"
                      aria-describedby="resolver-hint"
                      className="h-[52px] w-full min-w-0 bg-transparent text-[14.5px] text-[var(--anime-ink)] placeholder:text-[var(--anime-muted)] focus:outline-none sm:text-[15px]"
                    />
                    {urlInput.length > 0 && !busy && (
                      <button
                        type="button"
                        onClick={() => {
                          setUrlInput('');
                          setError(null);
                          setResult(null);
                          inputRef.current?.focus();
                        }}
                        aria-label="Kosongkan kolom tautan"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--anime-muted)] transition-colors hover:bg-[var(--anime-raised)] hover:text-[var(--anime-ink)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <motion.button
                    type="submit"
                    disabled={busy}
                    whileTap={reduceMotion || busy ? undefined : { scale: 0.97 }}
                    transition={{ duration: 0.12 }}
                    className="inline-flex h-[52px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--anime-mint)] px-6 text-sm font-semibold text-[var(--anime-mint-dark)] transition-colors hover:bg-[var(--anime-mint-hover)] disabled:cursor-progress"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span className="tabular-nums">{buttonLabel}</span>
                      </>
                    ) : (
                      <>
                        <Search className="h-4 w-4" aria-hidden="true" />
                        <span>Cari</span>
                      </>
                    )}
                  </motion.button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-1.5">
                  <button
                    type="button"
                    onClick={handleUseSample}
                    disabled={busy}
                    className="text-[11.5px] font-semibold text-[var(--anime-accent-ink)] underline-offset-4 transition-colors hover:underline disabled:opacity-60"
                  >
                    Coba contoh tautan
                  </button>
                  <span id="resolver-hint" className="text-[11px] text-[var(--anime-muted)]">
                    Tekan Enter untuk mulai mencari
                  </span>
                </div>
              </div>
            </form>

            <p
              aria-live="polite"
              className={`mt-2 min-h-[18px] text-[11.5px] text-[var(--anime-muted)] ${
                stageLabel ? '' : 'opacity-0'
              }`}
            >
              {stageLabel || 'Siap mencari'}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2.5 rounded-lg border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--anime-error)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {result?.kind === 'template' && (
              <div
                data-testid="resolved-result-panel"
                className="mt-4 rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4"
              >
                <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--anime-muted)]">
                  Beberapa proyek di paket ini
                </p>
                {result.title && (
                  <p className="mt-1 text-sm font-semibold text-[var(--anime-ink)]">
                    {result.title}
                  </p>
                )}
                <ul className="mt-3 space-y-2">
                  {result.templates.map((variant) => (
                    <li key={variant.id}>
                      <button
                        type="button"
                        onClick={() => onOpenTemplate(variant.id)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-night)] px-3 py-2.5 text-left transition-colors hover:border-[var(--anime-accent-ink)]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-[var(--anime-ink)]">
                            {variant.title}
                          </span>
                          {variant.ratio && (
                            <span className="font-mono text-[11px] text-[var(--anime-muted)]">
                              {variant.ratio}
                            </span>
                          )}
                        </span>
                        <ArrowRight
                          className="h-4 w-4 shrink-0 text-[var(--anime-accent-ink)]"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result?.kind === 'social' && (
              <div
                data-testid="resolved-result-panel"
                className="mt-4 rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4"
              >
                {result.data.post && (
                  <div className="flex items-start justify-between gap-3 border-b border-[var(--anime-rule)] pb-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-[var(--anime-muted)]">
                        <span className="font-semibold capitalize text-[var(--anime-ink)]">
                          {result.data.post.platform}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{result.data.post.author}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-medium text-[var(--anime-ink)]">
                        {result.data.post.title}
                      </p>
                    </div>
                    {result.data.post.url && (
                      <a
                        href={result.data.post.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label="Lihat video asli"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--anime-rule)] text-[var(--anime-muted)] transition-colors hover:text-[var(--anime-ink)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                {result.data.presets?.length > 0 && (
                  <ul className="mt-3 space-y-2.5">
                    {result.data.presets.map((preset) => {
                      const templateId = preset.existing_template?.id;
                      const isBusy = importingId === preset.id;
                      return (
                        <li
                          key={preset.id}
                          className="flex flex-col justify-between gap-3 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-night)] p-3 sm:flex-row sm:items-center"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {templateId && (
                              <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded border border-[var(--anime-rule)] bg-[var(--anime-raised)]">
                                <TemplateCover
                                  src={getTemplateCoverUrl(templateId)}
                                  alt={preset.title}
                                />
                              </div>
                            )}
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-[var(--anime-ink)]">
                                {preset.title}
                              </h3>
                              <p className="mt-0.5 text-[11px] text-[var(--anime-muted)]">
                                {preset.app === 'alight-motion' ? 'Alight Motion' : 'CapCut'}
                                {preset.label ? ` · ${preset.label}` : ''}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectPreset(preset)}
                            disabled={isBusy}
                            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-md bg-[var(--anime-mint)] px-4 py-2 text-xs font-semibold text-[var(--anime-mint-dark)] transition-colors hover:bg-[var(--anime-mint-hover)] disabled:opacity-60"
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
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Right: mascot stays, framed instead of floating */}
          <div className="lg:col-span-5">
            <figure className="mx-auto flex w-full max-w-[340px] flex-col items-center rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-4 pb-3.5 pt-3 lg:ml-auto lg:mr-0">
              <figcaption className="flex w-full items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--anime-muted)]">
                <span>Maskot</span>
                <span>Aomi</span>
              </figcaption>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/mascot/aomi-complete.webp"
                alt="Maskot Aomi berjaket dengan pita pink"
                width={410}
                height={615}
                className="aomi-mascot-mask mt-1 h-[250px] w-auto select-none object-contain sm:h-[300px] lg:h-[330px]"
              />
              <p className="mt-1.5 w-full border-t border-[var(--anime-rule)] pt-2.5 text-[11px] leading-relaxed text-[var(--anime-muted)]">
                <span className="font-semibold text-[var(--anime-rose-ink)]">Aomi</span> menemani
                antrean render. Tempel tautan, ganti foto, ekspor MP4.
              </p>
            </figure>
          </div>
        </div>
      </div>
    </section>
  );
}
