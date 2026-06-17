import CanvasProjectPageClient from "./CanvasProjectPageClient";

type CanvasProjectPageProps = {
  params: Promise<{
    projectId: string;
  }>;
};

export default async function CanvasProjectPage({ params }: CanvasProjectPageProps) {
  const { projectId } = await params;

  return <CanvasProjectPageClient projectId={decodeURIComponent(projectId)} />;
}
