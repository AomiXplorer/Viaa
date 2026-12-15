import { ViaaAppShell } from '@/components/ViaaAppShell';

export default async function TemplateStudioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViaaAppShell initialTemplateId={id} />;
}
