import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }
  return readFileSync(filePath, "utf8");
}

function loadTsModule(relativePath, requireMap = {}, extraSandbox = {}) {
  const source = read(relativePath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  const sandbox = {
    module: cjsModule,
    exports: cjsModule.exports,
    require: (id) => {
      if (id in requireMap) return requireMap[id];
      return require(id);
    },
    process: { env: { NODE_ENV: "development" }, cwd: () => repoRoot },
    console,
    URL,
    Buffer,
    ...extraSandbox,
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertNotIncludes(source, needle, label) {
  assert(!String(source).includes(needle), `${label} should not include ${needle}`);
}

const backendPromptTerms = [
  "VisualTaskGateway",
  "VisualTaskPlanner",
  "VisualBrief",
  "VisualIntent",
  "VisualTaskIR",
  "run_image_generation",
  "toolCall",
  "patch",
  "schema",
  "Zod",
  "executionMode",
  "orchestrator",
  "Gateway",
  "Planner",
  "validator",
  "route contract",
  "fallbackRoute",
  "diagnostic",
];

function assertPromptClean(prompt, label, extraForbidden = []) {
  for (const term of [...backendPromptTerms, ...extraForbidden]) {
    assertNotIncludes(prompt, term, label);
  }
}

function assertDiagnosticSafe(diagnostic, label) {
  const serialized = JSON.stringify(diagnostic);
  for (const forbidden of ["https://", "http://", "data:image", "finalImagePrompt", "raw schema", "raw Zod", "apiKey", "sk-"]) {
    assertNotIncludes(serialized, forbidden, `${label} diagnostic`);
  }
}

function assertUserVisibleDiagnosticSafe(message, label) {
  for (const forbidden of ["VisualTaskGateway", "schema", "Zod", "toolCall", "patch", "executionMode", "fallbackRoute", "diagnostic"]) {
    assertNotIncludes(message, forbidden, label);
  }
}

const workflowAgentHookSource = read("src/components/workflow/agent/use-workflow-agent.ts");
const visualTaskGatewaySource = read("src/lib/workflow-agent/visual-task-gateway.ts");
const imageQuestionPlannerSource = read("src/lib/workflow-agent/image-question-planner.ts");
const workflowAgentRequestAssembly = workflowAgentHookSource.slice(
  workflowAgentHookSource.indexOf("let nodesForRequest = config.nodes"),
  workflowAgentHookSource.indexOf("const response = await fetch")
);

assert(
  workflowAgentHookSource.includes("shouldPrepareImageQuestionStableSource") &&
    workflowAgentHookSource.includes("prepareImageQuestionStableSourceContext") &&
    workflowAgentHookSource.includes("withImageQuestionStableSourceDiagnostics"),
  "frontend should prepare stable selected/current image URLs for image_question before request"
);
assert(
  workflowAgentRequestAssembly.indexOf("let visualTaskGatewayPreview = decideVisualTaskRoute") <
    workflowAgentRequestAssembly.indexOf("shouldPrepareImageQuestionStableSource"),
  "frontend should preview image_question route before stable source preparation"
);
assert(
  workflowAgentHookSource.includes("ensureWorkflowImageStableSourceUrl") &&
    workflowAgentHookSource.includes("applyWorkflowImageStableSourceToNode"),
  "frontend image_question preparation should reuse existing stable source helpers"
);
assert(
  visualTaskGatewaySource.includes("imageQuestionStableSourceAttempted") &&
    visualTaskGatewaySource.includes("imageQuestionReadableImageCount"),
  "runtime diagnostics should include image_question stable source fields"
);
assert(
  imageQuestionPlannerSource.includes('lower.startsWith("data:image/")'),
  "image question planner should reject raw data URLs and require stable image sources"
);
assert(
  imageQuestionPlannerSource.includes('"/api/asset-media/"') &&
    imageQuestionPlannerSource.includes('"/api/history-media/"') &&
    imageQuestionPlannerSource.includes('"/minflow-assets/"') &&
    imageQuestionPlannerSource.includes("requestOrigin"),
  "image question planner should normalize safe local stable URLs before reasoning"
);
assert(
  imageQuestionPlannerSource.includes("prepareImageQuestionImagesForReasoning") &&
    imageQuestionPlannerSource.includes("readAssetMediaFile") &&
    imageQuestionPlannerSource.includes("readHistoryMediaFile") &&
    imageQuestionPlannerSource.includes("server_data_url"),
  "image question planner should transport safe local media as provider-readable server payloads"
);

function createImageNode(id, overrides = {}) {
  return {
    id,
    kind: "image",
    title: id,
    position: { x: 100, y: 100 },
    imageSummary: { usableImage: { imageUrl: `https://mock.local/${id}.png` } },
    ...overrides,
  };
}

function createCanvasContext({ nodes = [], selectedNodeIds = [], focusedNodeId = null } = {}) {
  return {
    selectedNodeIds,
    selectedEdgeIds: [],
    focusedNodeId,
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes,
    edges: [],
  };
}

function createReference(nodeId, order, label = `Image ${order}`) {
  return {
    nodeId,
    order,
    label,
    imageUrl: `https://mock.local/${nodeId}.png`,
  };
}

function getCreatedImagePatch(response) {
  return getCreatedImagePatches(response)[0] ?? null;
}

function getCreatedImagePatches(response) {
  return response.patches.filter((patch) => patch.op === "create_node" && patch.nodeKind === "image");
}

function getPrompt(response) {
  return getCreatedImagePatch(response)?.node?.prompt ?? "";
}

function getReferenceSourceIds(response) {
  return response.patches
    .filter((patch) => patch.op === "add_node_reference")
    .map((patch) => patch.sourceNodeId);
}

function hasRunImageGeneration(response) {
  return response.toolCalls.some((toolCall) => toolCall.name === "run_image_generation");
}

function assertCreatedImageModel(response, expectedModel, label) {
  const patches = getCreatedImagePatches(response);
  assert(patches.length > 0, `${label}: should create image patches`);
  patches.forEach((patch, index) => {
    assert(patch.node?.model === expectedModel, `${label}: image node ${index + 1} should use selected model`);
    assert(
      patch.node?.imageGenerationSettings?.model === expectedModel,
      `${label}: image node ${index + 1} settings should keep selected model`
    );
  });
}

function assertTextToImageCleanResult(result, label) {
  assert(result.diagnostic.gatewayRoute === "text_to_image", `${label}: gateway route`);
  assert(result.diagnostic.executedRoute === "text_to_image", `${label}: executed route`);
  assert(result.diagnostic.plannerUsed === "text_to_image_planner", `${label}: planner marker`);
  assert(result.diagnostic.createdImageNode, `${label}: should create image node`);
  assert(result.diagnostic.calledRunImageGeneration, `${label}: should call run_image_generation`);
  assert(result.diagnostic.imageUrlCount === 0, `${label}: should not use image urls`);
  if (result.diagnostic.semanticTakeoverApplied) {
    assert(result.diagnostic.semanticTakeoverRoute === "text_to_image", `${label}: semantic takeover route`);
    assert(result.diagnostic.semanticUserGoalType === "image_result", `${label}: semantic goal`);
    assert(result.diagnostic.semanticExecutionIntent === "text_to_image", `${label}: semantic execution intent`);
    assert(result.diagnostic.semanticIgnoreAmbientImages === true, `${label}: semantic ignores ambient images`);
    assert(result.diagnostic.semanticUseSelectedImage === false, `${label}: semantic does not use selected image`);
    assert(result.diagnostic.semanticUseCurrentImage === false, `${label}: semantic does not use current image`);
  } else {
    assert(result.diagnostic.taskSwitchingExplicitIntent === "text_to_image", `${label}: task switching intent`);
    assert(result.diagnostic.isNewTask === true, `${label}: should be new task`);
    assert(result.diagnostic.ignoredHistoricalVisualContext === true, `${label}: should ignore visual history`);
  }
  assert(hasRunImageGeneration(result.response), `${label}: tool call`);
  assert(getReferenceSourceIds(result.response).length === 0, `${label}: should not bind references`);
  assertPromptClean(getPrompt(result.response), `${label}: prompt`, [
    "Image 1",
    "Image 2",
    "reference image",
    "selected image",
    "current image",
    "base image",
    "preserve current image",
    "keep existing text/layout",
  ]);
}

const semanticNormalTakeoverScenarios = new Set([
  "normal_chat",
  "semantic_takeover_normal_answer",
  "semantic_takeover_selected_normal_answer",
  "semantic_takeover_prompt_text",
  "semantic_takeover_selected_prompt_text",
]);

const semanticTextToImageTakeoverScenarios = new Set([
  "text_to_image",
  "semantic_takeover_text_to_image",
  "semantic_takeover_selected_text_to_image",
  "semantic_takeover_lion_avatar",
  "visual_agent_turn_new_text_misuses_previous_analysis",
]);

const semanticCurrentDeltaTakeoverScenarios = new Set([
  "semantic_current_delta_night",
  "semantic_current_delta_day",
  "semantic_current_delta_message_image_policy",
  "semantic_current_delta_missing_base",
]);

const semanticImageQuestionTakeoverScenarios = new Set([
  "semantic_image_question_analyze",
  "semantic_image_question_bad",
  "semantic_image_question_optimize_gateway_normal",
  "semantic_image_question_compare_two",
]);

function assertSemanticNormalTakeover(result, label, userGoalType = "normal_answer") {
  assert(result.diagnostic.semanticTakeoverApplied === true, `${label}: semantic takeover applied`);
  assert(result.diagnostic.semanticTakeoverRoute === "normal_chat", `${label}: semantic takeover route`);
  assert(result.diagnostic.semanticUserGoalType === userGoalType, `${label}: semantic goal type`);
  assert(result.diagnostic.semanticExecutionIntent === "none", `${label}: semantic execution intent`);
  assert(!result.diagnostic.createdImageNode, `${label}: should not create image node`);
  assert(!result.diagnostic.calledRunImageGeneration, `${label}: should not call run_image_generation`);
  assert(!hasRunImageGeneration(result.response), `${label}: should not call image generation tool`);
  assert(result.response.patches.every((patch) => patch.op !== "create_node"), `${label}: should not create nodes`);
}

function assertSemanticCurrentDeltaTakeover(result, label) {
  assert(result.diagnostic.gatewayRoute === "current_image_delta", `${label}: gateway route`);
  assert(result.diagnostic.executedRoute === "current_image_delta", `${label}: executed route`);
  assert(result.diagnostic.plannerUsed === "gated_visual_task_planner", `${label}: planner marker`);
  assert(result.diagnostic.semanticTakeoverApplied === true, `${label}: semantic takeover applied`);
  assert(result.diagnostic.semanticTakeoverRoute === "current_image_delta", `${label}: semantic takeover route`);
  assert(result.diagnostic.semanticUserGoalType === "image_edit_result", `${label}: semantic goal`);
  assert(result.diagnostic.semanticExecutionIntent === "current_image_delta", `${label}: semantic execution intent`);
  assert(result.diagnostic.semanticUseSelectedImage === true, `${label}: semantic uses selected image`);
  assert(result.diagnostic.semanticCurrentDeltaBaseImageAvailable === true, `${label}: base image available`);
  assert(!result.diagnostic.semanticCurrentDeltaFailureReason, `${label}: no semantic current delta failure`);
  assert(result.diagnostic.createdImageNode, `${label}: should create image node`);
  assert(result.diagnostic.calledRunImageGeneration, `${label}: should call run_image_generation`);
  assert(result.diagnostic.imageUrlCount >= 1, `${label}: should count base image`);
  assert(hasRunImageGeneration(result.response), `${label}: tool call`);
  assert(getReferenceSourceIds(result.response).includes("current"), `${label}: should bind current image as base`);
  assertUserVisibleDiagnosticSafe(result.response.assistantMessage.content, `${label}: user visible message`);
}

function assertSemanticImageQuestionTakeover(result, label) {
  assert(result.diagnostic.gatewayRoute === "image_question", `${label}: gateway route`);
  assert(result.diagnostic.executedRoute === "image_question", `${label}: executed route`);
  assert(result.diagnostic.plannerUsed === "image_question_planner", `${label}: planner marker`);
  assert(result.diagnostic.semanticTakeoverApplied === true, `${label}: semantic takeover applied`);
  assert(result.diagnostic.semanticTakeoverRoute === "image_question", `${label}: semantic takeover route`);
  assert(result.diagnostic.semanticUserGoalType === "image_analysis", `${label}: semantic goal`);
  assert(result.diagnostic.semanticExecutionIntent === "image_question", `${label}: semantic execution intent`);
  assert(result.diagnostic.semanticImageQuestionTakeoverAttempted === true, `${label}: image question takeover attempted`);
  assert(result.diagnostic.semanticImageQuestionTakeoverApplied === true, `${label}: image question takeover applied`);
  assert(result.diagnostic.semanticImageQuestionHasUsableImageContext === true, `${label}: usable image context`);
  assert(result.diagnostic.semanticImageQuestionExecutedRoute === "image_question", `${label}: image question executed route`);
  assert(!result.diagnostic.semanticImageQuestionTakeoverSkippedReason, `${label}: no image question skipped reason`);
  assert(!result.diagnostic.createdImageNode, `${label}: should not create image node`);
  assert(!result.diagnostic.calledRunImageGeneration, `${label}: should not call run_image_generation`);
  assert(!hasRunImageGeneration(result.response), `${label}: should not call image generation tool`);
  assert(result.response.patches.every((patch) => patch.op !== "create_node"), `${label}: should not create nodes`);
  assert(result.diagnostic.imageQuestionProviderPayloadCount >= 1, `${label}: provider image payload`);
  assert(result.diagnostic.runReasoningReceivedImageUrl === true, `${label}: reasoning should receive image payload`);
  assertUserVisibleDiagnosticSafe(result.response.assistantMessage.content, `${label}: user visible message`);
}

function assertNoGatewayDecisionEvent(result, label) {
  assert(
    !result.events.some((event) => event?.event === "visual_task_gateway_decision"),
    `${label}: should not enter visual gateway`
  );
}

function createMockSemanticTurnPlan(overrides = {}) {
  const { contextPolicy, ...rest } = overrides;
  return {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    assistantReply: "我会先理解你的目标。",
    intentSummary: "Mock semantic dry-run plan.",
    confidence: 0.9,
    needsClarification: false,
    ...rest,
    contextPolicy: {
      useMessageImages: false,
      useSelectedImage: false,
      useCurrentImage: false,
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImage: false,
      ignoreAmbientImages: true,
      reason: "Mock semantic dry-run context policy.",
      ...(contextPolicy ?? {}),
    },
  };
}

function createMockSemanticTurnResult(scenario, userMessage) {
  const normalized = userMessage.replace(/\s+/g, "");
  if (scenario === "semantic_brain_failed_text_to_image" || scenario === "semantic_failure_old_text_to_image") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "normal_answer",
        executionIntent: "none",
        requiresCanvasExecution: false,
        contextPolicy: { ignoreAmbientImages: true },
        intentSummary: "Semantic brain failed open.",
        confidence: 0,
      }),
      failureReason: "mock_semantic_turn_failure",
    };
  }
  if (scenario === "semantic_current_delta_malformed") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "clarification",
        executionIntent: "none",
        requiresCanvasExecution: false,
        contextPolicy: { ignoreAmbientImages: true },
        intentSummary: "Malformed semantic current-delta output failed open.",
        confidence: 0,
      }),
      failureReason: "mock_malformed_semantic_turn_output",
      schemaIssueCodes: ["invalid_json"],
      rawShape: "text",
    };
  }
  if (scenario === "semantic_disagrees_text_to_image") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "normal_answer",
        executionIntent: "none",
        requiresCanvasExecution: false,
        contextPolicy: { ignoreAmbientImages: true },
        intentSummary: "Mock disagreement with gateway.",
        confidence: 0.7,
      }),
    };
  }
  if (scenario === "semantic_current_delta_low_confidence") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "image_edit_result",
        executionIntent: "current_image_delta",
        requiresCanvasExecution: true,
        contextPolicy: { useCurrentImage: true, useSelectedImage: true, ignoreAmbientImages: false },
        intentSummary: "Low-confidence current image edit request.",
        confidence: 0.6,
      }),
    };
  }
  if (scenario === "semantic_image_question_low_confidence") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "image_analysis",
        executionIntent: "image_question",
        requiresCanvasExecution: false,
        contextPolicy: { useSelectedImage: true, ignoreAmbientImages: false },
        intentSummary: "Low-confidence image analysis request.",
        confidence: 0.6,
      }),
    };
  }
  if (scenario === "semantic_image_question_malformed") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "image_analysis",
        executionIntent: "image_question",
        requiresCanvasExecution: false,
        contextPolicy: { useSelectedImage: true, ignoreAmbientImages: false },
        intentSummary: "Malformed semantic image-question output failed open.",
        confidence: 0,
      }),
      failureReason: "mock_malformed_semantic_image_question_output",
      schemaIssueCodes: ["invalid_json"],
      rawShape: "text",
    };
  }
  if (scenario === "ambiguous_continuation") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "clarification",
        executionIntent: "none",
        requiresCanvasExecution: false,
        contextPolicy: { ignoreAmbientImages: true },
        intentSummary: "Ambiguous continuation.",
        confidence: 0.62,
        needsClarification: true,
        clarificationQuestion: "Which direction should continue?",
      }),
    };
  }
  if (scenario === "clarification_needed") {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "clarification",
        executionIntent: "none",
        requiresCanvasExecution: false,
        contextPolicy: { ignoreAmbientImages: true },
        intentSummary: "Needs old route clarification.",
        confidence: 0.82,
        needsClarification: true,
        clarificationQuestion: "Please clarify the target image or requested action.",
      }),
    };
  }
  if (semanticNormalTakeoverScenarios.has(scenario) || normalized.includes("能做什么") || normalized.includes("支持什么")) {
    const promptText = scenario === "semantic_takeover_prompt_text" || scenario === "semantic_takeover_selected_prompt_text";
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: promptText ? "prompt_text" : "normal_answer",
        executionIntent: "none",
        requiresCanvasExecution: false,
        contextPolicy: { ignoreAmbientImages: true },
        intentSummary: promptText ? "Prompt writing request." : "Capability or ordinary chat question.",
      }),
    };
  }
  if (
    semanticImageQuestionTakeoverScenarios.has(scenario) ||
    scenario === "semantic_image_question_current_delta_conflict" ||
    scenario === "semantic_image_question_missing_image" ||
    scenario === "reference_semantic_image_question_conflict" ||
    scenario === "semantic_image_analysis_no_takeover" ||
    scenario === "image_question" ||
    scenario === "image_question_empty_url"
  ) {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "image_analysis",
        executionIntent: "image_question",
        requiresCanvasExecution: scenario === "semantic_image_question_compare_two",
        contextPolicy: {
          useSelectedImage: true,
          useCurrentImage: scenario !== "semantic_image_question_missing_image",
          useMessageImages: scenario === "semantic_image_question_compare_two" || scenario === "reference_semantic_image_question_conflict",
          ignoreAmbientImages: false,
        },
        intentSummary: "Image analysis request.",
      }),
    };
  }
  if (scenario === "semantic_current_delta_no_takeover" || scenario === "correction" || scenario.startsWith("current_image_delta")) {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "image_edit_result",
        executionIntent: "current_image_delta",
        requiresCanvasExecution: true,
        contextPolicy: { useCurrentImage: true, useSelectedImage: true, ignoreAmbientImages: false },
        intentSummary: "Current image edit request.",
      }),
    };
  }
  if (semanticCurrentDeltaTakeoverScenarios.has(scenario)) {
    const messageImagePolicy = scenario === "semantic_current_delta_message_image_policy";
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "image_edit_result",
        executionIntent: "current_image_delta",
        requiresCanvasExecution: true,
        contextPolicy: messageImagePolicy
          ? { useMessageImages: true, useCurrentImage: false, useSelectedImage: false, ignoreAmbientImages: false }
          : { useCurrentImage: true, useSelectedImage: true, ignoreAmbientImages: false },
        intentSummary: "Current image edit request.",
        confidence: 0.92,
      }),
    };
  }
  if (
    scenario.startsWith("reference") ||
    scenario === "image_question_to_generation" ||
    scenario === "image_question_continuation_missing" ||
    normalized.includes("根据分析")
  ) {
    return {
      plan: createMockSemanticTurnPlan({
        userGoalType: "reference_image_result",
        executionIntent: "reference_image_generation",
        requiresCanvasExecution: true,
        contextPolicy: { useMessageImages: true, usePreviousImageAnalysis: normalized.includes("根据分析"), ignoreAmbientImages: false },
        intentSummary: "Reference-based image request.",
      }),
    };
  }
  if (semanticTextToImageTakeoverScenarios.has(scenario)) {
    return { plan: createMockSemanticTurnPlan() };
  }
  return { plan: createMockSemanticTurnPlan() };
}

