import { ViaaAppShell } from '@/components/ViaaAppShell';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function TemplateStudioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViaaAppShell initialTemplateId={id} />;
}
