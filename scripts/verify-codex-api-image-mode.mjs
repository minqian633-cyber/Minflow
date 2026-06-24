import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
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

function assertBefore(source, beforeNeedle, afterNeedle, label) {
  const beforeIndex = source.indexOf(beforeNeedle);
  const afterIndex = source.indexOf(afterNeedle);
  if (beforeIndex === -1 || afterIndex === -1 || beforeIndex >= afterIndex) {
    throw new Error(`${label} order is invalid.`);
  }
}

function assertNotMatches(source, pattern, label) {
  if (pattern.test(source)) {
    throw new Error(`${label} should not match ${pattern}`);
  }
}

function assertNotBetween(source, startNeedle, endNeedle, forbiddenNeedle, label) {
  const startIndex = source.indexOf(startNeedle);
  const endIndex = startIndex >= 0 ? source.indexOf(endNeedle, startIndex) : -1;
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    throw new Error(`${label} boundary is invalid.`);
  }

  const segment = source.slice(startIndex, endIndex);
  if (segment.includes(forbiddenNeedle)) {
    throw new Error(`${label} should not include: ${forbiddenNeedle}`);
  }
}

const agentSource = read("src/components/workflow/agent/use-codex-sidecar-agent.ts");
const runtimeSource = read("src/lib/codex-sidecar/codex-runtime.ts");
const eventSource = read("src/lib/codex-sidecar/codex-events.ts");
const placeholderSource = read("src/components/workflow/canvas-operations/use-codex-image-placeholder-actions.ts");
const messageListSource = read("src/components/workflow/agent/agent-message-list.tsx");
const runnerSource = read("src/components/workflow/canvas-operations/use-codex-api-image-generation-runner.ts");
const assistantPanelSource = read("src/components/workflow/AssistantPanel.tsx");
const composerSource = read("src/components/workflow/agent/agent-composer.tsx");
const imageSettingsPopoverSource = read("src/components/workflow/agent/agent-image-settings-popover.tsx");
const canvasReferencesSource = read("src/components/workflow/canvas-operations/use-canvas-agent-image-references.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");

