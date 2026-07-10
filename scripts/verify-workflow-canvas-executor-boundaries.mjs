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

function assertRequiredFiles(relativePaths) {
  for (const relativePath of relativePaths) {
    assert(existsSync(path.join(repoRoot, relativePath)), `required verification file is missing: ${relativePath}`);
  }
}

const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const nodeEventListenersSource = read("src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts");
const cropRunnerSource = read("src/components/workflow/canvas-operations/use-image-crop-runner.ts");
const outpaintRunnerSource = read("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");
const redrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");
const imageGenerationRunnerSource = read("src/components/workflow/canvas-operations/use-image-generation-runner.ts");
const executorSources = {
  redraw: read("src/components/workflow/redraw/redraw-command-executor.ts"),
  crop: read("src/components/workflow/crop/crop-command-executor.ts"),
  outpaint: read("src/components/workflow/expand/outpaint-command-executor.ts"),
  imageGeneration: read("src/components/workflow/generation/image-generation-command-executor.ts"),
};

assertRequiredFiles([
  "scripts/verify-workflow-canvas-closeout-audit.mjs",
  "scripts/verify-redraw-command-executor.mjs",
  "scripts/verify-redraw-closeout-audit.mjs",
  "scripts/verify-crop-command-executor.mjs",
  "scripts/verify-outpaint-command-executor.mjs",
  "scripts/verify-image-generation-command-executor.mjs",
  "src/components/workflow/canvas-operations/use-image-crop-runner.ts",
  "src/components/workflow/canvas-operations/use-image-outpaint-runner.ts",
  "src/components/workflow/canvas-operations/use-image-redraw-runner.ts",
  "src/components/workflow/canvas-operations/use-image-generation-runner.ts",
  "src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts",
]);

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
  "WorkflowCanvas image command section order"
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

for (const pilotNeedle of [
  "executeRedrawCommandPilot",
  "executeCropCommandPilot",
  "executeOutpaintCommandPilot",
  "executeImageGenerationCommandPilot",
  "executeRedrawCommandDryRunIntegration",
  "executeCropCommandDryRunIntegration",
  "executeOutpaintCommandDryRunIntegration",
  "executeImageGenerationCommandDryRunIntegration",
]) {
  assertNotIncludes(workflowCanvasSource, pilotNeedle, "WorkflowCanvas production command boundary");
}

for (const cropPilotNeedle of ["executeCropCommandPilot", "executeCropCommandDryRunIntegration"]) {
  assertNotIncludes(cropRunnerSource, cropPilotNeedle, "crop runner production command boundary");
}

for (const outpaintPilotNeedle of ["executeOutpaintCommandPilot", "executeOutpaintCommandDryRunIntegration"]) {
  assertNotIncludes(outpaintRunnerSource, outpaintPilotNeedle, "outpaint runner production command boundary");
}

for (const redrawPilotNeedle of ["executeRedrawCommandPilot", "executeRedrawCommandDryRunIntegration"]) {
  assertNotIncludes(redrawRunnerSource, redrawPilotNeedle, "redraw runner production command boundary");
}

for (const imageGenerationPilotNeedle of ["executeImageGenerationCommandPilot", "executeImageGenerationCommandDryRunIntegration"]) {
  assertNotIncludes(imageGenerationRunnerSource, imageGenerationPilotNeedle, "image generation runner production command boundary");
}

for (const importNeedle of [
  'import { useImageRedrawRunner } from "./canvas-operations/use-image-redraw-runner";',
  'import { useImageCropRunner } from "./canvas-operations/use-image-crop-runner";',
  'import { useImageOutpaintRunner } from "./canvas-operations/use-image-outpaint-runner";',
  'import { useImageGenerationRunner } from "./canvas-operations/use-image-generation-runner";',
  'import { useWorkflowNodeEventListeners } from "./canvas-operations/use-workflow-node-event-listeners";',
]) {
  assertIncludes(workflowCanvasSource, importNeedle, `WorkflowCanvas real executor import ${importNeedle}`);
}
assertNotIncludes(workflowCanvasSource, "executeRedrawCommand,", "WorkflowCanvas should not import or call redraw executor directly");
assertNotIncludes(workflowCanvasSource, "await executeRedrawCommand({", "WorkflowCanvas should not call redraw executor directly");
assertNotIncludes(workflowCanvasSource, "executeCropCommand", "WorkflowCanvas should not import or call crop executor directly");
assertNotIncludes(workflowCanvasSource, "executeOutpaintCommand", "WorkflowCanvas should not import or call outpaint executor directly");
assertNotIncludes(workflowCanvasSource, "planOutpaintCommandDryRun", "WorkflowCanvas should not run outpaint dry-run directly");
assertNotIncludes(workflowCanvasSource, "executeImageGenerationCommand", "WorkflowCanvas should not import or call image generation executor directly");
assertIncludes(
  cropRunnerSource,
  'import { executeCropCommand } from "../crop/crop-command-executor";',
  "crop runner real executor import"
);
assertIncludes(
  outpaintRunnerSource,
  'import { executeOutpaintCommand } from "../expand/outpaint-command-executor";',
  "outpaint runner real executor import"
);
assertIncludes(
  redrawRunnerSource,
  'from "../redraw/redraw-command-executor"',
  "redraw runner real executor import"
);
assertIncludes(
  imageGenerationRunnerSource,
  'from "../generation/image-generation-command-executor"',
  "image generation runner real executor import"
);

