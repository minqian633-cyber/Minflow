import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();

async function read(relativePath) {
  return readFile(path.join(repoRoot, relativePath), "utf8");
}

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

const [
  packageSource,
  canvasSource,
  runnerSource,
  commitSource,
  storageSource,
  eventsSource,
] = await Promise.all([
  read("package.json"),
  read("src/components/workflow/WorkflowCanvas.tsx"),
  read("src/components/workflow/canvas-operations/use-control-map-runner.ts"),
  read("src/components/workflow/canvas-operations/use-control-map-result-commit.ts"),
  read("src/components/workflow/control-map/control-map-result-storage.ts"),
  read("src/components/workflow/control-map/control-map-events.ts"),
]);

const packageJson = JSON.parse(packageSource);
assert.equal(
  packageJson.scripts?.["verify:control-map-runner"],
  "node scripts/verify-control-map-runner.mjs"
);

assertIncludes(canvasSource, "useControlMapResultCommit({", "result commit hook composition");
assertIncludes(canvasSource, "useControlMapRunner({", "Control Map runner composition");
assertIncludes(canvasSource, "commitControlMapResult,", "runner result commit injection");

assertIncludes(runnerSource, "CONTROL_MAP_RUN_REQUEST_EVENT", "run request subscription");
assertIncludes(runnerSource, "CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT", "install action subscription");
assertIncludes(runnerSource, "controlMapRuntimeAdapter.probe", "runtime probe");
assertIncludes(runnerSource, "controlMapRuntimeAdapter.install", "runtime installation");
assertIncludes(runnerSource, "controlMapRuntimeAdapter.cancel", "runtime cancellation");
assertIncludes(
  runnerSource,
  "formatControlMapRuntimeInstallError(error)",
  "Control Map-specific install error classification"
);
assertIncludes(runnerSource, "controlMapProcessAdapter.process", "real processor invocation");
assertIncludes(runnerSource, "stabilizeWorkflowImageNodeSource", "stable source resolution");
assertIncludes(runnerSource, "storeControlMapResult", "result storage");
assertIncludes(runnerSource, "commitControlMapResult({", "atomic result commit");
assertIncludes(runnerSource, 'status: "running"', "node running state");
assertIncludes(runnerSource, 'status: "error"', "node error state");

assertIncludes(commitSource, "beforeRunControlMapNode?: WorkflowCanvasNode", "run-state history baseline");
assertIncludes(commitSource, "status: beforeRunNode.data.status", "running status rollback baseline");
assertIncludes(commitSource, "applyCanvasStateChange", "single canvas history commit");

assertIncludes(storageSource, "storeDesktopAssetMedia", "desktop media storage");
assertIncludes(storageSource, "storeWorkflowImageBlob", "Web IndexedDB fallback");
assertIncludes(storageSource, 'storage: "asset-media"', "desktop storage metadata");
assertIncludes(storageSource, 'storage: "indexeddb"', "Web storage metadata");

assertIncludes(eventsSource, "isControlMapRunRequest", "run request validation");
assertIncludes(
  eventsSource,
  "isControlMapRuntimeInstallActionEventDetail",
  "install action validation"
);

console.log("Control Map runner verification passed.");
