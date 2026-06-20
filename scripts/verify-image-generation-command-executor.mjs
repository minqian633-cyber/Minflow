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

const executorSource = read("src/components/workflow/generation/image-generation-command-executor.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/generation/image-generation-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const imageGenerationRunnerSource = read("src/components/workflow/canvas-operations/use-image-generation-runner.ts");

for (const typeName of ["CanvasCommand", "GenerateImageCanvasCommand"]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
  assertIncludes(executorSource, typeName, `executor command dependency ${typeName}`);
}

for (const executorExport of [
  "executeImageGenerationCommandPilot",
  "executeImageGenerationCommand",
  "buildImageGenerationCommandEmptyPromptWarningStatePatch",
  "buildImageGenerationCommandFailureHistoryPatch",
  "buildImageGenerationCommandFailureStatePatch",
  "buildImageGenerationCommandHistoryParams",
  "buildImageGenerationCommandResolvedModelImagesDiagnostics",
  "buildImageGenerationCommandRequestParams",
  "buildImageGenerationCommandRunningHistoryItem",
  "buildImageGenerationCommandRunningStatePatch",
  "buildImageGenerationCommandSuccessHistoryWriteRequests",
  "buildImageGenerationCommandSuccessOperation",
  "executeImageGenerationCommandDryRunIntegration",
  "ImageGenerationCommandExecutorInput",
  "ImageGenerationCommandExecutorResult",
  "ImageGenerationCommandExecutorDiagnostic",
  "ImageGenerationCommandExecutorPlannedOperation",
  "ImageGenerationCommandPlannedSideEffects",
  "ImageGenerationCommandExecutionInput",
  "ImageGenerationCommandExecutionResult",
  "ImageGenerationCommandExecutionDiagnostic",
  "ImageGenerationCommandEmptyPromptWarningStatePatchInput",
  "ImageGenerationCommandEmptyPromptWarningStatePatchResult",
  "ImageGenerationCommandEmptyPromptWarningStatePatchDiagnostic",
  "ImageGenerationCommandFailureHistoryPatchInput",
  "ImageGenerationCommandFailureHistoryPatchResult",
  "ImageGenerationCommandFailureHistoryPatchDiagnostic",
  "ImageGenerationCommandFailureStatePatchInput",
  "ImageGenerationCommandFailureStatePatchResult",
  "ImageGenerationCommandFailureStatePatchDiagnostic",
  "ImageGenerationCommandHistoryParams",
  "ImageGenerationCommandHistoryParamsInput",
  "ImageGenerationCommandHistoryParamsResult",
  "ImageGenerationCommandHistoryParamsDiagnostic",
  "ImageGenerationCommandRequestParams",
  "ImageGenerationCommandRequestParamsInput",
  "ImageGenerationCommandRequestParamsResult",
  "ImageGenerationCommandRequestParamsDiagnostic",
  "ImageGenerationCommandDebugRequestDiagnostic",
  "ImageGenerationCommandGeneratingDiagnostic",
  "ImageGenerationCommandReferenceDiagnostics",
  "ImageGenerationCommandResolvedModelImagesDiagnosticsInput",
  "ImageGenerationCommandResolvedModelImagesDiagnosticsResult",
  "ImageGenerationCommandResolvedModelImagesDiagnostic",
  "ImageGenerationCommandWorkflowDiagnosticsInput",
  "ImageGenerationCommandRunningHistoryItemInput",
  "ImageGenerationCommandRunningHistoryItemResult",
  "ImageGenerationCommandRunningHistoryItemDiagnostic",
  "ImageGenerationCommandRunningStatePatchInput",
  "ImageGenerationCommandRunningStatePatchResult",
  "ImageGenerationCommandRunningStatePatchDiagnostic",
  "ImageGenerationCommandSuccessHistoryWriteRequestsInput",
  "ImageGenerationCommandSuccessHistoryWriteRequestsResult",
  "ImageGenerationCommandSuccessHistoryWriteRequestsDiagnostic",
  "ImageGenerationCommandSuccessOperationInput",
  "ImageGenerationCommandSuccessOperationResult",
  "ImageGenerationCommandSuccessOperationDiagnostic",
]) {
  assertIncludes(executorSource, executorExport, `image generation command executor export ${executorExport}`);
}

for (const adapterType of [
  "ImageGenerationModelImageAdapter",
  "ImageGenerationApiAdapter",
  "ImageGenerationResultAssetAdapter",
  "ImageGenerationSuccessPayloadBuilderAdapter",
  "ImageGenerationRunningStateBuilderAdapter",
  "ImageGenerationFailureStateBuilderAdapter",
  "ImageGenerationSuccessOperationBuilderAdapter",
  "ImageGenerationExecutorClockAdapter",
  "ImageGenerationExecutorIdAdapter",
  "ImageGenerationCommandExecutorAdapters",
  "ImageGenerationExecutorAdapterDiagnostic",
]) {
  assertIncludes(executorSource, adapterType, `image generation executor adapter type ${adapterType}`);
}

for (const plannedField of [
  "wouldPatchRunningState",
  "wouldWriteRunningHistory",
  "wouldResolveModelImages",
  "wouldRequestImageGeneration",
  "wouldPrepareResultAssets",
  "wouldBuildSuccessPayload",
  "wouldBuildSuccessOperation",
  "wouldApplyCanvasStateChange",
  "wouldWriteSuccessHistory",
  "wouldPatchFailureState",
  "wouldSupportCancellation",
]) {
  assertIncludes(executorSource, plannedField, `planned side effect field ${plannedField}`);
}

for (const plannedOperationField of [
  "wouldReturnSuccessOperationForCallerCommit",
  "wouldRequireCallerRunningCanvasPatch",
  "wouldRequireCallerRunningHistoryWrite",
  "wouldRequireCallerSuccessCanvasCommit",
  "wouldRequireCallerSuccessHistoryWrite",
  "wouldRequireCallerFailurePatch",
  "wouldRequireCallerNotice",
  "wouldRequireCallerCancellationGuard",
]) {
  assertIncludes(executorSource, plannedOperationField, `planned operation field ${plannedOperationField}`);
}

for (const sideEffectNeedle of [
  "applyCanvasStateChange",
  "historyService",
  "historyListCacheRef",
  "refreshHistory",
  "getCurrentCanvasSnapshot",
  "imageGenerationControllersRef",
  "AbortController",
  "showNotice",
  "setState",
  "setNodes",
  "setEdges",
  "document.",
  "window.",
  "localStorage",
  "indexedDB",
  "useWorkflowAgent",
  "workflow-agent",
  "Agent",
  "toolCall",
]) {
  assertNotIncludes(executorSource, sideEffectNeedle, "image generation command executor caller-boundary purity");
}

for (const callerBoundaryNeedle of [
  "createHistoryItem(",
  "updateHistoryItem(",
  "refreshHistory({",
  "getCurrentCanvasSnapshot",
  "createCanvasSnapshotRef",
  "applyCanvasSnapshot",
  "applyCanvasStateChange(",
  "showNotice(",
  "setNodes(",
  "new AbortController",
  "imageGenerationControllersRef",
  "logWorkflowImageGenerationDiagnostics",
  "console.",
  "process.env.NODE_ENV",
  "runDetailPageScreenGeneration",
  "runLongImageStitch",
  "normalizeWorkflowRunErrorMessage",
  "buildCancelledGenerationError",
  "isCancelledGenerationError",
  "findApiSettingsDefaultModel",
  "getImageModelId(",
  "getImageModelConfigId(",
]) {
  assertNotIncludes(executorSource, callerBoundaryNeedle, "image generation executor must stay below caller boundary");
}

for (const realExecutionNeedle of [
  "requestAiImageForWorkflow",
  "resolveModelImageUrl",
  "prepareRemoteImageResultAsset",
  "buildImageGenerationSuccessPayload",
  "buildImageGenerationCommandEmptyPromptWarningStatePatch",
  "buildImageGenerationCommandRunningStatePatch",
  "requireRunningStateBuilderAdapter",
  "buildImageGenerationCommandFailureStatePatch",
  "requireFailureStateBuilderAdapter",
  "buildImageGenerationCommandHistoryParams",
  "buildImageGenerationCommandRequestParams",
  "getImageGenerationCommandRatioForRequest",
  "getImageGenerationCommandCountForRequest",
  "buildImageGenerationCommandResolvedModelImagesDiagnostics",
  "buildImageGenerationCommandRunningHistoryItem",
  "buildImageGenerationCommandSuccessHistoryWriteRequests",
  "buildImageGenerationCommandFailureHistoryPatch",
  "createHistorySuccessWriteRequest",
  "buildImageGenerationSuccessOperation",
  "requireSuccessOperationBuilderAdapter",
  "requestImageGenerationWithFetch",
  "normalizeGeneratedImageUrls",
]) {
  assertIncludes(executorSource, realExecutionNeedle, `image generation executor should own real execution detail ${realExecutionNeedle}`);
}
assertNotIncludes(
  executorSource,
  'fetch("/api/ai/image"',
  "image generation executor should use the AI image facade instead of calling the Next route directly"
);

const pilotDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandExecutorDiagnostic",
  "export type ImageGenerationCommandExecutorResult",
  "image generation executor diagnostic type"
);
const executionDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandExecutionDiagnostic",
  "export type ImageGenerationCommandExecutionResult",
  "image generation execution diagnostic type"
);
const emptyPromptWarningPatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandEmptyPromptWarningStatePatchDiagnostic",
  "export type ImageGenerationCommandEmptyPromptWarningStatePatchResult",
  "image generation empty prompt warning patch diagnostic type"
);
const historyParamsDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandHistoryParamsDiagnostic",
  "export type ImageGenerationCommandHistoryParamsResult",
  "image generation history params diagnostic type"
);
const requestParamsDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandRequestParamsDiagnostic",
  "export type ImageGenerationCommandRequestParamsResult",
  "image generation request params diagnostic type"
);
const resolvedModelImagesDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandResolvedModelImagesDiagnostic = {",
  "export type ImageGenerationCommandResolvedModelImagesDiagnosticsResult",
  "image generation resolved model images diagnostic type"
);
const runningHistoryItemDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandRunningHistoryItemDiagnostic",
  "export type ImageGenerationCommandRunningHistoryItemResult",
  "image generation running history item diagnostic type"
);
const successHistoryWriteRequestsDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandSuccessHistoryWriteRequestsDiagnostic",
  "export type ImageGenerationCommandSuccessHistoryWriteRequestsResult",
  "image generation success history write requests diagnostic type"
);
const failureHistoryPatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandFailureHistoryPatchDiagnostic",
  "export type ImageGenerationCommandFailureHistoryPatchResult",
  "image generation failure history patch diagnostic type"
);
const runningPatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandRunningStatePatchDiagnostic",
  "export type ImageGenerationCommandRunningStatePatchResult",
  "image generation running state patch diagnostic type"
);
const failurePatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandFailureStatePatchDiagnostic",
  "export type ImageGenerationCommandFailureStatePatchResult",
  "image generation failure state patch diagnostic type"
);
const successOperationDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandSuccessOperationDiagnostic",
  "export type ImageGenerationCommandSuccessOperationResult",
  "image generation success operation diagnostic type"
);
const diagnosticSafetySource = [
  pilotDiagnosticTypeSource,
  executionDiagnosticTypeSource,
  emptyPromptWarningPatchDiagnosticTypeSource,
  historyParamsDiagnosticTypeSource,
  requestParamsDiagnosticTypeSource,
  resolvedModelImagesDiagnosticTypeSource,
  runningHistoryItemDiagnosticTypeSource,
  successHistoryWriteRequestsDiagnosticTypeSource,
  failureHistoryPatchDiagnosticTypeSource,
  runningPatchDiagnosticTypeSource,
  failurePatchDiagnosticTypeSource,
  successOperationDiagnosticTypeSource,
].join("\n");

