import type { VisualBriefReferenceImage } from "./visual-brief-types";
import type { AgentSemanticExecutionIntent, AgentSemanticRawShape, AgentSemanticUserGoalType } from "./agent-semantic-turn-schemas";
import type { VisualTaskContextPack } from "./visual-task-context-pack";
import type { VisualAgentTurnGenerationMode, VisualAgentTurnReplyType } from "./visual-agent-turn-schemas";
import {
  decideTaskContextPolicy,
  isExplicitNewTextToImageDecision,
  type VisualTaskSwitchingDecision,
} from "./visual-task-switching-policy";

export type VisualTaskRoute =
  | "normal_chat"
  | "image_question"
  | "text_to_image"
  | "reference_image_generation"
  | "current_image_delta"
  | "correction"
  | "web_assisted_chat"
  | "clarification_needed"
  | "unsupported";

export type VisualTaskSemanticTakeoverRoute = Extract<
  VisualTaskRoute,
  "normal_chat" | "text_to_image" | "current_image_delta" | "image_question"
>;

export type VisualTaskRouteDiagnostic = {
  route: VisualTaskRoute;
  reason: string;
  inputSummary: {
    messageLength: number;
    requestedImageLabels: number[];
    hasGenerationIntent: boolean;
    hasCurrentImageDeltaIntent: boolean;
    hasReferenceImageIntent: boolean;
    hasImageQuestionIntent: boolean;
    hasNormalChatIntent: boolean;
  };
  imageContextSummary: {
    visualBriefReferenceImageCount: number;
    visualBriefReferenceNodeIds: string[];
    messageImageCount: number;
    selectedImageCount: number;
    currentImageCandidateCount: number;
    currentImageCandidateNodeIds: string[];
    hasVisualBriefCorrection: boolean;
  };
  schemaStatus: "not_run" | "passed" | "failed";
  validatorStatus: "not_run" | "passed" | "failed";
  plannerUsed?: string;
  fallbackRoute?: VisualTaskRoute;
  taskSwitchingExplicitIntent?: VisualTaskSwitchingDecision["explicitIntent"];
  isNewTask?: boolean;
  hasInheritanceIntent?: boolean;
  ignoredHistoricalVisualContext?: boolean;
  usedSelectedImage?: boolean;
  usedHistoricalVisualContext?: boolean;
  taskSwitchingReason?: string;
  imageQuestionImageCount?: number;
  imageQuestionHasReadableImage?: boolean;
  imageQuestionImageSource?: string;
  imageQuestionImageUrlKinds?: string[];
  imageQuestionFailureReason?: string;
  imageQuestionPreparedImageCount?: number;
  imageQuestionDedupedImageCount?: number;
  imageQuestionProviderPayloadCount?: number;
  imageQuestionDroppedDuplicateCount?: number;
  imageQuestionSingleImageDefaultApplied?: boolean;
  imageQuestionMultiImageRequested?: boolean;
  imageQuestionSelectedInputSourceKind?: string;
  runReasoningReceivedImageUrl?: boolean;
  imageQuestionTransportAttempted?: boolean;
  imageQuestionTransportSucceeded?: boolean;
  imageQuestionTransportInputKinds?: string[];
  imageQuestionTransportOutputKinds?: string[];
  imageQuestionTransportFailureReason?: string;
  imageQuestionContinuationUsed?: boolean;
  imageQuestionContinuationHasSourceImage?: boolean;
  imageQuestionContinuationHasAnalysisSummary?: boolean;
  imageQuestionContinuationSource?: "message_image" | "selected_image" | "current_image" | "recent_image_question" | "unknown";
};

