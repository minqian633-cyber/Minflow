import CanvasProjectPageClient from "./CanvasProjectPageClient";

type CanvasProjectPageProps = {
  params: Promise<{
    projectId: string;
  }>;
  searchParams: Promise<{
    projectHome?: string | string[];
  }>;
};

export default async function CanvasProjectPage({ params, searchParams }: CanvasProjectPageProps) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  const projectHomeValue = Array.isArray(query.projectHome) ? query.projectHome[0] : query.projectHome;

  return (
    <CanvasProjectPageClient
      projectId={decodeURIComponent(projectId)}
      initialProjectHomeOpen={projectHomeValue === "1"}
    />
  );
}