const redrawSection = getBetween(
  redrawRunnerSource,
  "const runImageRedraw = useCallback(",
  "return { runImageRedraw };",
  "Image redraw runner section"
);
const cropSection = getBetween(
  cropRunnerSource,
  "const runImageCrop = useCallback(",
  "return { runImageCrop };",
  "Image crop runner section"
);
const outpaintSection = getBetween(
  outpaintRunnerSource,
  "const runImageExpand = useCallback(",
  "return { runImageExpand };",
  "Image outpaint runner section"
);
const imageGenerationSection = getBetween(
  imageGenerationRunnerSource,
  "const runImageGeneration = useCallback(",
  "return { runImageGeneration };",
  "Image generation runner section"
);
const editEventSection = getBetween(
  nodeEventListenersSource,
  "const handleNodeImageRedrawExit = (event: Event) => {",
  "window.removeEventListener(NODE_IMAGE_CROP_SUBMIT_EVENT, handleNodeImageCropSubmit as EventListener);",
  "workflow node image edit event section"
);

const commandSections = [
  {
    label: "redraw",
    section: redrawSection,
    executorSource: executorSources.redraw,
    executorCall: "await executeRedrawCommand({",
    executorExports: [
      "executeRedrawCommandPilot",
      "executeRedrawCommand",
      "buildRedrawCommandRunOptions",
      "buildRedrawCommandResultNodePosition",
      "buildRedrawCommandRequestParams",
      "buildRedrawCommandFailureHistoryPatch",
      "buildRedrawCommandSuccessHistoryWriteRequests",
      "executeRedrawCommandDryRunIntegration",
    ],
    executorOwnedNeedles: [
      "requestAiImageForWorkflow",
      "resolveModelImageUrl",
      "resolvePixelLockSourceImageUrl",
      "prepareRemoteImageResultAsset",
      "buildImageRedrawRunningOperation",
      "buildImageRedrawSuccessOperation",
      "buildImageRedrawFailurePatch",
      "buildRedrawCommandRunOptions",
      "normalizeRedrawCommandProcessMode",
      "normalizeRedrawCommandMultiplier",
      "buildRedrawCommandResultNodePosition",
      "getRedrawCommandClampedResultWidth",
      "buildRedrawCommandRequestParams",
      "getRedrawCommandRatioForRequest",
      "getRedrawCommandCountForRequest",
      "createHistorySuccessWriteRequest",
      "buildRedrawCommandFailureHistoryPatch",
      "buildRedrawCommandSuccessHistoryWriteRequests",
    ],
    callerBoundaryNeedles: [
      "buildRedrawCommandRunOptions({",
      "buildRedrawCommandResultNodePosition({",
      "buildRedrawCommandRequestParams({",
      "buildRedrawCommandRunningOperation({",
      "buildRedrawCommandFailurePatch({",
      "buildRedrawCommandFailureHistoryPatch({",
      "buildRedrawCommandSuccessHistoryWriteRequests({",
      "setNodes(runningNodes)",
      "setNodes((current) =>",
      "historyService.createHistoryItem",
      "historyService.updateHistoryItem",
      ".updateHistoryItem(primaryHistoryId, failureHistoryPatch)",
      "successHistoryWriteRequests.map(async (request)",
      "applyCanvasStateChange(successOperation.historyLabel",
      "showNotice(successOperation.noticeMessage",
      "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
      "providerId: imageParams.providerId",
      "modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model)",
      "...requestParams",
      "...runOptions",
      "resultNodePosition,",
      "setActiveRedrawNodeId",
    ],
    movedOutOfWorkflowNeedles: [
      'fetch("/api/ai/image"',
      "buildImageRedrawRunningOperation({",
      "buildImageRedrawSuccessOperation({",
      "buildImageRedrawFailurePatch({",
      "createHistorySuccessWriteRequest(",
      "successOperation.historyItemPayloads.map",
      ".updateHistoryItem(primaryHistoryId, {",
      "ratio: getImageRatioForRequest(imageParams)",
      "count: getImageCountForRequest(redrawMultiplier)",
      "input.prompt.trim()",
      "input.processMode === \"manual\"",
      "redrawProcessMode === \"auto\"",
      "redrawPixelLockMetadata",
      "normalizeRedrawImageMultiplier(",
      "resultNodePosition: getRedrawResultNodePosition(generationTargetNode, imageParams)",
      "prepareRemoteImageResultAsset",
      "RedrawOperationImageInput",
    ],
  },
  {
    label: "crop",
    section: cropSection,
    executorSource: executorSources.crop,
    executorCall: "await executeCropCommand({",
    executorExports: ["executeCropCommandPilot", "executeCropCommand", "executeCropCommandDryRunIntegration"],
    executorOwnedNeedles: [
      "exportImageCropToBlob",
      "storeWorkflowImageBlob",
      "createWorkflowAssetObjectUrl",
      "buildImageCropOperation",
    ],
    callerBoundaryNeedles: [
      "applyCanvasStateChange(",
      "showNotice(operation.noticeMessage)",
      "historyService",
      ".createHistoryItem(operation.historyItemPayload)",
      "showNotice(createHistoryWriteFailureNotice(\"crop\"))",
    ],
    movedOutOfWorkflowNeedles: [
      "const cropBlob = await exportImageCropToBlob",
      "const cropAsset = await storeWorkflowImageBlob",
      "const operation = buildImageCropOperation",
      "exportCrop: exportImageCropToBlob",
      "storeGeneratedImage: storeWorkflowImageBlob",
      "buildOperation: buildImageCropOperation",
    ],
  },
  {
    label: "outpaint",
    section: outpaintSection,
    executorSource: executorSources.outpaint,
    executorCall: "await executeOutpaintCommand({",
    executorExports: ["executeOutpaintCommandPilot", "executeOutpaintCommand", "executeOutpaintCommandDryRunIntegration"],
    executorOwnedNeedles: [
      "requestOutpaintForWorkflow",
      "prepareRemoteImageResultAsset",
      "buildImageOutpaintOperation",
      "requestOutpaintWithWorkflowClient",
    ],
    callerBoundaryNeedles: [
      "showNotice(",
      "historyService",
      ".createHistoryItem(historyItem.payload)",
      "showNotice(createHistoryWriteFailureNotice(\"outpaint\"))",
      "applyCanvasStateChange(operation.historyLabel",
      "showNotice(operation.noticeMessage)",
    ],
    movedOutOfWorkflowNeedles: [
      'fetch("/api/ai/outpaint"',
      "prepareRemoteImageResultAsset",
      "buildImageOutpaintOperation({",
      "const preparedResults",
    ],
  },
  {
    label: "image generation",
    section: imageGenerationSection,
    executorSource: executorSources.imageGeneration,
    executorCall: "await executeImageGenerationCommand({",
    executorExports: [
      "executeImageGenerationCommandPilot",
      "executeImageGenerationCommand",
      "executeImageGenerationCommandDryRunIntegration",
    ],
    executorOwnedNeedles: [
      "requestAiImageForWorkflow",
      "resolveModelImageUrl",
      "prepareRemoteImageResultAsset",
      "buildImageGenerationSuccessPayload",
      "buildImageGenerationCommandRunningStatePatch",
      "buildImageGenerationCommandFailureStatePatch",
      "buildImageGenerationCommandSuccessOperation",
    ],
    callerBoundaryNeedles: [
      "new AbortController()",
      "imageGenerationControllersRef.current.set",
      "imageGenerationControllersRef.current.delete",
      "setNodes(patchEmptyPromptWarningNodes)",
      "setNodes(patchRunningNodes)",
      "setNodes(patchFailureNodes)",
      "historyService.createHistoryItem",
      "historyService.updateHistoryItem",
      "clearHistoryListCache();",
      "const liveCurrentSnapshot = getCurrentCanvasSnapshot();",
      "const currentSnapshot =",
      "usedOptionsNodes &&",
      ": liveCurrentSnapshot;",
      "buildImageGenerationCommandSuccessOperation({",
      "applyCanvasStateChange(operation.historyLabel",
      "showNotice(operation.noticeMessage)",
      "showNotice(finalMessageSafe)",
      "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
      "providerId: imageParams.providerId",
      "modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model)",
    ],
    movedOutOfWorkflowNeedles: [
      'fetch("/api/ai/image"',
      "prepareRemoteImageResultAsset",
      "buildImageGenerationSuccessPayload({",
      "buildImageGenerationSuccessOperation({",
      "ratio: getImageRatioForRequest(imageParams)",
      "count: getImageCountForRequest(imageParams.multiplier)",
    ],
  },
];

