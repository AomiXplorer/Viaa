'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const sync = () => setDark(document.documentElement.dataset.theme === 'dark');
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const toggle = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('aomi-theme', next);
    } catch {
      // ignore storage failure
    }
    setDark(next === 'dark');
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
      aria-pressed={dark}
      title={dark ? 'Mode terang' : 'Mode gelap'}
      className="inline-flex h-10 w-10 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-paper)] text-xs font-semibold text-[var(--anime-ink)] hover:bg-[var(--anime-raised)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      {dark ? (
        <Sun className="h-4 w-4 text-[var(--anime-accent-ink)]" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-[var(--anime-accent-ink)]" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">{dark ? 'Terang' : 'Gelap'}</span>
    </button>
  );
}
