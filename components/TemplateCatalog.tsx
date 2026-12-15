'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, Image as ImageIcon, Loader2, Film, AlertCircle } from 'lucide-react';
import {
  fetchTemplatesCatalog,
  getTemplateCoverUrl,
  getTemplatePreviewVideoUrl,
  type CatalogKind,
} from '@/lib/api/videoMetadata';
import type { TemplateSummary } from '@/lib/api/types';

interface TemplateCatalogProps {
  kind: CatalogKind;
  onKindChange: (kind: CatalogKind) => void;
  onSelectTemplate: (template: TemplateSummary) => void;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function TemplateCatalog({
  kind,
  onKindChange,
  onSelectTemplate,
}: TemplateCatalogProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [items, setItems] = useState<TemplateSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ all: number; ai: number; mine: number }>({
    all: 0,
    ai: 0,
    mine: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [seed] = useState<number>(() => Math.floor(Math.random() * 1_000_000_000));

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 280);
    return () => clearTimeout(t);
  }, [query]);

  const loadCatalog = useCallback(
    async (cursor: string | null = null, append = false, signal?: AbortSignal) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await fetchTemplatesCatalog({
          kind,
          query: debouncedQuery,
          cursor,
          seed,
          signal,
        });
        setItems((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
        setNextCursor(res.next || null);
        if (res.counts) setCounts(res.counts);
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load templates from reference API.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [kind, debouncedQuery, seed],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    queueMicrotask(() => {
      if (!ctrl.signal.aborted) {
        void loadCatalog(null, false, ctrl.signal);
      }
    });
    return () => ctrl.abort();
  }, [loadCatalog]);

  return (
    <section
      aria-labelledby="catalog-heading"
      className="mx-auto max-w-[1380px] px-4 sm:px-6 py-10 sm:py-12"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          <h2 id="catalog-heading" className="text-xl sm:text-2xl font-bold text-white">
            Use a ready-made template
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Select any template, upload and frame your photos, and export the MP4.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Segmented filter control */}
          <div
            role="tablist"
            aria-label="Template engine filter"
            className="inline-flex items-center rounded-lg border border-white/10 bg-[#121215] p-1"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'alight-motion', label: 'Alight Motion' },
                { id: 'capcut', label: 'CapCut' },
              ] as const
            ).map((tab) => {
              const selected = kind === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onKindChange(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[#d4ff2b] text-[#09090a] font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'all' && counts.all > 0 ? (
                    <span className="ml-1.5 font-mono text-[11px] opacity-75 tabular-nums">
                      {counts.all}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Search box */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, song, preset…"
              aria-label="Search templates"
              className="w-full sm:w-64 rounded-lg border border-white/12 bg-[#121215] py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#d4ff2b] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-950/25 px-4 py-3 text-sm text-red-200"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog(null, false)}
            className="rounded-md border border-red-400/40 px-3 py-1 text-xs font-medium hover:bg-red-500/15 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading ? (
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[9/14] w-full animate-pulse rounded-xl bg-white/6 border border-white/8" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-white/6" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-white/5" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-white/10 bg-[#121215] p-10 text-center">
          <Film className="mx-auto h-8 w-8 text-zinc-500" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-white">No matching templates</p>
          <p className="mt-1 text-xs text-zinc-400">
            Try clearing your search filter or paste a direct TikTok / CapCut / Alight Motion link above.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
            {items.map((tpl) => {
              const isHovered = hoveredId === tpl.id;
              return (
                <article key={tpl.id} className="group flex flex-col">
                  <button
                    type="button"
                    onClick={() => onSelectTemplate(tpl)}
                    onMouseEnter={() => setHoveredId(tpl.id)}
                    onMouseLeave={() => setHoveredId((cur) => (cur === tpl.id ? null : cur))}
                    aria-label={`Open ${tpl.title}, ${tpl.slots} photos, ${formatDuration(tpl.duration_s)}`}
                    className="relative aspect-[9/14] w-full overflow-hidden rounded-xl border border-white/10 bg-[#121215] text-left transition-transform duration-150 group-hover:border-[#d4ff2b]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4ff2b] cursor-pointer"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getTemplateCoverUrl(tpl.id, tpl.preview_v)}
                      alt={`${tpl.title} preview`}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    {isHovered && tpl.preview && (
                      <video
                        src={getTemplatePreviewVideoUrl(tpl.id, {
                          previewVersion: tpl.preview_v,
                          av1: tpl.preview_av1,
                        })}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
                    />
                    <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between text-[11px] font-mono text-zinc-100 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="h-3 w-3 text-[#d4ff2b]" aria-hidden="true" />
                        {tpl.slots}
                      </span>
                      <span>{formatDuration(tpl.duration_s)}</span>
                    </div>
                  </button>

                  <h3 className="mt-2.5 text-sm font-semibold text-white truncate">
                    {tpl.title}
                  </h3>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                    <span>{tpl.app === 'alight-motion' ? 'Alight Motion' : 'CapCut'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{tpl.ratio}</span>
                  </div>
                </article>
              );
            })}
          </div>

          {nextCursor && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadCatalog(nextCursor, true)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/14 bg-[#121215] px-5 py-2.5 text-xs font-semibold text-white hover:border-[#d4ff2b] disabled:opacity-60 cursor-pointer"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Loading more…</span>
                  </>
                ) : (
                  <span>Load more templates</span>
                )}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
