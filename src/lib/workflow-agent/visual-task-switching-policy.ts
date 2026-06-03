export type VisualTaskSwitchingExplicitIntent =
  | "normal_chat"
  | "image_question"
  | "text_to_image"
  | "reference_image_generation"
  | "image_question_to_generation"
  | "current_image_delta"
  | "correction"
  | "clarification_needed"
  | "unknown";

export type VisualTaskSwitchingDecision = {
  explicitIntent: VisualTaskSwitchingExplicitIntent;
  isNewTask: boolean;
  hasInheritanceIntent: boolean;
  shouldUseCurrentTurnImages: boolean;
  shouldUseSelectedImage: boolean;
  shouldUseHistoricalVisualContext: boolean;
  shouldIgnoreHistoricalVisualContext: boolean;
  shouldClearPendingVisualContext: boolean;
  reason: string;
};

export type VisualTaskSwitchingPolicyInput = {
  userMessage: string;
  messageImageCount?: number;
  selectedImageCount?: number;
  currentImageCandidateCount?: number;
  recentVisualBriefTaskCount?: number;
  visualBriefReferenceImageCount?: number;
  hasVisualBriefCorrection?: boolean;
  hasSourceReferenceNodeIds?: boolean;
  hasImageGenerationSettings?: boolean;
  hasImageQuestionContext?: boolean;
  previousFailureCategory?: string;
};

function normalizeSignal(value: string) {
  return value.toLowerCase().replace(/\s+/g, "");
}

function includesAny(value: string, keywords: string[]) {
  return keywords.some((keyword) => value.includes(keyword.toLowerCase().replace(/\s+/g, "")));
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
    "解释",
    "说明",
    "什么意思",
    "功能说明",
    "当前功能",
    "这个功能",
    "这个agent",
    "这个工作流",
    "你能帮我做什么",
    "我下一步应该怎么做",
    "help",
    "howto",
    "whatcan",
    "explain",
  ]);
}

function hasExplicitNewImageGenerationIntent(normalizedMessage: string) {
  return includesAny(normalizedMessage, [
    "生成一个",
    "生成一张",
    "生成张",
    "生成图片",
    "生成图像",
    "做一张",
    "做张",
    "画一张",
    "画张",
    "出一张",
    "出张",
    "创建一张",
    "createanimage",
    "generateanimage",
    "makeanimage",
    "drawanimage",
  ]);
}

function hasGenerationIntent(normalizedMessage: string) {
  return (
    hasExplicitNewImageGenerationIntent(normalizedMessage) ||
    includesAny(normalizedMessage, ["生成", "出图", "生图", "创建", "generate", "create", "makeimage", "draw"])
  );
}

function hasImageQuestionContinuationIntent(normalizedMessage: string) {
  const analysisAnchor = includesAny(normalizedMessage, [
    "根据上面分析",
    "根据上面的分析",
    "根据刚才分析",
    "根据刚才的分析",
    "按刚才分析",
    "按你刚才分析",
    "按你的建议",
    "根据你的建议",
    "按这些问题",
    "根据这些问题",
    "根据这张图的问题",
    "按上面的优化建议",
    "照你刚才说的问题",
    "根据刚才那张图和你的建议",
    "按刚才那张图",
    "basedontheanalysis",
    "basedonyouranalysis",
    "basedonyoursuggestions",
    "accordingtoyouranalysis",
  ]);
  const regenerateIntent = includesAny(normalizedMessage, [
    "重新生成",
    "重新做",
    "重新出",
    "生成一版",
    "生成一张",
    "生成一个",
    "出一张",
    "出一版",
    "优化一版",
    "改进版",
    "更好的版本",
    "优化版",
    "regenerate",
    "generateanew",
    "createanew",
    "makeanew",
    "improvedversion",
  ]);

  return analysisAnchor && regenerateIntent;
}

function hasImageQuestionIntent(normalizedMessage: string) {
  const asksAboutImage =
    includesAny(normalizedMessage, [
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
    ]) ||
    /图\d+/.test(normalizedMessage) ||
    /image\d+/.test(normalizedMessage);

  const analysisIntent = includesAny(normalizedMessage, [
    "哪里不好",
    "有什么问题",
    "什么问题",
    "帮我看看",
    "分析一下",
    "分析下",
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
    "是否适合",
    "whatiswrong",
    "whatswrong",
    "analyze",
    "analyse",
    "reviewthisimage",
    "isthisimage",
    "isthisposter",
  ]);

  return asksAboutImage && analysisIntent;
}