function classifyMockImageQuestionUrlKind(value) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) return "empty";
  const lower = normalized.toLowerCase();
  if (lower.startsWith("blob:")) return "blob";
  if (lower.startsWith("data:image/")) return "data";
  if (/^https?:\/\//i.test(normalized)) return "http";
  if (normalized.startsWith("/api/asset-media/")) return "asset_media";
  if (normalized.startsWith("/api/history-media/")) return "history_media";
  if (normalized.startsWith("/minflow-assets/")) return "minflow_assets";
  return "invalid";
}

function hasMockMultiImageQuestionIntent(userMessage = "") {
  const normalized = userMessage.toLowerCase();
  const compact = normalized.replace(/\s+/g, "");
  return (
    /\b(compare|both images|two images|these images|multiple images|side by side)\b/i.test(normalized) ||
    compact.includes("对比") ||
    compact.includes("两张") ||
    compact.includes("多张") ||
    compact.includes("这几张") ||
    compact.includes("分别") ||
    compact.includes("图1和图2") ||
    (compact.includes("图1") && compact.includes("图2"))
  );
}

function rankMockImageQuestionSource(source, priority = 0) {
  if (source === "selected_node") return 4000 + priority;
  if (source === "message_chip") return 3000 + priority;
  if (source === "recent_generated" || source === "visual_brief_task") return 1000 + priority;
  return 2000 + priority;
}

function mockImageQuestionKeys(image) {
  const keys = [];
  try {
    const parsed = new URL(image.imageUrl);
    keys.push(`url:${image.imageUrlKind}:${parsed.origin.toLowerCase()}${parsed.pathname.toLowerCase()}`);
  } catch {
    if (typeof image.imageUrl === "string" && image.imageUrl.startsWith("/")) {
      keys.push(`url:${image.imageUrlKind}:${image.imageUrl.toLowerCase()}`);
    }
  }
  if (image.nodeId) keys.push(`node:${image.nodeId}`);
  if (image.imageId) keys.push(`image:${image.imageId}`);
  return keys;
}

function selectMockImageQuestionImages({ visualTaskContextPack, referenceImages = [], requestOrigin, userMessage } = {}) {
  const candidates = [
    ...(visualTaskContextPack?.selectedImages ?? []).map((image, index) => ({
      ...image,
      selectionRank: rankMockImageQuestionSource(image.source, 100 - index),
    })),
    ...(visualTaskContextPack?.currentImageCandidates ?? []).map((image, index) => ({
      ...image,
      selectionRank: rankMockImageQuestionSource(image.source, (image.priority ?? 0) - index),
    })),
    ...(visualTaskContextPack?.messageImages ?? []).map((image, index) => ({
      ...image,
      selectionRank: rankMockImageQuestionSource(image.source, 100 - index),
    })),
    ...referenceImages.map((image, index) => ({
      imageId: image.nodeId ? `node:${image.nodeId}` : `reference:${image.order}`,
      nodeId: image.nodeId,
      label: image.label,
      imageUrl: image.imageUrl,
      source: "message_chip",
      isUserAttached: true,
      selectionRank: rankMockImageQuestionSource("message_chip", 50 - index),
    })),
  ];
  const preparedImages = candidates.flatMap((image) => {
    const kind = classifyMockImageQuestionUrlKind(image.imageUrl);
    if (kind === "http") return [{ ...image, imageUrlKind: kind }];
    if (["asset_media", "history_media", "minflow_assets"].includes(kind) && requestOrigin) {
      try {
        return [{ ...image, imageUrl: new URL(image.imageUrl, requestOrigin).toString(), imageUrlKind: kind }];
      } catch {
        return [];
      }
    }
    return [];
  }).sort((left, right) => right.selectionRank - left.selectionRank);
  const seen = new Set();
  const dedupedImages = preparedImages.filter((image) => {
    const keys = mockImageQuestionKeys(image);
    if (keys.length === 0 || keys.some((key) => seen.has(key))) return false;
    keys.forEach((key) => seen.add(key));
    return true;
  });
  const multiImageRequested = hasMockMultiImageQuestionIntent(userMessage ?? visualTaskContextPack?.userMessage ?? "");
  const singleImageDefaultApplied = !multiImageRequested && dedupedImages.length > 1;
  const images = singleImageDefaultApplied ? dedupedImages.slice(0, 1) : dedupedImages;

  return {
    images,
    diagnostics: {
      imageQuestionPreparedImageCount: preparedImages.length,
      imageQuestionDedupedImageCount: dedupedImages.length,
      imageQuestionProviderPayloadCount: images.length,
      imageQuestionDroppedDuplicateCount: Math.max(0, preparedImages.length - dedupedImages.length),
      imageQuestionSingleImageDefaultApplied: singleImageDefaultApplied,
      imageQuestionMultiImageRequested: multiImageRequested,
      imageQuestionSelectedInputSourceKind: images[0]?.source,
    },
  };
}

function collectMockImageQuestionImages(input = {}) {
  return selectMockImageQuestionImages(input).images;
}

