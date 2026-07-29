import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "control-map-node-ui");
const require = createRequire(import.meta.url);

async function read(relativePath) {
  return readFile(path.join(repoRoot, relativePath), "utf8");
}

function assertIncludes(source, expected, message) {
  assert.equal(source.includes(expected), true, message);
}

const [
  nodeSource,
  dialogSource,
  hookSource,
  addNodeMenuSource,
  nodeTypesSource,
  snapInputSource,
  minimapSource,
  overlaysSource,
  canvasSource,
] = await Promise.all([
  read("src/components/workflow/control-map/ControlMapNode.tsx"),
  read("src/components/workflow/control-map/ControlMapRuntimeInstallDialog.tsx"),
  read("src/components/workflow/control-map/use-control-map-runtime-install-dialog.ts"),
  read("src/components/workflow/AddNodeMenu.tsx"),
  read("src/components/workflow/canvas-shell/WorkflowNodeTypes.ts"),
  read("src/components/workflow/canvas-core/canvas-node-snap-input.ts"),
  read("src/components/workflow/canvas-shell/canvas-view-constants.ts"),
  read("src/components/workflow/canvas-shell/CanvasOverlays.tsx"),
  read("src/components/workflow/WorkflowCanvas.tsx"),
]);

assertIncludes(nodeSource, 'data-testid="workflow-control-map-node"', "the node should expose a UI test target");
assertIncludes(nodeSource, 'className="group relative select-none"', "the node shell should position unclipped handles");
assertIncludes(nodeSource, 'data-testid="control-map-input-handle"', "the node should expose its image input handle");
assertIncludes(nodeSource, 'data-testid="control-map-output-handle"', "the node should expose its result output handle");
for (const processor of ["canny", "lineart", "depth", "pose"]) {
  assertIncludes(
    nodeSource,
    `{ processor: "${processor}"`,
    `the node should expose the ${processor} processor`
  );
}
assertIncludes(nodeSource, "requestControlMapRun({ nodeId: id, processor })", "processor buttons should request a run");
assertIncludes(nodeSource, "isConnectable={false}", "the result handle should reject manual connections");
assertIncludes(addNodeMenuSource, 'kind: "control-map" as const', "the add menu should expose ControlNet");
assertIncludes(nodeTypesSource, "controlMapNode: ControlMapNode", "React Flow should register the renderer");
assertIncludes(snapInputSource, 'node.data.kind === "control-map"', "snapping should use the fixed node size");
assertIncludes(minimapSource, 'node.data.kind === "control-map"', "the minimap should identify control-map nodes");

for (const stage of ["required", "preparing", "downloading", "verifying", "installing", "ready", "error", "cancelled"]) {
  assertIncludes(dialogSource, `${stage}:`, `the install dialog should render the ${stage} stage`);
}
for (const action of ["install", "cancel", "retry", "resume", "continue"]) {
  assertIncludes(dialogSource, `onAction("${action}")`, `the install dialog should expose ${action}`);
}
assertIncludes(dialogSource, 'role="progressbar"', "downloads should expose accessible progress");
assertIncludes(dialogSource, "speedBytesPerSecond", "downloads should show transfer speed");
assertIncludes(dialogSource, '"等待数据"', "zero-throughput downloads should show a waiting state");
assertIncludes(dialogSource, "etaSeconds", "downloads should show remaining time");
assertIncludes(hookSource, "CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT", "the dialog hook should consume runtime state");
assertIncludes(overlaysSource, "<ControlMapRuntimeInstallDialog", "CanvasOverlays should own the dialog rendering");
assertIncludes(canvasSource, "useControlMapRuntimeInstallDialog()", "WorkflowCanvas should only compose the UI hook");

const transpileTargets = [
  ["src/components/workflow/control-map/control-map-contract.ts", "control-map-contract.js"],
  ["src/components/workflow/control-map/control-map-events.ts", "control-map-events.js"],
];

await Promise.all(
  transpileTargets.map(async ([sourceRelativePath, outputFileName]) => {
    const source = await read(sourceRelativePath);
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: path.basename(sourceRelativePath),
      reportDiagnostics: true,
    });
    assert.equal(transpiled.diagnostics?.length ?? 0, 0, `${sourceRelativePath} should transpile cleanly`);
    await mkdir(outputDir, { recursive: true });
    await writeFile(path.join(outputDir, outputFileName), transpiled.outputText, "utf8");
  })
);

const events = require(path.join(outputDir, "control-map-events.js"));

class NodeCustomEvent extends Event {
  constructor(type, init = {}) {
    super(type);
    this.detail = init.detail;
  }
}

const eventTarget = new EventTarget();
globalThis.window = eventTarget;
globalThis.CustomEvent = NodeCustomEvent;

const runRequests = [];
const installStates = [];
const installActions = [];
eventTarget.addEventListener(events.CONTROL_MAP_RUN_REQUEST_EVENT, (event) => runRequests.push(event.detail));
eventTarget.addEventListener(events.CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT, (event) => installStates.push(event.detail));
eventTarget.addEventListener(events.CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT, (event) => installActions.push(event.detail));

events.requestControlMapRun({ nodeId: "control-map-1", processor: "pose" });
events.publishControlMapRuntimeInstallState({
  nodeId: "control-map-1",
  processor: "pose",
  stage: "downloading",
  progressPercent: 42,
});
events.dispatchControlMapRuntimeInstallAction(
  { nodeId: "control-map-1", processor: "pose" },
  "cancel"
);

assert.deepEqual(runRequests, [{ nodeId: "control-map-1", processor: "pose" }]);
assert.deepEqual(installStates, [{
  state: {
    nodeId: "control-map-1",
    processor: "pose",
    stage: "downloading",
    progressPercent: 42,
  },
}]);
assert.deepEqual(installActions, [{ nodeId: "control-map-1", processor: "pose", action: "cancel" }]);
assert.equal(
  events.isControlMapRuntimeInstallState({ nodeId: "control-map-1", processor: "depth", stage: "ready" }),
  true
);
assert.equal(
  events.isControlMapRuntimeInstallState({ nodeId: "control-map-1", processor: "unknown", stage: "ready" }),
  false
);
assert.equal(events.getControlMapProcessorLabel("lineart"), "线稿");

delete globalThis.window;
delete globalThis.CustomEvent;

console.log("control-map node UI verification passed");
