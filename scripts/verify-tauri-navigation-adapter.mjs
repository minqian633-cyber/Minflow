import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

const projectHomeSource = readSource("src/components/workflow/ProjectHome.tsx");
const projectActionsSource = readSource("src/components/workflow/canvas-persistence/use-canvas-project-actions.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const overlaysSource = readSource("src/components/workflow/canvas-shell/CanvasOverlays.tsx");
const navigationSource = readSource("src/components/workflow/workflow-navigation.ts");
const projectsPageClientSource = readSource("src/app/canvas/projects/CanvasProjectsPageClient.tsx");
const projectPageClientSource = readSource("src/app/canvas/project/[projectId]/CanvasProjectPageClient.tsx");
const projectsPageSource = readSource("src/app/canvas/projects/page.tsx");
const projectPageSource = readSource("src/app/canvas/project/[projectId]/page.tsx");

for (const [label, source] of [
  ["ProjectHome", projectHomeSource],
  ["useCanvasProjectActions", projectActionsSource],
  ["WorkflowCanvas", workflowCanvasSource],
  ["CanvasOverlays", overlaysSource],
]) {
  assertNotIncludes(source, "next/navigation", `${label} shared module`);
}

assertIncludes(navigationSource, "export type WorkflowNavigation", "shared navigation contract");
assertIncludes(navigationSource, "pushWorkflowRoute", "shared push helper");
assertIncludes(navigationSource, "backWorkflowRoute", "shared back helper");

assertIncludes(projectHomeSource, "navigation?: WorkflowNavigation", "ProjectHome navigation prop");
assertIncludes(projectHomeSource, "pushWorkflowRoute(navigation", "ProjectHome project navigation");
assertIncludes(projectHomeSource, "backWorkflowRoute(navigation)", "ProjectHome back fallback");
assertIncludes(projectActionsSource, "navigation?: Pick<WorkflowNavigation, \"push\">", "project actions navigation prop");
assertIncludes(projectActionsSource, "pushWorkflowRoute(navigation", "project actions route helper");
assertIncludes(workflowCanvasSource, "navigation?: WorkflowNavigation", "WorkflowCanvas navigation prop");
assertIncludes(workflowCanvasSource, "projectNavigation={projectHomeNavigation}", "WorkflowCanvas passes guarded navigation to overlay");
assertIncludes(workflowCanvasSource, "setUncontrolledProjectHomeOpen(false);\n        navigation.push(href);", "WorkflowCanvas closes same-project overlay before navigation");
assertIncludes(overlaysSource, "projectNavigation?: WorkflowNavigation", "CanvasOverlays navigation prop");
assertIncludes(overlaysSource, "navigation={projectNavigation}", "CanvasOverlays passes navigation to ProjectHome");

assertIncludes(projectsPageClientSource, "useRouter", "projects page Next router wrapper");
assertIncludes(projectsPageClientSource, "ProjectHome navigation={navigation}", "projects page injects navigation");
assertIncludes(projectPageClientSource, "useRouter", "project page Next router wrapper");
assertIncludes(projectPageClientSource, "projectId={projectId}", "project page injects project id");
assertIncludes(projectPageClientSource, "initialProjectHomeOpen={initialProjectHomeOpen}", "project page injects startup overlay state");
assertIncludes(projectPageClientSource, "navigation={navigation}", "project page injects navigation");
assertIncludes(projectsPageSource, "CanvasProjectsPageClient", "projects route uses client wrapper");
assertIncludes(projectPageSource, "CanvasProjectPageClient", "project route uses client wrapper");

console.log("Tauri navigation adapter verification passed.");