export type VisualTaskRuntimeDiagnostic = {
  gatewayRoute: VisualTaskRoute;
  executedRoute?: VisualTaskRoute;
  plannerUsed?: string;
  createdImageNode: boolean;
  calledRunImageGeneration: boolean;
  imageUrlCount: number;
  hasReferenceImages: boolean;
  hasCurrentImageCandidate: boolean;
  hasCorrectionContext: boolean;
  promptCleanlinessStatus: "not_checked" | "passed" | "failed";
  fallbackOccurred: boolean;
  fallbackRoute?: VisualTaskRoute;
  failureCategory?: string;
  taskSwitchingExplicitIntent?: VisualTaskSwitchingDecision["explicitIntent"];
  isNewTask?: boolean;
  hasInheritanceIntent?: boolean;
  ignoredHistoricalVisualContext?: boolean;
  usedSelectedImage?: boolean;
  usedHistoricalVisualContext?: boolean;
  taskSwitchingReason?: string;
  imageQuestionImageCount?: number;
  imageQuestionHasReadableImage?: boolean;
  imageQuestionImageSource?: string;
  imageQuestionImageUrlKinds?: string[];
  imageQuestionFailureReason?: string;
  imageQuestionPreparedImageCount?: number;
  imageQuestionDedupedImageCount?: number;
  imageQuestionProviderPayloadCount?: number;
  imageQuestionDroppedDuplicateCount?: number;
  imageQuestionSingleImageDefaultApplied?: boolean;
  imageQuestionMultiImageRequested?: boolean;
  imageQuestionSelectedInputSourceKind?: string;
  runReasoningReceivedImageUrl?: boolean;
  imageQuestionTransportAttempted?: boolean;
  imageQuestionTransportSucceeded?: boolean;
  imageQuestionTransportInputKinds?: string[];
  imageQuestionTransportOutputKinds?: string[];
  imageQuestionTransportFailureReason?: string;
  imageQuestionStableSourceAttempted?: boolean;
  imageQuestionStableSourceSucceeded?: boolean;
  imageQuestionSelectedImageCount?: number;
  imageQuestionReadableImageCount?: number;
  imageQuestionStableSourceFailureReason?: string;
  imageQuestionContextHasImageUrl?: boolean;
  imageQuestionContinuationUsed?: boolean;
  imageQuestionContinuationHasSourceImage?: boolean;
  imageQuestionContinuationHasAnalysisSummary?: boolean;
  imageQuestionContinuationSource?: "message_image" | "selected_image" | "current_image" | "recent_image_question" | "unknown";
  turnPlannerReplyType?: VisualAgentTurnReplyType;
  turnPlannerMode?: VisualAgentTurnGenerationMode;
  turnPlannerCount?: number;
  turnPlannerConfidence?: number;
  turnPlannerUsesPreviousImageAnalysis?: boolean;
  turnPlannerNeedsClarification?: boolean;
  existingGatewayRoute?: VisualTaskRoute;
  turnPlannerDisagreesWithGateway?: boolean;
  turnPlannerFailureReason?: string;
  webSearchEnabled?: boolean;
  webSearchAttempted?: boolean;
  webSearchUsed?: boolean;
  webAssistedChatAttempted?: boolean;
  webSearchToolUsed?: boolean;
  webSearchRoute?: "disabled" | "normal_chat" | "web_assisted_chat";
  webSearchProvider?: string;
  webSearchFailureCategory?: string;
  sourceCount?: number;
  explicitFreshIntent?: boolean;
  webSearchEligibilityReason?: string;
  webSearchFallback?: "normal_chat";
  semanticUserGoalType?: AgentSemanticUserGoalType;
  semanticExecutionIntent?: AgentSemanticExecutionIntent;
  semanticRequiresCanvasExecution?: boolean;
  semanticIgnoreAmbientImages?: boolean;
  semanticUseSelectedImage?: boolean;
  semanticUseCurrentImage?: boolean;
  semanticUseMessageImages?: boolean;
  semanticConfidence?: number;
  semanticNeedsClarification?: boolean;
  semanticFailureReason?: string;
  semanticSchemaIssueCodes?: string[];
  semanticRawShape?: AgentSemanticRawShape;
  semanticRecoveredByNormalizer?: boolean;
  semanticDisagreesWithGateway?: boolean;
  semanticTakeoverAttempted?: boolean;
  semanticTakeoverApplied?: boolean;
  semanticTakeoverRoute?: VisualTaskSemanticTakeoverRoute;
  semanticTakeoverSkippedReason?: string;
  semanticCurrentDeltaBaseImageAvailable?: boolean;
  semanticCurrentDeltaFailureReason?: string;
  semanticCurrentDeltaContextAllowedReason?: string;
  semanticImageQuestionTakeoverAttempted?: boolean;
  semanticImageQuestionTakeoverApplied?: boolean;
  semanticImageQuestionTakeoverSkippedReason?: string;
  semanticImageQuestionTakeoverAllowedReason?: string;
  semanticImageQuestionConfidence?: number;
  semanticImageQuestionHasUsableImageContext?: boolean;
  semanticImageQuestionMultiImageRequested?: boolean;
  semanticImageQuestionExistingGatewayRoute?: VisualTaskRoute;
  semanticImageQuestionExecutedRoute?: VisualTaskRoute;
};