for (const leakNeedle of [
  "rawUrl",
  "dataUrl",
  "base64",
  "Blob",
  "fullCommand",
  "fullNodeData",
  "sourceImageUrl:",
  "imageUrl:",
  "displayUrl",
  "objectUrl",
  "sourceUrl",
  "promptPreview",
  "fullPrompt",
  "requestPayload",
  "historyPayload",
  "afterSnapshot",
]) {
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "image generation command executor diagnostic safety");
}

for (const allowedDiagnosticField of [
  "promptPresent",
  "promptLength",
  "generationMode",
  "requestedCount",
  "referencedImageCount",
  "inputArtifactCount",
  "outputPlacementIntent",
  "successHistoryLabel",
  "selectionIntent",
  "modelPresent",
  "hasModelConfigId",
]) {
  assertIncludes(executorSource, allowedDiagnosticField, `safe image generation diagnostic field ${allowedDiagnosticField}`);
}

assertIncludes(dryRunSource, "planImageGenerationCommandDryRun", "Phase 7-1 dry-run should remain in place");
for (const productionSource of [
  { label: "WorkflowCanvas", source: workflowCanvasSource },
  { label: "image generation runner", source: imageGenerationRunnerSource },
]) {
  assert(!productionSource.source.includes("executeImageGenerationCommandPilot"), `${productionSource.label} must not call image generation executor pilot`);
  assert(
    !productionSource.source.includes("executeImageGenerationCommandDryRunIntegration"),
    `${productionSource.label} must not call image generation dry-run integration`
  );
}
assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-image-generation-runner"',
  "WorkflowCanvas should import image generation runner hook"
);
assertNotIncludes(
  workflowCanvasSource,
  'from "./generation/image-generation-command-executor"',
  "WorkflowCanvas should not import image generation executor directly"
);
assertIncludes(
  imageGenerationRunnerSource,
  'from "../generation/image-generation-command-executor"',
  "image generation runner should import real image generation executor"
);
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandEmptyPromptWarningStatePatch", "image generation runner should import image generation empty prompt warning patch wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandSuccessOperation", "image generation runner should import image generation success operation wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandRunningStatePatch", "image generation runner should import image generation running patch wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandFailureStatePatch", "image generation runner should import image generation failure patch wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandHistoryParams", "image generation runner should import image generation history params wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandResolvedModelImagesDiagnostics", "image generation runner should import image generation diagnostics wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandRequestParams", "image generation runner should import image generation request params wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandRunningHistoryItem", "image generation runner should import image generation running history wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandSuccessHistoryWriteRequests", "image generation runner should import image generation success history wrapper");
assertIncludes(imageGenerationRunnerSource, "buildImageGenerationCommandFailureHistoryPatch", "image generation runner should import image generation failure history wrapper");
assertIncludes(imageGenerationRunnerSource, "executeImageGenerationCommand", "image generation runner should import real image generation executor");
assertNotIncludes(
  workflowCanvasSource,
  'from "./generation/image-generation-operation"',
  "WorkflowCanvas should not import image generation operation directly"
);

