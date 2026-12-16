'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';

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

  const linkClass = (active: boolean) =>
    `whitespace-nowrap shrink-0 border-b-2 pb-1.5 pt-1 text-[13px] font-semibold transition-colors sm:text-sm ${
      active
        ? 'border-[var(--anime-accent-ink)] text-[var(--anime-ink)]'
        : 'border-transparent text-[var(--anime-muted)] hover:text-[var(--anime-ink)]'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--anime-rule)] bg-[var(--anime-night)]">
      <div className="mx-auto flex h-16 max-w-[1248px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-lg font-semibold tracking-tight text-[var(--anime-ink)] sm:text-xl"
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
          <span
            aria-hidden="true"
            className="hidden font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--anime-muted)] lg:inline"
          >
            studio
          </span>
        </Link>

        <nav
          aria-label="Navigasi utama"
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-5 overflow-x-auto sm:gap-7"
        >
          <Link
            href="/"
            onClick={(e) => handleNavFilter('all', e)}
            className={linkClass(!isDocs && (activeFilter === 'all' || !activeFilter))}
          >
            Semua
          </Link>
          <Link
            href="/?app=alight-motion"
            onClick={(e) => handleNavFilter('alight-motion', e)}
            className={linkClass(!isDocs && activeFilter === 'alight-motion')}
          >
            Alight Motion
          </Link>
          <Link
            href="/?app=capcut"
            onClick={(e) => handleNavFilter('capcut', e)}
            className={linkClass(!isDocs && activeFilter === 'capcut')}
          >
            CapCut
          </Link>
          <Link href="/docs" className={linkClass(isDocs)}>
            API
          </Link>
        </nav>

        <a
          href={AOMIX_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Credit AomiX — buka saluran WhatsApp"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[var(--anime-rule)] bg-[var(--anime-paper)] px-2.5 text-xs font-semibold text-[var(--anime-ink)] transition-colors hover:border-[var(--anime-accent-ink)] hover:text-[var(--anime-accent-ink)] sm:px-3.5"
        >
          <span className="hidden sm:inline">AomiX</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </header>
  );
}
