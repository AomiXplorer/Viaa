'use client';

import { useState, type RefObject } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Link2,
  Loader2,
  ArrowRight,
  AlertCircle,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  importPresetLink,
  resolveVideoLink,
  saveTemplateSourceUrl,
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
  const [importStatus, setImportStatus] = useState<string | null>(null);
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
      setImportStatus(null);
      try {
        const imported = await importPresetLink(link.url, null, {
          onStatusChange: setImportStatus,
        });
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
        setImportStatus(null);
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
    setImportStatus(null);
    const existing = preset.existing_template;
    const isMultiProject = Boolean(existing?.projects && existing.projects.length > 1);
    const sourcePost = result?.kind === 'social' ? result.data.post || null : null;

    if (existing?.id) {
      saveTemplateSourceUrl(existing.id, preset.link);
    }

    // Single-project templates returned by resolve-link already carry an unlock
    // cookie from upstream; open right away and refresh source_post in background.
    if (
      existing?.id &&
      !isMultiProject &&
      existing.status !== 'queued' &&
      existing.status !== 'building'
    ) {
      void importPresetLink(preset.link, sourcePost).catch(() => {});
      onOpenTemplate(existing.id);
      return;
    }

    setImportingId(preset.id);
    try {
      const imported = await importPresetLink(preset.link, sourcePost, {
        onStatusChange: setImportStatus,
      });

      const variants: TemplateVariant[] = imported.templates?.length
        ? imported.templates
        : imported.template
          ? [{ id: imported.template, title: imported.title || preset.title, ratio: undefined }]
          : [];

      if (variants.length > 1) {
        for (const variant of variants) {
          saveTemplateSourceUrl(variant.id, preset.link);
        }
        setResult({
          kind: 'template',
          title: imported.title || preset.title,
          templates: variants,
        });
        return;
      }

      const targetId = variants[0]?.id || imported.template || existing?.id;
      if (!targetId) {
        throw new Error('Template gagal dimuat.');
      }
      saveTemplateSourceUrl(targetId, preset.link);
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
      setImportStatus(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void handleResolve();
  };

  const buttonLabel =
    stage === 'importing'
      ? 'Menyiapkan…'
      : queueStatus && queueStatus.position > 0
        ? `Antrean #${queueStatus.position}`
        : 'Mencari…';

  const stageLabel =
    importStatus ||
    (stage === 'importing'
      ? 'Membuka template dan menyiapkan editor…'
      : stage === 'searching'
        ? 'Memindai video untuk preset CapCut & Alight Motion…'
        : '');

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative overflow-hidden bg-[var(--anime-night)]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[340px] bg-[radial-gradient(ellipse_65%_70%_at_50%_0%,rgba(225,29,72,0.13),transparent_72%)]"
      />
      <div className="relative mx-auto max-w-[1248px] px-4 pb-6 pt-8 sm:px-6 sm:pb-7 sm:pt-12">
        <div className="grid grid-cols-1 items-center gap-9 lg:grid-cols-12 lg:gap-12">
          {/* Left: TypeGarden headline + clean link resolver */}
          <div className="min-w-0 lg:col-span-7">
            <TypeGarden />

            <form onSubmit={handleSubmit} className="mt-7 sm:mt-8">
              <label
                htmlFor="video-link-input"
                className="mb-2.5 block text-[15px] font-bold tracking-tight text-[var(--anime-ink)] sm:text-base"
              >
                Bikin template dari link
              </label>

              <div
                className={`relative overflow-hidden rounded-2xl border bg-[var(--anime-paper)] p-3 transition-colors sm:p-3.5 ${
                  busy
                    ? 'border-[var(--anime-accent-ink)]'
                    : 'border-[var(--anime-rule)] focus-within:border-[var(--anime-accent-ink)]'
                }`}
              >
                {busy && <span className="viaa-sweep" aria-hidden="true" />}

                <div className="flex min-h-[48px] items-center gap-3 px-2">
                  <Link2
                    className="h-[18px] w-[18px] shrink-0 text-[var(--anime-muted)]"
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
                    placeholder="Tempel link video atau template..."
                    aria-label="Tautan template atau video"
                    aria-describedby="resolver-hint"
                    className="h-[46px] w-full min-w-0 bg-transparent text-[15px] text-[var(--anime-ink)] placeholder:text-[var(--anime-muted)] focus:outline-none"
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
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--anime-muted)] transition-colors hover:bg-[var(--anime-raised)] hover:text-[var(--anime-ink)]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <motion.button
                  type="submit"
                  disabled={busy}
                  whileTap={reduceMotion || busy ? undefined : { scale: 0.985 }}
                  transition={{ duration: 0.12 }}
                  className="mt-2.5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--anime-mint)] px-6 text-[15px] font-bold tracking-tight text-[var(--anime-mint-dark)] transition-colors hover:bg-[var(--anime-mint-hover)] disabled:cursor-progress"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span className="tabular-nums">{buttonLabel}</span>
                    </>
                  ) : (
                    <span>Buat template</span>
                  )}
                </motion.button>
              </div>

              <p
                id="resolver-hint"
                className="mx-auto mt-3.5 max-w-md text-center text-[12.5px] leading-relaxed text-[var(--anime-muted)] sm:text-[13px]"
              >
                Bisa dari link CapCut, Alight Motion, atau video TikTok &amp; YouTube yang ada link
                templatenya.
              </p>
            </form>

            {stageLabel && (
              <p
                aria-live="polite"
                className="mt-2 text-center text-xs text-[var(--anime-secondary)]"
              >
                {stageLabel}
              </p>
            )}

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
                            {(templateId || result.data.post?.cover) && (
                              <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded border border-[var(--anime-rule)] bg-[var(--anime-raised)]">
                                <TemplateCover
                                  src={
                                    templateId
                                      ? getTemplateCoverUrl(templateId)
                                      : (result.data.post?.cover as string)
                                  }
                                  fallbackSrc={templateId ? result.data.post?.cover : undefined}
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

          {/* Right: mascot framed cleanly on mobile and desktop */}
          <div className="lg:col-span-5">
            <figure className="mx-auto flex w-full max-w-[235px] flex-col items-center rounded-2xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-4 pb-3 pt-3 sm:max-w-[280px] lg:ml-auto lg:mr-0 lg:max-w-[330px] lg:px-5 lg:pb-4 lg:pt-3.5">
              <figcaption className="flex w-full items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--anime-muted)] sm:text-[10.5px]">
                <span>Maskot</span>
                <span className="text-[var(--anime-rose-ink)]">Aomi</span>
              </figcaption>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/mascot/aomi-complete.webp"
                alt="Maskot Aomi berjaket dengan pita pink"
                width={410}
                height={615}
                className="aomi-mascot-mask mt-1.5 h-[205px] w-auto select-none object-contain sm:h-[250px] lg:mt-2 lg:h-[320px]"
              />
            </figure>
          </div>
        </div>

        <div aria-hidden="true" className="mt-8 flex items-center gap-4 sm:mt-10">
          <div className="h-px flex-1 bg-[var(--anime-rule)]" />
          <span className="font-mono text-[11px] uppercase tracking-[0.24em] text-[var(--anime-muted)]">
            ATAU
          </span>
          <div className="h-px flex-1 bg-[var(--anime-rule)]" />
        </div>
      </div>
    </section>
  );
}
