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
assertIncludes(probeSource, "variant=\"canvas-overlay\"", "ProjectHome probe overlay mode");
assertIncludes(probeSource, "if (!open)", "ProjectHome probe is closed by default");
assertIncludes(appSource, "SharedProjectHomeProbe", "Tauri App includes shared ProjectHome probe");
assertIncludes(appSource, "setSharedProjectHomeOpen(true)", "Tauri App can open shared ProjectHome probe");
assertIncludes(workflowNavigationSource, "pushWorkflowRoute", "shared navigation push helper");
assertNotIncludes(projectHomeSource, "next/navigation", "ProjectHome shared component");

console.log("Tauri shared ProjectHome probe verification passed.");