function createHarness(scenario) {
  const events = [];
  const switchingPolicyModule = loadTsModule("src/lib/workflow-agent/visual-task-switching-policy.ts");
  const gatewayModule = loadTsModule("src/lib/workflow-agent/visual-task-gateway.ts", {
    "./visual-task-switching-policy": switchingPolicyModule,
  });
  const requireMap = {
    "node:crypto": require("node:crypto"),
    "./agent-schemas": {
      createAgentRunStep: (step) => step,
      parseWorkflowAgentPlan: (plan) => plan,
      summarizeWorkflowAgentSchemaError: (error) => (error instanceof Error ? error.message : String(error)),
    },
    "./agent-planner": {
      planWorkflowAgentWithLlm: async () => {
        throw new Error(`Unexpected executable workflow planner call in ${scenario}`);
      },
    },
    "./normal-chat-planner": {
      planNormalChatAnswer: async ({ userMessage }) => {
        if (
          !semanticNormalTakeoverScenarios.has(scenario) &&
          scenario !== "ambiguous_continuation" &&
          scenario !== "semantic_current_delta_low_confidence" &&
          scenario !== "semantic_current_delta_malformed"
        ) {
          throw new Error(`Unexpected normal chat planner call in ${scenario}`);
        }
        return {
          route: "normal_chat",
          answer: userMessage.includes("能做什么")
            ? "我可以帮你普通聊天、看图分析、生成新图片、参考图片出图、基于当前图局部修改，也可以继续修正上一轮结果。"
            : "我可以帮你做几类事情：普通对话、分析选中的图片、生成新图片、根据参考图生成新图、在当前图基础上做局部修改，以及根据上一轮结果继续调整。",
        };
      },
    },
    "./web-assisted-chat-planner": {
      planWebAssistedChatAnswer: async () => {
        throw new Error(`Unexpected web-assisted planner call in ${scenario}`);
      },
    },
    "./web-search-decision": {
      decideWebAssistedChatEligibility: () => ({
        eligible: false,
        reason: "disabled",
        explicitFreshIntent: false,
      }),
      decideAgentWebSearch: () => ({
        shouldSearch: false,
        shouldDenyWhenDisabled: false,
        explicitRequest: false,
        reason: "E2E visual route harness keeps web search out of visual routes.",
      }),
      hasExplicitFreshIntent: () => false,
    },
    "./agent-semantic-turn-planner": {
      planSemanticTurn: async ({ userMessage }) => createMockSemanticTurnResult(scenario, userMessage),
    },
    "./agent-brain-shadow": {
      runAgentBrainTurnPrimary: async () => ({
        plan: {
          decision: "reply",
          assistantReply: "Legacy visual route harness fallback.",
          intentSummary: "Legacy visual route harness fallback.",
          contextUsage: {
            useMessageImages: false,
            useSelectedImage: false,
            usePreviousGeneratedImage: false,
            usePendingPlan: false,
            orderedReferenceNodeIds: [],
            lineageMode: "fresh",
            reason: "Legacy visual route harness fallback.",
          },
          confidence: 0,
          requiresCanvasExecution: false,
        },
        failureReason: "legacy_visual_route_harness",
        schemaIssueCodes: ["planner_exception"],
        rawShape: "text",
        recoveredByNormalizer: false,
      }),
    },
    "./agent-brain-action-compiler": {
      compileAgentBrainAction: () => {
        throw new Error(`Unexpected primary Brain action compilation in legacy scenario ${scenario}`);
      },
    },
    "./agent-brain-turn-memory": {
      createAgentBrainExecutionMemory: () => undefined,
      createAgentBrainProposalMemory: () => undefined,
      resolveLatestAgentBrainPendingPlan: () => undefined,
    },
    "./agent-templates": {
      buildWorkflowAgentTemplatePlan: () => null,
      getWorkflowAgentTemplate: () => null,
      matchWorkflowAgentTemplate: () => null,
    },
    "./visual-brief-planner": {
      planVisualBrief: async ({ referenceImages }) => ({
        intent: "generate_image",
        referenceRoles: referenceImages.map((image, index) => ({
          imageId: image.label,
          nodeId: image.nodeId,
          order: image.order,
          role: index === 0 ? "product_reference" : "style_reference",
          roleDescription: index === 0 ? "Product identity reference." : "Human, scene, or style reference.",
          mustPreserve: [],
          mustNotCopy: [],
        })),
        mustPreserve: ["Keep the intended product identity and visual composition."],
        mustChange: ["Create the requested new visual."],
        compositionRequirements: [],
        sceneRequirements: [],
        styleRequirements: [],
        negativeConstraints: ["Avoid fake brand marks."],
        finalImagePrompt: "Legacy brief prompt that should be overridden by the compiler.",
      }),
    },
    "./visual-brief-correction": {
      buildVisualBriefCorrectionPrompt: async () => ({
        strengthenedPrompt:
          "Only reduce the airflow effect while keeping the product, people, composition, text layout, lighting, and background stable.",
        internalExecutionNotes: ["Use original source references only."],
      }),
    },
    "./visual-brief-schemas": {
      isBlobVisualBriefImageUrl: (value) => typeof value === "string" && value.startsWith("blob:"),
    },
    "./visual-task-ir-builder": {
      buildVisualTaskIRFromVisualIntent: (input) => input,
    },
    "./visual-task-ir": {
      compileFinalImagePromptFromVisualTaskIR: (input) => {
        const message = input.userMessage ?? "";
        if (message.includes("Previous visual analysis summary")) {
          return "Use 图1 as the visual basis. Create an improved polished version with clearer subject hierarchy, cleaner lighting, fewer distracting background elements, and refined product or hand edges while preserving the main subject and visual intent.";
        }
        if (message.includes("style") || message.includes("poster")) {
          return "Use the first reference image as the product identity source and the second reference image as the style and poster atmosphere reference. Generate a premium ecommerce poster while preserving the product appearance. Clean ecommerce headline or selling-point copy is allowed when it supports the design. Do not copy real brand logos.";
        }
        return "Use the first reference image as the product reference and the second reference image as the woman and scene reference. Generate a new image where the woman naturally holds the product. Do not copy real brand logos.";
      },
    },
    "./visual-intent-router": {
      routeVisualIntent: async () => {
        if (!scenario.startsWith("reference")) {
          throw new Error(`Unexpected VisualIntentRouter call in ${scenario}`);
        }
        return {
          domain: "visual",
          intent: "visual_controlled_regenerate",
          executionMode: "visual_brief_controlled_regenerate",
          targetRefs: [
            { label: "Image 1", role: "product_reference", reason: "Product identity." },
            { label: "Image 2", role: "style_reference", reason: "Human, scene, or style." },
          ],
          changeInstructions: ["Generate the requested reference-based composition."],
          preserveInstructions: ["Keep the product appearance from Image 1."],
          materialInstructions: [],
          negativeInstructions: ["Do not copy real brand marks."],
          confidence: 0.9,
          reason: "Reference image generation.",
        };
      },
    },
    "./visual-task-planner": {
      planVisualTaskWithGPT: async ({ contextPack }) => {
        if (
          ![
            "current_image_delta",
            "semantic_current_delta_no_takeover",
            "current_image_delta_real_ui",
            "current_image_delta_selected_only",
            "current_image_delta_id_mismatch",
            "current_image_delta_planner_parse_recovered",
            "current_image_delta_source_refs",
            "current_image_delta_no_node_id",
            "current_image_delta_planner_schema_failed",
            "current_image_delta_validator_rejected",
            "semantic_current_delta_night",
            "semantic_current_delta_day",
            "semantic_current_delta_message_image_policy",
            "semantic_image_question_current_delta_conflict",
          ].includes(scenario)
        ) {
          throw new Error(`Unexpected VisualTaskPlanner call in ${scenario}`);
        }
        const base = contextPack.currentImageCandidates[0];
        if (scenario === "current_image_delta_planner_schema_failed") {
          return {
            taskType: "clarification_needed",
            references: [],
            userIntentSummary: "Unable to plan.",
            changeInstructions: [],
            preserveInstructions: [],
            textPolicy: {
              preserveExistingText: false,
              allowPosterText: true,
              doNotCopyReferenceText: false,
              avoidGarbledText: true,
              userRequestedNoText: false,
            },
            finalImagePrompt: "",
            userVisibleSummary: "Unable to plan.",
            confidence: 0.2,
            clarificationQuestion: "Which image should be edited?",
          };
        }
        if (scenario === "current_image_delta_planner_parse_recovered") {
          return {
            taskType: "clarification_needed",
            references: [],
            userIntentSummary: "VisualTaskPlanner failed.",
            changeInstructions: [],
            preserveInstructions: [],
            textPolicy: {
              preserveExistingText: false,
              allowPosterText: true,
              doNotCopyReferenceText: false,
              avoidGarbledText: true,
              userRequestedNoText: false,
            },
            finalImagePrompt: "",
            userVisibleSummary: "Unable to plan.",
            confidence: 0,
            clarificationQuestion: "Please confirm the target image.",
          };
        }
        const finalImagePrompt =
          scenario === "current_image_delta_validator_rejected"
            ? "Use the current image as the base image. Clean ecommerce headline allowed."
            : "Use the current image as the base image. Only add a subtle translucent airflow effect from the fan toward the face. Keep everything else stable, including the people, product position, background, lighting, existing text content, and typography layout.";
        const baseRef =
          scenario === "current_image_delta_id_mismatch"
            ? {
                imageId: "node:missing-planner-id",
                nodeId: "missing-planner-node",
                label: "Planner mismatch",
                reason: "Planner returned a mismatched base image.",
              }
            : {
                imageId: base.imageId,
                nodeId: base.nodeId,
                label: base.label,
                reason: "Selected/current generated image is the base image.",
              };
        return {
          taskType: "current_image_delta",
          baseImage: {
            imageId: baseRef.imageId,
            nodeId: baseRef.nodeId,
            label: baseRef.label,
            reason: baseRef.reason,
          },
          references: [
            {
              imageId: baseRef.imageId,
              nodeId: baseRef.nodeId,
              label: baseRef.label,
              role: "base_image",
              reason: baseRef.reason,
            },
          ],
          userIntentSummary: "Add a visible airflow effect only.",
          changeInstructions: ["Only add a subtle airflow effect from the fan toward the face."],
          preserveInstructions: ["Keep everything else unchanged, including existing text content and typography layout."],
          textPolicy: {
            preserveExistingText: true,
            allowPosterText: false,
            doNotCopyReferenceText: true,
            avoidGarbledText: true,
            userRequestedNoText: false,
          },
          finalImagePrompt,
          userVisibleSummary: "Add only the airflow effect to the current image.",
          confidence: 0.92,
        };
      },
    },
    "./final-image-prompt-validator": {
      validateFinalImagePromptForImageGeneration: ({ prompt }) => {
        const issues = backendPromptTerms.filter((term) => prompt.includes(term));
        if (prompt.includes("Clean ecommerce headline")) {
          issues.push("current_image_delta prompt must not allow new poster copy");
        }
        return { ok: issues.length === 0, issues };
      },
    },
    "./visual-task-gateway": gatewayModule,
    "./visual-agent-turn-planner": {
      planVisualAgentTurn: async ({ userMessage, conversation, visualBriefReferenceImageCount }) => {
        const normalized = userMessage.replace(/\s+/g, "");
        const hasPreviousImageAnalysis = (conversation ?? []).some(
          (message) => message.imageQuestionContext?.status === "success"
        );
        const count = normalized.includes("3") || normalized.includes("三") ? 3 : normalized.includes("2") || normalized.includes("两") ? 2 : 1;
        if (normalized.includes("能做什么") || normalized.includes("支持什么") || normalized.includes("支持哪些")) {
          return {
            replyType: "answer_only",
            assistantReply: "可以帮你聊天、看图、生成图片和改图。",
            intentSummary: "Capability question.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: false,
              usePreviousImageAnalysis: false,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "Capability questions do not need visual context.",
            },
            confidence: 0.9,
            needsClarification: false,
            requiresCanvasExecution: false,
          };
        }
        if (
          scenario === "visual_agent_turn_generate_images_answer_only" &&
          (normalized.includes("根据分析") || normalized.includes("出2张") || normalized.includes("类似"))
        ) {
          return {
            replyType: "answer_only",
            assistantReply: "可以，我先给你两张类似风格的文字方案。",
            intentSummary: "The model mislabeled an explicit generation request as answer-only.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: false,
              usePreviousImageAnalysis: false,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "Mock misclassification for regression coverage.",
            },
            confidence: 0.82,
            needsClarification: false,
            requiresCanvasExecution: false,
          };
        }
        if (scenario === "visual_agent_turn_new_text_misuses_previous_analysis") {
          return {
            replyType: "generate_images",
            assistantReply: "I will create the requested image.",
            intentSummary: "The model incorrectly reused previous image analysis for a fresh image request.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: false,
              usePreviousImageAnalysis: true,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "Mock planner mistake for regression coverage.",
            },
            generation: {
              count: 1,
              mode: "same_type_as_previous",
              prompts: [
                {
                  title: "Generated image",
                  finalImagePrompt: "Create an elegant classical Chinese beauty portrait.",
                  referenceNodeIds: [],
                },
              ],
            },
            confidence: 0.9,
            needsClarification: false,
            requiresCanvasExecution: true,
          };
        }
        if (
          normalized.includes("根据分析") ||
          normalized.includes("刚才的建议") ||
          normalized.includes("这类型") ||
          normalized.includes("这个方向")
        ) {
          return {
            replyType: hasPreviousImageAnalysis ? "generate_images" : "clarification",
            assistantReply: hasPreviousImageAnalysis ? "我会根据刚才分析规划同类型图片。" : "需要先有一张成功分析过的图片。",
            intentSummary: "Generate from previous image analysis.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: false,
              usePreviousImageAnalysis: hasPreviousImageAnalysis,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: hasPreviousImageAnalysis
                ? "The user explicitly asks to generate from previous analysis."
                : "No previous successful image analysis is available.",
            },
            generation: hasPreviousImageAnalysis
              ? {
                  count,
                  mode: "same_type_as_previous",
                  variantStrategy: "same_direction_variants",
                  prompts: Array.from({ length: count }, (_, index) => ({
                    title: `Analysis variant ${index + 1}`,
                    finalImagePrompt: "Create an improved same-type visual based on the previous analysis.",
                    referenceNodeIds: [],
                  })),
                }
              : undefined,
            confidence: hasPreviousImageAnalysis ? 0.86 : 0.55,
            needsClarification: !hasPreviousImageAnalysis,
            clarificationQuestion: hasPreviousImageAnalysis ? undefined : "请先选择并分析一张图片，或补充要生成的主体和风格。",
            requiresCanvasExecution:
              scenario === "visual_agent_turn_generate_images_no_execute_flag" ? false : hasPreviousImageAnalysis,
          };
        }
        if (
          (normalized.includes("分析") || normalized.includes("哪里不好")) &&
          (normalized.includes("图") ||
            normalized.includes("产品") ||
            normalized.includes("款产品") ||
            normalized.includes("设计"))
        ) {
          return {
            replyType: "analyze_image",
            assistantReply: "我会分析这张图。",
            intentSummary: "Image question.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: true,
              usePreviousImageAnalysis: false,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "The user asks about the selected/current image.",
            },
            confidence: 0.9,
            needsClarification: false,
            requiresCanvasExecution: false,
          };
        }
        if (
          normalized.includes("别改其他") ||
          normalized.includes("只把背景换成") ||
          normalized.includes("这版上") ||
          normalized.toLowerCase().includes("thisversiononly") ||
          normalized.toLowerCase().includes("keepeverythingelse")
        ) {
          return {
            replyType: "edit_current_image",
            assistantReply: "我会基于当前图做限定修改。",
            intentSummary: "Current image edit.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: true,
              usePreviousImageAnalysis: false,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "The user anchors on the current image.",
            },
            confidence: 0.9,
            needsClarification: false,
            requiresCanvasExecution: true,
          };
        }
        if (normalized.includes("图2") || normalized.includes("图1") || visualBriefReferenceImageCount > 1) {
          return {
            replyType: "reference_generation",
            assistantReply: "我会按参考图关系生成。",
            intentSummary: "Reference image generation.",
            contextUsage: {
              useMessageImages: true,
              useSelectedImage: false,
              usePreviousImageAnalysis: false,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "The user explicitly references image labels.",
            },
            confidence: 0.88,
            needsClarification: false,
            requiresCanvasExecution: true,
          };
        }
        if (normalized.includes("再来一版")) {
          return {
            replyType: "clarification",
            assistantReply: "需要确认要延续哪一版。",
            intentSummary: "Ambiguous continuation.",
            contextUsage: {
              useMessageImages: false,
              useSelectedImage: false,
              usePreviousImageAnalysis: false,
              usePreviousGeneratedImages: false,
              useRecentVisualBrief: false,
              reason: "The request is too ambiguous without context.",
            },
            confidence: 0.45,
            needsClarification: true,
            clarificationQuestion: "你想基于哪张图或哪个方向再来一版？",
            requiresCanvasExecution: false,
          };
        }
        return {
          replyType: "generate_images",
          assistantReply: "我会规划新图片。",
          intentSummary: "New image generation.",
          contextUsage: {
            useMessageImages: false,
            useSelectedImage: false,
            usePreviousImageAnalysis: false,
            usePreviousGeneratedImages: false,
            useRecentVisualBrief: false,
            reason: "The user asks for a new image.",
          },
          generation: {
            count,
            mode: "new_images",
            prompts: [
              {
                title: "New image",
                finalImagePrompt: "Create a new image from the user request.",
                referenceNodeIds: [],
              },
            ],
          },
          confidence: 0.82,
          needsClarification: false,
          requiresCanvasExecution: true,
        };
      },
    },
    "./image-question-planner": {
      classifyImageQuestionImageUrlKind: classifyMockImageQuestionUrlKind,
      collectImageQuestionImages: collectMockImageQuestionImages,
      getImageQuestionTransportFailureDiagnostics: () => undefined,
      planImageQuestion: async ({ userMessage, visualTaskContextPack, referenceImages }) => {
        if (
          scenario !== "image_question" &&
          scenario !== "semantic_image_analysis_no_takeover" &&
          scenario !== "semantic_image_question_low_confidence" &&
          scenario !== "semantic_image_question_malformed" &&
          !semanticImageQuestionTakeoverScenarios.has(scenario)
        ) {
          throw new Error(`Unexpected image-question planner call in ${scenario}`);
        }
        const selectedImages = selectMockImageQuestionImages({
          visualTaskContextPack,
          referenceImages,
          requestOrigin: "http://127.0.0.1:3020",
          userMessage,
        });
        const primaryImage = selectedImages.images[0];
        return {
          answer: userMessage.includes("海报")
            ? "这张图可以做电商海报，但建议强化主体层级、产品卖点和文字可读性。"
            : "这张图主要可以优化主体突出度、构图层次、光线一致性和产品展示清晰度。",
          imageCount: Math.max(1, selectedImages.images.length),
          imageSources: Array.from(new Set(selectedImages.images.map((image) => image.source))),
          imageUrlKinds: Array.from(new Set(selectedImages.images.map((image) => image.imageUrlKind))),
          ...selectedImages.diagnostics,
          imageQuestionTransportAttempted: true,
          imageQuestionTransportSucceeded: true,
          imageQuestionTransportInputKinds: Array.from(new Set(selectedImages.images.map((image) => image.imageUrlKind))),
          imageQuestionTransportOutputKinds: ["remote_url"],
          primaryImage: primaryImage
            ? {
                imageId: primaryImage.imageId ?? `node:${primaryImage.nodeId}`,
                nodeId: primaryImage.nodeId,
                source: primaryImage.source ?? "selected_node",
              }
            : undefined,
          runReasoningReceivedImageUrl: true,
        };
      },
    },
    "./visual-text-to-image-planner": {
      planTextToImage: async ({ userMessage }) => {
        if (
          !semanticTextToImageTakeoverScenarios.has(scenario) &&
          ![
            "semantic_brain_failed_text_to_image",
            "semantic_failure_old_text_to_image",
            "semantic_disagrees_text_to_image",
          ].includes(scenario)
        ) {
          throw new Error(`Unexpected text-to-image planner call in ${scenario}`);
        }
        return {
          route: "text_to_image",
          userIntentSummary: userMessage,
          finalImagePrompt:
            "Create a premium lifestyle image of a purple handheld fan outdoors, held by a woman in natural daylight, clean product photography style.",
          negativeConstraints: ["Avoid fake brand logos.", "Avoid blurry product details."],
          userVisibleSummary: "Create a purple handheld fan lifestyle image.",
          confidence: 0.91,
        };
      },
    },
    "./visual-text-to-image-schemas": {
      validateTextToImagePlan: (plan) => {
        const prompt = plan.finalImagePrompt ?? "";
        const forbidden = ["Image 1", "Image 2", "reference image", "selected image", "current image", "base image"];
        const issues = forbidden.filter((term) => prompt.includes(term));
        return { ok: issues.length === 0, issues };
      },
    },
    "./visual-task-switching-policy": switchingPolicyModule,
  };

  const orchestrator = loadTsModule("src/lib/workflow-agent/agent-orchestrator.ts", requireMap, {
    console: {
      info: (_prefix, detail) => {
        events.push(detail);
      },
      warn: () => {},
      error: () => {},
      log: () => {},
    },
  });

  return { orchestrator, events };
}

function runtimeDiagnostics(events) {
  return events.filter((event) => event?.event === "visual_task_route_runtime_diagnostic");
}

async function runScenario(scenario, input) {
  const harness = createHarness(scenario);
  const response = await harness.orchestrator.runWorkflowAgentOrchestrator(input);
  const diagnostics = runtimeDiagnostics(harness.events);
  assert(diagnostics.length > 0, `${scenario}: expected runtime diagnostic`);
  const diagnostic = diagnostics.at(-1);
  assertDiagnosticSafe(diagnostic, scenario);
  assertUserVisibleDiagnosticSafe(response.assistantMessage.content, `${scenario} user visible message`);
  return { response, diagnostic, events: harness.events };
}

function baseInput(message, options = {}, nodes = []) {
  return {
    message,
    canvasContext: createCanvasContext({ nodes, selectedNodeIds: [] }),
    conversation: [],
    options,
  };
}

const productNode = createImageNode("product", { position: { x: 0, y: 0 } });
const personNode = createImageNode("person", { position: { x: 0, y: 320 } });
const currentNode = createImageNode("current", { position: { x: 420, y: 120 } });
const sourceNode = createImageNode("source", { position: { x: 0, y: 0 } });
const generatedNode = createImageNode("generated", {
  position: { x: 420, y: 0 },
  visualBrief: {
    originalUserMessage: "Create a fan poster.",
    finalImagePrompt: "Clean previous prompt.",
    referenceRoles: [],
    mustPreserve: ["Product identity."],
    mustChange: ["Airflow."],
    negativeConstraints: [],
    sourceReferenceNodeIds: ["source"],
    createdAt: "2026-05-21T00:00:00.000Z",
  },
});

const textResult = await runScenario(
  "text_to_image",
  baseInput("Generate an image of a purple fan outdoors, with a woman holding the fan.", {
    imageGenerationSettings: {
      model: "nano banana pro",
      aspectRatio: "1:1",
      quality: "medium",
      resolution: "1k",
      multiplier: "1x",
    },
  })
);
assert(textResult.diagnostic.gatewayRoute === "text_to_image", "text_to_image gateway route");
assert(textResult.diagnostic.executedRoute === "text_to_image", "text_to_image executed route");
assert(textResult.diagnostic.plannerUsed === "text_to_image_planner", "text_to_image planner marker");
assert(textResult.diagnostic.createdImageNode, "text_to_image should create image node");
assert(textResult.diagnostic.calledRunImageGeneration, "text_to_image should call run_image_generation");
assert(textResult.diagnostic.imageUrlCount === 0, "text_to_image should not use image urls");
assert(textResult.diagnostic.semanticTakeoverApplied === true, "text_to_image semantic takeover applied");
assert(textResult.diagnostic.semanticTakeoverRoute === "text_to_image", "text_to_image semantic takeover route");
assert(textResult.diagnostic.semanticIgnoreAmbientImages === true, "text_to_image semantic ignores ambient images");
assert(textResult.diagnostic.existingGatewayRoute === "text_to_image", "text_to_image semantic existing route");
assert(hasRunImageGeneration(textResult.response), "text_to_image tool call");
assertCreatedImageModel(textResult.response, "nano banana pro", "text_to_image selected agent image model");
assert(getReferenceSourceIds(textResult.response).length === 0, "text_to_image should not bind references");
assertPromptClean(getPrompt(textResult.response), "text_to_image prompt", [
  "Image 1",
  "Image 2",
  "reference image",
  "selected image",
  "current image",
  "base image",
  "preserve current image",
  "keep existing text/layout",
]);

const semanticNormalTakeoverResult = await runScenario(
  "semantic_takeover_normal_answer",
  baseInput("狮子是什么动物？")
);
assertSemanticNormalTakeover(semanticNormalTakeoverResult, "semantic normal answer takeover");
assertNoGatewayDecisionEvent(semanticNormalTakeoverResult, "semantic normal answer takeover");

const semanticPromptTextTakeoverResult = await runScenario(
  "semantic_takeover_prompt_text",
  baseInput("帮我写一个狮子图片提示词")
);
assertSemanticNormalTakeover(semanticPromptTextTakeoverResult, "semantic prompt_text takeover", "prompt_text");
assertNoGatewayDecisionEvent(semanticPromptTextTakeoverResult, "semantic prompt_text takeover");

const semanticLionImageTakeoverResult = await runScenario(
  "semantic_takeover_text_to_image",
  baseInput("我需要一张狮子的图片")
);
assertTextToImageCleanResult(semanticLionImageTakeoverResult, "semantic lion text_to_image takeover");
assertNoGatewayDecisionEvent(semanticLionImageTakeoverResult, "semantic lion text_to_image takeover");

const semanticLionAvatarTakeoverResult = await runScenario(
  "semantic_takeover_lion_avatar",
  baseInput("来个狮子头像")
);
assertTextToImageCleanResult(semanticLionAvatarTakeoverResult, "semantic lion avatar takeover");
assertNoGatewayDecisionEvent(semanticLionAvatarTakeoverResult, "semantic lion avatar takeover");

const semanticFailureTextResult = await runScenario(
  "semantic_brain_failed_text_to_image",
  baseInput("Generate an image of a purple fan outdoors.")
);
assert(semanticFailureTextResult.diagnostic.gatewayRoute === "text_to_image", "semantic failure keeps gateway route");
assert(semanticFailureTextResult.diagnostic.executedRoute === "text_to_image", "semantic failure keeps executed route");
assert(semanticFailureTextResult.diagnostic.plannerUsed === "text_to_image_planner", "semantic failure still uses old planner");
assert(semanticFailureTextResult.diagnostic.semanticFailureReason === "mock_semantic_turn_failure", "semantic failure diagnostic");
assert(semanticFailureTextResult.diagnostic.semanticDisagreesWithGateway === true, "semantic failure disagreement is diagnostic only");
assert(semanticFailureTextResult.diagnostic.semanticTakeoverApplied === false, "semantic failure does not takeover");
assert(semanticFailureTextResult.diagnostic.semanticTakeoverSkippedReason === "semantic_failure", "semantic failure skipped reason");
assert(semanticFailureTextResult.diagnostic.createdImageNode, "semantic failure old chain still creates image node");
assert(semanticFailureTextResult.diagnostic.calledRunImageGeneration, "semantic failure old chain still schedules generation");
assert(hasRunImageGeneration(semanticFailureTextResult.response), "semantic failure old chain tool call remains");

