import assert from "node:assert/strict";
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
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

function assertOccurrenceCount(source, needle, expectedCount, label) {
  let count = 0;
  let cursor = -1;

  while (true) {
    const index = source.indexOf(needle, cursor + 1);
    if (index < 0) break;
    count += 1;
    cursor = index;
  }

  assert.equal(count, expectedCount, `${label} expected ${expectedCount} occurrence(s) of ${needle}, found ${count}`);
}

function assertInOrder(source, needles, label) {
  let cursor = -1;

  for (const needle of needles) {
    const index = source.indexOf(needle, cursor + 1);
    assert(index > cursor, `${label} order is invalid or missing: ${needle}`);
    cursor = index;
  }
}

function getBetween(source, startNeedle, endNeedle, label) {
  const start = source.indexOf(startNeedle);
  assert(start >= 0, `${label} start is missing: ${startNeedle}`);
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  assert(end > start, `${label} end is missing: ${endNeedle}`);
  return source.slice(start, end);
}

const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const nodeEventListenersSource = read("src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts");
const cropRunnerSource = read("src/components/workflow/canvas-operations/use-image-crop-runner.ts");
const outpaintRunnerSource = read("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");
const redrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");
const imageGenerationRunnerSource = read("src/components/workflow/canvas-operations/use-image-generation-runner.ts");
const verificationScripts = {
  workflowBoundary: read("scripts/verify-workflow-canvas-executor-boundaries.mjs"),
  redrawCloseout: read("scripts/verify-redraw-closeout-audit.mjs"),
  cropExecutor: read("scripts/verify-crop-command-executor.mjs"),
  outpaintExecutor: read("scripts/verify-outpaint-command-executor.mjs"),
  imageGenerationExecutor: read("scripts/verify-image-generation-command-executor.mjs"),
};

for (const requiredFile of [
  "src/components/workflow/redraw/redraw-command-executor.ts",
  "src/components/workflow/crop/crop-command-executor.ts",
  "src/components/workflow/expand/outpaint-command-executor.ts",
  "src/components/workflow/generation/image-generation-command-executor.ts",
  "src/components/workflow/canvas-operations/use-image-crop-runner.ts",
  "src/components/workflow/canvas-operations/use-image-outpaint-runner.ts",
  "src/components/workflow/canvas-operations/use-image-redraw-runner.ts",
  "src/components/workflow/canvas-operations/use-image-generation-runner.ts",
  "src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts",
  "scripts/verify-redraw-closeout-audit.mjs",
  "scripts/verify-workflow-canvas-executor-boundaries.mjs",
]) {
  assert(existsSync(path.join(repoRoot, requiredFile)), `global closeout required file is missing: ${requiredFile}`);
}

for (const forbiddenImport of [
  'from "./redraw/redraw-operation"',
  'from "./crop/crop-operation"',
  'from "./expand/outpaint-operation"',
  'from "./generation/image-generation-operation"',
]) {
  assertNotIncludes(workflowCanvasSource, forbiddenImport, `WorkflowCanvas direct operation import ${forbiddenImport}`);
}

assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-image-crop-runner"',
  "WorkflowCanvas crop runner hook import"
);
assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-image-redraw-runner"',
  "WorkflowCanvas redraw runner hook import"
);
assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-image-outpaint-runner"',
  "WorkflowCanvas outpaint runner hook import"
);
assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-image-generation-runner"',
  "WorkflowCanvas image generation runner hook import"
);
assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-workflow-node-event-listeners"',
  "WorkflowCanvas node event listeners hook import"
);
assertNotIncludes(workflowCanvasSource, 'from "./crop/crop-command-executor"', "WorkflowCanvas direct crop executor import");
assertNotIncludes(workflowCanvasSource, 'from "./expand/outpaint-command-executor"', "WorkflowCanvas direct outpaint executor import");
assertNotIncludes(workflowCanvasSource, 'from "./expand/outpaint-command-dry-run"', "WorkflowCanvas direct outpaint dry-run import");
assertNotIncludes(workflowCanvasSource, "executeRedrawCommand,", "WorkflowCanvas direct redraw executor import");
assertNotIncludes(workflowCanvasSource, "await executeRedrawCommand({", "WorkflowCanvas direct redraw executor call");
assertNotIncludes(workflowCanvasSource, 'from "./generation/image-generation-command-executor"', "WorkflowCanvas direct image generation executor import");
assertNotIncludes(workflowCanvasSource, "await executeImageGenerationCommand({", "WorkflowCanvas direct image generation executor call");
assertIncludes(redrawRunnerSource, 'from "../redraw/redraw-command-executor"', "redraw runner real executor import");
assertIncludes(cropRunnerSource, 'from "../crop/crop-command-executor"', "crop runner real executor import");
assertIncludes(outpaintRunnerSource, 'from "../expand/outpaint-command-executor"', "outpaint runner real executor import");
assertIncludes(imageGenerationRunnerSource, 'from "../generation/image-generation-command-executor"', "image generation runner real executor import");