const generationStart = imageGenerationRunnerSource.indexOf("const runImageGeneration = useCallback(");
const generationEnd = imageGenerationRunnerSource.indexOf("  return { runImageGeneration };", generationStart);
assert(generationStart > 0 && generationEnd > generationStart, "image generation runner should have an isolated runImageGeneration implementation");
const runImageGenerationSource = imageGenerationRunnerSource.slice(generationStart, generationEnd);
const detailBranchEnd = runImageGenerationSource.indexOf("const contextNodes = options?.nodes ?? nodes;");
assert(detailBranchEnd > 0, "runImageGeneration should keep early detail page branch section");
const detailBranchSource = runImageGenerationSource.slice(0, detailBranchEnd);
const emptyPromptStart = runImageGenerationSource.indexOf("if (!prompt) {");
const emptyPromptEnd = runImageGenerationSource.indexOf("const generationBeforeSnapshot = getCurrentCanvasSnapshot();", emptyPromptStart);
assert(emptyPromptStart > 0 && emptyPromptEnd > emptyPromptStart, "runImageGeneration should have an isolated empty prompt section");
const emptyPromptSource = runImageGenerationSource.slice(emptyPromptStart, emptyPromptEnd);
const runningPatchStart = runImageGenerationSource.indexOf("imageGenerationControllersRef.current.set");
const runningPatchEnd = runImageGenerationSource.indexOf("const historySource = resolvedImageUrls.length", runningPatchStart);
assert(runningPatchStart > 0 && runningPatchEnd > runningPatchStart, "runImageGeneration should have an isolated running patch section");
const runningPatchSource = runImageGenerationSource.slice(runningPatchStart, runningPatchEnd);
const executionCallbacksStart = runImageGenerationSource.indexOf("onModelImagesResolved: (modelImageUrls) => {");
const executionCallbacksEnd = runImageGenerationSource.indexOf("adapters: {", executionCallbacksStart);
assert(
  executionCallbacksStart > 0 && executionCallbacksEnd > executionCallbacksStart,
  "runImageGeneration should have an isolated executor callback section"
);
const executionCallbacksSource = runImageGenerationSource.slice(executionCallbacksStart, executionCallbacksEnd);
const successHistoryStart = runImageGenerationSource.indexOf("const { requests: successHistoryWriteRequests } = buildImageGenerationCommandSuccessHistoryWriteRequests");
const successOperationStart = runImageGenerationSource.indexOf("const { operation } = buildImageGenerationCommandSuccessOperation", successHistoryStart);
assert(
  successHistoryStart > 0 && successOperationStart > successHistoryStart,
  "runImageGeneration should have an isolated success history section"
);
const successHistorySource = runImageGenerationSource.slice(successHistoryStart, successOperationStart);
const failurePatchStart = runImageGenerationSource.indexOf("const { patchNodes: patchFailureNodes }");
const failurePatchEnd = runImageGenerationSource.indexOf("showNotice(finalMessageSafe)", failurePatchStart);
assert(failurePatchStart > 0 && failurePatchEnd > failurePatchStart, "runImageGeneration should have an isolated failure patch section");
const failurePatchSource = runImageGenerationSource.slice(failurePatchStart, failurePatchEnd);
const abortLifecycleStart = runImageGenerationSource.indexOf("const abortController = new AbortController();");
const abortLifecycleEnd = runImageGenerationSource.indexOf("const { patchNodes: patchRunningNodes }", abortLifecycleStart);
assert(
  abortLifecycleStart > 0 && abortLifecycleEnd > abortLifecycleStart,
  "runImageGeneration should have an isolated cancellation lifecycle setup section"
);
const abortLifecycleSource = runImageGenerationSource.slice(abortLifecycleStart, abortLifecycleEnd);
const runningHistoryWriteStart = runImageGenerationSource.indexOf("try {", runImageGenerationSource.indexOf("let historyStartedAt = startedAt;"));
const runningHistoryWriteEnd = runImageGenerationSource.indexOf("try {", runningHistoryWriteStart + 1);
assert(
  runningHistoryWriteStart > 0 && runningHistoryWriteEnd > runningHistoryWriteStart,
  "runImageGeneration should have an isolated running history write section"
);
const runningHistoryWriteSource = runImageGenerationSource.slice(runningHistoryWriteStart, runningHistoryWriteEnd);
const successCommitStart = runImageGenerationSource.indexOf(
  "const completedAt = new Date().toISOString();",
  executionCallbacksEnd
);
const successCommitEnd = runImageGenerationSource.indexOf("} catch (error) {", successCommitStart);
assert(successCommitStart > 0 && successCommitEnd > successCommitStart, "runImageGeneration should have an isolated success commit section");
const successCommitSource = runImageGenerationSource.slice(successCommitStart, successCommitEnd);
const failureCatchStart = runImageGenerationSource.indexOf("} catch (error) {", successCommitEnd);
const failureCatchEnd = runImageGenerationSource.indexOf("} finally {", failureCatchStart);
assert(failureCatchStart > 0 && failureCatchEnd > failureCatchStart, "runImageGeneration should have an isolated failure catch section");
const failureCatchSource = runImageGenerationSource.slice(failureCatchStart, failureCatchEnd);
const cancellationCleanupStart = runImageGenerationSource.indexOf("} finally {", failureCatchEnd);
const cancellationCleanupEnd = runImageGenerationSource.indexOf("    },", cancellationCleanupStart);
assert(
  cancellationCleanupStart > 0 && cancellationCleanupEnd > cancellationCleanupStart,
  "runImageGeneration should have an isolated cancellation cleanup section"
);
const cancellationCleanupSource = runImageGenerationSource.slice(cancellationCleanupStart, cancellationCleanupEnd);
const migratedImageGenerationDelegations = [
  {
    helper: "buildImageGenerationCommandEmptyPromptWarningStatePatch",
    workflowCall: "buildImageGenerationCommandEmptyPromptWarningStatePatch({",
    label: "empty prompt warning state patch",
  },
  {
    helper: "buildImageGenerationCommandRunningStatePatch",
    workflowCall: "buildImageGenerationCommandRunningStatePatch({",
    label: "running state patch",
  },
  {
    helper: "buildImageGenerationCommandHistoryParams",
    workflowCall: "buildImageGenerationCommandHistoryParams({",
    label: "history params",
  },
  {
    helper: "buildImageGenerationCommandRequestParams",
    workflowCall: "buildImageGenerationCommandRequestParams({",
    label: "request params",
  },
  {
    helper: "buildImageGenerationCommandRunningHistoryItem",
    workflowCall: "buildImageGenerationCommandRunningHistoryItem({",
    label: "running history item",
  },
  {
    helper: "executeImageGenerationCommand",
    workflowCall: "await executeImageGenerationCommand({",
    label: "payload execution",
  },
  {
    helper: "buildImageGenerationCommandResolvedModelImagesDiagnostics",
    workflowCall: "buildImageGenerationCommandResolvedModelImagesDiagnostics({",
    label: "resolved model image diagnostics",
  },
  {
    helper: "buildImageGenerationCommandSuccessHistoryWriteRequests",
    workflowCall: "buildImageGenerationCommandSuccessHistoryWriteRequests({",
    label: "success history write requests",
  },
  {
    helper: "buildImageGenerationCommandSuccessOperation",
    workflowCall: "buildImageGenerationCommandSuccessOperation({",
    label: "success operation",
  },
  {
    helper: "buildImageGenerationCommandFailureHistoryPatch",
    workflowCall: "buildImageGenerationCommandFailureHistoryPatch({",
    label: "failure history patch",
  },
  {
    helper: "buildImageGenerationCommandFailureStatePatch",
    workflowCall: "buildImageGenerationCommandFailureStatePatch({",
    label: "failure state patch",
  },
];
const remainingWorkflowCanvasBoundaries = [
  {
    needle: "runDetailPageScreenGeneration(node, options)",
    label: "detail screen dispatch",
  },
  {
    needle: "runLongImageStitch(node, { nodes: options?.nodes, edges })",
    label: "detail stitch dispatch",
  },
  {
    needle: "getCurrentCanvasSnapshot()",
    label: "snapshot timing",
  },
  {
    needle: "const abortController = new AbortController();",
    label: "abort controller lifecycle",
  },
  {
    needle: "setNodes(patchEmptyPromptWarningNodes)",
    label: "empty prompt patch commit",
  },
  {
    needle: "setNodes(patchRunningNodes)",
    label: "running patch commit",
  },
  {
    needle: "setNodes(patchFailureNodes)",
    label: "failure patch commit",
  },
  {
    needle: "historyService.createHistoryItem(runningHistoryItemPayload)",
    label: "running history write",
  },
  {
    needle: "historyService.updateHistoryItem(request.historyId, request.patch)",
    label: "success history update",
  },
  {
    needle: "historyService.createHistoryItem(request.payload)",
    label: "success history create",
  },
  {
    needle: ".updateHistoryItem(primaryHistoryId, failureHistoryPatch)",
    label: "failure history write",
  },
  {
    needle: "clearHistoryListCache();",
    label: "history cache invalidation",
  },
  {
    needle: "refreshHistory({ force: true })",
    label: "history modal refresh",
  },
  {
    needle: "applyCanvasStateChange(operation.historyLabel",
    label: "canvas success commit",
  },
  {
    needle: "showNotice(operation.noticeMessage)",
    label: "success notice",
  },
  {
    needle: "showNotice(finalMessageSafe)",
    label: "failure notice",
  },
  {
    needle: "normalizeWorkflowRunErrorMessage(error",
    label: "caller error normalization",
  },
  {
    needle: "buildCancelledGenerationError()",
    label: "cancellation error mapping",
  },
  {
    needle: "getImageModelId(imageParams.model)",
    label: "API settings model resolution",
  },
  {
    needle: "getImageModelConfigId(imageParams.model)",
    label: "API settings model config resolution",
  },
];

