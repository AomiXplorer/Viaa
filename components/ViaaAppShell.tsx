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

      <footer className="border-t border-[var(--anime-rule)] bg-[var(--anime-paper)] py-6">
        <div className="mx-auto max-w-[1248px] px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--anime-muted)]">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/mascot/aomi-avatar.webp"
              alt="Aomi"
              width={28}
              height={28}
              className="h-7 w-7 rounded-full object-cover border border-[var(--anime-rule)]"
            />
            <span className="font-semibold text-[var(--anime-ink)]">viaa</span>
            <span aria-hidden="true">·</span>
            <Link href="/docs" className="hover:text-[var(--anime-accent-ink)] transition-colors">
              API
            </Link>
          </div>

          <a
            href={AOMIX_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-night)] px-4 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:border-[var(--anime-accent-ink)] hover:bg-[var(--anime-raised)] transition-colors"
          >
            <span>Credit: AomiX</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--anime-accent-ink)]" aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
}