assertInOrder(
  workflowCanvasSource,
  [
    "const { runImageRedraw } = useImageRedrawRunner({",
    "const { runImageCrop } = useImageCropRunner({",
    "const { runImageExpand } = useImageOutpaintRunner({",
    "const { runImageGeneration } = useImageGenerationRunner({",
    "useWorkflowNodeEventListeners({",
    "const { runWorkflowCheck } = useWorkflowCheckActions({",
  ],
  "WorkflowCanvas operation shell order"
);

assertInOrder(
  nodeEventListenersSource,
  [
    "const handleCancelImageGeneration = (event: Event) => {",
    "const handleNodeResizeHistory = (event: Event) => {",
    "const handleNodeImageRedrawExit = (event: Event) => {",
    "const handleNodeImageExpandExit = (event: Event) => {",
    "const handleNodeImageCropExit = (event: Event) => {",
  ],
  "Workflow node event listeners order"
);

for (const movedListenerNeedle of [
  "const handleCancelImageGeneration = (event: Event) => {",
  "const handleNodeResizeHistory = (event: Event) => {",
  "const handleNodeImageRedrawExit = (event: Event) => {",
  "const handleNodeImageExpandExit = (event: Event) => {",
  "const handleNodeImageCropExit = (event: Event) => {",
]) {
  assertNotIncludes(workflowCanvasSource, movedListenerNeedle, `WorkflowCanvas moved node listener ${movedListenerNeedle}`);
}

const redrawSection = getBetween(
  redrawRunnerSource,
  "const runImageRedraw = useCallback(",
  "return { runImageRedraw };",
  "Image redraw runner shell section"
);
const cropSection = getBetween(
  cropRunnerSource,
  "const runImageCrop = useCallback(",
  "return { runImageCrop };",
  "Image crop runner shell section"
);
const outpaintSection = getBetween(
  outpaintRunnerSource,
  "const runImageExpand = useCallback(",
  "return { runImageExpand };",
  "Image outpaint runner shell section"
);
const imageGenerationSection = getBetween(
  imageGenerationRunnerSource,
  "const runImageGeneration = useCallback(",
  "return { runImageGeneration };",
  "Image generation runner shell section"
);

for (const productionPilotNeedle of [
  "executeRedrawCommandPilot",
  "executeCropCommandPilot",
  "executeOutpaintCommandPilot",
  "executeImageGenerationCommandPilot",
  "executeRedrawCommandDryRunIntegration",
  "executeCropCommandDryRunIntegration",
  "executeOutpaintCommandDryRunIntegration",
  "executeImageGenerationCommandDryRunIntegration",
]) {
  assertNotIncludes(workflowCanvasSource, productionPilotNeedle, `WorkflowCanvas production pilot boundary ${productionPilotNeedle}`);
}

for (const cropProductionPilotNeedle of ["executeCropCommandPilot", "executeCropCommandDryRunIntegration"]) {
  assertNotIncludes(cropRunnerSource, cropProductionPilotNeedle, `crop runner production pilot boundary ${cropProductionPilotNeedle}`);
}

for (const outpaintProductionPilotNeedle of ["executeOutpaintCommandPilot", "executeOutpaintCommandDryRunIntegration"]) {
  assertNotIncludes(
    outpaintRunnerSource,
    outpaintProductionPilotNeedle,
    `outpaint runner production pilot boundary ${outpaintProductionPilotNeedle}`
  );
}