function hasExplicitReferenceIntent(normalizedMessage: string, requestedImageLabels: number[]) {
  return (
    requestedImageLabels.length > 0 ||
    includesAny(normalizedMessage, [
      "参考图",
      "参考这张",
      "参考当前",
      "用这张",
      "按这张",
      "基于这张",
      "基于当前",
      "作为参考",
      "让图",
      "用图",
      "把图",
      "图1",
      "图2",
      "referenceimage",
      "asreference",
      "useimage",
      "basedonthisimage",
      "basedonthecurrentimage",
    ])
  );
}

function hasReferenceCompositionIntent(normalizedMessage: string, requestedImageLabels: number[]) {
  const referencesMultipleImages =
    requestedImageLabels.length >= 2 ||
    (normalizedMessage.includes("图1") && normalizedMessage.includes("图2")) ||
    (normalizedMessage.includes("image1") && normalizedMessage.includes("image2"));
  if (!referencesMultipleImages) return false;

  return includesAny(normalizedMessage, [
    "让图",
    "把图",
    "用图",
    "放入",
    "放进",
    "放到",
    "合成",
    "结合",
    "融合",
    "拿着",
    "穿着",
    "产品",
    "人物",
    "女人",
    "场景",
    "风格",
    "背景",
    "putimage",
    "useimage",
    "combineimage",
    "mergeimage",
    "blendimage",
    "intoimage",
    "image1product",
    "image2scene",
    "image2person",
    "asproduct",
    "asscene",
    "asstyle",
    "asreference",
  ]);
}

function hasCurrentImageAnchor(normalizedMessage: string) {
  return includesAny(normalizedMessage, [
    "这张图",
    "当前图",
    "这版",
    "就在这版",
    "基于这张",
    "基于当前图",
    "在当前图",
    "在这张",
    "当前这张",
    "选中这张",
    "thisimage",
    "currentimage",
    "thisversion",
  ]);
}

function hasCurrentImageDeltaIntent(normalizedMessage: string) {
  const hasAnchor = hasCurrentImageAnchor(normalizedMessage);
  const hasDelta = includesAny(normalizedMessage, [
    "别改其他",
    "其他别动",
    "别的别动",
    "其他都别动",
    "保持不变",
    "其他不变",
    "只改",
    "只把",
    "只新增",
    "只增加",
    "只加",
    "加一点",
    "加点",
    "新增",
    "增加",
    "去除",
    "移除",
    "删除",
    "换背景",
    "背景换成",
    "换成夜晚",
    "光效",
    "风效",
    "keep everything else",
    "onlychange",
    "onlyadd",
  ]);

  return hasAnchor && hasDelta;
}

function hasInheritanceIntent(normalizedMessage: string, hasVisualBriefCorrection: boolean) {
  return (
    hasVisualBriefCorrection ||
    includesAny(normalizedMessage, [
      "刚才",
      "刚刚",
      "上一张",
      "上一版",
      "上版",
      "上一轮",
      "上次",
      "继续",
      "再调",
      "再改",
      "不满意",
      "不对",
      "不行",
      "错了",
      "修正",
      "改回来",
      "这版不对",
      "太夸张",
      "太大",
      "小一点",
      "弱一点",
      "强一点",
      "previous",
      "lastone",
      "lastimage",
      "previousone",
      "continue",
      "adjustagain",
      "tryagain",
    ])
  );
}

function createDecision(input: Partial<VisualTaskSwitchingDecision> & Pick<VisualTaskSwitchingDecision, "explicitIntent" | "reason">) {
  const decision: VisualTaskSwitchingDecision = {
    explicitIntent: input.explicitIntent,
    isNewTask: input.isNewTask ?? false,
    hasInheritanceIntent: input.hasInheritanceIntent ?? false,
    shouldUseCurrentTurnImages: input.shouldUseCurrentTurnImages ?? false,
    shouldUseSelectedImage: input.shouldUseSelectedImage ?? false,
    shouldUseHistoricalVisualContext: input.shouldUseHistoricalVisualContext ?? false,
    shouldIgnoreHistoricalVisualContext: input.shouldIgnoreHistoricalVisualContext ?? false,
    shouldClearPendingVisualContext: input.shouldClearPendingVisualContext ?? false,
    reason: input.reason,
  };

  return decision;
}

