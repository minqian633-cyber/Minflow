import { useMemo } from "react";
import ProjectHome from "../../src/components/workflow/ProjectHome";
import type { WorkflowNavigation } from "../../src/components/workflow/workflow-navigation";

type SharedProjectHomeProbeProps = {
  open: boolean;
  onClose: () => void;
  onNavigateToProject?: (href: string) => void;
  variant?: "page" | "canvas-overlay";
};

// Tauri can render the shared ProjectHome before the full canvas route is wired.
// Callers may capture project navigation so unfinished routes do not masquerade as ready.
export default function SharedProjectHomeProbe({
  open,
  onClose,
  onNavigateToProject,
  variant = "canvas-overlay",
}: SharedProjectHomeProbeProps) {
  const navigation = useMemo<WorkflowNavigation>(
    () => ({
      push: (href) => {
        if (onNavigateToProject) {
          onNavigateToProject(href);
          return;
        }

        window.history.pushState(null, "", href);
        window.dispatchEvent(new PopStateEvent("popstate"));
      },
      back: onClose,
    }),
    [onClose, onNavigateToProject]
  );

  if (!open) {
    return null;
  }

  return <ProjectHome variant={variant} onBack={onClose} navigation={navigation} />;
}
