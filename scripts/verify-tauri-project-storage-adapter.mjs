import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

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

const projectStorageSource = readSource("src/components/workflow/project-storage.ts");
const desktopAdapterSource = readSource("src/components/workflow/desktop-project-storage.ts");
const canvasPersistenceSource = readSource("src/components/workflow/canvas-persistence/use-canvas-persistence.ts");
const canvasProjectActionsSource = readSource("src/components/workflow/canvas-persistence/use-canvas-project-actions.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriMainSource = readSource("src-tauri/src/main.rs");
const tauriProjectsSource = readSource("src-tauri/src/projects.rs");

assertIncludes(projectStorageSource, "canUseDesktopProjectStorage", "project storage desktop runtime guard");
assertIncludes(projectStorageSource, "readDesktopCanvasProjects", "project list desktop adapter");
assertIncludes(projectStorageSource, "readDesktopCanvasProject", "project read desktop adapter");
assertIncludes(projectStorageSource, "writeDesktopCanvasProject", "project write desktop adapter");
assertIncludes(projectStorageSource, "deleteDesktopCanvasProject", "project delete desktop adapter");
assertIncludes(
  projectStorageSource,
  "const serverDocument = options?.serverDocument ?? buildServerWorkflowDocument(document)",
  "desktop saves reuse server-trimmed document"
);
assertIncludes(projectStorageSource, "document: serverDocument", "desktop project save uses trimmed server document");
assertIncludes(
  projectStorageSource,
  "existingDesktopProject?.document ?? readProjectDocument(projectId)",
  "desktop metadata update preserves existing document"
);
assertIncludes(projectStorageSource, "fetch(\"/api/canvas-projects\"", "web project list fetch fallback");
assertIncludes(
  projectStorageSource,
  "fetch(`/api/canvas-projects/${encodeProjectId(projectId)}`",
  "web project item fetch fallback"
);
assertIncludes(projectStorageSource, "stripVolatileHistoryForLocalStorage", "localStorage backup still strips history");
assertIncludes(projectStorageSource, "migrateLocalCanvasProjectsToServer", "localStorage migration remains available");

assertIncludes(desktopAdapterSource, "import(\"@tauri-apps/api/core\")", "Tauri invoke should be dynamically imported");
assertNotIncludes(
  desktopAdapterSource,
  "import { invoke } from \"@tauri-apps/api/core\"",
  "desktop adapter top-level Tauri import"
);
assertIncludes(desktopAdapterSource, "\"__TAURI_INTERNALS__\" in window", "desktop runtime detection");
assertIncludes(desktopAdapterSource, "normalizeWorkflowDocument", "desktop project documents are normalized");
assertIncludes(desktopAdapterSource, "\"list_desktop_projects\"", "desktop list command");
assertIncludes(desktopAdapterSource, "\"read_desktop_project\"", "desktop read command");
assertIncludes(desktopAdapterSource, "\"write_desktop_project\"", "desktop write command");
assertIncludes(desktopAdapterSource, "\"delete_desktop_project\"", "desktop delete command");

assertIncludes(canvasPersistenceSource, "readProjectDocumentFromServer", "canvas persistence still uses project storage facade");
assertIncludes(canvasPersistenceSource, "saveProjectDocumentToServer", "canvas persistence still saves through project storage facade");
assertIncludes(canvasProjectActionsSource, "deleteCanvasProjectFromServer", "canvas project actions still delete through facade");
assertNotIncludes(workflowCanvasSource, "desktop-project-storage", "WorkflowCanvas must not import desktop project storage directly");
assertNotIncludes(workflowCanvasSource, "@tauri-apps/api", "WorkflowCanvas must not import Tauri API directly");

assertIncludes(tauriMainSource, "list_desktop_projects", "Tauri list command registered");
assertIncludes(tauriMainSource, "read_desktop_project", "Tauri read command registered");
assertIncludes(tauriMainSource, "write_desktop_project", "Tauri write command registered");
assertIncludes(tauriMainSource, "delete_desktop_project", "Tauri delete command registered");
assertIncludes(
  tauriProjectsSource,
  "one JSON file per project with `{ meta, document }`",
  "Tauri project storage shape comment"
);
assertIncludes(tauriProjectsSource, "assert_safe_project_id", "Tauri project id safety guard");

assert.ok(
  projectStorageSource.indexOf("const serverDocument = options?.serverDocument ?? buildServerWorkflowDocument(document)") <
    projectStorageSource.indexOf(
      "if (canUseDesktopProjectStorage())",
      projectStorageSource.indexOf("saveProjectDocumentToServer")
    ),
  "Desktop save branch should run after the server document is trimmed."
);

console.log("Tauri project storage adapter verification passed.");
