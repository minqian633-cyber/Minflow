import path from "node:path";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { getMinflowDataRoot } from "@/lib/minflow-data-root";

export function getCodexSidecarWorkspaceDir(projectId: string) {
  return path.join(getMinflowDataRoot(), "codex-sidecar", assertSafeCanvasProjectId(projectId), "workspace");
}