for (const delegation of migratedImageGenerationDelegations) {
  assertIncludes(
    executorSource,
    delegation.helper,
    `image generation closeout migrated helper ${delegation.label}`
  );
  assertOccurrenceCount(
    runImageGenerationSource,
    delegation.workflowCall,
    1,
    `WorkflowCanvas image generation closeout delegation ${delegation.label}`
  );
}

for (const boundary of remainingWorkflowCanvasBoundaries) {
  assertIncludes(
    runImageGenerationSource,
    boundary.needle,
    `WorkflowCanvas image generation closeout caller boundary ${boundary.label}`
  );
}

assertInOrder(
  runImageGenerationSource,
  [
    "if (isDetailPageScreenNode(node))",
    "if (isDetailPageStitchNode(node))",
    "const contextNodes = options?.nodes ?? nodes;",
    "if (!prompt) {",
    "buildImageGenerationCommandEmptyPromptWarningStatePatch({",
    "const generationBeforeSnapshot = getCurrentCanvasSnapshot();",
    "const abortController = new AbortController();",
    "buildImageGenerationCommandRunningStatePatch({",
    "buildImageGenerationCommandHistoryParams({",
    "buildImageGenerationCommandRunningHistoryItem({",
    "historyService.createHistoryItem(runningHistoryItemPayload)",
    "buildImageGenerationCommandRequestParams({",
    "await executeImageGenerationCommand({",
    "buildImageGenerationCommandResolvedModelImagesDiagnostics({",
    "buildImageGenerationCommandSuccessHistoryWriteRequests({",
    "const liveCurrentSnapshot = getCurrentCanvasSnapshot();",
    "const currentSnapshot =",
    "buildImageGenerationCommandSuccessOperation({",
    "applyCanvasStateChange(operation.historyLabel",
    "showNotice(operation.noticeMessage)",
    "} catch (error) {",
    "buildImageGenerationCommandFailureHistoryPatch({",
    "buildImageGenerationCommandFailureStatePatch({",
    "showNotice(finalMessageSafe)",
    "} finally {",
    "imageGenerationControllersRef.current.delete(generationTargetNode.id);",
  ],
  "WorkflowCanvas image generation closeout execution order"
);