const semanticFailureChineseTextResult = await runScenario(
  "semantic_failure_old_text_to_image",
  baseInput("生成一个女人")
);
assert(semanticFailureChineseTextResult.diagnostic.gatewayRoute === "text_to_image", "semantic Chinese failure keeps gateway route");
assert(semanticFailureChineseTextResult.diagnostic.executedRoute === "text_to_image", "semantic Chinese failure keeps executed route");
assert(semanticFailureChineseTextResult.diagnostic.semanticTakeoverApplied === false, "semantic Chinese failure does not takeover");
assert(semanticFailureChineseTextResult.diagnostic.createdImageNode, "semantic Chinese failure old chain creates image node");
assert(semanticFailureChineseTextResult.diagnostic.calledRunImageGeneration, "semantic Chinese failure old chain schedules generation");

const semanticDisagreeTextResult = await runScenario(
  "semantic_disagrees_text_to_image",
  baseInput("Generate an image of a purple fan outdoors.")
);
assert(semanticDisagreeTextResult.diagnostic.gatewayRoute === "text_to_image", "semantic disagreement keeps gateway route");
assert(semanticDisagreeTextResult.diagnostic.executedRoute === "text_to_image", "semantic disagreement keeps executed route");
assert(semanticDisagreeTextResult.diagnostic.semanticDisagreesWithGateway === true, "semantic disagreement recorded");
assert(semanticDisagreeTextResult.diagnostic.semanticTakeoverApplied === false, "semantic disagreement low-confidence skip");
assert(semanticDisagreeTextResult.diagnostic.plannerUsed === "text_to_image_planner", "semantic disagreement does not change planner");
assert(hasRunImageGeneration(semanticDisagreeTextResult.response), "semantic disagreement old chain tool call remains");

const referenceResult = await runScenario(
  "reference_person_product",
  baseInput(
    "Make image2 woman holding image1 product.",
    {
      visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)],
      imageGenerationSettings: {
        model: "nano banana 2",
        aspectRatio: "1:1",
        quality: "medium",
        resolution: "1k",
        multiplier: "1x",
      },
    },
    [productNode, personNode]
  )
);
assert(referenceResult.diagnostic.gatewayRoute === "reference_image_generation", "reference gateway route");
assert(referenceResult.diagnostic.executedRoute === "reference_image_generation", "reference executed route");
assert(referenceResult.diagnostic.plannerUsed === "visual_intent_router", "reference planner marker");
assert(referenceResult.diagnostic.taskSwitchingExplicitIntent === "reference_image_generation", "reference task switching intent");
assert(referenceResult.diagnostic.createdImageNode, "reference should create image node");
assert(referenceResult.diagnostic.calledRunImageGeneration, "reference should call run_image_generation");
assert(referenceResult.diagnostic.imageUrlCount >= 2, "reference should count reference images");
assert(referenceResult.diagnostic.turnPlannerReplyType === "reference_generation", "reference turn planner reply type");
assert(referenceResult.diagnostic.turnPlannerDisagreesWithGateway === false, "reference turn planner agrees");
assert(referenceResult.diagnostic.semanticTakeoverApplied === false, "reference should not be current_delta semantic takeover");
assert(referenceResult.diagnostic.semanticExecutionIntent === "reference_image_generation", "reference semantic intent remains diagnostic");
assertCreatedImageModel(referenceResult.response, "nano banana 2", "reference selected agent image model");
assert(getReferenceSourceIds(referenceResult.response).includes("product"), "reference should bind product image");
assert(getReferenceSourceIds(referenceResult.response).includes("person"), "reference should bind person image");
assertPromptClean(getPrompt(referenceResult.response), "reference prompt");

const referenceStyleResult = await runScenario(
  "reference_product_style",
  baseInput(
    "Use image1 product and image2 style to create a premium ecommerce poster.",
    { visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)] },
    [productNode, personNode]
  )
);
assert(referenceStyleResult.diagnostic.gatewayRoute === "reference_image_generation", "reference style gateway route");
assert(referenceStyleResult.diagnostic.executedRoute === "reference_image_generation", "reference style executed route");
assert(referenceStyleResult.diagnostic.imageUrlCount >= 2, "reference style should count image urls");
assert(!getPrompt(referenceStyleResult.response).includes("preserve current image"), "reference style should not use current-image validator wording");
assertPromptClean(getPrompt(referenceStyleResult.response), "reference style prompt");

const currentContextPack = {
  userMessage: "this version only add airflow toward the face, keep everything else",
  messageImages: [],
  selectedImages: [],
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Current image",
      imageUrl: "https://mock.local/current.png",
      title: "Current generated image",
      source: "selected_node",
      priority: 100,
      reason: "Selected current image.",
      isGenerated: true,
    },
  ],
  recentVisualBriefTasks: [
    {
      taskId: "task_previous",
      primaryGeneratedNodeId: "current",
      generatedNodeIds: ["current"],
      sourceReferenceNodeIds: ["product", "person"],
      originalUserMessage: "Create the poster.",
    },
  ],
  capabilities: {
    canUseMaskEdit: false,
    canUseInPlaceEdit: false,
    overwritesExistingImage: false,
    executionMode: "controlled_regenerate_new_node",
  },
};

const selectedCurrentContextPack = {
  ...currentContextPack,
  selectedImages: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Selected current image",
      imageUrl: "https://mock.local/current.png",
      title: "Generated current image",
      source: "selected_node",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Selected current image",
      imageUrl: "https://mock.local/current.png",
      title: "Generated current image",
      source: "selected_node",
      priority: 120,
      reason: "Selected generated image in the real UI.",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
};

const messageOnlyCurrentDeltaContextPack = {
  ...currentContextPack,
  selectedImages: [],
  currentImageCandidates: [],
  messageImages: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Message current image",
      imageUrl: "https://mock.local/current.png",
      title: "Current image attached to message",
      source: "message_chip",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
};

const recentGeneratedOnlyContextPack = {
  ...currentContextPack,
  selectedImages: [],
  currentImageCandidates: [
    {
      imageId: "node:generated",
      nodeId: "generated",
      label: "Recent generated image",
      imageUrl: "https://mock.local/generated.png",
      title: "Previous generated image",
      source: "recent_generated",
      priority: 60,
      reason: "Recent VisualBrief generated result.",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
      visualBriefSummary: {
        sourceReferenceNodeIds: ["source"],
        generatedNodeIds: ["generated"],
        primaryGeneratedNodeId: "generated",
      },
    },
  ],
};

const semanticSelectedImageNewTextResult = await runScenario("semantic_takeover_selected_text_to_image", {
  message: "我需要一张狮子的图片",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertTextToImageCleanResult(semanticSelectedImageNewTextResult, "selected image exists -> semantic text_to_image");
assertNoGatewayDecisionEvent(semanticSelectedImageNewTextResult, "selected image exists -> semantic text_to_image");
assert(
  semanticSelectedImageNewTextResult.diagnostic.semanticUseSelectedImage === false,
  "semantic text_to_image should ignore selected image"
);
assert(
  semanticSelectedImageNewTextResult.diagnostic.hasCurrentImageCandidate === false,
  "semantic text_to_image should not expose current image candidate"
);
assert(
  getReferenceSourceIds(semanticSelectedImageNewTextResult.response).length === 0,
  "semantic text_to_image should not use reference image"
);

const semanticSelectedPromptTextResult = await runScenario("semantic_takeover_selected_prompt_text", {
  message: "帮我写一个狮子图片提示词",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertSemanticNormalTakeover(semanticSelectedPromptTextResult, "selected image exists -> semantic prompt_text", "prompt_text");
assertNoGatewayDecisionEvent(semanticSelectedPromptTextResult, "selected image exists -> semantic prompt_text");

const semanticSelectedNormalAnswerResult = await runScenario("semantic_takeover_selected_normal_answer", {
  message: "狮子是什么动物？",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertSemanticNormalTakeover(semanticSelectedNormalAnswerResult, "selected image exists -> semantic normal_answer");
assertNoGatewayDecisionEvent(semanticSelectedNormalAnswerResult, "selected image exists -> semantic normal_answer");

const semanticCurrentDeltaNightResult = await runScenario("semantic_current_delta_night", {
  message: "把这张图改成夜晚",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertSemanticCurrentDeltaTakeover(semanticCurrentDeltaNightResult, "semantic current_delta night takeover");
assertNoGatewayDecisionEvent(semanticCurrentDeltaNightResult, "semantic current_delta night takeover");

const semanticCurrentDeltaDayResult = await runScenario("semantic_current_delta_day", {
  message: "把当前图调成白天",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertSemanticCurrentDeltaTakeover(semanticCurrentDeltaDayResult, "semantic current_delta day takeover");
assertNoGatewayDecisionEvent(semanticCurrentDeltaDayResult, "semantic current_delta day takeover");

const semanticCurrentDeltaMessageImageResult = await runScenario("semantic_current_delta_message_image_policy", {
  message: "鎶婅繖寮犲浘鏀规垚澶滄櫄",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: messageOnlyCurrentDeltaContextPack,
  },
});
assert(
  semanticCurrentDeltaMessageImageResult.diagnostic.gatewayRoute === "current_image_delta",
  "message-image current_delta gateway route"
);
assert(
  semanticCurrentDeltaMessageImageResult.diagnostic.executedRoute === "current_image_delta",
  "message-image current_delta executed route"
);
assert(
  semanticCurrentDeltaMessageImageResult.diagnostic.semanticTakeoverApplied === true,
  "message-image current_delta semantic takeover applied"
);
assert(
  semanticCurrentDeltaMessageImageResult.diagnostic.semanticCurrentDeltaContextAllowedReason === "message_image_context_allowed",
  "message-image current_delta context allowed reason"
);
assert(
  semanticCurrentDeltaMessageImageResult.diagnostic.semanticCurrentDeltaBaseImageAvailable === true,
  "message-image current_delta base available"
);
assert(semanticCurrentDeltaMessageImageResult.diagnostic.createdImageNode, "message-image current_delta should create node");
assert(
  semanticCurrentDeltaMessageImageResult.diagnostic.calledRunImageGeneration,
  "message-image current_delta should call run_image_generation"
);
assertNoGatewayDecisionEvent(semanticCurrentDeltaMessageImageResult, "message-image current_delta takeover");

const semanticCurrentDeltaMissingBaseResult = await runScenario(
  "semantic_current_delta_missing_base",
  baseInput("把这张图改成夜晚")
);
assert(
  semanticCurrentDeltaMissingBaseResult.diagnostic.gatewayRoute === "clarification_needed",
  "semantic current_delta missing base gateway route"
);
assert(
  semanticCurrentDeltaMissingBaseResult.diagnostic.executedRoute === "clarification_needed",
  "semantic current_delta missing base executed route"
);
assert(
  semanticCurrentDeltaMissingBaseResult.diagnostic.plannerUsed === "semantic_current_delta_guard",
  "semantic current_delta missing base guard planner"
);
assert(semanticCurrentDeltaMissingBaseResult.diagnostic.semanticTakeoverApplied === false, "missing base should not apply takeover");
assert(
  semanticCurrentDeltaMissingBaseResult.diagnostic.semanticTakeoverSkippedReason === "missing_base_image",
  "missing base skip reason"
);
assert(
  semanticCurrentDeltaMissingBaseResult.diagnostic.semanticCurrentDeltaBaseImageAvailable === false,
  "missing base availability diagnostic"
);
assert(
  semanticCurrentDeltaMissingBaseResult.diagnostic.semanticCurrentDeltaFailureReason === "missing_base_image",
  "missing base failure diagnostic"
);
assert(!semanticCurrentDeltaMissingBaseResult.diagnostic.createdImageNode, "missing base should not create image node");
assert(!semanticCurrentDeltaMissingBaseResult.diagnostic.calledRunImageGeneration, "missing base should not call run_image_generation");
assert(!hasRunImageGeneration(semanticCurrentDeltaMissingBaseResult.response), "missing base should not call tool");

const semanticCurrentDeltaLowConfidenceResult = await runScenario(
  "semantic_current_delta_low_confidence",
  baseInput("请把它调整一下")
);
assert(
  semanticCurrentDeltaLowConfidenceResult.diagnostic.semanticTakeoverApplied === false,
  "low confidence current_delta should not takeover"
);
assert(
  semanticCurrentDeltaLowConfidenceResult.diagnostic.semanticTakeoverSkippedReason === "low_confidence",
  "low confidence current_delta skip reason"
);
assert(
  semanticCurrentDeltaLowConfidenceResult.diagnostic.executedRoute !== "current_image_delta",
  "low confidence should not enter current_delta through semantic takeover"
);

const semanticCurrentDeltaMalformedResult = await runScenario(
  "semantic_current_delta_malformed",
  baseInput("请把它调整一下")
);
assert(
  semanticCurrentDeltaMalformedResult.diagnostic.semanticTakeoverApplied === false,
  "malformed semantic current_delta should not takeover"
);
assert(
  semanticCurrentDeltaMalformedResult.diagnostic.semanticTakeoverSkippedReason === "semantic_failure",
  "malformed semantic current_delta skip reason"
);
assert(
  semanticCurrentDeltaMalformedResult.diagnostic.semanticFailureReason === "mock_malformed_semantic_turn_output",
  "malformed semantic current_delta failure reason"
);
assert(
  semanticCurrentDeltaMalformedResult.diagnostic.executedRoute !== "current_image_delta",
  "malformed semantic output should not enter current_delta"
);

const semanticImageQuestionAnalyzeResult = await runScenario("semantic_image_question_analyze", {
  message: "分析下这张图",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "分析下这张图",
    },
  },
});
assertSemanticImageQuestionTakeover(semanticImageQuestionAnalyzeResult, "semantic image_question analyze");
assert(semanticImageQuestionAnalyzeResult.diagnostic.imageQuestionProviderPayloadCount === 1, "semantic analyze provider payload count");
assertNoGatewayDecisionEvent(semanticImageQuestionAnalyzeResult, "semantic image_question analyze");

const semanticImageQuestionBadResult = await runScenario("semantic_image_question_bad", {
  message: "这张图哪里不好？",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "这张图哪里不好？",
    },
  },
});
assertSemanticImageQuestionTakeover(semanticImageQuestionBadResult, "semantic image_question bad");
assert(semanticImageQuestionBadResult.diagnostic.imageQuestionProviderPayloadCount === 1, "semantic bad provider payload count");

const semanticImageQuestionOptimizeResult = await runScenario("semantic_image_question_optimize_gateway_normal", {
  message: "这张图适合怎么优化？",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "这张图适合怎么优化？",
    },
  },
});
assertSemanticImageQuestionTakeover(semanticImageQuestionOptimizeResult, "semantic image_question optimize");
assert(semanticImageQuestionOptimizeResult.diagnostic.imageQuestionProviderPayloadCount === 1, "semantic optimize provider payload count");

const semanticImageQuestionCompareResult = await runScenario("semantic_image_question_compare_two", {
  message: "对比这两张图",
  canvasContext: createCanvasContext({
    nodes: [productNode, personNode],
    selectedNodeIds: ["product", "person"],
    focusedNodeId: "product",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "对比这两张图",
      selectedImages: [
        {
          imageId: "node:product",
          nodeId: "product",
          label: "Image 1",
          imageUrl: "https://mock.local/product.png",
          title: "Product image",
          source: "selected_node",
          isUserAttached: true,
        },
        {
          imageId: "node:person",
          nodeId: "person",
          label: "Image 2",
          imageUrl: "https://mock.local/person.png",
          title: "Scene image",
          source: "selected_node",
          isUserAttached: true,
        },
      ],
      currentImageCandidates: [],
      messageImages: [],
    },
  },
});
assertSemanticImageQuestionTakeover(semanticImageQuestionCompareResult, "semantic image_question compare");
assert(semanticImageQuestionCompareResult.diagnostic.semanticImageQuestionMultiImageRequested === true, "semantic compare marks multi-image request");
assert(
  semanticImageQuestionCompareResult.diagnostic.semanticRequiresCanvasExecution === true,
  "semantic compare may require canvas image context"
);
assert(
  semanticImageQuestionCompareResult.diagnostic.semanticImageQuestionTakeoverAllowedReason === "non_generative_image_question",
  "semantic compare allows non-generative image question canvas context"
);
assert(semanticImageQuestionCompareResult.diagnostic.imageQuestionProviderPayloadCount === 2, "semantic compare provider payload count");

const semanticImageQuestionCurrentDeltaConflictResult = await runScenario("semantic_image_question_current_delta_conflict", {
  message: "把这张图改成夜晚",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "把这张图改成夜晚",
    },
  },
});
assert(
  semanticImageQuestionCurrentDeltaConflictResult.diagnostic.semanticImageQuestionTakeoverApplied === false,
  "current-delta-like request should not be stolen by semantic image_question"
);
assert(
  semanticImageQuestionCurrentDeltaConflictResult.diagnostic.semanticImageQuestionTakeoverSkippedReason === "current_image_delta_intent_conflict",
  "current-delta-like request image_question skip reason"
);
assert(
  semanticImageQuestionCurrentDeltaConflictResult.diagnostic.executedRoute !== "image_question",
  "current-delta-like request should not enter image_question"
);

const semanticImageQuestionMissingImageResult = await runScenario(
  "semantic_image_question_missing_image",
  baseInput("分析下这张图")
);
assert(
  semanticImageQuestionMissingImageResult.diagnostic.semanticImageQuestionTakeoverAttempted === true,
  "missing image question semantic takeover attempted"
);
assert(
  semanticImageQuestionMissingImageResult.diagnostic.semanticImageQuestionTakeoverApplied === false,
  "missing image question should not takeover"
);
assert(
  semanticImageQuestionMissingImageResult.diagnostic.semanticImageQuestionTakeoverSkippedReason === "context_policy_conflict" ||
    semanticImageQuestionMissingImageResult.diagnostic.semanticImageQuestionTakeoverSkippedReason === "missing_image_context",
  "missing image question skip reason"
);
assert(!semanticImageQuestionMissingImageResult.diagnostic.createdImageNode, "missing image question should not create image node");
assert(!semanticImageQuestionMissingImageResult.diagnostic.calledRunImageGeneration, "missing image question should not call run_image_generation");
assert(!hasRunImageGeneration(semanticImageQuestionMissingImageResult.response), "missing image question should not call tool");

const semanticImageQuestionLowConfidenceResult = await runScenario("semantic_image_question_low_confidence", {
  message: "分析下这张图",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "分析下这张图",
    },
  },
});
assert(
  semanticImageQuestionLowConfidenceResult.diagnostic.semanticImageQuestionTakeoverApplied === false,
  "low-confidence image question should not takeover"
);
assert(
  semanticImageQuestionLowConfidenceResult.diagnostic.semanticImageQuestionTakeoverSkippedReason === "low_confidence",
  "low-confidence image question skip reason"
);
assert(
  semanticImageQuestionLowConfidenceResult.diagnostic.executedRoute === "image_question",
  "low-confidence image question should fail-open to old image_question chain"
);
assert(!semanticImageQuestionLowConfidenceResult.diagnostic.calledRunImageGeneration, "low-confidence image question should not generate");

