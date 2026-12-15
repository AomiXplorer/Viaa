'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Link2 } from 'lucide-react';

interface TopNavProps {
  activeFilter?: 'all' | 'alight-motion' | 'capcut';
  onFilterChange?: (kind: 'all' | 'alight-motion' | 'capcut') => void;
  onFocusResolver?: () => void;
}

export function TopNav({ activeFilter, onFilterChange, onFocusResolver }: TopNavProps) {
  const pathname = usePathname();
  const isDocs = pathname === '/docs';

  const handleNavFilter = (kind: 'all' | 'alight-motion' | 'capcut', e: React.MouseEvent) => {
    if (pathname === '/' && onFilterChange) {
      e.preventDefault();
      onFilterChange(kind);
    }
  };

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-white/10 bg-[#09090a]/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1380px] items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single text wordmark */}
        <Link
          href="/"
          className="flex items-center gap-2 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4ff2b] rounded-md"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#d4ff2b] text-[#09090a] text-xs font-extrabold"
          >
            V
          </span>
          <span>viaa</span>
        </Link>

        {/* Zone 2: 4 concise single-line text links */}
        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          <Link
            href="/"
            onClick={(e) => handleNavFilter('all', e)}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              !isDocs && (activeFilter === 'all' || !activeFilter)
                ? 'text-white border-[#d4ff2b]'
                : 'text-zinc-400 border-transparent hover:text-white'
            }`}
          >
            All templates
          </Link>
          <Link
            href="/?app=alight-motion"
            onClick={(e) => handleNavFilter('alight-motion', e)}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              !isDocs && activeFilter === 'alight-motion'
                ? 'text-white border-[#d4ff2b]'
                : 'text-zinc-400 border-transparent hover:text-white'
            }`}
          >
            Alight Motion
          </Link>
          <Link
            href="/?app=capcut"
            onClick={(e) => handleNavFilter('capcut', e)}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              !isDocs && activeFilter === 'capcut'
                ? 'text-white border-[#d4ff2b]'
                : 'text-zinc-400 border-transparent hover:text-white'
            }`}
          >
            CapCut
          </Link>
          <Link
            href="/docs"
            className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
              isDocs
                ? 'text-white border-[#d4ff2b]'
                : 'text-zinc-400 border-transparent hover:text-white'
            }`}
          >
            API Architecture
          </Link>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          {onFocusResolver ? (
            <button
              type="button"
              onClick={onFocusResolver}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d4ff2b] px-4 py-2 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Paste link</span>
            </button>
          ) : (
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg bg-[#d4ff2b] px-4 py-2 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Studio</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
