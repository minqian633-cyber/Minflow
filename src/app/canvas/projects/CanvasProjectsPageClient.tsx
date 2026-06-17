"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import ProjectHome from "@/components/workflow/ProjectHome";
import type { WorkflowNavigation } from "@/components/workflow/workflow-navigation";

// Next.js owns SPA navigation on the web route; shared workflow components only
// receive the narrow navigation contract.
export default function CanvasProjectsPageClient() {
  const router = useRouter();
  const navigation = useMemo<WorkflowNavigation>(
    () => ({
      push: (href) => router.push(href),
      back: () => router.back(),
    }),
    [router]
  );

  return <ProjectHome navigation={navigation} />;
}