const semanticImageQuestionMalformedResult = await runScenario("semantic_image_question_malformed", {
  message: "分析下这张图",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...selectedCurrentContextPack,
      userMessage: "分析下这张图",
    },
  },
});
assert(
  semanticImageQuestionMalformedResult.diagnostic.semanticImageQuestionTakeoverApplied === false,
  "malformed image question should not takeover"
);
assert(
  semanticImageQuestionMalformedResult.diagnostic.semanticImageQuestionTakeoverSkippedReason === "semantic_failure",
  "malformed image question skip reason"
);
assert(
  semanticImageQuestionMalformedResult.diagnostic.executedRoute === "image_question",
  "malformed image question should fail-open to old image_question chain"
);
assert(!semanticImageQuestionMalformedResult.diagnostic.calledRunImageGeneration, "malformed image question should not generate");

const referenceSemanticImageQuestionConflictResult = await runScenario(
  "reference_semantic_image_question_conflict",
  baseInput(
    "Put image 1 product into image 2 scene",
    { visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)] },
    [productNode, personNode]
  )
);
assert(
  referenceSemanticImageQuestionConflictResult.diagnostic.semanticImageQuestionTakeoverApplied === false,
  "reference-like request should not be stolen by semantic image_question"
);
assert(
  referenceSemanticImageQuestionConflictResult.diagnostic.semanticImageQuestionTakeoverSkippedReason === "reference_context_conflict",
  "reference-like request image_question skip reason"
);
assert(
  referenceSemanticImageQuestionConflictResult.diagnostic.executedRoute === "reference_image_generation",
  "reference-like request should remain reference route"
);
assert(referenceSemanticImageQuestionConflictResult.diagnostic.createdImageNode, "reference conflict should keep generation route");
assert(referenceSemanticImageQuestionConflictResult.diagnostic.calledRunImageGeneration, "reference conflict should keep image generation");

const selectedImageNewTextResult = await runScenario("text_to_image", {
  message: "生成一个手上拿着扇子的女人。",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertTextToImageCleanResult(selectedImageNewTextResult, "selected image exists -> new text_to_image");

const recentTaskNewTextResult = await runScenario("text_to_image", {
  message: "生成一个拿着风扇的女人。",
  canvasContext: createCanvasContext({ nodes: [generatedNode], selectedNodeIds: [] }),
  conversation: [
    {
      id: "assistant_previous",
      role: "assistant",
      content: "Previous VisualBrief result.",
      createdAt: "2026-05-21T00:00:00.000Z",
      visualBriefTaskRefs: [
        {
          taskId: "task_previous",
          runId: "run_previous",
          userMessageId: "user_previous",
          assistantMessageId: "assistant_previous",
          intent: "visual_brief_generate",
          status: "completed",
          originalUserMessage: "Generate previous fan image.",
          finalImagePrompt: "Previous prompt.",
          sourceReferenceNodeIds: ["source"],
          generatedNodeIds: ["generated"],
          primaryGeneratedNodeId: "generated",
          createdAt: "2026-05-21T00:00:00.000Z",
        },
      ],
    },
  ],
  options: {
    visualTaskContextPack: recentGeneratedOnlyContextPack,
  },
});
assertTextToImageCleanResult(recentTaskNewTextResult, "recentVisualBriefTasks exists -> new text_to_image");

const imageQuestionResult = await runScenario(
  "image_question",
  {
    message: "这张图哪里不好？",
    canvasContext: createCanvasContext({
      nodes: [currentNode],
      selectedNodeIds: ["current"],
      focusedNodeId: "current",
    }),
    conversation: [],
    options: {
      visualTaskContextPack: {
        ...currentContextPack,
        userMessage: "这张图哪里不好？",
        selectedImages: [
          {
            imageId: "node:current",
            nodeId: "current",
            label: "Image 1",
            imageUrl: "https://mock.local/current.png",
            title: "Current generated image",
            source: "selected_node",
            isGenerated: true,
          },
        ],
        imageQuestionStableSource: {
          attempted: true,
          succeeded: true,
          selectedImageCount: 1,
          readableImageCount: 1,
          contextHasImageUrl: true,
        },
      },
    },
  }
);
assert(imageQuestionResult.diagnostic.gatewayRoute === "image_question", "image question gateway route");
assert(imageQuestionResult.diagnostic.executedRoute === "image_question", "image question executed route");
assert(imageQuestionResult.diagnostic.plannerUsed === "image_question_planner", "image question planner marker");
assertSemanticImageQuestionTakeover(imageQuestionResult, "image question semantic takeover");
assert(!imageQuestionResult.diagnostic.createdImageNode, "image question should not create image node");
assert(!imageQuestionResult.diagnostic.calledRunImageGeneration, "image question should not call run_image_generation");
assert(imageQuestionResult.diagnostic.imageUrlCount >= 1, "image question should count readable image context");
assert(!hasRunImageGeneration(imageQuestionResult.response), "image question should not call image generation tool");
assert(
  imageQuestionResult.response.patches.every((patch) => patch.op !== "create_node"),
  "image question should not create nodes"
);
assert(
  imageQuestionResult.response.assistantMessage.content.includes("主体") ||
    imageQuestionResult.response.assistantMessage.content.includes("构图"),
  "image question should return visual analysis text"
);
assertUserVisibleDiagnosticSafe(imageQuestionResult.response.assistantMessage.content, "image question user message");
assert(imageQuestionResult.diagnostic.imageQuestionHasReadableImage === true, "image question should record readable image");
assert(
  imageQuestionResult.diagnostic.runReasoningReceivedImageUrl === true,
  "image question should record reasoning image_url delivery"
);
assert(imageQuestionResult.diagnostic.imageQuestionStableSourceAttempted === true, "image question stable source attempt diagnostic");
assert(imageQuestionResult.diagnostic.imageQuestionStableSourceSucceeded === true, "image question stable source success diagnostic");
assert(imageQuestionResult.diagnostic.imageQuestionSelectedImageCount === 1, "image question selected image count diagnostic");
assert(imageQuestionResult.diagnostic.imageQuestionReadableImageCount >= 1, "image question readable image count diagnostic");
assert(imageQuestionResult.diagnostic.imageQuestionContextHasImageUrl === true, "image question context image URL diagnostic");
assert(imageQuestionResult.diagnostic.imageQuestionTransportAttempted === true, "image question transport attempt diagnostic");
assert(imageQuestionResult.diagnostic.imageQuestionTransportSucceeded === true, "image question transport success diagnostic");
assert(
  Array.isArray(imageQuestionResult.diagnostic.imageQuestionTransportInputKinds),
  "image question transport input kind diagnostic"
);
assert(
  Array.isArray(imageQuestionResult.diagnostic.imageQuestionTransportOutputKinds),
  "image question transport output kind diagnostic"
);
if (!imageQuestionResult.diagnostic.semanticTakeoverApplied) {
  assert(imageQuestionResult.diagnostic.turnPlannerReplyType === "analyze_image", "image question turn planner reply type");
  assert(imageQuestionResult.diagnostic.existingGatewayRoute === "image_question", "image question turn planner gateway route");
  assert(imageQuestionResult.diagnostic.turnPlannerDisagreesWithGateway === false, "image question turn planner agrees");
}
assert(
  imageQuestionResult.response.assistantMessage.imageQuestionContext?.status === "success",
  "successful image question should write continuation context"
);
assert(
  imageQuestionResult.response.assistantMessage.imageQuestionContext?.sourceNodeId === "current",
  "image question continuation context should record source node id"
);
assert(
  !JSON.stringify(imageQuestionResult.response.assistantMessage.imageQuestionContext).includes("https://"),
  "image question continuation context should not store raw image url"
);

const imageQuestionContinuationResult = await runScenario("image_question_to_generation", {
  message: "根据上面分析的图帮我重新生成一张图片",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: [],
    focusedNodeId: null,
  }),
  conversation: [imageQuestionResult.response.assistantMessage],
  options: {
    visualTaskContextPack: {
      ...currentContextPack,
      userMessage: "根据上面分析的图帮我重新生成一张图片",
      selectedImages: [
        {
          imageId: "node:current",
          nodeId: "current",
          label: "Image 1",
          imageUrl: "https://mock.local/current.png",
          title: "Current generated image",
          source: "selected_node",
          isGenerated: true,
        },
      ],
      recentVisualBriefTasks: [],
    },
  },
});
assert(
  imageQuestionContinuationResult.diagnostic.gatewayRoute === "reference_image_generation",
  "image_question continuation gateway route"
);
assert(
  imageQuestionContinuationResult.diagnostic.executedRoute === "reference_image_generation",
  "image_question continuation executed route"
);
assert(
  ["image_question_continuation", "visual_agent_turn_planner", "visual_brief_fallback"].includes(
    imageQuestionContinuationResult.diagnostic.plannerUsed
  ),
  "image_question continuation should use a generation continuation executor"
);
assert(
  imageQuestionContinuationResult.diagnostic.taskSwitchingExplicitIntent === "image_question_to_generation",
  "image_question continuation task switching intent"
);
assert(
  imageQuestionContinuationResult.diagnostic.imageQuestionContinuationUsed === true,
  "image_question continuation diagnostic should mark continuation"
);
assert(
  imageQuestionContinuationResult.diagnostic.imageQuestionContinuationHasSourceImage === true,
  "image_question continuation should find source image"
);
assert(
  imageQuestionContinuationResult.diagnostic.imageQuestionContinuationHasAnalysisSummary === true,
  "image_question continuation should use analysis summary"
);
assert(imageQuestionContinuationResult.diagnostic.createdImageNode, "image_question continuation should create image node");
assert(
  imageQuestionContinuationResult.diagnostic.calledRunImageGeneration,
  "image_question continuation should call run_image_generation"
);
assert(hasRunImageGeneration(imageQuestionContinuationResult.response), "image_question continuation tool call");
assert(
  getReferenceSourceIds(imageQuestionContinuationResult.response).includes("current"),
  "image_question continuation should bind previous analyzed image"
);
assertPromptClean(getPrompt(imageQuestionContinuationResult.response), "image_question continuation prompt", [
  "image_question",
  "Gateway",
  "taskSwitchingPolicy",
  "run_image_generation",
]);

const analysisProductionResult = await runScenario("visual_agent_turn_generate_images", {
  message: "根据分析帮我出3张这类型的图",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: [],
    focusedNodeId: null,
  }),
  conversation: [imageQuestionResult.response.assistantMessage],
  options: {
    imageGenerationSettings: {
      model: "nano banana 2",
      aspectRatio: "1:1",
      quality: "medium",
      resolution: "1k",
      multiplier: "1x",
    },
  },
});
assert(
  analysisProductionResult.diagnostic.turnPlannerReplyType === "generate_images",
  "analysis production reply type"
);
assert(
  analysisProductionResult.diagnostic.turnPlannerMode === "same_type_as_previous",
  "analysis production mode"
);
assert(analysisProductionResult.diagnostic.turnPlannerCount === 3, "analysis production count");
assert(
  analysisProductionResult.diagnostic.turnPlannerUsesPreviousImageAnalysis === true,
  "analysis production uses previous image analysis"
);
assert(
  analysisProductionResult.diagnostic.existingGatewayRoute === analysisProductionResult.diagnostic.gatewayRoute,
  "analysis production records existing gateway route"
);
assert(
  analysisProductionResult.diagnostic.plannerUsed === "visual_agent_turn_planner",
  "analysis production should use the turn planner executor"
);
assert(
  analysisProductionResult.diagnostic.createdImageNode &&
    analysisProductionResult.diagnostic.calledRunImageGeneration,
  "analysis production should create image nodes and call generation"
);
assert(
  analysisProductionResult.response.patches.filter((patch) => patch.op === "create_node" && patch.nodeKind === "image").length === 3,
  "analysis production should create three image nodes"
);
assertCreatedImageModel(analysisProductionResult.response, "nano banana 2", "turn planner selected agent image model");
assert(
  analysisProductionResult.response.toolCalls.filter((toolCall) => toolCall.name === "run_image_generation").length === 3,
  "analysis production should schedule three image generations"
);
assert(
  analysisProductionResult.response.assistantMessage.visualAgentGenerationPlan?.count === 3,
  "analysis production should write generation metadata"
);
assert(
  analysisProductionResult.response.assistantMessage.visualAgentGenerationPlan?.sourceReferenceNodeIds.length === 0,
  "analysis production should use previous analysis text without binding the analyzed image"
);
assert(
  getReferenceSourceIds(analysisProductionResult.response).length === 0,
  "analysis production should not bind the previous analyzed image as an upstream reference"
);

const analysisProductionNoExecuteFlagResult = await runScenario("visual_agent_turn_generate_images_no_execute_flag", {
  message: "根据分析帮我出2张类似的图",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: [],
    focusedNodeId: null,
  }),
  conversation: [imageQuestionResult.response.assistantMessage],
  options: {},
});
assert(
  analysisProductionNoExecuteFlagResult.diagnostic.turnPlannerReplyType === "generate_images",
  "analysis production no-execute-flag reply type"
);
assert(
  analysisProductionNoExecuteFlagResult.diagnostic.plannerUsed === "visual_agent_turn_planner",
  "analysis production no-execute-flag should still use turn planner executor"
);
assert(
  analysisProductionNoExecuteFlagResult.response.patches.filter((patch) => patch.op === "create_node" && patch.nodeKind === "image").length === 2,
  "analysis production no-execute-flag should still create two image nodes"
);
assert(
  analysisProductionNoExecuteFlagResult.response.toolCalls.filter((toolCall) => toolCall.name === "run_image_generation").length === 2,
  "analysis production no-execute-flag should still schedule two image generations"
);
assert(
  getReferenceSourceIds(analysisProductionNoExecuteFlagResult.response).length === 0,
  "analysis production no-execute-flag should not bind previous analyzed image"
);

const analysisProductionAnswerOnlyResult = await runScenario("visual_agent_turn_generate_images_answer_only", {
  message: "根据分析帮我出2张类似的图",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: [],
    focusedNodeId: null,
  }),
  conversation: [imageQuestionResult.response.assistantMessage],
  options: {},
});
assert(
  analysisProductionAnswerOnlyResult.diagnostic.turnPlannerReplyType === "generate_images",
  "analysis production answer-only mislabel should be coerced to generate_images"
);
assert(
  analysisProductionAnswerOnlyResult.diagnostic.plannerUsed === "visual_agent_turn_planner",
  "analysis production answer-only mislabel should still use turn planner executor"
);
assert(
  analysisProductionAnswerOnlyResult.response.patches.filter((patch) => patch.op === "create_node" && patch.nodeKind === "image").length === 2,
  "analysis production answer-only mislabel should still create two image nodes"
);
assert(
  analysisProductionAnswerOnlyResult.response.toolCalls.filter((toolCall) => toolCall.name === "run_image_generation").length === 2,
  "analysis production answer-only mislabel should still schedule two image generations"
);
assert(
  getReferenceSourceIds(analysisProductionAnswerOnlyResult.response).length === 0,
  "analysis production answer-only mislabel should not bind previous analyzed image"
);

const textAfterImageQuestionResult = await runScenario("text_to_image", {
  message: "生成一个手上拿着扇子的女人",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [imageQuestionResult.response.assistantMessage],
  options: {
    visualTaskContextPack: {
      ...currentContextPack,
      userMessage: "生成一个手上拿着扇子的女人",
      selectedImages: [
        {
          imageId: "node:current",
          nodeId: "current",
          label: "Image 1",
          imageUrl: "https://mock.local/current.png",
          title: "Current generated image",
          source: "selected_node",
          isGenerated: true,
        },
      ],
    },
  },
});
assertTextToImageCleanResult(textAfterImageQuestionResult, "image_question success -> new text_to_image");

