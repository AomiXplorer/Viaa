'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, Image as ImageIcon, Loader2, Film, AlertCircle, ArrowUpRight } from 'lucide-react';
import {
  fetchTemplatesCatalog,
  getTemplateCoverUrl,
  getTemplatePreviewVideoUrl,
  type CatalogKind,
} from '@/lib/api/videoMetadata';
import type { TemplateSummary } from '@/lib/api/types';
import { Reveal } from './Reveal';
import { TemplateCover } from './TemplateCover';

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

const TABS = [
  { id: 'all', label: 'Semua' },
  { id: 'alight-motion', label: 'Alight Motion' },
  { id: 'capcut', label: 'CapCut' },
] as const;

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
      className="mx-auto max-w-[1248px] px-4 py-10 sm:px-6 sm:py-12"
    >
      <Reveal>
        <div className="flex flex-col gap-5 border-b border-[var(--anime-rule)] pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.22em] text-[var(--anime-muted)]">
              Katalog
            </p>
            <h2
              id="catalog-heading"
              className="mt-1.5 text-xl font-semibold text-[var(--anime-ink)] sm:text-2xl"
            >
              Template siap pakai
            </h2>
            <p className="mt-1 text-[12.5px] text-[var(--anime-muted)]">
              {counts.all > 0
                ? `${counts.all} template terdaftar · klik untuk membuka editor foto`
                : 'Klik template untuk membuka editor foto dan ekspor MP4'}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div
              role="tablist"
              aria-label="Filter template"
              className="inline-flex items-center rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-1"
            >
              {TABS.map((tab) => {
                const selected = kind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onKindChange(tab.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--anime-mint)] text-[var(--anime-mint-dark)]'
                        : 'text-[var(--anime-muted)] hover:text-[var(--anime-ink)]'
                    }`}
                  >
                    {tab.label}
                    {tab.id === 'all' && counts.all > 0 ? (
                      <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-70">
                        {counts.all}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--anime-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari template…"
                aria-label="Cari template"
                className="h-10 w-full rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] pl-9 pr-3 text-xs text-[var(--anime-ink)] transition-colors placeholder:text-[var(--anime-muted)] focus:border-[var(--anime-accent-ink)] focus:outline-none sm:w-56"
              />
            </div>
          </div>
        </div>
      </Reveal>

      {error && (
        <div
          role="alert"
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] px-4 py-3 text-sm text-[var(--anime-error)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog(null, false)}
            className="rounded-md border border-[var(--anime-error)]/40 px-3 py-1 text-xs font-semibold"
          >
            Coba lagi
          </button>
        </div>
      )}

      {loading ? (
        <div
          aria-busy="true"
          aria-label="Memuat template"
          className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-5"
        >
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="flex flex-col">
              <div className="aspect-[9/14] w-full animate-pulse rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-raised)]" />
              <div className="mt-2.5 h-3.5 w-3/4 animate-pulse rounded bg-[var(--anime-raised)]" />
              <div className="mt-1.5 h-3 w-1/2 animate-pulse rounded bg-[var(--anime-raised)]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-10 text-center">
          <Film className="mx-auto h-7 w-7 text-[var(--anime-muted)]" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-[var(--anime-ink)]">
            Template tidak ditemukan
          </p>
          <p className="mt-1 text-xs text-[var(--anime-muted)]">
            Coba kata kunci lain, atau tempel tautan templatenya di kolom Cari.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-5">
            {items.map((tpl, index) => {
              const isHovered = hoveredId === tpl.id;
              return (
                <Reveal
                  key={tpl.id}
                  delay={Math.min(index, 8) * 0.035}
                  y={14}
                  className="group flex flex-col"
                >
                  <article className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => onSelectTemplate(tpl)}
                      onMouseEnter={() => setHoveredId(tpl.id)}
                      onMouseLeave={() => setHoveredId((cur) => (cur === tpl.id ? null : cur))}
                      onFocus={() => setHoveredId(tpl.id)}
                      onBlur={() => setHoveredId((cur) => (cur === tpl.id ? null : cur))}
                      aria-label={`Buka ${tpl.title}, ${tpl.slots} foto, ${formatDuration(tpl.duration_s)}`}
                      className="relative aspect-[9/14] w-full overflow-hidden rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] text-left transition-colors duration-150 hover:border-[var(--anime-accent-ink)] focus-visible:border-[var(--anime-accent-ink)]"
                    >
                      <TemplateCover
                        src={getTemplateCoverUrl(tpl.id, tpl.preview_v)}
                        alt={tpl.title}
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

                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/35 to-transparent"
                      />
                      <span className="pointer-events-none absolute inset-x-2.5 bottom-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-white">
                        <span className="inline-flex items-center gap-1">
                          <ImageIcon
                            className="h-3 w-3 text-[var(--anime-accent-ink)]"
                            aria-hidden="true"
                          />
                          {tpl.slots}
                        </span>
                        <span>{formatDuration(tpl.duration_s)}</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--anime-night)]/85 text-[var(--anime-ink)] transition-opacity duration-150 ${
                          isHovered ? 'opacity-100' : 'opacity-0'
                        }`}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </span>
                    </button>

                    <h3 className="mt-2.5 truncate text-sm font-semibold text-[var(--anime-ink)] transition-colors group-hover:text-[var(--anime-accent-ink)]">
                      {tpl.title}
                    </h3>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[var(--anime-muted)]">
                      <span>{tpl.app === 'alight-motion' ? 'Alight Motion' : 'CapCut'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{tpl.ratio}</span>
                    </div>
                  </article>
                </Reveal>
              );
            })}
          </div>

          {nextCursor && (
            <div className="mt-9 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadCatalog(nextCursor, true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-5 py-2 text-xs font-semibold text-[var(--anime-ink)] transition-colors hover:border-[var(--anime-accent-ink)] hover:text-[var(--anime-accent-ink)] disabled:opacity-60"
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
