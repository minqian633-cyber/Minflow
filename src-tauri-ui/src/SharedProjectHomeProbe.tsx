import { useMemo } from "react";
import ProjectHome from "../../src/components/workflow/ProjectHome";
import type { WorkflowNavigation } from "../../src/components/workflow/workflow-navigation";

type SharedProjectHomeProbeProps = {
  open: boolean;
  onClose: () => void;
};

// This probe keeps the real shared ProjectHome in the Tauri/Vite bundle without
// making it the default desktop screen yet.
export default function SharedProjectHomeProbe({ open, onClose }: SharedProjectHomeProbeProps) {
  const navigation = useMemo<WorkflowNavigation>(
    () => ({
      push: (href) => {
        window.history.pushState(null, "", href);
        window.dispatchEvent(new PopStateEvent("popstate"));
      },
      back: onClose,
    }),
    [onClose]
  );

  if (!open) {
    return null;
  }

  return <ProjectHome variant="canvas-overlay" onBack={onClose} navigation={navigation} />;
}
