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
        setError(err instanceof Error ? err.message : 'Gagal memuat daftar template.');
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
      className="mx-auto max-w-[1248px] px-4 sm:px-6 py-8 sm:py-10"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[var(--anime-rule)]">
        <h2 id="catalog-heading" className="text-xl sm:text-2xl font-semibold text-[var(--anime-ink)]">
          Template Siap Pakai
        </h2>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Segmented filter control */}
          <div
            role="tablist"
            aria-label="Filter template"
            className="inline-flex items-center rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-1"
          >
            {(
              [
                { id: 'all', label: 'Semua' },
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
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[var(--anime-mint)] text-[var(--anime-mint-dark)]'
                      : 'text-[var(--anime-muted)] hover:text-[var(--anime-ink)]'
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
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--anime-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari template…"
              aria-label="Cari template"
              className="w-full sm:w-56 min-h-[40px] rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] py-2 pl-9 pr-3 text-xs text-[var(--anime-ink)] placeholder:text-[var(--anime-muted)] focus:border-[var(--anime-accent-ink)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="mt-6 flex items-center justify-between gap-4 rounded-lg border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] px-4 py-3 text-sm text-[var(--anime-error)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog(null, false)}
            className="rounded-md border border-[var(--anime-error)]/40 px-3 py-1 text-xs font-semibold cursor-pointer"
          >
            Coba lagi
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading ? (
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[9/14] w-full animate-pulse rounded-lg bg-[var(--anime-paper)] border border-[var(--anime-rule)]" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-[var(--anime-paper)]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--anime-paper)]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-10 text-center">
          <Film className="mx-auto h-7 w-7 text-[var(--anime-muted)]" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-[var(--anime-ink)]">Template tidak ditemukan</p>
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
                    aria-label={`Buka ${tpl.title}, ${tpl.slots} foto, ${formatDuration(tpl.duration_s)}`}
                    className="relative aspect-[9/14] w-full overflow-hidden rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] text-left transition-colors duration-150 group-hover:border-[var(--anime-accent-ink)] cursor-pointer"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getTemplateCoverUrl(tpl.id, tpl.preview_v)}
                      alt={tpl.title}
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
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/30 to-transparent"
                    />
                    <div className="pointer-events-none absolute inset-x-2.5 bottom-2 flex items-center justify-between text-[11px] font-mono text-white tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="h-3 w-3 text-[#A9E2D5]" aria-hidden="true" />
                        {tpl.slots}
                      </span>
                      <span>{formatDuration(tpl.duration_s)}</span>
                    </div>
                  </button>

                  <h3 className="mt-2 text-sm font-semibold text-[var(--anime-ink)] truncate">
                    {tpl.title}
                  </h3>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--anime-muted)]">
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
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] px-5 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:bg-[var(--anime-raised)] disabled:opacity-60 cursor-pointer"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Memuat…</span>
                  </>
                ) : (
                  <span>Muat lebih banyak</span>
                )}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