assertIncludes(runImageGenerationSource, "await executeImageGenerationCommand({", "WorkflowCanvas should delegate image generation payload execution");
assertIncludes(runImageGenerationSource, "historyService.createHistoryItem", "WorkflowCanvas should keep history writes");
assertIncludes(runImageGenerationSource, "buildImageGenerationCommandHistoryParams({", "WorkflowCanvas should delegate image generation history params construction");
assertIncludes(runImageGenerationSource, "buildImageGenerationCommandRequestParams({", "WorkflowCanvas should delegate image generation request params construction");
assertIncludes(
  runImageGenerationSource,
  "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
  "WorkflowCanvas should keep API settings model resolution"
);
assertIncludes(
  runImageGenerationSource,
  "modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model)",
  "WorkflowCanvas should keep API settings model config resolution"
);
assertInOrder(
  runImageGenerationSource,
  [
    "const { requestParams } = buildImageGenerationCommandRequestParams({",
    "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
    "modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model)",
    "await executeImageGenerationCommand({",
    "...requestParams",
    "onModelImagesResolved: (modelImageUrls) => {",
    "...requestParams",
  ],
  "WorkflowCanvas image generation request params boundary"
);
assertIncludes(runImageGenerationSource, "buildImageGenerationCommandRunningHistoryItem({", "WorkflowCanvas should delegate image generation running history payload construction");
assertIncludes(runImageGenerationSource, "historyService.createHistoryItem(runningHistoryItemPayload)", "WorkflowCanvas should still write running history");
assertIncludes(detailBranchSource, "isDetailPageScreenNode(node)", "WorkflowCanvas should keep detail screen branch");
assertIncludes(detailBranchSource, "runDetailPageScreenGeneration(node, options)", "WorkflowCanvas should keep detail screen dispatch");
assertIncludes(detailBranchSource, "isDetailPageStitchNode(node)", "WorkflowCanvas should keep long image stitch branch");
assertIncludes(detailBranchSource, "runLongImageStitch(node", "WorkflowCanvas should keep long image stitch dispatch");
assertInOrder(
  detailBranchSource,
  [
    "if (isDetailPageScreenNode(node))",
    "return runDetailPageScreenGeneration(node, options);",
    "if (isDetailPageStitchNode(node))",
    "return runLongImageStitch(node, { nodes: options?.nodes, edges });",
  ],
  "WorkflowCanvas detail/stitch early branch boundary"
);
assertIncludes(emptyPromptSource, "console.warn(\"[workflow-canvas] empty prompt diagnostic\"", "WorkflowCanvas should keep empty prompt diagnostics");
assertIncludes(emptyPromptSource, "buildImageGenerationCommandEmptyPromptWarningStatePatch({", "WorkflowCanvas should delegate empty prompt warning patch construction");
assertIncludes(emptyPromptSource, "setNodes(patchEmptyPromptWarningNodes)", "WorkflowCanvas should still apply empty prompt warning patch");
assertNotIncludes(emptyPromptSource, "current.map((currentNode)", "WorkflowCanvas should not build empty prompt warning patch inline");
assertNotIncludes(emptyPromptSource, 'status: "warning"', "WorkflowCanvas should not own empty prompt warning status patch");
assertIncludes(emptyPromptSource, "showNotice(message)", "WorkflowCanvas should keep empty prompt notice");
assertIncludes(emptyPromptSource, "throw new Error(message)", "WorkflowCanvas should keep empty prompt error boundary");
assertIncludes(runImageGenerationSource, "const abortController = new AbortController();", "WorkflowCanvas should own image generation abort controller");
assertIncludes(runImageGenerationSource, "throwIfGenerationCancelled", "WorkflowCanvas should own cancellation guard");
assertIncludes(runImageGenerationSource, "buildCancelledGenerationError()", "WorkflowCanvas should keep cancellation error mapping");
assertIncludes(runImageGenerationSource, "imageGenerationControllersRef.current.set", "WorkflowCanvas should register generation controller");
assertIncludes(runImageGenerationSource, "imageGenerationControllersRef.current.delete", "WorkflowCanvas should clean generation controller");
assertInOrder(
  abortLifecycleSource,
  [
    "const abortController = new AbortController();",
    "const throwIfGenerationCancelled = () => {",
    "throw buildCancelledGenerationError();",
    "imageGenerationControllersRef.current.set(generationTargetNode.id, abortController);",
  ],
  "WorkflowCanvas cancellation lifecycle setup boundary"
);
assertInOrder(
  runImageGenerationSource,
  [
    "const abortController = new AbortController();",
    "imageGenerationControllersRef.current.set(generationTargetNode.id, abortController);",
    "abortSignal: abortController.signal",
    "throwIfCancelled: throwIfGenerationCancelled",
    "} finally {",
    "imageGenerationControllersRef.current.delete(generationTargetNode.id);",
  ],
  "WorkflowCanvas cancellation lifecycle order"
);
assertIncludes(
  executionCallbacksSource,
  "buildImageGenerationCommandResolvedModelImagesDiagnostics({",
  "WorkflowCanvas should delegate image generation diagnostics object construction"
);
assertIncludes(
  executionCallbacksSource,
  "logWorkflowImageGenerationDiagnostics({",
  "WorkflowCanvas should keep generation diagnostics callback"
);
assertIncludes(
  executionCallbacksSource,
  "toolCallTargetNodeId: resolvedModelImagesDiagnostics.workflowDiagnosticInput.requestTargetNodeId",
  "WorkflowCanvas should map neutral executor diagnostics to existing log field"
);
assertIncludes(
  executionCallbacksSource,
  'console.info("[image-debug] /api/ai/image request", resolvedModelImagesDiagnostics.debugRequestDiagnostic)',
  "WorkflowCanvas should keep development request diagnostics logging"
);
assertIncludes(
  executionCallbacksSource,
  'console.info("[workflow-canvas] Generating image", resolvedModelImagesDiagnostics.generatingDiagnostic)',
  "WorkflowCanvas should keep request diagnostics logging"
);
assertIncludes(executionCallbacksSource, "console.info(\"[workflow-canvas] Generating image\"", "WorkflowCanvas should keep request diagnostics logging");
assertIncludes(executionCallbacksSource, "onApiResponse: (diagnostic) =>", "WorkflowCanvas should keep API response diagnostics callback");
assertNotIncludes(executionCallbacksSource, "new Set((stateTargetNode", "WorkflowCanvas should not build reference source diagnostics inline");
assertNotIncludes(executionCallbacksSource, "referencesResolvedFromOptionsNodes =", "WorkflowCanvas should not build reference resolution diagnostics inline");
assertNotIncludes(executionCallbacksSource, "imageUrlsSummary: modelImageUrls.map", "WorkflowCanvas should not build debug image URL summaries inline");
assertNotIncludes(executionCallbacksSource, "imageUrlTypes: modelImageUrls.map", "WorkflowCanvas should not build request image URL types inline");
assertIncludes(successHistorySource, "historyService.updateHistoryItem", "WorkflowCanvas should keep success history updates");
assertIncludes(successHistorySource, "historyService.createHistoryItem", "WorkflowCanvas should keep success history creates");
assertIncludes(successHistorySource, "successHistoryWriteRequests.map(async (request)", "WorkflowCanvas should write executor-built success history requests");
assertNotIncludes(successHistorySource, "createHistorySuccessWriteRequest(entry", "WorkflowCanvas should not build image generation success history requests inline");
assertNotIncludes(successHistorySource, "successPayload.historyItemPayloads.map(async (entry)", "WorkflowCanvas should not iterate raw image generation success payloads for history requests");
assertIncludes(successHistorySource, "clearHistoryListCache();", "WorkflowCanvas should keep history cache invalidation");
assertIncludes(successHistorySource, "refreshHistory({ force: true })", "WorkflowCanvas should keep history modal refresh");
assertIncludes(successHistorySource, "const liveCurrentSnapshot = getCurrentCanvasSnapshot();", "WorkflowCanvas should keep post-history snapshot capture");
assertInOrder(
  runningHistoryWriteSource,
  [
    "historyService.createHistoryItem(runningHistoryItemPayload)",
    "primaryHistoryId = runningHistory.id;",
    "historyStartedAt = runningHistory.createdAt;",
    "clearHistoryListCache();",
    "refreshHistory({ force: true })",
  ],
  "WorkflowCanvas running history write boundary"
);
assertInOrder(
  runImageGenerationSource,
  [
    "const { requests: successHistoryWriteRequests } = buildImageGenerationCommandSuccessHistoryWriteRequests",
    "await Promise.all(",
    "clearHistoryListCache();",
    "const liveCurrentSnapshot = getCurrentCanvasSnapshot();",
    "const currentSnapshot =",
    "const { operation } = buildImageGenerationCommandSuccessOperation",
    "applyCanvasStateChange(operation.historyLabel",
    "showNotice(operation.noticeMessage)",
  ],
  "WorkflowCanvas success commit boundary"
);
assertInOrder(
  successCommitSource,
  [
    "const completedAt = new Date().toISOString();",
    "buildImageGenerationCommandSuccessHistoryWriteRequests",
    "historyService.updateHistoryItem",
    "historyService.createHistoryItem",
    "clearHistoryListCache();",
    "const liveCurrentSnapshot = getCurrentCanvasSnapshot();",
    "const currentSnapshot =",
    "buildImageGenerationCommandSuccessOperation",
    "if (!operation.targetAvailable)",
    "applyCanvasStateChange(operation.historyLabel",
    "showNotice(operation.noticeMessage)",
  ],
  "WorkflowCanvas success history/snapshot/commit audit"
);
assertIncludes(
  runningPatchSource,
  "buildImageGenerationCommandRunningStatePatch({",
  "WorkflowCanvas should delegate running patch construction"
);
assertIncludes(runningPatchSource, "setNodes(patchRunningNodes)", "WorkflowCanvas should still apply running patch");
assertNotIncludes(runningPatchSource, "current.map((currentNode)", "WorkflowCanvas should not build running patch inline");
assertNotIncludes(runningPatchSource, 'status: "running"', "WorkflowCanvas should not own running node status patch");
assertIncludes(
  failurePatchSource,
  "buildImageGenerationCommandFailureStatePatch({",
  "WorkflowCanvas should delegate failure patch construction"
);
assertIncludes(failurePatchSource, "setNodes(patchFailureNodes)", "WorkflowCanvas should still apply failure patch");
assertNotIncludes(failurePatchSource, "current.map((currentNode)", "WorkflowCanvas should not build failure patch inline");
assertNotIncludes(failurePatchSource, 'status: cancelled ?', "WorkflowCanvas should not own failure node status patch");
assertNotIncludes(failurePatchSource, "error: cancelled", "WorkflowCanvas should not own failure node error patch");
assertIncludes(runImageGenerationSource, ".updateHistoryItem(primaryHistoryId", "WorkflowCanvas should keep failure history update");
assertIncludes(runImageGenerationSource, "buildImageGenerationCommandFailureHistoryPatch({", "WorkflowCanvas should delegate failure history patch construction");
assertIncludes(runImageGenerationSource, ".updateHistoryItem(primaryHistoryId, failureHistoryPatch)", "WorkflowCanvas should write executor-built failure history patch");
assertIncludes(runImageGenerationSource, "showNotice(finalMessageSafe)", "WorkflowCanvas should keep failure/cancel notice");
assertIncludes(runImageGenerationSource, "if (!cancelled) {", "WorkflowCanvas should keep cancellation throw boundary");
assertIncludes(runImageGenerationSource, "throw error instanceof Error ? error : new Error(finalMessageSafe)", "WorkflowCanvas should keep failure rethrow");
assertInOrder(
  failureCatchSource,
  [
    "normalizeWorkflowRunErrorMessage(error",
    "isCancelledGenerationError(error)",
    "buildImageGenerationCommandFailureHistoryPatch",
    ".updateHistoryItem(primaryHistoryId, failureHistoryPatch)",
    "buildImageGenerationCommandFailureStatePatch",
    "setNodes(patchFailureNodes)",
    "showNotice(finalMessageSafe)",
    "if (!cancelled) {",
    "throw error instanceof Error ? error : new Error(finalMessageSafe)",
  ],
  "WorkflowCanvas failure/cancel boundary audit"
);
assertInOrder(
  cancellationCleanupSource,
  [
    "if (imageGenerationControllersRef.current.get(generationTargetNode.id) === abortController)",
    "imageGenerationControllersRef.current.delete(generationTargetNode.id);",
  ],
  "WorkflowCanvas cancellation cleanup boundary"
);
assertIncludes(
  runImageGenerationSource,
  "buildImageGenerationCommandSuccessOperation({",
  "WorkflowCanvas should delegate success operation construction"
);
assertNotIncludes(
  runImageGenerationSource,
  "buildImageGenerationSuccessOperation({",
  "WorkflowCanvas should not build image generation success operation directly"
);
assertIncludes(runImageGenerationSource, "applyCanvasStateChange(operation.historyLabel", "WorkflowCanvas should keep canvas commit");
assertIncludes(runImageGenerationSource, "showNotice(operation.noticeMessage)", "WorkflowCanvas should keep success notice");
assertIncludes(runImageGenerationSource, "throwIfGenerationCancelled", "WorkflowCanvas should keep cancellation guard wiring");