const newTextAfterAnalysisMisuseResult = await runScenario("visual_agent_turn_new_text_misuses_previous_analysis", {
  message: "Generate an image of a classical Chinese beauty.",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: [],
    focusedNodeId: null,
  }),
  conversation: [imageQuestionResult.response.assistantMessage],
  options: {},
});
assertTextToImageCleanResult(
  newTextAfterAnalysisMisuseResult,
  "turn planner previous-analysis mistake -> clean new text_to_image"
);
if (newTextAfterAnalysisMisuseResult.diagnostic.semanticTakeoverApplied) {
  assert(
    newTextAfterAnalysisMisuseResult.diagnostic.semanticIgnoreAmbientImages === true,
    "new text-to-image semantic takeover should ignore previous analysis usage"
  );
} else {
  assert(
    newTextAfterAnalysisMisuseResult.diagnostic.turnPlannerUsesPreviousImageAnalysis === false,
    "new text-to-image should clear mistaken previous analysis usage"
  );
}
assert(
  !getPrompt(newTextAfterAnalysisMisuseResult.response).includes("Previous visual analysis guidance") &&
    !getPrompt(newTextAfterAnalysisMisuseResult.response).includes("Use the previous visual analysis"),
  "new text-to-image prompt should not include previous analysis context"
);

const missingImageQuestionContinuationResult = await runScenario("image_question_continuation_missing", {
  message: "根据上面分析重新生成一张图片",
  canvasContext: createCanvasContext({ nodes: [currentNode], selectedNodeIds: [] }),
  conversation: [
    {
      id: "assistant_failed_image_question",
      role: "assistant",
      content: "Image question failed.",
      createdAt: "2026-05-21T00:00:00.000Z",
      imageQuestionContext: {
        type: "image_question",
        status: "failed",
        hasReadableImage: false,
        createdAt: "2026-05-21T00:00:00.000Z",
      },
    },
  ],
  options: {},
});
assert(
  missingImageQuestionContinuationResult.diagnostic.gatewayRoute === "clarification_needed",
  "failed image_question continuation should ask for clarification"
);
assert(
  !missingImageQuestionContinuationResult.diagnostic.calledRunImageGeneration,
  "failed image_question continuation should not generate"
);
assert(
  !hasRunImageGeneration(missingImageQuestionContinuationResult.response),
  "failed image_question continuation should not call image generation tool"
);

const analyzeImageQuestionResult = await runScenario(
  "image_question",
  {
    message: "分析下这张图",
    canvasContext: createCanvasContext({
      nodes: [currentNode],
      selectedNodeIds: ["current"],
      focusedNodeId: "current",
    }),
    conversation: [],
    options: {
      visualTaskContextPack: {
        ...currentContextPack,
        userMessage: "分析下这张图",
        selectedImages: [
          {
            imageId: "node:current",
            nodeId: "current",
            label: "Image 1",
            imageUrl: "https://mock.local/current.png",
            title: "Current generated image",
            source: "selected_node",
            isGenerated: true,
          },
        ],
      },
    },
  }
);
assert(analyzeImageQuestionResult.diagnostic.gatewayRoute === "image_question", "analyze image gateway route");
assert(analyzeImageQuestionResult.diagnostic.executedRoute === "image_question", "analyze image executed route");
assert(
  analyzeImageQuestionResult.diagnostic.plannerUsed === "image_question_planner",
  "analyze image should use image question planner"
);
assert(!analyzeImageQuestionResult.diagnostic.createdImageNode, "analyze image should not create image node");
assert(!analyzeImageQuestionResult.diagnostic.calledRunImageGeneration, "analyze image should not generate image");

const productAnalysisResult = await runScenario("image_question", {
  message: "分析下这款产品",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...currentContextPack,
      userMessage: "分析下这款产品",
      selectedImages: [
        {
          imageId: "node:current",
          nodeId: "current",
          label: "Image 1",
          imageUrl: "https://mock.local/current.png",
          title: "Current generated image",
          source: "selected_node",
          isGenerated: true,
        },
      ],
    },
  },
});
assert(productAnalysisResult.diagnostic.executedRoute === "image_question", "product analysis executed route");
assert(
  productAnalysisResult.diagnostic.plannerUsed === "image_question_planner",
  "product analysis should use GPT vision image question planner"
);
assert(
  productAnalysisResult.diagnostic.semanticTakeoverApplied === true ||
    productAnalysisResult.diagnostic.turnPlannerReplyType === "analyze_image",
  "product analysis should be selected by semantic takeover or chat-first turn planner"
);
assert(!productAnalysisResult.diagnostic.createdImageNode, "product analysis should not create image node");
assert(!productAnalysisResult.diagnostic.calledRunImageGeneration, "product analysis should not generate image");

let capturedImageQuestionReasoningInput = null;
const tinyPngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=", "base64");
const imageQuestionTransportRequireMap = {
  "@/lib/asset-media-store": {
    assetMediaUrlToRef: (url) => (url.startsWith("/api/asset-media/") ? url.slice("/api/asset-media/".length) : null),
    readAssetMediaFile: async (ref) => {
      if (ref.includes("too-large")) {
        return { bytes: Buffer.alloc(8 * 1024 * 1024 + 1), contentType: "image/png" };
      }
      if (ref.includes("non-image")) return { bytes: Buffer.from("not image"), contentType: "text/plain" };
      return { bytes: tinyPngBytes, contentType: "image/png" };
    },
  },
  "@/lib/history-media-store": {
    historyMediaUrlToRef: (url) => (url.startsWith("/api/history-media/") ? url.slice("/api/history-media/".length) : null),
    readHistoryMediaFile: async () => ({ bytes: tinyPngBytes, contentType: "image/png" }),
  },
  "node:fs/promises": {
    readFile: async (filePath) => {
      if (String(filePath).includes("missing")) throw new Error("missing");
      return tinyPngBytes;
    },
    stat: async (filePath) => ({
      isFile: () => true,
      size: String(filePath).includes("too-large") ? 8 * 1024 * 1024 + 1 : tinyPngBytes.length,
    }),
  },
};
const directImageQuestionPlanner = loadTsModule("src/lib/workflow-agent/image-question-planner.ts", {
  ...imageQuestionTransportRequireMap,
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async (input) => {
      capturedImageQuestionReasoningInput = input;
      return { content: "这张图的构图、主体层级和光线关系都可以进一步优化。", parsePath: "mock" };
    },
  },
});
const directImageQuestionPlan = await directImageQuestionPlanner.planImageQuestion({
  userMessage: "分析下这张图",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "分析下这张图",
    messageImages: [
      {
        imageId: "node:chip",
        nodeId: "chip",
        label: "Image 1",
        imageUrl: "https://mock.local/chip.png",
        title: "Current message image",
        source: "message_chip",
        isUserAttached: true,
      },
    ],
    selectedImages: [],
    currentImageCandidates: [],
  },
});
const capturedUserMessage = capturedImageQuestionReasoningInput?.messages?.find((message) => message.role === "user");
assert(Array.isArray(capturedUserMessage?.content), "image question runReasoning should receive multimodal content");
assert(
  capturedUserMessage.content.some(
    (part) => part?.type === "image_url" && part.image_url?.url === "https://mock.local/chip.png"
  ),
  "image question runReasoning content should include image_url block"
);
assert(
  capturedUserMessage.content
    .filter((part) => part?.type === "text")
    .every((part) => !part.text.includes("https://mock.local/chip.png")),
  "image question should not pass image URLs only as plain text"
);
assert(directImageQuestionPlan.runReasoningReceivedImageUrl === true, "direct image question plan records image_url delivery");
assert(directImageQuestionPlan.primaryImage?.nodeId === "chip", "direct image question plan records primary image node identity");
assert(directImageQuestionPlan.imageUrlKinds.includes("http"), "direct image question plan records http URL kind");

const stableImageQuestionUrlCases = [
  {
    label: "asset_media",
    url: "/api/asset-media/assets/originals/current.png",
    expectedKind: "server_data_url",
  },
  {
    label: "history_media",
    url: "/api/history-media/history/originals/current.png",
    expectedKind: "server_data_url",
  },
  {
    label: "minflow_assets",
    url: "/minflow-assets/current.png",
    expectedKind: "server_data_url",
  },
  {
    label: "http",
    url: "https://mock.local/current.png",
    expectedKind: "remote_url",
  },
];

for (const stableCase of stableImageQuestionUrlCases) {
  capturedImageQuestionReasoningInput = null;
  const plan = await directImageQuestionPlanner.planImageQuestion({
    userMessage: `Analyze ${stableCase.label}`,
    requestOrigin: "http://127.0.0.1:3020",
    visualTaskContextPack: {
      ...currentContextPack,
      userMessage: `Analyze ${stableCase.label}`,
      messageImages: [
        {
          imageId: `node:${stableCase.label}`,
          nodeId: stableCase.label,
          label: "Image 1",
          imageUrl: stableCase.url,
          title: `${stableCase.label} image`,
          source: "message_chip",
          isUserAttached: true,
        },
      ],
      selectedImages: [],
      currentImageCandidates: [],
    },
  });
  const userMessageWithImage = capturedImageQuestionReasoningInput?.messages?.find((message) => message.role === "user");
  const imageUrlBlock = userMessageWithImage?.content?.find((part) => part?.type === "image_url");
  if (stableCase.expectedKind === "server_data_url") {
    assert(
      /^data:image\/png;base64,/.test(imageUrlBlock?.image_url?.url ?? ""),
      `${stableCase.label} image question URL should be converted to provider data URL`
    );
    assert(
      !imageUrlBlock.image_url.url.includes(stableCase.url),
      `${stableCase.label} image question should not pass local media URL to provider`
    );
  } else {
    assert(imageUrlBlock?.image_url?.url === stableCase.url, `${stableCase.label} image question URL should stay remote`);
  }
  assert(plan.imageUrlKinds.includes(stableCase.label), `${stableCase.label} image question URL kind should be recorded`);
  assert(plan.imageQuestionTransportAttempted === true, `${stableCase.label} transport attempt should be recorded`);
  assert(plan.imageQuestionTransportSucceeded === true, `${stableCase.label} transport success should be recorded`);
  assert(
    plan.imageQuestionTransportInputKinds.includes(stableCase.label),
    `${stableCase.label} transport input kind should be recorded`
  );
  assert(
    plan.imageQuestionTransportOutputKinds.includes(stableCase.expectedKind),
    `${stableCase.label} transport output kind should be recorded`
  );
  assert(
    !JSON.stringify({
      inputKinds: plan.imageQuestionTransportInputKinds,
      outputKinds: plan.imageQuestionTransportOutputKinds,
      failure: plan.imageQuestionTransportFailureReason,
    }).includes("data:image"),
    `${stableCase.label} transport diagnostics should not include provider payload`
  );
}

function countCapturedImageQuestionPayloads() {
  const userMessageWithImage = capturedImageQuestionReasoningInput?.messages?.find((message) => message.role === "user");
  return (userMessageWithImage?.content ?? []).filter((part) => part?.type === "image_url").length;
}

const duplicateImageQuestionContext = {
  ...currentContextPack,
  userMessage: "Analyze this image",
  selectedImages: [
    {
      imageId: "node:duplicate",
      nodeId: "duplicate",
      label: "Image 1",
      imageUrl: "/api/asset-media/assets/originals/duplicate.png",
      title: "Selected image",
      source: "selected_node",
      isUserAttached: true,
    },
  ],
  currentImageCandidates: [
    {
      imageId: "node:duplicate",
      nodeId: "duplicate",
      label: "Image 1",
      imageUrl: "/api/asset-media/assets/originals/duplicate.png",
      title: "Current image",
      source: "selected_node",
      isUserAttached: true,
      priority: 100,
    },
  ],
  messageImages: [
    {
      imageId: "node:duplicate",
      nodeId: "duplicate",
      label: "Image 1",
      imageUrl: "/api/asset-media/assets/originals/duplicate.png",
      title: "Message image",
      source: "message_chip",
      isUserAttached: true,
    },
  ],
};

capturedImageQuestionReasoningInput = null;
const duplicateImageQuestionPlan = await directImageQuestionPlanner.planImageQuestion({
  userMessage: "Analyze this image",
  requestOrigin: "http://127.0.0.1:3020",
  visualTaskContextPack: duplicateImageQuestionContext,
});
assert(
  duplicateImageQuestionPlan.imageQuestionPreparedImageCount >= 2,
  "duplicate image question should prepare repeated selected/current/message candidates"
);
assert(duplicateImageQuestionPlan.imageQuestionDedupedImageCount === 1, "duplicate image question should dedupe to one image");
assert(
  duplicateImageQuestionPlan.imageQuestionProviderPayloadCount === 1,
  "duplicate image question should send one provider image payload"
);
assert(
  duplicateImageQuestionPlan.imageQuestionDroppedDuplicateCount >= 2,
  "duplicate image question should record dropped duplicate count"
);
assert(countCapturedImageQuestionPayloads() === 1, "duplicate image question should emit one image_url payload");

capturedImageQuestionReasoningInput = null;
const repeatedThreeImageQuestionPlan = await directImageQuestionPlanner.planImageQuestion({
  userMessage: "What is wrong with this image?",
  requestOrigin: "http://127.0.0.1:3020",
  visualTaskContextPack: {
    ...duplicateImageQuestionContext,
    userMessage: "What is wrong with this image?",
  },
});
assert(
  repeatedThreeImageQuestionPlan.imageQuestionProviderPayloadCount === 1,
  "three repeated image question inputs should still send one provider payload"
);
assert(countCapturedImageQuestionPayloads() === 1, "three repeated image question inputs should emit one image_url payload");

capturedImageQuestionReasoningInput = null;
const singleImageQuestionPlan = await directImageQuestionPlanner.planImageQuestion({
  userMessage: "How can this image be improved?",
  requestOrigin: "http://127.0.0.1:3020",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "How can this image be improved?",
    selectedImages: [
      {
        imageId: "node:single",
        nodeId: "single",
        label: "Image 1",
        imageUrl: "/api/asset-media/assets/originals/single.png",
        title: "Selected image",
        source: "selected_node",
        isUserAttached: true,
      },
    ],
    currentImageCandidates: [],
    messageImages: [],
  },
});
assert(singleImageQuestionPlan.imageQuestionProviderPayloadCount === 1, "single image question should send one payload");
assert(
  singleImageQuestionPlan.imageQuestionSingleImageDefaultApplied === false,
  "single image question should not need default single-image trimming"
);

capturedImageQuestionReasoningInput = null;
const defaultSingleImageQuestionPlan = await directImageQuestionPlanner.planImageQuestion({
  userMessage: "Analyze this image",
  requestOrigin: "http://127.0.0.1:3020",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "Analyze this image",
    selectedImages: [
      {
        imageId: "node:first",
        nodeId: "first",
        label: "Image 1",
        imageUrl: "/api/asset-media/assets/originals/first.png",
        title: "Selected image",
        source: "selected_node",
        isUserAttached: true,
      },
      {
        imageId: "node:second",
        nodeId: "second",
        label: "Image 2",
        imageUrl: "/api/asset-media/assets/originals/second.png",
        title: "Second selected image",
        source: "selected_node",
        isUserAttached: true,
      },
    ],
    currentImageCandidates: [],
    messageImages: [],
  },
});
assert(defaultSingleImageQuestionPlan.imageQuestionDedupedImageCount === 2, "generic image question should keep two distinct images before default");
assert(defaultSingleImageQuestionPlan.imageQuestionProviderPayloadCount === 1, "generic image question should default to one provider image");
assert(
  defaultSingleImageQuestionPlan.imageQuestionSingleImageDefaultApplied === true,
  "generic image question should record default single-image policy"
);
assert(defaultSingleImageQuestionPlan.imageQuestionMultiImageRequested === false, "generic image question should not mark multi-image intent");
assert(countCapturedImageQuestionPayloads() === 1, "generic two-image context should emit one image_url payload");

capturedImageQuestionReasoningInput = null;
const explicitMultiImageQuestionPlan = await directImageQuestionPlanner.planImageQuestion({
  userMessage: "Compare these two images",
  requestOrigin: "http://127.0.0.1:3020",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "Compare these two images",
    selectedImages: [
      {
        imageId: "node:first",
        nodeId: "first",
        label: "Image 1",
        imageUrl: "/api/asset-media/assets/originals/first.png",
        title: "Selected image",
        source: "selected_node",
        isUserAttached: true,
      },
      {
        imageId: "node:second",
        nodeId: "second",
        label: "Image 2",
        imageUrl: "/api/asset-media/assets/originals/second.png",
        title: "Second selected image",
        source: "selected_node",
        isUserAttached: true,
      },
    ],
    currentImageCandidates: [],
    messageImages: [],
  },
});
assert(explicitMultiImageQuestionPlan.imageQuestionMultiImageRequested === true, "explicit compare question should mark multi-image intent");
assert(
  explicitMultiImageQuestionPlan.imageQuestionSingleImageDefaultApplied === false,
  "explicit compare question should not apply single-image default"
);
assert(explicitMultiImageQuestionPlan.imageQuestionProviderPayloadCount === 2, "explicit compare question should send two provider payloads");
assert(countCapturedImageQuestionPayloads() === 2, "explicit compare question should emit two image_url payloads");

for (const rejectedCase of [
  { label: "blob", url: "blob:http://127.0.0.1/local" },
  { label: "invalid", url: "/api/not-image/current.txt" },
  { label: "non_image_content_type", url: "/api/asset-media/assets/originals/non-image.txt" },
  { label: "too_large", url: "/api/asset-media/assets/originals/too-large.png" },
]) {
  capturedImageQuestionReasoningInput = null;
  let rejected = false;
  try {
    await directImageQuestionPlanner.planImageQuestion({
      userMessage: `Analyze ${rejectedCase.label}`,
      requestOrigin: "http://127.0.0.1:3020",
      visualTaskContextPack: {
        ...currentContextPack,
        userMessage: `Analyze ${rejectedCase.label}`,
        messageImages: [
          {
            imageId: `node:${rejectedCase.label}`,
            nodeId: rejectedCase.label,
            label: "Image 1",
            imageUrl: rejectedCase.url,
            title: `${rejectedCase.label} image`,
            source: "message_chip",
            isUserAttached: true,
          },
        ],
        selectedImages: [],
        currentImageCandidates: [],
      },
    });
  } catch {
    rejected = true;
  }
  assert(rejected, `${rejectedCase.label} image question URL should be rejected before reasoning`);
  assert(capturedImageQuestionReasoningInput === null, `${rejectedCase.label} image question URL should not reach reasoning`);
}