export type VisualAgentSemanticTurnDryRunDiagnostic = Pick<
  VisualTaskRuntimeDiagnostic,
  | "semanticUserGoalType"
  | "semanticExecutionIntent"
  | "semanticRequiresCanvasExecution"
  | "semanticIgnoreAmbientImages"
  | "semanticUseSelectedImage"
  | "semanticUseCurrentImage"
  | "semanticUseMessageImages"
  | "semanticConfidence"
  | "semanticNeedsClarification"
  | "semanticFailureReason"
  | "semanticSchemaIssueCodes"
  | "semanticRawShape"
  | "semanticRecoveredByNormalizer"
  | "existingGatewayRoute"
  | "semanticDisagreesWithGateway"
  | "semanticTakeoverAttempted"
  | "semanticTakeoverApplied"
  | "semanticTakeoverRoute"
  | "semanticTakeoverSkippedReason"
  | "semanticCurrentDeltaBaseImageAvailable"
  | "semanticCurrentDeltaFailureReason"
  | "semanticCurrentDeltaContextAllowedReason"
  | "semanticImageQuestionTakeoverAttempted"
  | "semanticImageQuestionTakeoverApplied"
  | "semanticImageQuestionTakeoverSkippedReason"
  | "semanticImageQuestionTakeoverAllowedReason"
  | "semanticImageQuestionConfidence"
  | "semanticImageQuestionHasUsableImageContext"
  | "semanticImageQuestionMultiImageRequested"
  | "semanticImageQuestionExistingGatewayRoute"
  | "semanticImageQuestionExecutedRoute"
>;

export type VisualAgentTurnPlannerDryRunDiagnostic = Pick<
  VisualTaskRuntimeDiagnostic,
  | "turnPlannerReplyType"
  | "turnPlannerMode"
  | "turnPlannerCount"
  | "turnPlannerConfidence"
  | "turnPlannerUsesPreviousImageAnalysis"
  | "turnPlannerNeedsClarification"
  | "existingGatewayRoute"
  | "turnPlannerDisagreesWithGateway"
  | "turnPlannerFailureReason"
>;

export type VisualTaskGatewayDecision = {
  route: VisualTaskRoute;
  confidence: number;
  reason: string;
  shouldRunImageGeneration: boolean;
  requiresImages: boolean;
  allowsNoReferenceImages: boolean;
  shouldUseSelectedOrCurrentImage: boolean;
  shouldUseReferenceImages: boolean;
  fallbackRoute?: VisualTaskRoute;
  diagnostic?: VisualTaskRouteDiagnostic;
  taskSwitchingDecision?: VisualTaskSwitchingDecision;
  turnPlannerDryRunDiagnostic?: VisualAgentTurnPlannerDryRunDiagnostic;
  semanticTurnDryRunDiagnostic?: VisualAgentSemanticTurnDryRunDiagnostic;
};

export type DecideVisualTaskRouteInput = {
  userMessage: string;
  visualBriefReferenceImages?: VisualBriefReferenceImage[];
  hasVisualBriefCorrection?: boolean;
  hasImageQuestionContext?: boolean;
  visualTaskContextPack?: Pick<
    VisualTaskContextPack,
    "messageImages" | "selectedImages" | "currentImageCandidates" | "recentVisualBriefTasks"
  >;
};

function normalizeSignal(value: string) {
  return value.toLowerCase().replace(/\s+/g, "");
}

function includesAny(value: string, keywords: string[]) {
  return keywords.some((keyword) => value.includes(keyword));
}

