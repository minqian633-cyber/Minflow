"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  createCanvasProject,
  migrateLocalCanvasProjectsToServer,
  readCanvasProjects,
  readCanvasProjectsFromServer,
  readProjectDocument,
  saveProjectDocumentToServer,
} from "@/components/workflow/project-storage";
import {
  readLastOpenedCanvasProjectId,
  resolveCanvasStartupProjectId,
} from "@/components/workflow/canvas-persistence/canvas-startup-project";

function buildStartupProjectRoute(projectId: string) {
  return `/canvas/project/${encodeURIComponent(projectId)}?projectHome=1`;
}

export default function CanvasLaunchPageClient() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    async function openDesktopStartPage() {
      const localProjects = readCanvasProjects();
      let projects = localProjects;

      try {
        const serverProjects = await readCanvasProjectsFromServer();
        projects = (await migrateLocalCanvasProjectsToServer(serverProjects)).projects;
      } catch (error) {
        console.warn("[canvas-launch] failed to load project files; using browser backup", error);
      }

      let projectId = resolveCanvasStartupProjectId(projects, readLastOpenedCanvasProjectId());

      if (!projectId) {
        const project = createCanvasProject("未命名项目");
        projectId = project.id;
        const document = readProjectDocument(project.id);

        if (document) {
          await saveProjectDocumentToServer(project.id, document, project).catch((error) => {
            console.warn("[canvas-launch] failed to persist the startup project", error);
          });
        }
      }

      if (!cancelled) {
        router.replace(buildStartupProjectRoute(projectId));
      }
    }

    void openDesktopStartPage().catch((error) => {
      console.warn("[canvas-launch] failed to resolve the startup project", error);
      if (!cancelled) router.replace("/canvas/projects");
    });

    return () => {
      cancelled = true;
    };
  }, [router]);

  return <main className="min-h-screen bg-[var(--mf-canvas-bg,#05070a)]" aria-label="正在打开 Minflow" />;
}
