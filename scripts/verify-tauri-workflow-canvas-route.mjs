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

const mainSource = readSource("src-tauri-ui/src/main.tsx");
const appSource = readSource("src-tauri-ui/src/App.tsx");
const shellSource = readSource("src-tauri-ui/src/DesktopWorkflowCanvasShell.tsx");
const stylesSource = readSource("src-tauri-ui/src/styles.css");
const nextProjectPageSource = readSource("src/app/canvas/project/[projectId]/CanvasProjectPageClient.tsx");

assertIncludes(mainSource, "@xyflow/react/dist/style.css", "Tauri main loads React Flow styles");
assertIncludes(mainSource, "../../src/app/globals.css", "Tauri main loads shared Minflow styles");
assertIncludes(mainSource, "./styles.css", "Tauri main loads scoped diagnostics styles");
assertIncludes(appSource, "\"workflow-canvas\"", "Tauri App has workflow canvas shell state");
assertIncludes(appSource, "lazy(() => import(\"./DesktopWorkflowCanvasShell\"))", "Tauri App lazily loads workflow canvas shell");
assertIncludes(appSource, "lazy(() => import(\"./SharedProjectHomeProbe\"))", "Tauri App lazily loads ProjectHome shell");
assertIncludes(appSource, "<Suspense fallback={<ShellLoadingFallback />}>", "Tauri App wraps lazy desktop shells in Suspense");
assertNotIncludes(appSource, "import DesktopWorkflowCanvasShell from", "Tauri App should not statically import workflow canvas shell");
assertNotIncludes(appSource, "import SharedProjectHomeProbe from", "Tauri App should not statically import ProjectHome shell");
assertIncludes(appSource, "parseCanvasProjectHref", "Tauri App parses canvas project routes");
assertIncludes(appSource, "decodeURIComponent", "Tauri App decodes project route IDs");
assertIncludes(appSource, "DesktopWorkflowCanvasShell", "Tauri App renders desktop workflow shell");
assertIncludes(appSource, "key={activeProjectId ?? \"project-home\"}", "Tauri App remounts canvas when project changes or returns home");
assertIncludes(appSource, "initialProjectHomeOpen={!activeProjectId}", "Tauri App opens ProjectHome inside the WorkflowCanvas shell");
assertIncludes(appSource, "onOpenProjectRoute={openWorkflowProjectRoute}", "Tauri App forwards project route changes");
assertIncludes(shellSource, "../../src/components/workflow/WorkflowCanvas", "Desktop shell imports shared WorkflowCanvas");
assertIncludes(shellSource, "WorkflowNavigation", "Desktop shell uses shared navigation contract");
assertIncludes(shellSource, "initialProjectHomeOpen?: boolean", "Desktop shell exposes initial ProjectHome overlay flag");
assertIncludes(shellSource, "push: onOpenProjectRoute", "Desktop shell forwards route pushes");
assertIncludes(shellSource, "back: onBackToProjects", "Desktop shell maps back to projects");
assertNotIncludes(shellSource, "next/navigation", "Desktop shell must not depend on Next navigation");
assertIncludes(stylesSource, ".app-shell button", "Diagnostics button styles are scoped");
assertNotIncludes(stylesSource, "\nbutton {\n", "Diagnostics styles must not globally style buttons");
assertIncludes(nextProjectPageSource, "useRouter", "Next project page keeps Next router boundary");
assertIncludes(nextProjectPageSource, "projectId={projectId}", "Next project page passes project id");
assertIncludes(nextProjectPageSource, "initialProjectHomeOpen={initialProjectHomeOpen}", "Next project page passes project home state");
assertIncludes(nextProjectPageSource, "navigation={navigation}", "Next project page passes navigation");
assertIncludes(nextProjectPageSource, "onProjectHomeOpenChange={syncProjectHomeRoute}", "Next project page synchronizes project home route");

console.log("Tauri WorkflowCanvas route verification passed.");