export function decideTaskContextPolicy(input: VisualTaskSwitchingPolicyInput): VisualTaskSwitchingDecision {
  const normalizedMessage = normalizeSignal(input.userMessage);
  const requestedImageLabels = getRequestedImageLabels(normalizedMessage);
  const messageImageCount = input.messageImageCount ?? 0;
  const selectedImageCount = input.selectedImageCount ?? 0;
  const currentImageCandidateCount = input.currentImageCandidateCount ?? 0;
  const recentVisualBriefTaskCount = input.recentVisualBriefTaskCount ?? 0;
  const visualBriefReferenceImageCount = input.visualBriefReferenceImageCount ?? 0;
  const hasAnyCurrentImage = messageImageCount + selectedImageCount + currentImageCandidateCount > 0;
  const explicitReferenceIntent = hasExplicitReferenceIntent(normalizedMessage, requestedImageLabels);
  const referenceCompositionIntent = hasReferenceCompositionIntent(normalizedMessage, requestedImageLabels);
  const currentImageDeltaIntent = hasCurrentImageDeltaIntent(normalizedMessage);
  const imageQuestionIntent = hasImageQuestionIntent(normalizedMessage);
  const normalChatIntent = hasNormalChatIntent(normalizedMessage);
  const inheritanceIntent = hasInheritanceIntent(normalizedMessage, input.hasVisualBriefCorrection === true);
  const generationIntent = hasGenerationIntent(normalizedMessage);
  const explicitNewGenerationIntent = hasExplicitNewImageGenerationIntent(normalizedMessage);
  const imageQuestionContinuationIntent = hasImageQuestionContinuationIntent(normalizedMessage);

  if (imageQuestionContinuationIntent) {
    return createDecision({
      explicitIntent: input.hasImageQuestionContext ? "image_question_to_generation" : "clarification_needed",
      isNewTask: false,
      hasInheritanceIntent: true,
      shouldUseCurrentTurnImages: false,
      shouldUseSelectedImage: false,
      shouldUseHistoricalVisualContext: input.hasImageQuestionContext === true,
      shouldIgnoreHistoricalVisualContext: input.hasImageQuestionContext !== true,
      reason: input.hasImageQuestionContext
        ? "The message explicitly asks to regenerate from the previous image analysis."
        : "The message asks to regenerate from a previous image analysis, but no successful image question context is available.",
    });
  }

  if (
    normalChatIntent &&
    messageImageCount === 0 &&
    visualBriefReferenceImageCount === 0 &&
    !generationIntent &&
    !explicitReferenceIntent &&
    !currentImageDeltaIntent &&
    !imageQuestionIntent
  ) {
    return createDecision({
      explicitIntent: "normal_chat",
      isNewTask: true,
      hasInheritanceIntent: false,
      shouldIgnoreHistoricalVisualContext: true,
      shouldClearPendingVisualContext: true,
      reason: "The message asks about capabilities or usage, so ambient visual context is ignored.",
    });
  }

  if (referenceCompositionIntent) {
    return createDecision({
      explicitIntent: "reference_image_generation",
      isNewTask: false,
      hasInheritanceIntent: inheritanceIntent,
      shouldUseCurrentTurnImages: messageImageCount > 0 || visualBriefReferenceImageCount > 0,
      shouldUseSelectedImage: selectedImageCount > 0 && messageImageCount === 0 && visualBriefReferenceImageCount === 0,
      shouldUseHistoricalVisualContext: inheritanceIntent,
      shouldIgnoreHistoricalVisualContext: !inheritanceIntent,
      reason: "The message explicitly describes a multi-image reference composition task.",
    });
  }

  if (input.hasVisualBriefCorrection) {
    return createDecision({
      explicitIntent: "correction",
      isNewTask: false,
      hasInheritanceIntent: true,
      shouldUseHistoricalVisualContext: true,
      shouldUseSelectedImage: selectedImageCount > 0,
      reason: "VisualBrief correction metadata is present, so the request belongs to the correction route.",
    });
  }

  if (imageQuestionIntent) {
    return createDecision({
      explicitIntent: "image_question",
      isNewTask: false,
      hasInheritanceIntent: false,
      shouldUseCurrentTurnImages: messageImageCount > 0,
      shouldUseSelectedImage: selectedImageCount > 0 || currentImageCandidateCount > 0,
      shouldIgnoreHistoricalVisualContext: true,
      reason: "The message asks for analysis of the current/provided image, without generation.",
    });
  }

  if ((messageImageCount > 0 || visualBriefReferenceImageCount > 0) && !generationIntent && !currentImageDeltaIntent) {
    return createDecision({
      explicitIntent: "image_question",
      isNewTask: false,
      hasInheritanceIntent: false,
      shouldUseCurrentTurnImages: messageImageCount > 0 || visualBriefReferenceImageCount > 0,
      shouldUseSelectedImage: selectedImageCount > 0 || currentImageCandidateCount > 0,
      shouldIgnoreHistoricalVisualContext: true,
      reason: "The current turn includes explicitly attached image context, so the request should be answered as an image question unless it clearly asks for generation or editing.",
    });
  }

  if (currentImageDeltaIntent) {
    return createDecision({
      explicitIntent: hasAnyCurrentImage ? "current_image_delta" : "clarification_needed",
      isNewTask: false,
      hasInheritanceIntent: true,
      shouldUseCurrentTurnImages: messageImageCount > 0,
      shouldUseSelectedImage: selectedImageCount > 0 || currentImageCandidateCount > 0,
      shouldUseHistoricalVisualContext: false,
      shouldIgnoreHistoricalVisualContext: !inheritanceIntent,
      reason: hasAnyCurrentImage
        ? "The message explicitly anchors on this/current image and asks for a bounded change."
        : "The message asks to edit the current image, but no current image is available.",
    });
  }

  if (inheritanceIntent && (input.hasVisualBriefCorrection || recentVisualBriefTaskCount > 0 || input.hasSourceReferenceNodeIds)) {
    return createDecision({
      explicitIntent: "correction",
      isNewTask: false,
      hasInheritanceIntent: true,
      shouldUseHistoricalVisualContext: true,
      shouldUseSelectedImage: selectedImageCount > 0,
      reason: "The message explicitly refers to a previous visual result or correction target.",
    });
  }

  if (explicitReferenceIntent) {
    return createDecision({
      explicitIntent: "reference_image_generation",
      isNewTask: false,
      hasInheritanceIntent: inheritanceIntent,
      shouldUseCurrentTurnImages: messageImageCount > 0 || visualBriefReferenceImageCount > 0,
      shouldUseSelectedImage: selectedImageCount > 0 && messageImageCount === 0 && visualBriefReferenceImageCount === 0,
      shouldUseHistoricalVisualContext: inheritanceIntent,
      shouldIgnoreHistoricalVisualContext: !inheritanceIntent,
      reason: "The message explicitly names image labels or reference-image relationships.",
    });
  }

  if (explicitNewGenerationIntent && !inheritanceIntent && !explicitReferenceIntent && !currentImageDeltaIntent) {
    return createDecision({
      explicitIntent: "text_to_image",
      isNewTask: true,
      hasInheritanceIntent: false,
      shouldUseCurrentTurnImages: false,
      shouldUseSelectedImage: false,
      shouldUseHistoricalVisualContext: false,
      shouldIgnoreHistoricalVisualContext: true,
      shouldClearPendingVisualContext: true,
      reason: "The message explicitly asks for a new image and does not ask to inherit, reference, or edit existing images.",
    });
  }

  if (generationIntent && !inheritanceIntent && !explicitReferenceIntent && !currentImageDeltaIntent) {
    return createDecision({
      explicitIntent: "text_to_image",
      isNewTask: true,
      hasInheritanceIntent: false,
      shouldIgnoreHistoricalVisualContext: true,
      shouldClearPendingVisualContext: true,
      reason: "The message has image generation intent without explicit inheritance or reference signals.",
    });
  }

  return createDecision({
    explicitIntent: "unknown",
    hasInheritanceIntent: inheritanceIntent,
    shouldUseHistoricalVisualContext: inheritanceIntent,
    shouldUseSelectedImage: selectedImageCount > 0 && !inheritanceIntent,
    shouldIgnoreHistoricalVisualContext: !inheritanceIntent,
    reason: "No explicit task switch could be determined from the current message.",
  });
}

export function isExplicitNewTextToImageDecision(decision: VisualTaskSwitchingDecision) {
  return decision.explicitIntent === "text_to_image" && decision.isNewTask && !decision.hasInheritanceIntent;
}