function getRequestedImageLabels(normalizedMessage: string) {
  const labels = new Set<number>();
  const patterns = [/图(\d+)/g, /image(\d+)/g];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(normalizedMessage))) {
      const index = Number(match[1]);
      if (Number.isInteger(index) && index > 0 && index <= 99) {
        labels.add(index);
      }
    }
  }

  return [...labels].sort((left, right) => left - right);
}

function hasGenerationIntent(normalizedMessage: string) {
  return includesAny(normalizedMessage, [
    "生成",
    "出图",
    "生图",
    "做一张",
    "画一张",
    "创建",
    "generate",
    "create",
    "makeanimage",
    "draw",
  ]);
}

function hasVisualOutputIntent(normalizedMessage: string) {
  return includesAny(normalizedMessage, ["图像", "图片", "画面", "海报", "视觉", "image", "picture", "poster"]);
}

function hasReferenceImageIntent(normalizedMessage: string, requestedLabels: number[]) {
  return (
    requestedLabels.length > 0 ||
    includesAny(normalizedMessage, [
      "参考",
      "放入",
      "放到",
      "合成",
      "结合",
      "融合",
      "让图",
      "用图",
      "reference",
      "combine",
      "useimage",
      "image1",
      "image2",
    ])
  );
}

function hasCurrentImageDeltaIntent(normalizedMessage: string) {
  const hasCurrentAnchor = includesAny(normalizedMessage, [
    "基于这张",
    "基于这版",
    "当前图",
    "这张图",
    "这版",
    "就在这版",
    "在当前图",
    "在这张",
    "currentimage",
    "thisimage",
    "thisversion",
  ]);
  const hasDelta = includesAny(normalizedMessage, [
    "只新增",
    "只增加",
    "只加",
    "加一点",
    "新增",
    "增加",
    "补一个",
    "只改",
    "只修",
    "其他保持不变",
    "别的都别动",
    "其他都别动",
    "其他不变",
    "keep everything else",
    "onlyadd",
    "onlychange",
  ]);

  return hasCurrentAnchor && hasDelta;
}

function hasNormalChatIntent(normalizedMessage: string) {
  return includesAny(normalizedMessage, [
    "支持什么",
    "支持哪些功能",
    "能做什么",
    "可以做什么",
    "怎么用",
    "怎么使用",
    "怎么操作",
    "如何使用",
    "如何操作",
    "为什么",
    "解释",
    "说明",
    "什么意思",
    "功能说明",
    "当前功能",
    "这个功能",
    "这个agent",
    "这个工作流",
    "工作流怎么",
    "你能帮我做什么",
    "我下一步应该怎么做",
    "help",
    "howto",
    "whatcan",
    "explain",
  ]);
}

function hasImageQuestionIntent(normalizedMessage: string) {
  const asksAboutImage = includesAny(normalizedMessage, [
    "这张图",
    "这个图",
    "这幅图",
    "这张图片",
    "这个画面",
    "这张海报",
    "这张视觉",
    "thisimage",
    "thispicture",
    "thisposter",
  ]) || /图\d+/.test(normalizedMessage) || /image\d+/.test(normalizedMessage);
  const analysisIntent = includesAny(normalizedMessage, [
    "哪里不好",
    "有什么问题",
    "什么问题",
    "帮我看看",
    "分析一下",
    "分析下",
    "看下这张图",
    "看一下这张图",
    "评价一下",
    "点评一下",
    "适合做海报吗",
    "适合做电商海报吗",
    "构图怎么样",
    "产品展示清楚吗",
    "色彩搭配怎么样",
    "风格是否高级",
    "哪里可以优化",
    "可以优化",
    "好不好",
    "怎么样",
    "这图怎么样",
    "这个画面怎么样",
    "是否适合",
    "whatiswrong",
    "what is wrong",
    "whats wrong",
    "analyze",
    "analyse",
    "review this image",
    "is this image",
    "is this poster",
  ]);

  return asksAboutImage && analysisIntent;
}

