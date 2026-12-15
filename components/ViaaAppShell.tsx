'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import type { CatalogKind } from '@/lib/api/videoMetadata';
import type { TemplateSummary } from '@/lib/api/types';
import { TopNav } from './TopNav';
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

  const handleFocusResolver = () => {
    if (activeTemplateId) {
      setActiveTemplateId(null);
      router.push('/');
      setTimeout(() => resolverInputRef.current?.focus(), 100);
    } else {
      resolverInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      resolverInputRef.current?.focus();
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#09090a]">
      <TopNav
        activeFilter={kind}
        onFilterChange={(k) => {
          setKind(k);
          if (activeTemplateId) {
            setActiveTemplateId(null);
            router.push('/');
          }
        }}
        onFocusResolver={handleFocusResolver}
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

              <div className="mx-auto max-w-[1380px] px-4 sm:px-6 pt-8">
                <div className="flex items-center gap-4 text-xs font-mono text-zinc-500">
                  <div className="h-px flex-1 bg-white/10" />
                  <span>OR</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>
              </div>

              <TemplateCatalog
                kind={kind}
                onKindChange={setKind}
                onSelectTemplate={handleSelectTemplate}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-white/10 bg-[#09090a] py-8">
        <div className="mx-auto max-w-[1380px] px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-400">
          <div>
            <span className="font-semibold text-white">viaa</span>
            <span className="mx-2 text-zinc-600">·</span>
            <span>CapCut templates and Alight Motion presets via TemplateViral API.</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/docs" className="hover:text-white transition-colors">
              API Architecture
            </Link>
            <span className="font-mono text-zinc-500">CAPCUT · ALIGHT MOTION</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
