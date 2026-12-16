'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import type { CatalogKind } from '@/lib/api/videoMetadata';
import type { TemplateSummary } from '@/lib/api/types';
import { AOMIX_WHATSAPP_URL, TopNav } from './TopNav';
import { LinkResolverHero } from './LinkResolverHero';
import { TemplateCatalog } from './TemplateCatalog';
import { TemplateEditorStudio } from './TemplateEditorStudio';
import { Reveal } from './Reveal';

interface ViaaAppShellProps {
  initialKind?: CatalogKind;
  initialTemplateId?: string | null;
}

export function ViaaAppShell({
  initialKind = 'all',
  initialTemplateId = null,
}: ViaaAppShellProps) {
  const router = useRouter();
  const resolverInputRef = useRef<HTMLInputElement | null>(null);
  const [kind, setKind] = useState<CatalogKind>(initialKind);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(
    initialTemplateId,
  );

  const handleOpenTemplate = (id: string) => {
    setActiveTemplateId(id);
    router.push(`/t/${encodeURIComponent(id)}`);
  };

  const handleSelectTemplate = (tpl: TemplateSummary) => {
    handleOpenTemplate(tpl.id);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--anime-night)] text-[var(--anime-ink)]">
      <TopNav
        activeFilter={kind}
        onFilterChange={(k) => {
          setKind(k);
          if (activeTemplateId) {
            setActiveTemplateId(null);
            router.push('/');
          }
        }}
      />

      <main className="flex-1">
        <AnimatePresence mode="wait">
          {activeTemplateId ? (
            <motion.div
              key={`studio-${activeTemplateId}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.16 }}
            >
              <TemplateEditorStudio
                templateId={activeTemplateId}
                onClose={() => {
                  setActiveTemplateId(null);
                  router.push('/');
                }}
              />
            </motion.div>
          ) : (
            <motion.div
              key="catalog-home"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              <LinkResolverHero
                inputRef={resolverInputRef}
                onOpenTemplate={handleOpenTemplate}
              />

              <TemplateCatalog
                kind={kind}
                onKindChange={setKind}
                onSelectTemplate={handleSelectTemplate}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-[var(--anime-rule)] bg-[var(--anime-paper)]">
        <Reveal y={10} className="mx-auto max-w-[1248px] px-4 py-7 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/mascot/aomi-avatar.webp"
                alt="Aomi"
                width={32}
                height={32}
                className="h-8 w-8 rounded-full border border-[var(--anime-rule)] object-cover"
              />
              <div className="leading-tight">
                <p className="text-sm font-semibold text-[var(--anime-ink)]">viaa</p>
                <p className="text-[11px] text-[var(--anime-muted)]">
                  Template studio · data dari TemplateViral
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-[var(--anime-muted)]">
              <Link
                href="/docs"
                className="font-semibold text-[var(--anime-secondary)] transition-colors hover:text-[var(--anime-accent-ink)]"
              >
                Dokumentasi API
              </Link>
              <a
                href={AOMIX_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--anime-rule)] px-3 py-1.5 font-semibold text-[var(--anime-ink)] transition-colors hover:border-[var(--anime-accent-ink)] hover:text-[var(--anime-accent-ink)]"
              >
                <span>Credit: AomiX</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </Reveal>
      </footer>
    </div>
  );
}
