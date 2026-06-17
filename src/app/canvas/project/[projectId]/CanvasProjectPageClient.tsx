"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import WorkflowCanvas from "@/components/workflow/WorkflowCanvas";
import type { WorkflowNavigation } from "@/components/workflow/workflow-navigation";

type CanvasProjectPageClientProps = {
  projectId: string;
};

// This wrapper keeps Next.js routing at the app boundary instead of inside the
// shared canvas modules that Tauri will eventually import directly.
export default function CanvasProjectPageClient({ projectId }: CanvasProjectPageClientProps) {
  const router = useRouter();
  const navigation = useMemo<WorkflowNavigation>(
    () => ({
      push: (href) => router.push(href),
      back: () => router.back(),
    }),
    [router]
  );

  return <WorkflowCanvas projectId={projectId} navigation={navigation} />;
}