for (const command of commandSections) {
  assertOccurrenceCount(command.section, command.executorCall, 1, `WorkflowCanvas ${command.label} real executor call`);

  for (const exportNeedle of command.executorExports) {
    assertIncludes(command.executorSource, exportNeedle, `${command.label} executor export ${exportNeedle}`);
  }

  for (const ownedNeedle of command.executorOwnedNeedles) {
    assertIncludes(command.executorSource, ownedNeedle, `${command.label} executor-owned detail ${ownedNeedle}`);
  }

  for (const callerNeedle of command.callerBoundaryNeedles) {
    assertIncludes(command.section, callerNeedle, `WorkflowCanvas ${command.label} caller boundary ${callerNeedle}`);
  }

  for (const movedNeedle of command.movedOutOfWorkflowNeedles) {
    assertNotIncludes(command.section, movedNeedle, `WorkflowCanvas ${command.label} moved executor work ${movedNeedle}`);
  }
}

for (const [label, executorSource] of Object.entries(executorSources)) {
  for (const callerBoundaryNeedle of [
    "applyCanvasStateChange",
    "historyService",
    "historyListCacheRef",
    "refreshHistory",
    "showNotice",
    "setNodes",
    "setEdges",
    "document.",
    "window.",
    "localStorage",
    "indexedDB",
    "useWorkflowAgent",
    "workflow-agent",
    "toolCall",
  ]) {
    assertNotIncludes(executorSource, callerBoundaryNeedle, `${label} executor caller-boundary purity`);
  }
}

