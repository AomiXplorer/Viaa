import { ViaaAppShell } from '@/components/ViaaAppShell';
import type { CatalogKind } from '@/lib/api/videoMetadata';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ app?: string; t?: string }>;
}) {
  const params = await searchParams;
  const kind: CatalogKind =
    params.app === 'alight-motion' || params.app === 'capcut' ? params.app : 'all';

  return <ViaaAppShell initialKind={kind} initialTemplateId={params.t || null} />;
}