function createDecision(input: {
  route: VisualTaskRoute;
  confidence: number;
  reason: string;
  shouldRunImageGeneration: boolean;
  requiresImages: boolean;
  allowsNoReferenceImages: boolean;
  shouldUseSelectedOrCurrentImage: boolean;
  shouldUseReferenceImages: boolean;
  fallbackRoute?: VisualTaskRoute;
  diagnostic: VisualTaskRouteDiagnostic;
  taskSwitchingDecision?: VisualTaskSwitchingDecision;
}): VisualTaskGatewayDecision {
  return {
    route: input.route,
    confidence: input.confidence,
    reason: input.reason,
    shouldRunImageGeneration: input.shouldRunImageGeneration,
    requiresImages: input.requiresImages,
    allowsNoReferenceImages: input.allowsNoReferenceImages,
    shouldUseSelectedOrCurrentImage: input.shouldUseSelectedOrCurrentImage,
    shouldUseReferenceImages: input.shouldUseReferenceImages,
    fallbackRoute: input.fallbackRoute,
    taskSwitchingDecision: input.taskSwitchingDecision,
    diagnostic: {
      ...input.diagnostic,
      route: input.route,
      reason: input.reason,
      fallbackRoute: input.fallbackRoute,
    },
  };
}

export function decideVisualTaskRoute(input: DecideVisualTaskRouteInput): VisualTaskGatewayDecision {
  const normalizedMessage = normalizeSignal(input.userMessage);
  const visualBriefReferenceImages = input.visualBriefReferenceImages ?? [];
  const visualTaskContextPack = input.visualTaskContextPack;
  const messageImageCount = visualTaskContextPack?.messageImages.length ?? 0;
  const selectedImageCount = visualTaskContextPack?.selectedImages.length ?? 0;
  const currentImageCandidateCount = visualTaskContextPack?.currentImageCandidates.length ?? 0;
  const recentVisualBriefTaskCount = visualTaskContextPack?.recentVisualBriefTasks?.length ?? 0;
  const referenceImageCount = visualBriefReferenceImages.length;
  const availableNamedImageCount = Math.max(referenceImageCount, messageImageCount);
  const requestedImageLabels = getRequestedImageLabels(normalizedMessage);
  const largestRequestedImageLabel = requestedImageLabels.length > 0 ? Math.max(...requestedImageLabels) : 0;
  const hasUnavailableRequestedImageLabels =
    requestedImageLabels.length > 0 &&
    (availableNamedImageCount === 0 || largestRequestedImageLabel > availableNamedImageCount);
  const generationIntent = hasGenerationIntent(normalizedMessage);
  const visualOutputIntent = hasVisualOutputIntent(normalizedMessage);
  const referenceIntent = hasReferenceImageIntent(normalizedMessage, requestedImageLabels);
  const currentImageDeltaIntent = hasCurrentImageDeltaIntent(normalizedMessage);
  const imageQuestionIntent = hasImageQuestionIntent(normalizedMessage);
  const normalChatIntent = hasNormalChatIntent(normalizedMessage);
  const hasSourceReferenceNodeIds =
    visualBriefReferenceImages.some((image) => Boolean(image.nodeId)) ||
    (visualTaskContextPack?.recentVisualBriefTasks ?? []).some((task) => task.sourceReferenceNodeIds.length > 0) ||
    (visualTaskContextPack?.currentImageCandidates ?? []).some(
      (candidate) => (candidate.visualBriefSummary?.sourceReferenceNodeIds?.length ?? 0) > 0
    );
  const taskSwitchingDecision = decideTaskContextPolicy({
    userMessage: input.userMessage,
    messageImageCount,
    selectedImageCount,
    currentImageCandidateCount,
    recentVisualBriefTaskCount,
    visualBriefReferenceImageCount: referenceImageCount,
    hasVisualBriefCorrection: input.hasVisualBriefCorrection,
    hasSourceReferenceNodeIds,
    hasImageQuestionContext: input.hasImageQuestionContext,
  });
  const imageQuestionRouteIntent = imageQuestionIntent || taskSwitchingDecision.explicitIntent === "image_question";
  const effectiveCurrentImageCandidateCount =
    currentImageCandidateCount > 0 ? currentImageCandidateCount : selectedImageCount + messageImageCount;
  const hasAnyImageContext = referenceImageCount > 0 || messageImageCount > 0 || selectedImageCount > 0 || currentImageCandidateCount > 0;
  const diagnosticBase: VisualTaskRouteDiagnostic = {
    route: "unsupported",
    reason: "No route selected yet.",
    inputSummary: {
      messageLength: input.userMessage.length,
      requestedImageLabels,
      hasGenerationIntent: generationIntent || visualOutputIntent,
      hasCurrentImageDeltaIntent: currentImageDeltaIntent,
      hasReferenceImageIntent: referenceIntent,
      hasImageQuestionIntent: imageQuestionRouteIntent,
      hasNormalChatIntent: normalChatIntent,
    },
    imageContextSummary: {
      visualBriefReferenceImageCount: referenceImageCount,
      visualBriefReferenceNodeIds: visualBriefReferenceImages.map((image) => image.nodeId).filter(Boolean),
      messageImageCount,
      selectedImageCount,
      currentImageCandidateCount,
      currentImageCandidateNodeIds:
        visualTaskContextPack?.currentImageCandidates.map((image) => image.nodeId).filter((id): id is string => Boolean(id)) ?? [],
      hasVisualBriefCorrection: input.hasVisualBriefCorrection === true,
    },
    schemaStatus: "not_run",
    validatorStatus: "not_run",
    taskSwitchingExplicitIntent: taskSwitchingDecision.explicitIntent,
    isNewTask: taskSwitchingDecision.isNewTask,
    hasInheritanceIntent: taskSwitchingDecision.hasInheritanceIntent,
    ignoredHistoricalVisualContext: taskSwitchingDecision.shouldIgnoreHistoricalVisualContext,
    usedSelectedImage: taskSwitchingDecision.shouldUseSelectedImage,
    usedHistoricalVisualContext: taskSwitchingDecision.shouldUseHistoricalVisualContext,
    taskSwitchingReason: taskSwitchingDecision.reason,
  };

  if (normalChatIntent && taskSwitchingDecision.explicitIntent === "normal_chat") {
    return createDecision({
      route: "normal_chat",
      confidence: 0.9,
      reason: "The message is an informational or explanatory chat request, so visual history is ignored.",
      shouldRunImageGeneration: false,
      requiresImages: false,
      allowsNoReferenceImages: true,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: false,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (isExplicitNewTextToImageDecision(taskSwitchingDecision)) {
    return createDecision({
      route: "text_to_image",
      confidence: 0.9,
      reason: "The current message explicitly starts a new text-to-image task, so ambient image context is ignored.",
      shouldRunImageGeneration: true,
      requiresImages: false,
      allowsNoReferenceImages: true,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: false,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (taskSwitchingDecision.explicitIntent === "image_question_to_generation") {
    return createDecision({
      route: "reference_image_generation",
      confidence: 0.91,
      reason: "The current message explicitly asks to regenerate from the previous image analysis.",
      shouldRunImageGeneration: true,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: true,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (imageQuestionRouteIntent && taskSwitchingDecision.explicitIntent === "image_question" && hasAnyImageContext) {
    return createDecision({
      route: "image_question",
      confidence: 0.9,
      reason: "The message asks for analysis or feedback about the current/provided image without requesting generation.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: selectedImageCount > 0 || currentImageCandidateCount > 0,
      shouldUseReferenceImages: referenceImageCount > 0 || messageImageCount > 0,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (imageQuestionRouteIntent && taskSwitchingDecision.explicitIntent === "image_question" && !hasAnyImageContext) {
    return createDecision({
      route: "clarification_needed",
      confidence: 0.86,
      reason: "The message asks a question about an image, but no image context is available.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      fallbackRoute: "image_question",
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (taskSwitchingDecision.explicitIntent === "current_image_delta" && effectiveCurrentImageCandidateCount > 0) {
    return createDecision({
      route: "current_image_delta",
      confidence: 0.94,
      reason: "The message explicitly anchors on the current image and asks for a bounded change.",
      shouldRunImageGeneration: true,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (taskSwitchingDecision.explicitIntent === "clarification_needed") {
    return createDecision({
      route: "clarification_needed",
      confidence: 0.86,
      reason: "The message asks to edit the current image, but no current image candidate is available.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      fallbackRoute: "current_image_delta",
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (input.hasVisualBriefCorrection) {
    return createDecision({
      route: "correction",
      confidence: 0.98,
      reason: "VisualBrief correction metadata is present, so the request belongs to the correction route.",
      shouldRunImageGeneration: true,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: true,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (currentImageDeltaIntent && effectiveCurrentImageCandidateCount > 0) {
    return createDecision({
      route: "current_image_delta",
      confidence: 0.94,
      reason: "The message asks to change the current image while keeping the rest stable, and current/selected image context exists.",
      shouldRunImageGeneration: true,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (currentImageDeltaIntent && effectiveCurrentImageCandidateCount === 0) {
    return createDecision({
      route: "clarification_needed",
      confidence: 0.86,
      reason: "The message asks to edit the current image, but no current image candidate is available.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      fallbackRoute: "current_image_delta",
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (imageQuestionRouteIntent && hasUnavailableRequestedImageLabels) {
    return createDecision({
      route: "clarification_needed",
      confidence: 0.86,
      reason: "The message asks a question about a referenced image label that is not available.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: true,
      fallbackRoute: "image_question",
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (imageQuestionRouteIntent && hasAnyImageContext) {
    return createDecision({
      route: "image_question",
      confidence: 0.86,
      reason: "The message asks for analysis or feedback about the provided image context without requesting generation.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: selectedImageCount > 0 || currentImageCandidateCount > 0,
      shouldUseReferenceImages: referenceImageCount > 0 || messageImageCount > 0,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (imageQuestionRouteIntent && !hasAnyImageContext) {
    return createDecision({
      route: "clarification_needed",
      confidence: 0.84,
      reason: "The message asks a question about an image, but no image context is available.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      fallbackRoute: "image_question",
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (requestedImageLabels.length > 0) {
    if (hasUnavailableRequestedImageLabels) {
      return createDecision({
        route: "clarification_needed",
        confidence: 0.88,
        reason: "The message references image labels that are not available in the current message image context.",
        shouldRunImageGeneration: false,
        requiresImages: true,
        allowsNoReferenceImages: false,
        shouldUseSelectedOrCurrentImage: false,
        shouldUseReferenceImages: true,
        fallbackRoute: "reference_image_generation",
        diagnostic: diagnosticBase,
        taskSwitchingDecision,
      });
    }
  }

  if ((referenceImageCount > 0 || messageImageCount > 0) && (referenceIntent || generationIntent || visualOutputIntent)) {
    return createDecision({
      route: "reference_image_generation",
      confidence: referenceIntent ? 0.9 : 0.78,
      reason: "The message has reference image context and asks for a visual generation or reference-based composition.",
      shouldRunImageGeneration: true,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: true,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (!hasAnyImageContext && requestedImageLabels.length === 0 && (generationIntent || visualOutputIntent)) {
    return createDecision({
      route: "text_to_image",
      confidence: 0.82,
      reason: "The message requests image generation without reference images or current image anchors.",
      shouldRunImageGeneration: true,
      requiresImages: false,
      allowsNoReferenceImages: true,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: false,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (normalChatIntent && !generationIntent && !referenceIntent && !currentImageDeltaIntent) {
    return createDecision({
      route: "normal_chat",
      confidence: 0.84,
      reason: "The message is an informational or explanatory chat request without image generation intent.",
      shouldRunImageGeneration: false,
      requiresImages: false,
      allowsNoReferenceImages: true,
      shouldUseSelectedOrCurrentImage: false,
      shouldUseReferenceImages: false,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  if (hasAnyImageContext && (referenceIntent || currentImageDeltaIntent || visualOutputIntent)) {
    return createDecision({
      route: "clarification_needed",
      confidence: 0.62,
      reason: "The message appears visual, but the available image context is not enough to choose a safe route.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: currentImageCandidateCount > 0,
      shouldUseReferenceImages: referenceImageCount > 0 || messageImageCount > 0,
      diagnostic: diagnosticBase,
      taskSwitchingDecision,
    });
  }

  return createDecision({
    route: "normal_chat",
    confidence: 0.58,
    reason: "No reliable visual generation route was detected, so the request stays in normal chat.",
    shouldRunImageGeneration: false,
    requiresImages: false,
    allowsNoReferenceImages: true,
    shouldUseSelectedOrCurrentImage: false,
    shouldUseReferenceImages: false,
    diagnostic: diagnosticBase,
    taskSwitchingDecision,
  });
}
