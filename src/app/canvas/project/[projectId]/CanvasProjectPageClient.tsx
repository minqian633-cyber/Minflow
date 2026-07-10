"use client";

import { useCallback, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import WorkflowCanvas from "@/components/workflow/WorkflowCanvas";
import { rememberLastOpenedCanvasProjectId } from "@/components/workflow/canvas-persistence/canvas-startup-project";
import type { WorkflowNavigation } from "@/components/workflow/workflow-navigation";

type CanvasProjectPageClientProps = {
  projectId: string;
  initialProjectHomeOpen?: boolean;
};

// This wrapper keeps Next.js routing at the app boundary instead of inside the
// shared canvas modules that Tauri will eventually import directly.
export default function CanvasProjectPageClient({ projectId, initialProjectHomeOpen = false }: CanvasProjectPageClientProps) {
  const router = useRouter();
  const navigation = useMemo<WorkflowNavigation>(
    () => ({
      push: (href) => router.push(href),
      back: () => router.back(),
    }),
    [router]
  );

  useEffect(() => {
    rememberLastOpenedCanvasProjectId(projectId);
  }, [projectId]);

  const syncProjectHomeRoute = useCallback(
    (open: boolean) => {
      if (open === initialProjectHomeOpen) return;

      const projectRoute = `/canvas/project/${encodeURIComponent(projectId)}`;
      router.replace(open ? `${projectRoute}?projectHome=1` : projectRoute, { scroll: false });
    },
    [initialProjectHomeOpen, projectId, router]
  );

  return (
    <WorkflowCanvas
      projectId={projectId}
      initialProjectHomeOpen={initialProjectHomeOpen}
      navigation={navigation}
      onProjectHomeOpenChange={syncProjectHomeRoute}
    />
  );
}