for (const redrawProductionPilotNeedle of ["executeRedrawCommandPilot", "executeRedrawCommandDryRunIntegration"]) {
  assertNotIncludes(
    redrawRunnerSource,
    redrawProductionPilotNeedle,
    `redraw runner production pilot boundary ${redrawProductionPilotNeedle}`
  );
}

for (const imageGenerationProductionPilotNeedle of ["executeImageGenerationCommandPilot", "executeImageGenerationCommandDryRunIntegration"]) {
  assertNotIncludes(
    imageGenerationRunnerSource,
    imageGenerationProductionPilotNeedle,
    `image generation runner production pilot boundary ${imageGenerationProductionPilotNeedle}`
  );
}

for (const command of [
  { label: "redraw", section: redrawSection, executorCall: "await executeRedrawCommand({" },
  { label: "crop", section: cropSection, executorCall: "await executeCropCommand({" },
  { label: "outpaint", section: outpaintSection, executorCall: "await executeOutpaintCommand({" },
  { label: "image generation", section: imageGenerationSection, executorCall: "await executeImageGenerationCommand({" },
]) {
  assertOccurrenceCount(command.section, command.executorCall, 1, `WorkflowCanvas ${command.label} real executor call`);
}

for (const shellBoundary of [
  { label: "redraw running state", section: redrawSection, needle: "setNodes(runningNodes)" },
  { label: "redraw overlay restore", section: redrawSection, needle: "setActiveRedrawNodeId(generationTargetNode.id)" },
  { label: "redraw history write", section: redrawSection, needle: "historyService.createHistoryItem" },
  { label: "redraw success commit", section: redrawSection, needle: "applyCanvasStateChange(successOperation.historyLabel" },
  { label: "crop history write", section: cropSection, needle: ".createHistoryItem(operation.historyItemPayload)" },
  { label: "crop success commit", section: cropSection, needle: "applyCanvasStateChange(" },
  { label: "outpaint history write", section: outpaintSection, needle: "historyService" },
  { label: "outpaint success commit", section: outpaintSection, needle: "applyCanvasStateChange(operation.historyLabel" },
  {
    label: "image generation controller lifecycle",
    section: imageGenerationSection,
    needle: "imageGenerationControllersRef.current",
  },
  { label: "image generation running state", section: imageGenerationSection, needle: "setNodes(patchRunningNodes)" },
  {
    label: "image generation success commit",
    section: imageGenerationSection,
    needle: "applyCanvasStateChange(operation.historyLabel",
  },
]) {
  assertIncludes(shellBoundary.section, shellBoundary.needle, `WorkflowCanvas shell boundary ${shellBoundary.label}`);
}

for (const closeoutNeedle of [
  "redraw closeout complete: ok",
  "redraw closeout shell adapter boundaries: ok",
]) {
  assertIncludes(verificationScripts.redrawCloseout, closeoutNeedle, `redraw closeout status ${closeoutNeedle}`);
}

for (const imageGenerationCloseoutNeedle of [
  "WorkflowCanvas image generation closeout audit: ok",
  "WorkflowCanvas image generation high-coupling boundary audit: ok",
  "WorkflowCanvas image generation remaining caller boundaries: ok",
  "WorkflowCanvas minimal image generation integration: ok",
]) {
  assertIncludes(
    verificationScripts.imageGenerationExecutor,
    imageGenerationCloseoutNeedle,
    `image generation closeout status ${imageGenerationCloseoutNeedle}`
  );
}

assertIncludes(verificationScripts.cropExecutor, "WorkflowCanvas minimal crop integration: ok", "crop closeout status");
assertIncludes(verificationScripts.outpaintExecutor, "WorkflowCanvas minimal outpaint integration: ok", "outpaint closeout status");
assertIncludes(
  verificationScripts.workflowBoundary,
  "WorkflowCanvas executor boundary audit: ok",
  "workflow boundary status"
);
assertIncludes(
  verificationScripts.workflowBoundary,
  "scripts/verify-workflow-canvas-closeout-audit.mjs",
  "workflow boundary should require global closeout audit"
);

console.log("WorkflowCanvas global closeout audit: ok");
console.log("operation executor closeout scripts: ok");
console.log("WorkflowCanvas direct operation imports excluded: ok");
console.log("WorkflowCanvas shell boundaries remain explicit: ok");
