'use client';

import { useState, type RefObject } from 'react';
import {
  Link2,
  Loader2,
  ArrowRight,
  AlertCircle,
  ExternalLink,
  Sparkles,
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
      setError(check.error || 'Invalid URL.');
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
        setError(
          'No CapCut or Alight Motion preset link was found in this video’s caption, replies, or bio.',
        );
      }
      setResolved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve link.');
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
        throw new Error('Template import succeeded without returning a template ID.');
      }
      onOpenTemplate(targetId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not open this preset in the editor.',
      );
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
      className="relative border-b border-white/10 bg-[#09090a] py-12 sm:py-16"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 text-center">
        <h1
          id="hero-heading"
          className="mx-auto max-w-3xl text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1] text-balance"
        >
          Use <span className="text-[#d4ff2b]">viral templates</span> with your own photos
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm sm:text-base text-zinc-400">
          Paste any TikTok, YouTube, CapCut, or Alight Motion share link to resolve the preset,
          swap in your photos, adjust crop &amp; framing, and export a crisp MP4.
        </p>

        {/* Link resolver form */}
        <form onSubmit={handleSubmit} className="mx-auto mt-8 max-w-2xl text-left">
          <label
            htmlFor="video-link-input"
            className="block text-xs font-medium text-zinc-300 mb-2"
          >
            Video or template link
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-xl border border-white/14 bg-[#121215] p-1.5 focus-within:border-[#d4ff2b] transition-colors">
            <div className="flex flex-1 items-center gap-2.5 px-3">
              <Link2 className="h-4 w-4 text-zinc-500 shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                id="video-link-input"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste a TikTok, CapCut, or Alight Motion link…"
                aria-label="Video or template link"
                className="w-full bg-transparent py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={resolving}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4ff2b] px-5 py-2.5 text-sm font-semibold text-[#09090a] hover:bg-[#e1ff66] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {resolving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {queueStatus && queueStatus.position > 0
                      ? `Queue #${queueStatus.position}`
                      : 'Resolving…'}
                  </span>
                </>
              ) : (
                <span>Create template</span>
              )}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
            <span>Works with TikTok, CapCut, Alight Motion &amp; YouTube links.</span>
            <button
              type="button"
              onClick={handleUseSample}
              disabled={resolving}
              className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-[#d4ff2b] transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Test sample link (vt.tiktok.com/ZSGPR3TK9)</span>
            </button>
          </div>
        </form>

        {/* Error state */}
        {error && (
          <div
            role="alert"
            className="mx-auto mt-5 flex max-w-2xl items-start gap-3 rounded-xl border border-red-500/30 bg-red-950/30 px-4 py-3 text-left text-sm text-red-200"
          >
            <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Resolved TikTok/Post + Preset Result */}
        {resolved && (
          <div
            data-testid="resolved-result-panel"
            className="mx-auto mt-6 max-w-2xl rounded-2xl border border-white/12 bg-[#121215] p-4 sm:p-5 text-left"
          >
            {resolved.post && (
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <span className="capitalize font-medium text-zinc-200">
                      {resolved.post.platform}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{resolved.post.author}</span>
                    {resolved.post.duration_s ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {resolved.post.duration_s}s
                        </span>
                      </>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm font-medium text-white line-clamp-2">
                    {resolved.post.title}
                  </p>
                </div>
                {resolved.post.url && (
                  <a
                    href={resolved.post.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    aria-label="View original video post"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:text-white shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}

            {resolved.presets?.length > 0 && (
              <div className="mt-4 space-y-3">
                <p className="text-xs font-medium text-zinc-400">
                  Detected template preset{resolved.presets.length > 1 ? 's' : ''}
                </p>
                {resolved.presets.map((preset) => {
                  const templateId = preset.existing_template?.id;
                  const isBusy = importingId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#09090a] p-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {templateId && (
                          <div className="h-14 w-10 overflow-hidden rounded-md bg-zinc-900 border border-white/10 shrink-0">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={getTemplateCoverUrl(templateId)}
                              alt={preset.title}
                              className="h-full w-full object-cover"
                            />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-white truncate">
                            {preset.title}
                          </h3>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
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
                            {preset.label && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{preset.label}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSelectPreset(preset)}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4ff2b] px-4 py-2 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Importing…</span>
                          </>
                        ) : (
                          <>
                            <span>Open in Editor</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {resolved.external_links && resolved.external_links.length > 0 && (
              <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                <span>Also found:</span>
                {resolved.external_links.map((ext, i) => (
                  <a
                    key={i}
                    href={ext.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 text-zinc-300 underline decoration-white/25 hover:text-white"
                  >
                    <span>{ext.host_label || 'External link'}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
