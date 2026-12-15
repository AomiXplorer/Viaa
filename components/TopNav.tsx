'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

export const AOMIX_WHATSAPP_URL = 'https://whatsapp.com/channel/0029Vb8AgskLY6dCvnTjxU3c';

interface TopNavProps {
  activeFilter?: 'all' | 'alight-motion' | 'capcut';
  onFilterChange?: (kind: 'all' | 'alight-motion' | 'capcut') => void;
}

export function TopNav({ activeFilter, onFilterChange }: TopNavProps) {
  const pathname = usePathname();
  const isDocs = pathname === '/docs';

  const handleNavFilter = (kind: 'all' | 'alight-motion' | 'capcut', e: React.MouseEvent) => {
    if (pathname === '/' && onFilterChange) {
      e.preventDefault();
      onFilterChange(kind);
    }
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[var(--anime-rule)] bg-[var(--anime-night)]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1248px] items-center justify-between gap-6 px-4 sm:px-6">
        {/* Zone 1: Brand mark */}
        <Link
          href="/"
          className="flex items-center gap-2.5 text-xl font-semibold tracking-tight text-[var(--anime-ink)] whitespace-nowrap shrink-0"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/aomi-mark.webp"
            alt=""
            width={34}
            height={34}
            className="h-8 w-8 object-contain"
          />
          <span>viaa</span>
        </Link>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-7 text-sm font-semibold"
        >
          <Link
            href="/"
            onClick={(e) => handleNavFilter('all', e)}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              !isDocs && (activeFilter === 'all' || !activeFilter)
                ? 'text-[var(--anime-accent-ink)] border-[var(--anime-accent-ink)]'
                : 'text-[var(--anime-muted)] border-transparent hover:text-[var(--anime-ink)]'
            }`}
          >
            Semua
          </Link>
          <Link
            href="/?app=alight-motion"
            onClick={(e) => handleNavFilter('alight-motion', e)}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              !isDocs && activeFilter === 'alight-motion'
                ? 'text-[var(--anime-accent-ink)] border-[var(--anime-accent-ink)]'
                : 'text-[var(--anime-muted)] border-transparent hover:text-[var(--anime-ink)]'
            }`}
          >
            Alight Motion
          </Link>
          <Link
            href="/?app=capcut"
            onClick={(e) => handleNavFilter('capcut', e)}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              !isDocs && activeFilter === 'capcut'
                ? 'text-[var(--anime-accent-ink)] border-[var(--anime-accent-ink)]'
                : 'text-[var(--anime-muted)] border-transparent hover:text-[var(--anime-ink)]'
            }`}
          >
            CapCut
          </Link>
          <Link
            href="/docs"
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              isDocs
                ? 'text-[var(--anime-accent-ink)] border-[var(--anime-accent-ink)]'
                : 'text-[var(--anime-muted)] border-transparent hover:text-[var(--anime-ink)]'
            }`}
          >
            API
          </Link>
        </nav>

        {/* Zone 3: Theme switcher + AomiX credit button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <ThemeToggle />
          <a
            href={AOMIX_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Credit AomiX — Buka saluran WhatsApp"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--anime-mint)] border border-[var(--anime-mint)] px-3.5 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] hover:border-[var(--anime-mint-hover)] transition-colors whitespace-nowrap shrink-0"
          >
            <span>AomiX</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </header>
  );
}
