import WorkflowCanvas from "@/components/workflow/WorkflowCanvas";

type CanvasProjectPageProps = {
  params: Promise<{
    projectId: string;
  }>;
};

export default async function CanvasProjectPage({ params }: CanvasProjectPageProps) {
  const { projectId } = await params;

  return <WorkflowCanvas projectId={decodeURIComponent(projectId)} />;
}