capturedImageQuestionReasoningInput = null;
await directImageQuestionPlanner.planImageQuestion({
  userMessage: "分析下这张图",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "分析下这张图",
    messageImages: [
      {
        imageId: "node:chip",
        nodeId: "chip",
        label: "Image 1",
        imageUrl: "data:image/png;base64,AAAA",
        title: "Current message image",
        source: "message_chip",
        isUserAttached: true,
      },
    ],
    selectedImages: [],
    currentImageCandidates: [],
  },
});
assert(capturedImageQuestionReasoningInput, "image question planner should forward validated data URLs to reasoning");
assert(
  capturedImageQuestionReasoningInput.messages.some((message) =>
    Array.isArray(message.content) && message.content.some((part) => part.type === "image_url" && part.image_url?.url === "data:image/png;base64,AAAA")
  ),
  "validated data URLs should reach reasoning as image_url payloads"
);

const multilineImageQuestionPlanner = loadTsModule("src/lib/workflow-agent/image-question-planner.ts", {
  ...imageQuestionTransportRequireMap,
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async () => ({
      content: [
        "Overall: This image can continue as a product ad direction.",
        "",
        "Strengths:",
        "1. The subject is clear.",
        "2. The outdoor lighting feels natural.",
        "",
        "Suggestions:",
        "- Make the product more visible.",
        "- Reduce background distractions.",
      ].join("\n"),
      parsePath: "mock",
    }),
  },
});
const multilineImageQuestionPlan = await multilineImageQuestionPlanner.planImageQuestion({
  userMessage: "Analyze this image",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "Analyze this image",
    messageImages: [
      {
        imageId: "node:chip",
        nodeId: "chip",
        label: "Image 1",
        imageUrl: "https://mock.local/chip.png",
        title: "Current message image",
        source: "message_chip",
        isUserAttached: true,
      },
    ],
    selectedImages: [],
    currentImageCandidates: [],
  },
});
assert(
  multilineImageQuestionPlan.answer.includes("\n\nStrengths:\n1.") &&
    multilineImageQuestionPlan.answer.includes("\n\nSuggestions:\n- "),
  "image question answer should preserve readable line breaks and lists"
);

const compactImageQuestionPlanner = loadTsModule("src/lib/workflow-agent/image-question-planner.ts", {
  ...imageQuestionTransportRequireMap,
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async () => ({
      content: [
        "---",
        "",
        "## Overall",
        "",
        "This image is usable for a product ad direction.",
        "",
        "### 1. Main visual",
        "",
        "> Keep the product and person clear.",
      ].join("\n"),
      parsePath: "mock",
    }),
  },
});
const compactImageQuestionPlan = await compactImageQuestionPlanner.planImageQuestion({
  userMessage: "Analyze this image",
  visualTaskContextPack: {
    ...currentContextPack,
    userMessage: "Analyze this image",
    messageImages: [
      {
        imageId: "node:chip",
        nodeId: "chip",
        label: "Image 1",
        imageUrl: "https://mock.local/chip.png",
        title: "Current message image",
        source: "message_chip",
        isUserAttached: true,
      },
    ],
    selectedImages: [],
    currentImageCandidates: [],
  },
});
assert(
  !compactImageQuestionPlan.answer.includes("---") &&
    !compactImageQuestionPlan.answer.includes("##") &&
    !compactImageQuestionPlan.answer.includes("\n\n\n") &&
    compactImageQuestionPlan.answer.includes("Overall:\nThis image is usable") &&
    compactImageQuestionPlan.answer.includes("1. Main visual:\n- Keep the product"),
  "image question answer should compact markdown-heavy spacing"
);

const emptyImageQuestionContextPack = {
  ...currentContextPack,
  userMessage: "这张图哪里不好？",
  selectedImages: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Image 1",
      title: "Current generated image",
      source: "selected_node",
      isGenerated: true,
    },
  ],
  currentImageCandidates: [],
  imageQuestionStableSource: {
    attempted: true,
    succeeded: false,
    selectedImageCount: 1,
    readableImageCount: 0,
    contextHasImageUrl: false,
    failureReason: "stable_source_unavailable",
  },
};
const emptyImageQuestionResult = await runScenario(
  "image_question_empty_url",
  {
    message: "这张图哪里不好？",
    canvasContext: createCanvasContext({
      nodes: [currentNode],
      selectedNodeIds: ["current"],
      focusedNodeId: "current",
    }),
    conversation: [],
    options: {
      visualTaskContextPack: emptyImageQuestionContextPack,
    },
  }
);
assert(emptyImageQuestionResult.diagnostic.gatewayRoute === "image_question", "empty-url image question gateway route");
assert(emptyImageQuestionResult.diagnostic.executedRoute === "image_question", "empty-url image question executed route");
assert(emptyImageQuestionResult.diagnostic.failureCategory === "empty_image_url", "empty-url image question failure category");
assert(
  emptyImageQuestionResult.diagnostic.imageQuestionHasReadableImage === false,
  "empty-url image question should record unreadable image"
);
assert(
  emptyImageQuestionResult.diagnostic.runReasoningReceivedImageUrl === false,
  "empty-url image question should not record reasoning image_url delivery"
);
assert(
  emptyImageQuestionResult.diagnostic.imageQuestionStableSourceAttempted === true,
  "empty-url image question should record stable source attempt"
);
assert(
  emptyImageQuestionResult.diagnostic.imageQuestionStableSourceSucceeded === false,
  "empty-url image question should record failed stable source"
);
assert(
  emptyImageQuestionResult.diagnostic.imageQuestionStableSourceFailureReason === "stable_source_unavailable",
  "empty-url image question should record safe stable source failure reason"
);
assert(!emptyImageQuestionResult.diagnostic.createdImageNode, "empty-url image question should not create image node");
assert(!emptyImageQuestionResult.diagnostic.calledRunImageGeneration, "empty-url image question should not call run_image_generation");
assert(!hasRunImageGeneration(emptyImageQuestionResult.response), "empty-url image question should not call image generation tool");
assertUserVisibleDiagnosticSafe(emptyImageQuestionResult.response.assistantMessage.content, "empty-url image question user message");

const textAfterUnreadableImageQuestionResult = await runScenario("text_to_image", {
  message: "生成一个穿白裙子的女人。",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: emptyImageQuestionContextPack,
  },
});
assertTextToImageCleanResult(
  textAfterUnreadableImageQuestionResult,
  "text_to_image -> image_question unreadable -> text_to_image"
);

const posterQuestionResult = await runScenario(
  "image_question",
  {
    message: "这张图适合做电商海报吗？",
    canvasContext: createCanvasContext({
      nodes: [currentNode],
      selectedNodeIds: ["current"],
      focusedNodeId: "current",
    }),
    conversation: [],
    options: {
      visualTaskContextPack: {
        ...currentContextPack,
        userMessage: "这张图适合做电商海报吗？",
        selectedImages: [
          {
            imageId: "node:current",
            nodeId: "current",
            label: "Image 1",
            imageUrl: "https://mock.local/current.png",
            title: "Current generated image",
            source: "selected_node",
            isGenerated: true,
          },
        ],
      },
    },
  }
);
assert(posterQuestionResult.diagnostic.gatewayRoute === "image_question", "poster image question gateway route");
assert(posterQuestionResult.diagnostic.executedRoute === "image_question", "poster image question executed route");
assert(!posterQuestionResult.diagnostic.createdImageNode, "poster image question should not create image node");
assert(!posterQuestionResult.diagnostic.calledRunImageGeneration, "poster image question should not call run_image_generation");

const currentResult = await runScenario(
  "current_image_delta",
  baseInput(
    "this version only add airflow toward the face, keep everything else",
    {
      visualTaskContextPack: currentContextPack,
      visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)],
    },
    [productNode, personNode, currentNode]
  )
);
assert(currentResult.diagnostic.gatewayRoute === "current_image_delta", "current delta gateway route");
assert(currentResult.diagnostic.executedRoute === "current_image_delta", "current delta executed route");
assert(currentResult.diagnostic.plannerUsed === "gated_visual_task_planner", "current delta planner marker");
assert(currentResult.diagnostic.semanticTakeoverApplied === false, "current delta should not be Phase 1B takeover");
assert(currentResult.diagnostic.semanticExecutionIntent === "current_image_delta", "current delta semantic intent is diagnostic only");
assert(currentResult.diagnostic.imageUrlCount >= 1, "current delta should count current image");
assert(currentResult.diagnostic.turnPlannerReplyType === "edit_current_image", "current delta turn planner reply type");
assert(currentResult.diagnostic.turnPlannerDisagreesWithGateway === false, "current delta turn planner agrees");
assert(getReferenceSourceIds(currentResult.response).includes("current"), "current delta should bind current image as base");
assert(!getReferenceSourceIds(currentResult.response).includes("product"), "sourceReferenceNodeIds must not replace current base image");
assert(getPrompt(currentResult.response).includes("Only add"), "current delta prompt should emphasize only requested change");
assert(getPrompt(currentResult.response).includes("existing text content"), "current delta prompt should preserve text layout");
assertNotIncludes(getPrompt(currentResult.response), "Clean ecommerce headline", "current delta prompt");
assertPromptClean(getPrompt(currentResult.response), "current delta prompt");

const realUiCurrentContextPack = {
  ...currentContextPack,
  selectedImages: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Selected current image",
      imageUrl: "https://mock.local/current.png",
      title: "Generated current image",
      source: "selected_node",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Selected current image",
      imageUrl: "https://mock.local/current.png",
      title: "Generated current image",
      source: "selected_node",
      priority: 120,
      reason: "Selected generated image in the real UI.",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
};
const realUiCurrentResult = await runScenario(
  "current_image_delta_real_ui",
  baseInput(
    "this image only add airflow toward the face, keep everything else unchanged",
    {
      visualTaskContextPack: realUiCurrentContextPack,
      visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)],
    },
    [productNode, personNode, currentNode]
  )
);
assert(realUiCurrentResult.diagnostic.gatewayRoute === "current_image_delta", "real UI-like current delta route");
assert(realUiCurrentResult.diagnostic.executedRoute === "current_image_delta", "real UI-like current delta execution");
assert(!realUiCurrentResult.diagnostic.failureCategory, "real UI-like current delta should not fail");
assert(realUiCurrentResult.diagnostic.createdImageNode, "real UI-like current delta should create image node");
assert(realUiCurrentResult.diagnostic.calledRunImageGeneration, "real UI-like current delta should call run_image_generation");
assert(getReferenceSourceIds(realUiCurrentResult.response).includes("current"), "real UI-like current delta should use current base");
assert(!getReferenceSourceIds(realUiCurrentResult.response).includes("product"), "real UI-like source refs must not replace base");

const selectedOnlyCurrentContextPack = {
  ...currentContextPack,
  selectedImages: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Selected current image",
      imageUrl: "https://mock.local/current.png",
      title: "Generated current image",
      source: "selected_node",
      isGenerated: true,
    },
  ],
  currentImageCandidates: [],
};
const selectedOnlyCurrentResult = await runScenario(
  "current_image_delta_selected_only",
  baseInput(
    "this version only add airflow toward the face, keep everything else unchanged",
    {
      visualTaskContextPack: selectedOnlyCurrentContextPack,
      visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)],
    },
    [productNode, personNode, currentNode]
  )
);
assert(selectedOnlyCurrentResult.diagnostic.gatewayRoute === "current_image_delta", "selected image current delta route");
assert(selectedOnlyCurrentResult.diagnostic.executedRoute === "current_image_delta", "selected image current delta execution");
assert(selectedOnlyCurrentResult.diagnostic.createdImageNode, "selected image current delta should create image node");
assert(selectedOnlyCurrentResult.diagnostic.calledRunImageGeneration, "selected image current delta should call run_image_generation");
assert(getReferenceSourceIds(selectedOnlyCurrentResult.response).includes("current"), "selected image should become current/base image");
assert(!getReferenceSourceIds(selectedOnlyCurrentResult.response).includes("product"), "selected image current delta must not use source refs as base");

const chineseCurrentDeltaResult = await runScenario(
  "current_image_delta_selected_only",
  baseInput(
    "这张图别改其他，只把背景换成夜晚。",
    {
      visualTaskContextPack: selectedOnlyCurrentContextPack,
    },
    [currentNode]
  )
);
assert(chineseCurrentDeltaResult.diagnostic.gatewayRoute === "current_image_delta", "Chinese current delta route");
assert(chineseCurrentDeltaResult.diagnostic.executedRoute === "current_image_delta", "Chinese current delta execution");
assert(
  chineseCurrentDeltaResult.diagnostic.usedSelectedImage === true ||
    chineseCurrentDeltaResult.diagnostic.semanticUseSelectedImage === true,
  "Chinese current delta keeps selected image base"
);
assert(getReferenceSourceIds(chineseCurrentDeltaResult.response).includes("current"), "Chinese current delta uses selected base");

const textAfterCurrentDeltaResult = await runScenario("text_to_image", {
  message: "生成一个手上拿着扇子的女人。",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertTextToImageCleanResult(textAfterCurrentDeltaResult, "current_image_delta -> new text_to_image");

const idMismatchCurrentResult = await runScenario(
  "current_image_delta_id_mismatch",
  baseInput(
    "this version only add a small airflow effect, keep everything else unchanged",
    {
      visualTaskContextPack: realUiCurrentContextPack,
      visualBriefReferenceImages: [createReference("product", 1), createReference("person", 2)],
    },
    [productNode, personNode, currentNode]
  )
);
assert(idMismatchCurrentResult.diagnostic.gatewayRoute === "current_image_delta", "id mismatch current delta route");
assert(idMismatchCurrentResult.diagnostic.executedRoute === "current_image_delta", "id mismatch current delta execution");
assert(idMismatchCurrentResult.diagnostic.createdImageNode, "id mismatch current delta should create image node");
assert(idMismatchCurrentResult.diagnostic.calledRunImageGeneration, "id mismatch current delta should call run_image_generation");
assert(getReferenceSourceIds(idMismatchCurrentResult.response).includes("current"), "planner id mismatch should still keep current base");
assert(!getReferenceSourceIds(idMismatchCurrentResult.response).includes("missing-planner-node"), "planner mismatch id must not become payload base");

const recoveredPlannerResult = await runScenario(
  "current_image_delta_planner_parse_recovered",
  baseInput("this version only add airflow toward the face, keep everything else", {
    visualTaskContextPack: currentContextPack,
  }, [currentNode])
);
assert(recoveredPlannerResult.diagnostic.gatewayRoute === "current_image_delta", "recoverable planner failure route");
assert(recoveredPlannerResult.diagnostic.executedRoute === "current_image_delta", "recoverable planner failure execution");
assert(!recoveredPlannerResult.diagnostic.failureCategory, "recoverable planner parse failure should execute without failure category");
assert(recoveredPlannerResult.diagnostic.createdImageNode, "recoverable planner failure should create image node");
assert(recoveredPlannerResult.diagnostic.calledRunImageGeneration, "recoverable planner failure should call run_image_generation");
assert(getReferenceSourceIds(recoveredPlannerResult.response).includes("current"), "recoverable planner failure should keep current base");
assert(getPrompt(recoveredPlannerResult.response).includes("Only add"), "recoverable planner prompt should keep local-change guard");
assert(getPrompt(recoveredPlannerResult.response).includes("existing text content"), "recoverable planner prompt should preserve text");

const missingBaseResult = await runScenario(
  "clarification_needed",
  baseInput("this image only add a small lighting effect and keep everything else unchanged")
);
assert(missingBaseResult.diagnostic.gatewayRoute === "clarification_needed", "missing base should clarify");
assert(missingBaseResult.diagnostic.failureCategory === "missing_base_image", "missing base failure category");
assert(!missingBaseResult.diagnostic.createdImageNode, "missing base should not create image node");
assert(!missingBaseResult.diagnostic.calledRunImageGeneration, "missing base should not call run_image_generation");

const emptyUrlContextPack = {
  ...currentContextPack,
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Current image",
      title: "Current generated image",
      source: "selected_node",
      priority: 100,
      reason: "Selected current image with missing url.",
      isGenerated: true,
    },
  ],
};
const emptyUrlResult = await runScenario(
  "current_image_delta_empty_url",
  baseInput("this version only add a small lighting effect, keep everything else unchanged", {
    visualTaskContextPack: emptyUrlContextPack,
  }, [currentNode])
);
assert(emptyUrlResult.diagnostic.gatewayRoute === "clarification_needed", "empty image url current delta route");
assert(emptyUrlResult.diagnostic.executedRoute === "clarification_needed", "empty image url current delta execution");
assert(emptyUrlResult.diagnostic.failureCategory === "empty_image_url", "empty image url failure category");
assert(!emptyUrlResult.diagnostic.createdImageNode, "empty image url should not create image node");
assert(!hasRunImageGeneration(emptyUrlResult.response), "empty image url should not call tool");

