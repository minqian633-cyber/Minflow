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

const viteConfigSource = readSource("vite.tauri.config.ts");
const probeSource = readSource("src-tauri-ui/src/SharedProjectHomeProbe.tsx");
const appSource = readSource("src-tauri-ui/src/App.tsx");
const projectHomeSource = readSource("src/components/workflow/ProjectHome.tsx");
const workflowNavigationSource = readSource("src/components/workflow/workflow-navigation.ts");

assertIncludes(viteConfigSource, "path.resolve(__dirname, \"src\")", "Tauri Vite src alias");
assertIncludes(viteConfigSource, "allow: [path.resolve(__dirname)]", "Tauri Vite workspace fs allowlist");
assertIncludes(probeSource, "../../src/components/workflow/ProjectHome", "Tauri shared ProjectHome import");
assertIncludes(probeSource, "WorkflowNavigation", "Tauri shared navigation contract");
assertIncludes(probeSource, "onNavigateToProject?: (href: string) => void", "ProjectHome route capture prop");
assertIncludes(probeSource, "variant = \"canvas-overlay\"", "ProjectHome probe default overlay mode");
assertIncludes(probeSource, "variant={variant}", "ProjectHome probe passes variant through");
assertIncludes(probeSource, "if (!open)", "ProjectHome probe is closed by default");
assertIncludes(appSource, "SharedProjectHomeProbe", "Tauri App includes shared ProjectHome probe");
assertIncludes(appSource, "type ShellView = \"diagnostics\" | \"project-home\" | \"workflow-canvas\"", "Tauri App has explicit shell view states");
assertIncludes(appSource, "getInitialShellView", "Tauri App centralizes initial shell routing");
assertIncludes(appSource, "return shouldOpenDiagnosticsShell() ? \"diagnostics\" : \"workflow-canvas\"", "Tauri App defaults to WorkflowCanvas shell");
assertIncludes(appSource, "url.pathname === \"/diagnostics\"", "Tauri App keeps explicit diagnostics route");
assertIncludes(appSource, "url.searchParams.get(\"diagnostics\") === \"1\"", "Tauri App keeps diagnostics query escape hatch");
assertIncludes(appSource, "setShellView(\"project-home\")", "Tauri App can open shared ProjectHome shell");
assertIncludes(appSource, "initialProjectHomeOpen={!activeProjectId}", "Tauri App opens ProjectHome as a canvas overlay by default");
assertIncludes(appSource, "onNavigateToProject={handleProjectHomeNavigation}", "Tauri App captures unfinished canvas routes");
assertIncludes(appSource, "Open real ProjectHome shell", "Tauri App exposes real ProjectHome shell action");
assertIncludes(workflowNavigationSource, "pushWorkflowRoute", "shared navigation push helper");
assertNotIncludes(projectHomeSource, "next/navigation", "ProjectHome shared component");

console.log("Tauri shared ProjectHome shell verification passed.");
