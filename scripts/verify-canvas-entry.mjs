import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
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

const startScript = read("start-minflow.bat");
const packageSource = read("package.json");
const electronMain = read("electron/main.cjs");
const legacyWorkflowPage = read("src/app/(app)/studio/workflow/page.tsx");
const projectsPage = read("src/app/canvas/projects/page.tsx");
const launchPage = read("src/app/canvas/launch/page.tsx");
const launchPageClient = read("src/app/canvas/launch/CanvasLaunchPageClient.tsx");
const projectPage = read("src/app/canvas/project/[projectId]/page.tsx");
const projectPageClient = read("src/app/canvas/project/[projectId]/CanvasProjectPageClient.tsx");
const startupProjectHelper = read("src/components/workflow/canvas-persistence/canvas-startup-project.ts");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");

assertIncludes(startScript, "http://127.0.0.1:3020/canvas/launch", "desktop browser shortcut entry");
assertNotIncludes(startScript, "http://127.0.0.1:3020/canvas/projects", "desktop browser shortcut entry");
assertNotIncludes(startScript, "http://127.0.0.1:3020/studio/workflow", "desktop start entry");
assertIncludes(packageSource, "MINFLOW_ELECTRON_DEV_SERVER_URL=http://127.0.0.1:3020/canvas/launch", "Electron dev entry");
assertIncludes(electronMain, 'const START_PATH = "/canvas/launch"', "Electron packaged entry");

assertIncludes(legacyWorkflowPage, "redirect", "legacy workflow route redirect");
assertIncludes(legacyWorkflowPage, 'redirect("/canvas/projects")', "legacy workflow route target");
assertNotIncludes(legacyWorkflowPage, "<WorkflowCanvas", "legacy workflow route direct canvas render");

assertIncludes(projectsPage, "CanvasProjectsPageClient", "project list route");
assertIncludes(launchPage, "CanvasLaunchPageClient", "desktop launch route");
assertIncludes(launchPageClient, "readLastOpenedCanvasProjectId", "desktop launch last project lookup");
assertIncludes(launchPageClient, "migrateLocalCanvasProjectsToServer", "desktop launch project migration");
assertIncludes(launchPageClient, "createCanvasProject", "desktop launch empty project fallback");
assertIncludes(launchPageClient, "?projectHome=1", "desktop launch overlay route");
assertIncludes(launchPageClient, 'router.replace("/canvas/projects")', "desktop launch safe fallback");
assertIncludes(startupProjectHelper, "resolveCanvasStartupProjectId", "desktop launch project resolver");
assertIncludes(projectPage, 'projectHomeValue === "1"', "project detail startup overlay query");
assertIncludes(projectPageClient, "rememberLastOpenedCanvasProjectId(projectId)", "project detail remembers last project");
assertIncludes(projectPageClient, "initialProjectHomeOpen={initialProjectHomeOpen}", "project detail opens startup overlay");
assertIncludes(projectPageClient, "onProjectHomeOpenChange={syncProjectHomeRoute}", "project home URL synchronization");
assertIncludes(projectPageClient, "router.replace(open ? `${projectRoute}?projectHome=1` : projectRoute", "refresh-stable project home route");
assertIncludes(workflowCanvas, "onProjectHomeOpenChange ? initialProjectHomeOpen : uncontrolledProjectHomeOpen", "project home controlled route state");
assertIncludes(workflowCanvas, "setUncontrolledProjectHomeOpen(false);\n        navigation.push(href);", "same-project overlay navigation close");
assertNotIncludes(workflowCanvas, "onProjectHomeOpenChange?.(projectHomeOpen)", "stale project home state route writeback");

console.log("Canvas entry verification passed.");