const blobUrlContextPack = {
  ...currentContextPack,
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Current image",
      imageUrl: "blob:http://127.0.0.1/mock-current",
      title: "Current generated image",
      source: "selected_node",
      priority: 100,
      reason: "Selected current image with blob url.",
      isGenerated: true,
    },
  ],
};
const blobUrlResult = await runScenario(
  "current_image_delta_blob_url",
  baseInput("this version only add a small lighting effect, keep everything else unchanged", {
    visualTaskContextPack: blobUrlContextPack,
  }, [currentNode])
);
assert(blobUrlResult.diagnostic.gatewayRoute === "clarification_needed", "blob current delta route");
assert(blobUrlResult.diagnostic.executedRoute === "clarification_needed", "blob current delta execution");
assert(blobUrlResult.diagnostic.failureCategory === "unsupported_image_url", "blob failure category");
assert(!blobUrlResult.diagnostic.createdImageNode, "blob url should not create image node");
assert(!hasRunImageGeneration(blobUrlResult.response), "blob url should not call tool");

const noNodeContextPack = {
  ...currentContextPack,
  currentImageCandidates: [
    {
      imageId: "attached-current",
      label: "Current image",
      imageUrl: "https://mock.local/current.png",
      title: "Current image without node id",
      source: "message_chip",
      priority: 100,
      reason: "Current image candidate without node id.",
      isGenerated: true,
    },
  ],
};
const noNodeResult = await runScenario(
  "current_image_delta_no_node_id",
  baseInput("this version only add a small lighting effect, keep everything else unchanged", {
    visualTaskContextPack: noNodeContextPack,
  }, [currentNode])
);
assert(noNodeResult.diagnostic.failureCategory === "image_payload_missing_base", "missing node id payload category");
assert(!noNodeResult.diagnostic.createdImageNode, "missing node id should not create image node");
assert(!hasRunImageGeneration(noNodeResult.response), "missing node id should not call tool");

const schemaFailedResult = await runScenario(
  "current_image_delta_planner_schema_failed",
  baseInput("this version only add airflow toward the face, keep everything else", {
    visualTaskContextPack: currentContextPack,
  }, [currentNode])
);
assert(schemaFailedResult.diagnostic.failureCategory === "planner_schema_failed", "planner schema failure category");
assert(!schemaFailedResult.diagnostic.createdImageNode, "planner schema failure should not create image node");

const textAfterFailedCurrentDeltaResult = await runScenario("text_to_image", {
  message: "生成一个穿白裙子的女人。",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: selectedCurrentContextPack,
  },
});
assertTextToImageCleanResult(textAfterFailedCurrentDeltaResult, "failed current delta -> new text_to_image");

const validatorRejectedResult = await runScenario(
  "current_image_delta_validator_rejected",
  baseInput("this version only add airflow toward the face, keep everything else", {
    visualTaskContextPack: currentContextPack,
  }, [currentNode])
);
assert(validatorRejectedResult.diagnostic.failureCategory === "prompt_validator_rejected", "prompt validator failure category");
assert(!validatorRejectedResult.diagnostic.createdImageNode, "validator rejection should not create image node");

const correctionResult = await runScenario(
  "correction",
  baseInput(
    "The previous one is too strong; make the airflow smaller and keep everything else.",
    {
      visualBriefCorrection: { targetNodeId: "generated", userFeedback: "Make the airflow smaller." },
      visualBriefReferenceImages: [createReference("source", 1)],
      visualTaskContextPack: currentContextPack,
    },
    [sourceNode, generatedNode, currentNode]
  )
);
assert(correctionResult.diagnostic.gatewayRoute === "correction", "correction gateway route");
assert(correctionResult.diagnostic.executedRoute === "correction", "correction executed route");
assert(correctionResult.diagnostic.plannerUsed === "visual_correction_interpreter", "correction planner marker");
assert(correctionResult.diagnostic.hasInheritanceIntent === true, "correction should keep inheritance intent");
assert(correctionResult.diagnostic.usedHistoricalVisualContext === true, "correction should use historical visual context");
assert(correctionResult.diagnostic.calledRunImageGeneration, "correction should call image generation");
assert(getReferenceSourceIds(correctionResult.response).includes("source"), "correction should use original source reference");
assert(!getReferenceSourceIds(correctionResult.response).includes("current"), "correction should not be stolen by current delta");
assertPromptClean(getPrompt(correctionResult.response), "correction prompt", ["based on the previous VisualBrief", "failed output"]);

const clarifyResult = await runScenario(
  "clarification_needed",
  baseInput(
    "Make image3 hold image1 product.",
    { visualBriefReferenceImages: [createReference("product", 1)] },
    [productNode]
  )
);
assert(clarifyResult.diagnostic.gatewayRoute === "clarification_needed", "clarification gateway route");
assert(clarifyResult.diagnostic.executedRoute === "clarification_needed", "clarification executed route");
assert(!clarifyResult.diagnostic.createdImageNode, "clarification should not create image node");
assert(!clarifyResult.diagnostic.calledRunImageGeneration, "clarification should not call run_image_generation");
assert(clarifyResult.response.patches.every((patch) => patch.op !== "create_node"), "clarification should not create nodes");
assert(!hasRunImageGeneration(clarifyResult.response), "clarification should not call tool");
assertUserVisibleDiagnosticSafe(clarifyResult.response.assistantMessage.content, "clarification user message");

const missingImageQuestionResult = await runScenario(
  "clarification_needed",
  baseInput("这张图哪里不好？")
);
assert(
  ["clarification_needed", "image_question"].includes(missingImageQuestionResult.diagnostic.gatewayRoute),
  "missing image question gateway route"
);
assert(
  ["clarification_needed", "image_question"].includes(missingImageQuestionResult.diagnostic.executedRoute),
  "missing image question executed route"
);
assert(!missingImageQuestionResult.diagnostic.createdImageNode, "missing image question should not create image node");
assert(!missingImageQuestionResult.diagnostic.calledRunImageGeneration, "missing image question should not call run_image_generation");
assert(!hasRunImageGeneration(missingImageQuestionResult.response), "missing image question should not call tool");
assertUserVisibleDiagnosticSafe(missingImageQuestionResult.response.assistantMessage.content, "missing image question user message");

const normalChatResult = await runScenario("normal_chat", baseInput("这个功能现在支持什么？"));
assert(normalChatResult.diagnostic.gatewayRoute === "normal_chat", "normal chat gateway route");
assert(normalChatResult.diagnostic.executedRoute === "normal_chat", "normal chat executed route");
assert(normalChatResult.diagnostic.plannerUsed === "normal_chat_answer", "normal chat uses direct answer planner");
assert(!normalChatResult.diagnostic.createdImageNode, "normal chat should not create image node");
assert(!normalChatResult.diagnostic.calledRunImageGeneration, "normal chat should not call run_image_generation");
assertSemanticNormalTakeover(normalChatResult, "normal chat semantic takeover");
assertNoGatewayDecisionEvent(normalChatResult, "normal chat semantic takeover");
assert(!hasRunImageGeneration(normalChatResult.response), "normal chat should not call tool");
assert(normalChatResult.response.patches.every((patch) => patch.op !== "create_node"), "normal chat should not create nodes");
assertNotIncludes(
  normalChatResult.response.assistantMessage.content,
  "Executable intents must include",
  "normal chat should not expose executable action schema errors"
);

const ambiguousContinuationDryRunResult = await runScenario("ambiguous_continuation", baseInput("再来一版"));
assert(
  ambiguousContinuationDryRunResult.diagnostic.turnPlannerReplyType === "clarification",
  "ambiguous continuation dry-run should ask for clarification"
);
assert(
  ambiguousContinuationDryRunResult.diagnostic.turnPlannerNeedsClarification === true,
  "ambiguous continuation dry-run needs clarification"
);
assert(
  !ambiguousContinuationDryRunResult.diagnostic.createdImageNode &&
    !ambiguousContinuationDryRunResult.diagnostic.calledRunImageGeneration,
  "ambiguous continuation dry-run should not take over execution"
);
assertNotIncludes(
  normalChatResult.response.assistantMessage.content,
  "这次普通回答没有稳定返回",
  "normal chat should not return direct-answer failure fallback"
);
assertNotIncludes(
  normalChatResult.response.assistantMessage.content,
  "executable action",
  "normal chat should not expose executable action internals"
);
assertUserVisibleDiagnosticSafe(normalChatResult.response.assistantMessage.content, "normal chat user message");

const normalChatWithImageContextResult = await runScenario(
  "normal_chat",
  {
    message: "这个功能现在支持什么？",
    canvasContext: createCanvasContext({
      nodes: [currentNode],
      selectedNodeIds: ["current"],
      focusedNodeId: "current",
    }),
    conversation: [],
    options: {
      visualTaskContextPack: {
        ...currentContextPack,
        userMessage: "这个功能现在支持什么？",
        selectedImages: [
          {
            imageId: "node:current",
            nodeId: "current",
            label: "Image 1",
            imageUrl: "https://mock.local/current.png",
            title: "Current generated image",
            source: "selected_node",
            isGenerated: true,
            visualBriefTaskId: "task_previous",
          },
        ],
      },
    },
  }
);
assert(normalChatWithImageContextResult.diagnostic.gatewayRoute === "normal_chat", "normal chat with image context gateway route");
assert(normalChatWithImageContextResult.diagnostic.executedRoute === "normal_chat", "normal chat with image context executed route");
assertSemanticNormalTakeover(normalChatWithImageContextResult, "normal chat with image context semantic takeover");
assertNoGatewayDecisionEvent(normalChatWithImageContextResult, "normal chat with image context semantic takeover");
assert(normalChatWithImageContextResult.diagnostic.imageUrlCount === 0, "normal chat with image context should ignore image urls");
assert(
  normalChatWithImageContextResult.diagnostic.plannerUsed === "normal_chat_answer",
  "normal chat with image context uses direct answer planner"
);
assert(!normalChatWithImageContextResult.diagnostic.createdImageNode, "normal chat with image context should not create image node");
assert(!normalChatWithImageContextResult.diagnostic.calledRunImageGeneration, "normal chat with image context should not call run_image_generation");
assert(!hasRunImageGeneration(normalChatWithImageContextResult.response), "normal chat with image context should not call tool");
assert(
  normalChatWithImageContextResult.response.patches.every((patch) => patch.op !== "create_node"),
  "normal chat with image context should not create nodes"
);
assertNotIncludes(
  normalChatWithImageContextResult.response.assistantMessage.content,
  "图片相关请求",
  "normal chat with image context should not use visual fallback copy"
);
assertNotIncludes(
  normalChatWithImageContextResult.response.assistantMessage.content,
  "VisualBrief",
  "normal chat with image context should not expose visual fallback"
);
assertNotIncludes(
  normalChatWithImageContextResult.response.assistantMessage.content,
  "Executable intents must include",
  "normal chat with image context should not expose executable action schema errors"
);
assertUserVisibleDiagnosticSafe(
  normalChatWithImageContextResult.response.assistantMessage.content,
  "normal chat with image context user message"
);

const unreadableSelectedImageContextPack = {
  ...currentContextPack,
  userMessage: "你现在能做什么？",
  selectedImages: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Image 1",
      title: "Current generated image",
      source: "selected_node",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Image 1",
      title: "Current generated image",
      source: "selected_node",
      priority: 100,
      reason: "Selected image exists but has no readable URL.",
      isGenerated: true,
      visualBriefTaskId: "task_previous",
    },
  ],
};
const normalChatUnreadableSelectedResult = await runScenario("normal_chat", {
  message: "你现在能做什么？",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: unreadableSelectedImageContextPack,
    imageGenerationSettings: {
      aspectRatio: "1:1",
      quality: "high",
      resolution: "1k",
      multiplier: "1x",
    },
  },
});
assert(normalChatUnreadableSelectedResult.diagnostic.gatewayRoute === "normal_chat", "unreadable selected normal chat gateway route");
assert(normalChatUnreadableSelectedResult.diagnostic.executedRoute === "normal_chat", "unreadable selected normal chat executed route");
assert(
  normalChatUnreadableSelectedResult.diagnostic.plannerUsed === "normal_chat_answer",
  "unreadable selected normal chat uses direct answer planner"
);
assert(!normalChatUnreadableSelectedResult.diagnostic.createdImageNode, "unreadable selected normal chat should not create image node");
assert(
  !normalChatUnreadableSelectedResult.diagnostic.calledRunImageGeneration,
  "unreadable selected normal chat should not call run_image_generation"
);
assert(!hasRunImageGeneration(normalChatUnreadableSelectedResult.response), "unreadable selected normal chat should not call tool");
assertNotIncludes(
  normalChatUnreadableSelectedResult.response.assistantMessage.content,
  "\u53c2\u8003\u56fe 1 \u6ca1\u6709\u53ef\u8bfb\u53d6\u7684\u56fe\u7247\u7ed3\u679c",
  "unreadable selected normal chat should not trigger reference-image validation"
);
assertUserVisibleDiagnosticSafe(
  normalChatUnreadableSelectedResult.response.assistantMessage.content,
  "unreadable selected normal chat user message"
);

const normalChatWithGenerationSettingsResult = await runScenario("normal_chat", {
  ...baseInput("这个功能现在支持什么？"),
  options: {
    imageGenerationSettings: {
      aspectRatio: "1:1",
      quality: "high",
      resolution: "1k",
      multiplier: "1x",
    },
  },
});
assert(
  normalChatWithGenerationSettingsResult.diagnostic.gatewayRoute === "normal_chat",
  "normal chat with generation settings gateway route"
);
assert(
  normalChatWithGenerationSettingsResult.diagnostic.executedRoute === "normal_chat",
  "normal chat with generation settings executed route"
);
assert(
  normalChatWithGenerationSettingsResult.diagnostic.plannerUsed === "normal_chat_answer",
  "normal chat with generation settings uses direct answer planner"
);
assert(
  !normalChatWithGenerationSettingsResult.diagnostic.createdImageNode,
  "normal chat with generation settings should not create image node"
);
assert(
  !normalChatWithGenerationSettingsResult.diagnostic.calledRunImageGeneration,
  "normal chat with generation settings should not call run_image_generation"
);
assert(!hasRunImageGeneration(normalChatWithGenerationSettingsResult.response), "normal chat with generation settings should not call tool");
assertNotIncludes(
  normalChatWithGenerationSettingsResult.response.assistantMessage.content,
  "这次普通回答没有稳定返回",
  "normal chat with generation settings should not return direct-answer failure fallback"
);
assertUserVisibleDiagnosticSafe(
  normalChatWithGenerationSettingsResult.response.assistantMessage.content,
  "normal chat with generation settings user message"
);

const normalChatCapabilitiesResult = await runScenario("normal_chat", baseInput("你能做什么？"));
assert(normalChatCapabilitiesResult.diagnostic.gatewayRoute === "normal_chat", "normal chat capability gateway route");
assert(normalChatCapabilitiesResult.diagnostic.executedRoute === "normal_chat", "normal chat capability executed route");
assert(
  normalChatCapabilitiesResult.diagnostic.plannerUsed === "normal_chat_answer",
  "normal chat capability uses direct answer planner"
);
assert(!normalChatCapabilitiesResult.diagnostic.createdImageNode, "normal chat capability should not create image node");
assert(!normalChatCapabilitiesResult.diagnostic.calledRunImageGeneration, "normal chat capability should not call run_image_generation");
assert(!hasRunImageGeneration(normalChatCapabilitiesResult.response), "normal chat capability should not call tool");
assertNotIncludes(
  normalChatCapabilitiesResult.response.assistantMessage.content,
  "Executable intents must include",
  "normal chat capability should not expose executable action schema errors"
);
assertUserVisibleDiagnosticSafe(
  normalChatCapabilitiesResult.response.assistantMessage.content,
  "normal chat capability user message"
);

const normalChatImageAndGenerationSettingsResult = await runScenario("normal_chat", {
  message: "你能做什么？",
  canvasContext: createCanvasContext({
    nodes: [currentNode],
    selectedNodeIds: ["current"],
    focusedNodeId: "current",
  }),
  conversation: [],
  options: {
    visualTaskContextPack: {
      ...currentContextPack,
      userMessage: "你能做什么？",
      selectedImages: [
        {
          imageId: "node:current",
          nodeId: "current",
          label: "Image 1",
          imageUrl: "https://mock.local/current.png",
          title: "Current generated image",
          source: "selected_node",
          isGenerated: true,
          visualBriefTaskId: "task_previous",
        },
      ],
    },
    imageGenerationSettings: {
      aspectRatio: "1:1",
      quality: "high",
      resolution: "1k",
      multiplier: "1x",
    },
  },
});
assert(
  normalChatImageAndGenerationSettingsResult.diagnostic.gatewayRoute === "normal_chat",
  "normal chat with image and generation settings gateway route"
);
assert(
  normalChatImageAndGenerationSettingsResult.diagnostic.executedRoute === "normal_chat",
  "normal chat with image and generation settings executed route"
);
assert(
  normalChatImageAndGenerationSettingsResult.diagnostic.plannerUsed === "normal_chat_answer",
  "normal chat with image and generation settings uses direct answer planner"
);
assert(
  !normalChatImageAndGenerationSettingsResult.diagnostic.createdImageNode,
  "normal chat with image and generation settings should not create image node"
);
assert(
  !normalChatImageAndGenerationSettingsResult.diagnostic.calledRunImageGeneration,
  "normal chat with image and generation settings should not call run_image_generation"
);
assert(
  !hasRunImageGeneration(normalChatImageAndGenerationSettingsResult.response),
  "normal chat with image and generation settings should not call tool"
);
assertNotIncludes(
  normalChatImageAndGenerationSettingsResult.response.assistantMessage.content,
  "这次普通回答没有稳定返回",
  "normal chat with image and generation settings should not return direct-answer failure fallback"
);
assertUserVisibleDiagnosticSafe(
  normalChatImageAndGenerationSettingsResult.response.assistantMessage.content,
  "normal chat with image and generation settings user message"
);

console.log("Visual route e2e smoke verification passed.");