assertIncludes(agentSource, "function hasCodexImageTroubleshootingIntent", "troubleshooting intent guard");
assertIncludes(agentSource, "function hasCodexImageGenerationNegationIntent", "image generation negation intent guard");
assertIncludes(agentSource, "function hasCodexNumberedImageReference", "numbered image reference helper");
assertIncludes(agentSource, 'if (hasCodexImageTroubleshootingIntent(normalized)) return "normal_chat";', "troubleshooting guard routing");
assertIncludes(agentSource, 'if (hasCodexImageGenerationNegationIntent(normalized)) return "normal_chat";', "image generation negation guard routing");
assertIncludes(agentSource, '"\u4e3a\u4ec0\u4e48"', "why troubleshooting term");
assertIncludes(agentSource, '"\u6ca1\u8fd4\u56de"', "API no-return troubleshooting term");
assertIncludes(agentSource, '"\u751f\u6210\u56fe\u7247"', "image-generation troubleshooting context");
assertIncludes(agentSource, '"\u4e0d\u8981\u751f\u6210\u56fe\u7247"', "Chinese no-image-generation guard term");
assertIncludes(agentSource, '"\u53ea\u5206\u6790"', "Chinese analyze-only guard term");
assertIncludes(agentSource, '"do not generate image"', "English no-image-generation guard term");
assertNotIncludes(agentSource, "function shouldUseDirectCodexApiImageRequest", "old direct API image helper");
assertNotIncludes(agentSource, "shouldUseDirectCodexApiImageRequest(codexImageIntent)", "old direct API image helper call");
assertNotIncludes(agentSource, "function shouldUseCodexApiReferenceImages", "old pre-Codex API reference-image decision helper");
assertIncludes(
  agentSource,
  '"\u5f53\u524d\u56fe\u7247\u6a21\u578b"',
  "current image model mention should not be treated as a reference-image request"
);
assertIncludes(
  agentSource,
  "contextTerms.some((term) => contextSearchText.includes(term))",
  "reference-image context detection uses model-mention-filtered text"
);
assertIncludes(
  agentSource,
  "function getCodexNumberedImageReferenceIndexes",
  "numbered image references return concrete indexes"
);
assertIncludes(
  agentSource,
  "const hasTextImageReference = includesAny(imageReferenceTerms) || hasCodexNumberedImageReference(normalized);",
  "numbered image references are protected as image analysis references"
);
assertIncludes(
  agentSource,
  "hasCodexNumberedImageReference(contextSearchText) ||",
  "numbered image references remain context-dependent image references"
);
assertIncludes(agentSource, "function formatCodexApiImageToolDetail", "direct API image tool detail formatter");
assertIncludes(agentSource, "const requestedCount = normalizeCodexApiImageRequestCount(input.request.count, normalizedSettings.count);", "direct API image resolves selected output count");
assertIncludes(agentSource, "const placeholderIds = Array.from({ length: requestedCount }, () => createCodexImagePlaceholderId());", "direct API image creates one placeholder per requested output");
assertIncludes(agentSource, "const toolUseId = codexApiImageToolUseId(primaryPlaceholderId);", "direct API image process tool id is tied to the batch");
assertIncludes(agentSource, "const activeApiImageRunIdRef = useRef<string | null>(null);", "direct API image tracks active run id");
assertIncludes(agentSource, "const cancelledApiImageRunIdsRef = useRef<Set<string>>(new Set());", "direct API image tracks cancelled run ids");
assertIncludes(agentSource, "const cancelledTurnTraceIdsRef = useRef<Set<string>>(new Set());", "direct API image tracks cancelled turn ids");
assertIncludes(agentSource, "if (diagnosticTraceId && cancelledTurnTraceIdsRef.current.has(diagnosticTraceId))", "direct API image does not start after turn cancellation");
assertIncludes(agentSource, "const isApiImageRunCancelled = (runId?: string) =>", "direct API image has batch-aware run cancellation guard");
assertIncludes(agentSource, "throwIfCancelled: () => throwIfApiImageRunCancelled(item.runId)", "direct API image passes per-request cancellation guard to canvas runner");
assertIncludes(agentSource, "if (isApiImageRunCancelled(item.runId))", "direct API image checks cancellation before marking each request success");
assertIncludes(agentSource, "cancelledApiImageRunIdsRef.current.add(activeApiImageRunId)", "interrupt marks active API image run cancelled");
assertIncludes(
  agentSource,
  'appendAssistantToolStart(messagesWithImageActivity, toolUseId, "Minflow API Image", apiImageToolDetail, targetMessageId)',
  "direct API image process tool starts"
);
assertIncludes(agentSource, "markAssistantToolDone(current.messages, toolUseId", "direct API image success marks process tool done");
assertIncludes(agentSource, "await Promise.allSettled(startedPlacementPromises);", "direct API image waits for all placeholders before API requests");
assertIncludes(agentSource, "for (const item of batchItems)", "direct API image iterates per placeholder request");
assertIncludes(agentSource, "count: 1,", "direct API image sends each provider request as a single image request");
assertBefore(
  agentSource,
  "await Promise.allSettled(startedPlacementPromises);",
  "const placement = await imageHandler({",
  "direct API image creates all placeholders before sending provider requests"
);
assertIncludes(
  agentSource,
  "appendAssistantGeneratedImage(current.messages, eventId, placement, targetMessageId, item.placeholderId)",
  "direct API image completes the matching placeholder attachment"
);
assertIncludes(
  agentSource,
  "appendAssistantText(current.messages, `\\n\\n${message}`, targetMessageId)",
  "direct API image failure appends visible failure message"
);
assertIncludes(
  agentSource,
  '"API 出图入口还没有准备好。"',
  "direct API image missing runner marks process tool failed"
);
assertIncludes(
  agentSource,
  'markAssistantToolDone(messagesWithFailedPlaceholders, toolUseId, message, targetMessageId, "cancelled")',
  "direct API image cancellation marks process tool cancelled"
);
assertIncludes(
  agentSource,
  'markAssistantToolDone(messagesWithFailure, toolUseId, message, targetMessageId, "error")',
  "direct API image all-failure path marks process tool failed"
);
assertIncludes(agentSource, "function getRecentCompletedCodexImageAttachments", "recent generated image fallback");
assertNotIncludes(agentSource, "function getCodexApiReferenceImageIndexes", "old pre-Codex reference-image index helper");
assertIncludes(agentSource, "function getCodexApiMarkerAttachments", "API marker reference attachment resolver");
assertIncludes(agentSource, "function hasMissingCodexApiMarkerReferences", "API marker missing-reference guard");
assertIncludes(
  agentSource,
  "return getRecentCompletedCodexImageAttachments(input.messages) ?? input.attachments;",
  "recent generated image fallback only runs after an API marker asks for references"
);
assertIncludes(agentSource, "function getCodexSelectedImageAttachments", "direct API selected reference attachment helper");
assertIncludes(agentSource, "function getCodexSelectedImageReferenceSize", "Codex auto ratio reads selected reference dimensions");
assertIncludes(agentSource, "function resolveCodexEffectiveAspectRatio", "Codex auto ratio resolves to a concrete ratio");
assertIncludes(
  agentSource,
  "const referenceImageSize = getCodexSelectedImageReferenceSize(input.attachments, referenceImageIndexes);",
  "Codex image settings instruction uses selected reference dimensions"
);
assertIncludes(
  agentSource,
  "typeof attachment.artifactId === \"string\" && attachment.artifactId.trim().length > 0",
  "direct API reference usability accepts persisted image artifacts"
);
assertIncludes(
  agentSource,
  "const selectedImageAttachments = getCodexSelectedImageAttachments(input.attachments, input.request.referenceImageIndexes);",
  "direct API tool detail uses selected reference images"
);
assertIncludes(
  agentSource,
  "const referenceNodeIds = getCodexImageReferenceNodeIds(input.attachments, input.request.referenceImageIndexes);",
  "direct API placeholder references follow selected reference image indexes"
);
assertIncludes(
  agentSource,
  "if (hasMissingCodexApiMarkerReferences(request, markerAttachments))",
  "API marker references are validated after Codex returns the marker"
);
assertNotIncludes(agentSource, "const useDirectApiImageRequest =", "old direct API image decision");
assertNotIncludes(agentSource, "client.turn.direct_api_image", "old direct API image diagnostic");
assertNotIncludes(agentSource, "const apiImageReferencesRequired =", "old pre-Codex API reference requirement");
assertNotIncludes(agentSource, "const missingRequiredApiImageReferences =", "old pre-Codex missing-reference guard");
assertNotIncludes(agentSource, "if (missingRequiredApiImageReferences)", "old pre-Codex missing-reference response");
assertIncludes(agentSource, "client.turn.api_image_missing_reference", "missing reference diagnostic");
assertIncludes(
  agentSource,
  "attachments: codexSidecarReferenceAttachments",
  "API marker turn keeps current user-provided image attachments"
);
assertIncludes(agentSource, "const codexSidecarReferenceAttachments =", "API marker sidecar references are resolved once");
assertIncludes(
  agentSource,
  "const referenceImages = await prepareCodexReferenceImages(codexSidecarReferenceAttachments",
  "API marker sidecar prepares the current user-provided references"
);
assertIncludes(agentSource, "activeApiImageTurnRef.current = {", "API marker sidecar path is enabled");
assertIncludes(agentSource, "cursorRef.current = -1;\n    startKeyRef.current =", "session start resets event cursor");
assertIncludes(agentSource, "cursorRef.current = -1;\n    await stopCodexSidecarSession(effectiveProjectId).catch(() => undefined);", "session stop resets event cursor");
assertBefore(
  agentSource,
  "await primeEventCursor();",
  "await sendCodexSidecarMessage({",
  "sidecar event cursor is primed before sending"
);
assertIncludes(
  agentSource,
  "Codex \u8fd9\u8f6e\u5df2\u7ecf\u7ed3\u675f\uff0c\u4f46\u6ca1\u6709\u8fd4\u56de\u53ef\u663e\u793a\u5185\u5bb9\u3002\u8bf7\u91cd\u65b0\u8fde\u63a5\u540e\u518d\u8bd5\u3002",
  "settled no-content turn remains visible"
);
assertNotBetween(
  agentSource,
  "if (payload.events.length === 0 && isSending && turnSubmittedRef.current",
  "}, [effectiveProjectId, handleEvents, isSending]);",
  "removeEmptyAssistantMessage(",
  "settled empty polling branch"
);
assertNotIncludes(agentSource, "shouldUseDirectCodexApiTextToImageRequest", "old text-only API fast path");
assertNotIncludes(agentSource, "client.turn.direct_api_text_to_image", "old direct text-to-image diagnostic");
assertNotMatches(agentSource, /activeApiImageTurnRef\.current\s*=\s*imageExecutionMode\s*===\s*"api"/, "old boolean API sidecar marker turn assignment");
assertIncludes(agentSource, 'input.imageExecutionMode === "api" ||', "API mode attaches image backend instructions every turn");
assertNotIncludes(agentSource, "if (!input.imageGenerationSettings) return input.text;", "old settings guard before API-mode instructions");
assertBefore(
  agentSource,
  "if (hasMissingCodexApiMarkerReferences(request, markerAttachments))",
  "return launchCodexApiImageRequest({",
  "missing-reference response happens after Codex marker extraction and before API execution"
);
assertBefore(
  agentSource,
  "activeApiImageTurnRef.current = {",
  "await sendCodexSidecarMessage({",
  "API marker turn is registered before sidecar send"
);