for (const movedNeedle of [
  "requestAiImageForWorkflow",
  "prepareRemoteImageResultAsset",
  "buildImageGenerationSuccessPayload({",
  "const payload =",
  "generatedImageUrls",
  "ImageGenerationOperationImageInput",
  "ratio: getImageRatioForRequest(imageParams)",
  "count: getImageCountForRequest(imageParams.multiplier)",
]) {
  assertNotIncludes(runImageGenerationSource, movedNeedle, `WorkflowCanvas should move image generation executor work ${movedNeedle}`);
}

for (const callerOwnedNeedle of [
  "setNodes(patchEmptyPromptWarningNodes)",
  "setNodes(patchRunningNodes)",
  "setNodes(patchFailureNodes)",
  "buildImageGenerationCommandSuccessOperation({",
  "historyService",
  "applyCanvasStateChange(operation.historyLabel",
]) {
  assertIncludes(
    runImageGenerationSource,
    callerOwnedNeedle,
    `WorkflowCanvas should still own image generation caller boundary ${callerOwnedNeedle}`
  );
}

assertOccurrenceCount(runImageGenerationSource, "await executeImageGenerationCommand({", 1, "WorkflowCanvas image generation executor call");
assertOccurrenceCount(runImageGenerationSource, "buildImageGenerationCommandRequestParams({", 1, "WorkflowCanvas request params wrapper call");
assertOccurrenceCount(runImageGenerationSource, "...requestParams", 2, "WorkflowCanvas request params reuse");
assertOccurrenceCount(runImageGenerationSource, "buildImageGenerationCommandSuccessOperation({", 1, "WorkflowCanvas success operation wrapper call");
assertOccurrenceCount(runImageGenerationSource, "applyCanvasStateChange(operation.historyLabel", 1, "WorkflowCanvas success canvas commit");
assertOccurrenceCount(runImageGenerationSource, "showNotice(operation.noticeMessage)", 1, "WorkflowCanvas success notice");
assertOccurrenceCount(runImageGenerationSource, "showNotice(finalMessageSafe)", 1, "WorkflowCanvas failure/cancel notice");
assertOccurrenceCount(runImageGenerationSource, "new AbortController()", 1, "WorkflowCanvas image generation abort controller");
assertOccurrenceCount(runImageGenerationSource, "imageGenerationControllersRef.current.set", 1, "WorkflowCanvas controller registration");
assertOccurrenceCount(runImageGenerationSource, "imageGenerationControllersRef.current.delete", 1, "WorkflowCanvas controller cleanup");

console.log("image generation command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor owns image generation payload execution detail: ok");
console.log("caller-boundary purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas image generation closeout audit: ok");
console.log("WorkflowCanvas image generation high-coupling boundary audit: ok");
console.log("WorkflowCanvas image generation remaining caller boundaries: ok");
console.log("WorkflowCanvas minimal image generation integration: ok");
