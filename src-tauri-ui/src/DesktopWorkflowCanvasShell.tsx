import { useMemo } from "react";
import WorkflowCanvas from "../../src/components/workflow/WorkflowCanvas";
import type { WorkflowNavigation } from "../../src/components/workflow/workflow-navigation";

type DesktopWorkflowCanvasShellProps = {
  projectId?: string;
  initialProjectHomeOpen?: boolean;
  onBackToProjects: () => void;
  onOpenProjectRoute: (href: string) => void;
};

// Desktop-only route host for the shared WorkflowCanvas. The canvas logic stays
// in the shared component; this shell only translates Next-style routes.
export default function DesktopWorkflowCanvasShell({
  projectId,
  initialProjectHomeOpen = false,
  onBackToProjects,
  onOpenProjectRoute,
}: DesktopWorkflowCanvasShellProps) {
  const navigation = useMemo<WorkflowNavigation>(
    () => ({
      push: onOpenProjectRoute,
      back: onBackToProjects,
    }),
    [onBackToProjects, onOpenProjectRoute]
  );

  return <WorkflowCanvas projectId={projectId} initialProjectHomeOpen={initialProjectHomeOpen} navigation={navigation} />;
}