assertIncludes(eventSource, "referenceNodeIds?: string[];", "generation-started reference node ids");
assertIncludes(
  placeholderSource,
  "const referenceNodeIds = Array.isArray(event.referenceNodeIds) ? event.referenceNodeIds : pendingReferenceNodeIdsRef.current;",
  "placeholder placement per-event reference ids"
);
assertIncludes(
  placeholderSource,
  "const sourceNodes = referenceNodeIds.reduce<WorkflowCanvasNode[]>",
  "placeholder keeps multiple image reference sources"
);
assertIncludes(
  placeholderSource,
  "const referenceEdges: WorkflowCanvasEdge[] = sourceNodes.map",
  "placeholder creates an edge for each image reference source"
);
assertIncludes(
  placeholderSource,
  "syncNodeReferencesWithEdges(baseNextNodes, referenceEdges)",
  "placeholder syncs references for all image reference edges"
);

assertIncludes(runtimeSource, 'private activeImageExecutionMode: "codex" | "api" = "codex";', "runtime active image execution mode");
assertIncludes(runtimeSource, "this.activeImageExecutionMode = imageExecutionMode;", "runtime records image execution mode");
assertIncludes(runtimeSource, "runtime.image_generation.ignored_api_mode", "runtime ignores native image generation in API mode");
assertBefore(
  runtimeSource,
  'if (this.activeImageExecutionMode === "api")',
  'this.emit({ kind: "toolStart", toolUseId: id, toolName: "ImageGeneration" });',
  "runtime ignores API-mode native imageGeneration before toolStart"
);
assertBefore(
  runtimeSource,
  'if (this.activeImageExecutionMode === "api")',
  'this.emit({ kind: "toolStop", toolUseId: id, status: imageStatus });',
  "runtime ignores API-mode native imageGeneration before toolStop"
);

