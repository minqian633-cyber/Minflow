import type { CanvasProjectMeta } from "../project-storage";

const LAST_OPENED_CANVAS_PROJECT_KEY = "minflow:last-opened-canvas-project";

export function readLastOpenedCanvasProjectId(): string | null {
  if (typeof localStorage === "undefined") return null;

  try {
    return localStorage.getItem(LAST_OPENED_CANVAS_PROJECT_KEY)?.trim() || null;
  } catch {
    return null;
  }
}

export function rememberLastOpenedCanvasProjectId(projectId: string) {
  if (typeof localStorage === "undefined" || !projectId.trim()) return;

  try {
    localStorage.setItem(LAST_OPENED_CANVAS_PROJECT_KEY, projectId);
  } catch {
    // A blocked localStorage must not prevent the project from opening.
  }
}

export function resolveCanvasStartupProjectId(
  projects: CanvasProjectMeta[],
  lastOpenedProjectId: string | null
): string | null {
  if (lastOpenedProjectId && projects.some((project) => project.id === lastOpenedProjectId)) {
    return lastOpenedProjectId;
  }

  return projects[0]?.id ?? null;
}