for (const cropOnlyForbiddenNeedle of ["fetch(", "/api/", "provider", "outpaint", "redraw", "image-generation"]) {
  assertNotIncludes(executorSources.crop, cropOnlyForbiddenNeedle, "crop executor should stay local-only");
}

for (const editEventNeedle of [
  "handleNodeImageRedrawExit",
  "handleNodeImageRedrawSubmit",
  "handleNodeImageExpandExit",
  "handleNodeImageExpandSubmit",
  "handleNodeImageCropExit",
  "handleNodeImageCropSubmit",
  "setActiveRedrawNodeId",
  "setActiveExpandNodeId",
  "setActiveCropNodeId",
  "void runImageRedraw({",
  "void runImageExpand({",
  "void runImageCrop({",
]) {
  assertIncludes(editEventSection, editEventNeedle, `workflow node edit overlay event boundary ${editEventNeedle}`);
}

for (const movedListenerNeedle of [
  "const handleCancelImageGeneration = (event: Event) => {",
  "const handleNodeResizeHistory = (event: Event) => {",
  "const handleNodeImageRedrawExit = (event: Event) => {",
  "const handleNodeImageExpandExit = (event: Event) => {",
  "const handleNodeImageCropExit = (event: Event) => {",
]) {
  assertNotIncludes(workflowCanvasSource, movedListenerNeedle, `WorkflowCanvas moved node listener ${movedListenerNeedle}`);
}

assertInOrder(
  imageGenerationSection,
  [
    "buildImageGenerationCommandRunningStatePatch({",
    "setNodes(patchRunningNodes)",
    "buildImageGenerationCommandRunningHistoryItem({",
    "historyService.createHistoryItem(runningHistoryItemPayload)",
    "buildImageGenerationCommandRequestParams({",
    "await executeImageGenerationCommand({",
    "buildImageGenerationCommandSuccessHistoryWriteRequests({",
    "const liveCurrentSnapshot = getCurrentCanvasSnapshot();",
    "buildImageGenerationCommandSuccessOperation({",
    "applyCanvasStateChange(operation.historyLabel",
    "showNotice(operation.noticeMessage)",
    "buildImageGenerationCommandFailureHistoryPatch({",
    "buildImageGenerationCommandFailureStatePatch({",
    "setNodes(patchFailureNodes)",
  ],
  "WorkflowCanvas image generation caller/executor order"
);

console.log("WorkflowCanvas executor boundary audit: ok");
console.log("real executor imports: ok");
console.log("pilot integrations excluded from WorkflowCanvas: ok");
console.log("executor caller-boundary purity: ok");
console.log("WorkflowCanvas caller-owned history/notice/commit/overlay boundaries: ok");