assertIncludes(messageListSource, "function countProcessImages(message: AgentMessage)", "process image-count summary helper");
assertIncludes(messageListSource, "options?: { compact?: boolean }", "process rows can skip compaction for summary counts");
assertIncludes(messageListSource, "return options?.compact === false ? rows : compactProcessRows(rows);", "process row compaction remains display-only");
assertIncludes(messageListSource, "const rows = buildProcessRows(blocks, now, { compact: false });", "process summary counts full rows before compaction");
assertIncludes(messageListSource, "const CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX", "process panel final prompt marker");
assertIncludes(messageListSource, "function parseFinalImagePromptProcessNote", "process panel parses final image prompt notes");
assertIncludes(messageListSource, 'label: "最终生图提示词"', "process panel exposes final image prompt row");
assertIncludes(messageListSource, "defaultExpanded: true", "final image prompt row expands when process details are open");
assertIncludes(messageListSource, 'parts.push("提示词已整理")', "process summary mentions prepared image prompt");
assertIncludes(messageListSource, 'trimmed.startsWith("MINFLOW_API_IMAGE_REQUEST:")', "assistant content hides raw API image marker");
assertIncludes(
  messageListSource,
  'const imageAttachments = message.attachments?.filter((attachment) => attachment.type === "image") ?? [];',
  "process image-count summary checks image attachments first"
);
assertIncludes(
  messageListSource,
  'return imageAttachments.filter((attachment) => attachment.status !== "failed").length;',
  "process image-count summary excludes failed image attachments"
);
assertIncludes(messageListSource, "const carousel = imageAttachments.length > 1;", "multi-image attachments switch to carousel layout");
assertIncludes(messageListSource, '"mt-2 overflow-x-auto pb-1"', "multi-image attachments can scroll horizontally");
assertBefore(
  messageListSource,
  "if (imageAttachments.length > 0)",
  'return message.processBlocks?.filter((block) => block.type === "tool" && isImageGenerationToolName(block.name)).length ?? 0;',
  "process image-count summary only falls back to tool rows when no image attachments exist"
);
assertNotIncludes(messageListSource, "const attachmentCount =", "old process image-count fallback");

assertIncludes(agentSource, "const CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX", "agent stores final image prompt process marker");
assertIncludes(agentSource, "function upsertAssistantFinalImagePromptNote", "agent records final image prompt in process blocks");
assertIncludes(agentSource, "MAX_CODEX_PROCESS_TEXT_LENGTH", "final image prompt process note keeps long prompt budget");
assertIncludes(agentSource, "upsertAssistantFinalImagePromptNote(", "API image mode upserts final prompt before image requests");
assertBefore(
  agentSource,
  "upsertAssistantFinalImagePromptNote(",
  "return launchCodexApiImageRequest({",
  "API image mode records final prompt before launching image requests"
);

assertIncludes(
  runnerSource,
  "function getCodexApiImageMultiplier(count: number | undefined, fallback: string)",
  "Codex API runner normalizes marker count into multiplier"
);
assertIncludes(
  runnerSource,
  "async function readCodexReferenceImageSizeFromUrl",
  "Codex API runner can recover reference dimensions from image URL"
);
assertIncludes(
  runnerSource,
  "await readCodexReferenceImageSizeFromUrl(referenceImageUrls[0])",
  "Codex API runner falls back to URL dimensions for auto ratio"
);
assertIncludes(
  runnerSource,
  'const multiplier = getCodexApiImageMultiplier(request.count, settings.multiplier ?? "1x");',
  "Codex API runner lets marker count override composer multiplier"
);
assertIncludes(runnerSource, "loadWorkflowAssetObjectUrl", "Codex API runner can restore artifact-backed reference images");
assertIncludes(
  runnerSource,
  "getCodexApiAttachmentImageUrl(attachment, trackAssetObjectUrl)",
  "Codex API runner resolves attachment reference URLs before image command execution"
);
assertIncludes(runnerSource, "request.throwIfCancelled?.();", "Codex API runner checks cancellation");
assertBefore(
  runnerSource,
  "request.throwIfCancelled?.();\n        const requestPlaceholderNode",
  "await executeImageGenerationCommand({",
  "Codex API runner checks cancellation before API execution"
);
assertBefore(
  runnerSource,
  "request.throwIfCancelled?.();\n        generationBeforeSnapshotByPlaceholderRef.current.delete(request.placeholderId);",
  "applyCanvasStateChange(",
  "Codex API runner checks cancellation before canvas commit"
);
assertIncludes(
  assistantPanelSource,
  "onStop={isCodexEngine ? codexAgent.interrupt : undefined}",
  "Codex composer stop button should interrupt the active turn, including API image requests"
);
assertIncludes(
  composerSource,
  "imageGenerationSettings?: AgentImageGenerationSettings;",
  "Agent composer accepts controlled image generation settings"
);
assertIncludes(
  composerSource,
  "onImageGenerationSettingsChange?: (settings: AgentImageGenerationSettings) => void;",
  "Agent composer reports controlled image generation settings changes"
);
assertIncludes(
  composerSource,
  "const imageGenerationSettings = controlledImageGenerationSettings ?? uncontrolledImageGenerationSettings;",
  "Agent composer keeps uncontrolled fallback while accepting preserved image settings"
);
assertIncludes(
  composerSource,
  "updateImageGenerationSettings((current) => ({ ...current, model: option.model, providerId: option.providerId }))",
  "Agent image model dropdown updates preserved image settings"
);
assertNotIncludes(
  composerSource,
  "modelOptions={imageModelOptions}",
  "Agent image settings popover should not duplicate the image model selector"
);
assertNotIncludes(
  imageSettingsPopoverSource,
  "onClick={() => updateSettings({ model: option.model, providerId: option.providerId })}",
  "Agent image settings popover should not update image model selection"
);
assertIncludes(
  imageSettingsPopoverSource,
  "function isGptImage2Model",
  "Agent image settings popover gates image quality controls like image nodes"
);
assertIncludes(
  imageSettingsPopoverSource,
  'quality: "high"',
  "Agent image settings popover should default image generation quality to high"
);
assertIncludes(
  imageSettingsPopoverSource,
  "const supportsImageQualityControl = isGptImage2Model(settings.model);",
  "Agent image settings popover derives image quality support from selected model"
);
assertIncludes(
  imageSettingsPopoverSource,
  "disabled={!supportsImageQualityControl}",
  "Agent image settings popover disables quality controls for non-GPT Image 2 models"
);
assertIncludes(
  imageSettingsPopoverSource,
  "当前模型不使用图像质量参数",
  "Agent image settings popover explains disabled quality controls"
);
assertIncludes(
  composerSource,
  "const [selectedSkillCategory, setSelectedSkillCategory] = useState<string | null>(null);",
  "Agent skill category chips track selected category"
);
assertIncludes(
  composerSource,
  "const visibleSkills = useMemo(",
  "Agent skill category chips filter visible skills"
);
assertIncludes(
  composerSource,
  "skills.filter((skill) => skill.category === selectedSkillCategory)",
  "Agent skill category chips apply category filter"
);
assertIncludes(
  composerSource,
  "onClick={() => setSelectedSkillCategory((current) => (current === category ? null : category))}",
  "Agent skill category chips are not inert buttons"
);
assertIncludes(
  assistantPanelSource,
  "const [composerImageGenerationSettings, setComposerImageGenerationSettings] = useState<AgentImageGenerationSettings>",
  "AssistantPanel preserves composer image settings across panel close"
);
assertIncludes(
  agentSource,
  'settings?.quality) ? settings.quality : "high"',
  "Codex sidecar should default image quality to high"
);
assertIncludes(
  runnerSource,
  'settings.quality ?? "high"',
  "Codex API image runner should default image quality to high"
);
assertIncludes(
  assistantPanelSource,
  "imageGenerationSettings={composerImageGenerationSettings}",
  "AssistantPanel passes preserved image settings to AgentComposer"
);
assertIncludes(
  canvasReferencesSource,
  "selectedAgentImageReferences",
  "canvas selected image references are exposed for implicit agent image turns"
);
assertIncludes(
  workflowCanvasSource,
  "implicitImageReferences: selectedAgentImageReferences",
  "WorkflowCanvas passes selected image references into the agent panel"
);
assertIncludes(
  assistantPanelSource,
  "implicitImageReferences={implicitImageReferences}",
  "AssistantPanel passes implicit image references to the composer"
);
assertIncludes(
  composerSource,
  "function shouldAttachImplicitImageReferences",
  "Agent composer has an implicit selected-image intent guard"
);
assertIncludes(
  composerSource,
  "shouldAttachImplicitImageReferences(requestMessage)",
  "Agent composer only attaches implicit selected images for image-reference turns"
);
assertIncludes(
  composerSource,
  '"当前图片模型"',
  "Agent composer does not treat current image model mentions as selected-image references"
);
assertIncludes(
  composerSource,
  '"不要使用参考图"',
  "Agent composer respects no-reference-image requests"
);
assertIncludes(
  composerSource,
  "contextSearchText.includes(term)",
  "Agent composer filters model phrases before selected-image reference matching"
);
assertIncludes(
  composerSource,
  "effectiveImageReferences.map((reference) => ({",
  "Agent composer submits effective explicit or implicit image references"
);

console.log("Codex API image mode verification passed.");
