"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CodexSidecarEventEnvelope,
  CodexSidecarGeneratedImageEvent,
  CodexSidecarGenerationStartedEvent,
  CodexSidecarInfo,
  CodexSidecarStatus,
} from "@/lib/codex-sidecar/codex-events";
import type { CodexSidecarChatFile, CodexSidecarChatSession } from "@/lib/codex-sidecar/codex-chat-store";
import type {
  CodexSidecarConnectionMode,
  CodexSidecarModelInfo,
  CodexSidecarPublicSettings,
} from "@/lib/codex-sidecar/codex-settings-types";
import {
  codexDiagnosticNow,
  createCodexDiagnosticTraceId,
  logCodexDiagnostic,
  logCodexDiagnosticDuration,
} from "@/lib/codex-sidecar/codex-diagnostics";
import { extractCodexApiImageRequests, type CodexApiImageRequest } from "@/lib/codex-sidecar/codex-api-image-request";
import { createEmptyAgentChatSession, deriveAgentChatSessionTitle } from "@/lib/workflow-agent/agent-chat-sessions";
import type { AgentImageGenerationSettings, AgentMessage, AgentMessageProcessBlock } from "@/lib/workflow-agent/agent-types";
import { readCodexSidecarChat, writeCodexSidecarChat } from "./codex-sidecar-chat-client";
import {
  detectCodexSidecarRuntime,
  interruptCodexSidecar,
  listCodexSidecarModels,
  readCodexSidecarEvents,
  sendCodexSidecarMessage,
  startCodexSidecarSession,
  stopCodexSidecarSession,
} from "./codex-sidecar-runtime-client";
import {
  readCodexSidecarSettings,
  testCodexSidecarIndependentConnection,
  writeCodexSidecarSettings,
  type CodexSidecarSettingsWriteInput,
} from "./codex-sidecar-settings-client";
import { getWorkflowAsset } from "../workflow-storage";
import { recoverInterruptedCodexMessages } from "@/lib/codex-sidecar/codex-chat-recovery";

type SendOptions = {
  requestMessage?: string;
  attachments?: AgentMessage["attachments"];
  imageGenerationSettings?: AgentImageGenerationSettings;
  apiImageModeEnabled?: boolean;
};

export type CodexApiImageGenerationRequest = CodexApiImageRequest & {
  placeholderId: string;
  runId: string;
  attachments?: AgentMessage["attachments"];
  imageGenerationSettings?: AgentImageGenerationSettings;
  signal?: AbortSignal;
  throwIfCancelled?: () => void;
  diagnosticTraceId?: string;
};

type CodexReferenceImagePayload = {
  id: string;
  label: string;
  dataUrl?: string;
  imageUrl?: string;
  mediaRef?: string;
};

type CodexReferenceImageSize = {
  width?: number;
  height?: number;
};

type CodexSidecarState = {
  activeSessionId: string;
  sessions: CodexSidecarChatSession[];
  messages: AgentMessage[];
};

type UseCodexSidecarAgentOptions = {
  projectId?: string;
  enabled: boolean;
  onImageGenerationStarted?: (
    event: CodexSidecarGenerationStartedEvent
  ) => Promise<CodexGeneratingImagePlacement | void> | CodexGeneratingImagePlacement | void;
  onImageGenerated?: (event: CodexSidecarGeneratedImageEvent) => Promise<CodexGeneratedImagePlacement | void> | CodexGeneratedImagePlacement | void;
  onApiImageRequest?: (
    request: CodexApiImageGenerationRequest
  ) => Promise<CodexGeneratedImagePlacement | void> | CodexGeneratedImagePlacement | void;
};

type CodexGeneratingImagePlacement = {
  nodeId?: string;
};

export type CodexGeneratedImagePlacement = {
  imageUrl?: string;
  imageName?: string;
  nodeId?: string;
  artifactId?: string;
  mediaRef?: string;
  width?: number;
  height?: number;
};

type CodexImageDeliveryMode = "native" | "final-marker";

const SAVE_DEBOUNCE_MS = 350;
const POLL_INTERVAL_MS = 250;
const MAX_CODEX_REFERENCE_IMAGES = 6;
const MAX_CODEX_PROCESS_BLOCKS = 80;
const MAX_CODEX_PROCESS_TEXT_LENGTH = 8_000;
const MAX_CODEX_PROCESS_NOTE_LENGTH = 700;
const CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX = "MINFLOW_PROCESS_FINAL_IMAGE_PROMPT:";
const CODEX_IMAGE_GENERATING_TEXT = "\n\n正在生成图片...";
const CODEX_PRECREATE_IMAGE_PLACEHOLDERS: boolean = false;
const CODEX_ATTACH_IMAGE_SETTINGS_HINT_EVERY_TURN: boolean = false;
type CodexTerminalToolStatus = "done" | "error" | "cancelled";
const CODEX_IMAGE_FIXED_RATIOS = ["1:1", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "16:9", "9:16", "21:9", "9:21"] as const;
const CODEX_IMAGE_SETTING_RATIOS = ["auto", ...CODEX_IMAGE_FIXED_RATIOS] as const;
const CODEX_IMAGE_SETTING_RESOLUTIONS = ["1k", "2k", "4k"] as const;
const CODEX_FALLBACK_RESOLUTION: (typeof CODEX_IMAGE_SETTING_RESOLUTIONS)[number] = "1k";
const CODEX_IMAGE_SETTING_QUALITIES = ["low", "medium", "high"] as const;
const CODEX_IMAGE_SETTING_MULTIPLIERS = ["1x", "2x", "4x", "8x"] as const;
const CODEX_TARGET_SIZE_BY_RESOLUTION_AND_RATIO: Record<
  (typeof CODEX_IMAGE_SETTING_RESOLUTIONS)[number],
  Record<(typeof CODEX_IMAGE_FIXED_RATIOS)[number], string>
> = {
  "1k": {
    "1:1": "1024x1024",
    "3:4": "896x1200",
    "4:3": "1200x896",
    "2:3": "848x1264",
    "3:2": "1264x848",
    "4:5": "928x1152",
    "5:4": "1152x928",
    "16:9": "1376x768",
    "9:16": "768x1376",
    "21:9": "1584x672",
    "9:21": "672x1584",
  },
  "2k": {
    "1:1": "2048x2048",
    "3:4": "1792x2400",
    "4:3": "2400x1792",
    "2:3": "1696x2528",
    "3:2": "2528x1696",
    "4:5": "1856x2304",
    "5:4": "2304x1856",
    "16:9": "2752x1536",
    "9:16": "1536x2752",
    "21:9": "3168x1344",
    "9:21": "1344x3168",
  },
  "4k": {
    "1:1": "4096x4096",
    "3:4": "3584x4800",
    "4:3": "4800x3584",
    "2:3": "3392x5056",
    "3:2": "5056x3392",
    "4:5": "3712x4608",
    "5:4": "4608x3712",
    "16:9": "5504x3072",
    "9:16": "3072x5504",
    "21:9": "6336x2688",
    "9:21": "2688x6336",
  },
};
const CODEX_IMAGE_RATIO_CANDIDATES = CODEX_IMAGE_FIXED_RATIOS.map((ratio) => {
  const [width, height] = ratio.split(":").map((part) => Number.parseFloat(part));
  return { ratio, value: width / height };
});

function projectKey(projectId?: string) {
  return projectId?.trim() || "global";
}

function normalizeCodexExecutableStem(value: string | null | undefined) {
  const normalized = (value ?? "").trim().replace(/^"|"$/g, "").replace(/\\/g, "/").toLowerCase();
  return normalized.replace(/\.(?:cmd|exe|bat|com|ps1)$/i, "");
}

function isStaleCodexShimEnoentError(errorMessage: string | null, info: CodexSidecarInfo | null) {
  if (!errorMessage || !info?.version || !info.path) return false;
  if (!/Codex CLI is not runnable at/i.test(errorMessage) || !/\bENOENT\b/i.test(errorMessage)) return false;
  if (!/\.(?:cmd|exe|bat|com)$/i.test(info.path)) return false;

  const match = errorMessage.match(/Codex CLI is not runnable at\s+(.+?):\s+spawn/i);
  const failedPath = match?.[1]?.trim();
  if (!failedPath || /\.(?:cmd|exe|bat|com)$/i.test(failedPath)) return false;
  return Boolean(failedPath && normalizeCodexExecutableStem(failedPath) === normalizeCodexExecutableStem(info.path));
}

function createMessageId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function errorMessageFromUnknown(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string" && error.trim()) return error.trim();
  return fallback;
}

function createCodexImagePlaceholderId() {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `codex_placeholder_${Date.now()}_${randomId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

type CodexImageIntent = "image_generation" | "image_edit" | "prompt_only" | "image_analysis" | "text_generation" | "normal_chat";

function normalizeCodexIntentText(text: string) {
  return text
    .toLowerCase()
    .replace(/[，。！？、；：]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getCodexNumberedImageReferenceIndexes(normalized: string) {
  const indexes = new Set<number>();
  const collect = (pattern: RegExp) => {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(normalized)) !== null) {
      const index = Number.parseInt(match[1] ?? "", 10);
      if (Number.isFinite(index) && index >= 1 && index <= MAX_CODEX_REFERENCE_IMAGES) {
        indexes.add(index);
      }
    }
  };
  collect(/图\s*(\d+)/g);
  collect(/\bimage\s*(\d+)\b/g);
  return Array.from(indexes);
}

function hasCodexNumberedImageReference(normalized: string) {
  return getCodexNumberedImageReferenceIndexes(normalized).length > 0;
}

function hasCodexImageTroubleshootingIntent(normalized: string) {
  if (!normalized) return false;
  const hasAny = (terms: readonly string[]) => terms.some((term) => normalized.includes(term));
  const hasQuestion = hasAny([
    "为什么",
    "怎么回事",
    "什么原因",
    "原因",
    "是不是",
    "是否",
    "了吗",
    "什么问题",
    "什么意思",
    "啥意思",
    "哪里出错",
    "why",
    "what happened",
    "what went wrong",
    "did ",
  ]);
  const hasFailure = hasAny([
    "失败",
    "报错",
    "错误",
    "没返回",
    "没有返回",
    "没出来",
    "不出来",
    "卡住",
    "中断",
    "失败原因",
    "failed",
    "failure",
    "error",
    "not return",
    "no return",
    "stuck",
  ]);
  const hasGenerationContext = hasAny([
    "生成图片",
    "生图",
    "出图",
    "api",
    "image generation",
    "generated image",
    "图1",
    "图 1",
    "图片",
    "这张图",
    "刚才那张",
  ]) || hasCodexNumberedImageReference(normalized);

  if (hasQuestion && hasFailure) return true;
  if (hasFailure && hasGenerationContext) return true;
  return [
    /(为什么|怎么回事|什么原因|什么意思|啥意思).{0,40}(失败|报错|错误|没返回|没有返回|没出来|不出来|api|生成图片|生图|出图|图\s*\d+)/,
    /(失败|报错|错误|没返回|没有返回|没出来|不出来).{0,40}(为什么|原因|怎么|什么意思|啥意思|api)/,
    /api.{0,24}(没返回|没有返回|返回了吗|是否返回|是不是返回|失败|报错|错误)/,
    /(did|does|why|what).{0,40}(api|image generation|generated image).{0,40}(fail|error|return|stuck)/,
  ].some((pattern) => pattern.test(normalized));
}

function hasCodexImageGenerationNegationIntent(normalized: string) {
  if (!normalized) return false;
  const hasAny = (terms: readonly string[]) => terms.some((term) => normalized.includes(term));
  const hasGenerationTerm = hasAny([
    "生成图片",
    "生成新图",
    "重新生成",
    "生图",
    "出图",
    "画图",
    "做图",
    "生成 image",
    "generate image",
    "generate an image",
    "create image",
    "create an image",
    "draw image",
    "image generation",
  ]);
  if (!hasGenerationTerm) return false;

  if (
    hasAny([
      "不要生成图片",
      "别生成图片",
      "不用生成图片",
      "不需要生成图片",
      "不要重新生成",
      "别重新生成",
      "不要生图",
      "别生图",
      "不用生图",
      "不要出图",
      "别出图",
      "不用出图",
      "不要画图",
      "别画图",
      "不要做图",
      "别做图",
      "不要调用生图",
      "不要走生图",
      "不要用生图",
      "不要生成 image",
      "do not generate image",
      "don't generate image",
      "dont generate image",
      "do not generate an image",
      "don't generate an image",
      "dont generate an image",
      "no image generation",
      "without generating an image",
    ])
  ) {
    return true;
  }

  const answerOnlyTerms = [
    "只回答",
    "只分析",
    "只解释",
    "只说明",
    "只判断",
    "只描述",
    "只看",
    "只告诉我",
    "不要执行",
    "不要调用工具",
    "不要操作画布",
    "不要创建节点",
    "answer only",
    "only answer",
    "analyze only",
    "explain only",
    "just answer",
    "just analyze",
  ];
  return hasAny(answerOnlyTerms);
}

function classifyCodexImageIntent(text: string, attachments?: AgentMessage["attachments"]): CodexImageIntent {
  const normalized = normalizeCodexIntentText(text);
  if (!normalized) return "normal_chat";
  const hasImageReference = (attachments ?? []).some((attachment) => attachment.type === "image");
  const includesAny = (terms: readonly string[]) => terms.some((term) => normalized.includes(term));
  const matchesAny = (patterns: readonly RegExp[]) => patterns.some((pattern) => pattern.test(normalized));
  const explicitImageGenerationTerms = [
    "生成图片",
    "生成一张",
    "生成张",
    "生成新图",
    "生成一幅",
    "生成海报",
    "生成壁纸",
    "生成封面",
    "生成主图",
    "生图",
    "直接出图",
    "开始出图",
    "帮我出图",
    "出一张图",
    "出张图",
    "画一",
    "画个",
    "画张",
    "画幅",
    "帮我画",
    "绘制",
    "做一张",
    "做张",
    "创建一张",
    "创建图片",
    "设计一张",
    "设计张",
    "改图",
    "修图",
    "重绘",
    "扩图",
    "换背景",
    "去背景",
    "去掉背景",
    "添加背景",
    "替换背景",
    "风格化",
    "优化图片",
    "优化这张图",
    "生成 image",
    "generate image",
    "generate an image",
    "create image",
    "create an image",
    "make an image",
    "draw a",
    "draw an",
    "edit image",
    "edit this image",
    "replace background",
    "remove background",
    "add background",
    "outpaint",
    "inpaint",
    "restyle",
    "enhance image",
    "改成图片",
    "改成照片",
    "改成海报",
    "改成封面",
    "改成主图",
    "改成壁纸",
    "改成插画",
    "换成图片",
    "换成照片",
    "换成海报",
    "换成封面",
    "换成主图",
    "换成壁纸",
    "换成插画",
    "文生图",
    "图生图",
    "生成效果图",
    "生成设计图",
    "生成概念图",
    "生成渲染图",
    "做图",
    "做个图",
    "来张图",
    "来一张",
    "出图",
  ];
  const promptOnlyTerms = [
    "提示词",
    "prompt",
    "prompts",
    "prompt词",
    "提词",
    "咒语",
    "出图词",
    "生图词",
  ];
  const promptOnlyPhrases = [
    "生成提示词",
    "写提示词",
    "写一个提示词",
    "写一段提示词",
    "提供提示词",
    "给我提示词",
    "给我刚才生图的提示词",
    "刚才生图的提示词",
    "刚生图的提示词",
    "生图提示词",
    "出图提示词",
    "优化提示词",
    "改提示词",
    "扩写提示词",
    "整理提示词",
    "生成 prompt",
    "write a prompt",
    "write prompts",
    "give me the prompt",
    "show me the prompt",
    "optimize the prompt",
    "improve the prompt",
  ];
  const directGenerationWithPromptTerms = [
    "用这个提示词生成",
    "用这段提示词生成",
    "按这个提示词生成",
    "按这段提示词生成",
    "根据这个提示词生成",
    "根据这段提示词生成",
    "使用这个 prompt 生成",
    "使用这段 prompt 生成",
    "use this prompt to generate",
    "generate from this prompt",
  ];
  const directGenerationWithPromptPatterns = [
    /(用|按|根据|使用).{0,28}(提示词|prompt|咒语|出图词|生图词).{0,28}(生成|生图|出图|画|绘制|做图)/,
    /(generate|create|make).{0,28}(from|using|with).{0,28}(prompt|prompts)/,
  ];
  const analysisOnlyTerms = [
    "分析",
    "识别",
    "提取",
    "判断",
    "评估",
    "检测",
    "描述",
    "总结",
    "说明",
    "列出",
    "读取",
    "看一下",
    "看下",
    "看看",
    "告诉我",
    "建议",
    "方案",
    "卖点",
    "信息提取",
    "参数提取",
    "目标受众",
    "关键词",
    "文案",
    "analyze",
    "analyse",
    "identify",
    "extract",
    "classify",
    "evaluate",
    "describe",
    "summarize",
    "summarise",
    "inspect",
    "suggest",
    "recommend",
  ];
  const textGenerationTerms = [
    "写文案",
    "写标题",
    "写卖点",
    "写报告",
    "写方案",
    "写脚本",
    "写分镜",
    "输出文案",
    "输出标题",
    "输出方案",
    "生成建议",
    "生成分析",
    "生成报告",
    "生成文案",
    "生成关键词",
    "生成标题",
    "生成卖点",
    "生成方案",
    "生成提示词",
    "生成 prompt",
    "generate suggestions",
    "generate analysis",
    "generate a report",
    "generate copy",
    "generate keywords",
    "generate prompts",
  ];
  const textualOutputNouns = [
    "建议",
    "分析",
    "报告",
    "文案",
    "关键词",
    "标题",
    "卖点",
    "方案",
    "脚本",
    "分镜",
    "规范",
    "计划",
    "大纲",
    "教程",
    "步骤",
    "清单",
    "copy",
    "report",
    "keywords",
    "title",
    "outline",
    "plan",
  ];
  const creativeVerbTerms = [
    "生成",
    "制作",
    "绘制",
    "设计",
    "创建",
    "画",
    "做",
    "来",
    "出",
    "generate",
    "create",
    "make",
    "draw",
  ];
  const editVerbTerms = [
    "改成",
    "修改",
    "换成",
    "替换",
    "去掉",
    "去除",
    "删除",
    "添加",
    "增加",
    "变成",
    "风格化",
    "扩图",
    "重绘",
    "修图",
    "优化成",
    "美化",
    "edit",
    "change",
    "replace",
    "remove",
    "add",
    "restyle",
    "enhance",
    "outpaint",
  ];
  const imageReferenceTerms = [
    "这张图",
    "这张图片",
    "这张照片",
    "这个图",
    "当前图片",
    "当前图",
    "引用图片",
    "引用图",
    "选中的图",
    "选中图片",
    "节点图片",
    "上面这张",
    "this image",
    "this picture",
    "selected image",
    "reference image",
  ];
  const imageTerms = [
    "图",
    "图片",
    "图像",
    "照片",
    "海报",
    "壁纸",
    "封面",
    "插画",
    "头像",
    "主图",
    "image",
    "picture",
    "photo",
    "poster",
    "wallpaper",
    "cover",
    "illustration",
    "render",
    "rendering",
  ];
  const visualSubjectTerms = [
    "龙",
    "鸟",
    "猫",
    "狗",
    "人物",
    "角色",
    "动物",
    "风景",
    "场景",
    "城市",
    "建筑",
    "产品",
    "商品",
    "包装",
    "主视觉",
    "视觉",
    "效果图",
    "设计图",
    "概念图",
    "渲染图",
    "电商图",
    "详情页",
    "小红书",
    "banner",
    "logo",
    "icon",
    "标志",
    "头像",
    "ip形象",
    "吉祥物",
    "美女",
    "帅哥",
    "女生",
    "女孩",
    "女人",
    "男性",
    "男生",
    "男孩",
    "男人",
    "人像",
    "肖像",
    "模特",
    "真人",
    "全身",
    "半身",
    "露肩",
    "肩膀",
    "妆容",
    "发型",
    "服装",
    "宫装",
    "汉服",
    "古风",
    "赛博朋克",
    "二次元",
    "漫画",
    "插画",
    "油画",
    "摄影",
    "写实",
    "3d",
    "三维",
    "室内",
    "空间",
    "家居",
    "汽车",
    "珠宝",
    "美妆",
    "食品",
    "饮品",
    "character",
    "portrait",
    "model",
    "person",
    "human",
    "product",
    "packaging",
    "scene",
  ];
  const creativeActionPatterns = [
    /(帮我|给我|请|想要)?(生成|制作|绘制|设计|创建|画|做|来|出)(一|1)?(个|张|幅|套|款|组|版)/,
    /(generate|create|make|draw)\s+(a|an|one|some)\s+/,
  ];
  const hasPromptToImageIntent = includesAny(directGenerationWithPromptTerms) || matchesAny(directGenerationWithPromptPatterns);
  const hasPromptTerm = includesAny(promptOnlyTerms);
  const hasPromptOnlyIntent = !hasPromptToImageIntent && (includesAny(promptOnlyPhrases) || hasPromptTerm);
  if (hasPromptOnlyIntent) return "prompt_only";
  if (hasCodexImageTroubleshootingIntent(normalized)) return "normal_chat";
  if (hasCodexImageGenerationNegationIntent(normalized)) return "normal_chat";

  const hasExplicitImageGeneration = includesAny(explicitImageGenerationTerms) || hasPromptToImageIntent;
  if (hasExplicitImageGeneration) return "image_generation";

  const hasTextGenerationIntent = includesAny(textGenerationTerms) || (includesAny(creativeVerbTerms) && includesAny(textualOutputNouns));
  if (hasTextGenerationIntent) return "text_generation";
  const hasEditVerb = includesAny(editVerbTerms);
  const hasTextImageReference = includesAny(imageReferenceTerms) || hasCodexNumberedImageReference(normalized);
  if (hasEditVerb && (hasImageReference || hasTextImageReference)) return "image_edit";

  const hasAnalysisOnlyIntent = includesAny(analysisOnlyTerms);
  if (hasAnalysisOnlyIntent && !hasEditVerb) return hasImageReference || hasTextImageReference ? "image_analysis" : "normal_chat";

  const hasImageTerm = includesAny(imageTerms);
  const hasVisualSubject = includesAny(visualSubjectTerms);
  const hasCreativeVerb = includesAny(creativeVerbTerms) || matchesAny(creativeActionPatterns);
  if (hasCreativeVerb && (hasImageTerm || hasVisualSubject)) return "image_generation";
  if (hasEditVerb && (hasImageTerm || hasVisualSubject)) return "image_generation";

  return "normal_chat";
}

function shouldExecuteCodexImageIntent(intent: CodexImageIntent) {
  return intent === "image_generation" || intent === "image_edit";
}

function hasCodexInputImageAttachment(attachments?: AgentMessage["attachments"]) {
  return (attachments ?? []).some((attachment) => attachment.type === "image");
}

function shouldRequireReadableCodexImageReferences(
  text: string,
  attachments: AgentMessage["attachments"] | undefined,
  intent: CodexImageIntent
) {
  if (!hasCodexInputImageAttachment(attachments)) return false;
  if (intent === "image_generation" || intent === "image_edit" || intent === "image_analysis") return true;
  return hasCodexContextDependentImageRequest(text);
}

function hasCodexContextDependentImageRequest(text: string) {
  const normalized = normalizeCodexIntentText(text);
  if (!normalized) return false;
  const contextSearchText = [
    "当前图片模型",
    "当前图像模型",
    "当前生图模型",
    "当前出图模型",
    "当前图片生成模型",
    "当前图像生成模型",
    "current image model",
    "current image generation model",
  ].reduce((value, term) => value.replaceAll(term, " "), normalized);
  const contextTerms = [
    "这张图",
    "这张图片",
    "这张照片",
    "这个图",
    "当前图",
    "当前图片",
    "引用图",
    "引用图片",
    "参考图",
    "参考图片",
    "参考这张",
    "按这张",
    "根据这张",
    "选中的图",
    "选中图片",
    "节点图片",
    "上面这张",
    "上一张",
    "刚才那张",
    "刚生成",
    "刚生图",
    "同款",
    "原图",
    "素材图",
    "图生图",
    "改图",
    "修图",
    "重绘",
    "扩图",
    "换背景",
    "去背景",
    "去掉背景",
    "添加背景",
    "替换背景",
    "风格化",
    "优化图片",
    "优化这张图",
    "this image",
    "this picture",
    "selected image",
    "reference image",
    "same as",
    "like the previous",
    "previous image",
    "edit image",
    "edit this image",
    "replace background",
    "remove background",
    "add background",
    "outpaint",
    "inpaint",
    "restyle",
    "enhance image",
  ];
  const contextPatterns = [
    /(把|将|给).{0,20}(图|图片|照片|原图).{0,20}(改|换|修|去|加|扩|重绘|优化|美化)/,
    /(参考|按照|根据|基于).{0,20}(上面|刚才|上一|这张|这个|选中|节点|引用)/,
  ];
  return (
    contextTerms.some((term) => contextSearchText.includes(term)) ||
    hasCodexNumberedImageReference(contextSearchText) ||
    contextPatterns.some((pattern) => pattern.test(contextSearchText))
  );
}

function getCodexImageAttachments(attachments?: AgentMessage["attachments"]) {
  return (attachments ?? []).filter((attachment) => attachment.type === "image").slice(0, MAX_CODEX_REFERENCE_IMAGES);
}

function getCodexSelectedImageAttachments(
  attachments?: AgentMessage["attachments"],
  referenceImageIndexes?: number[]
) {
  const imageAttachments = getCodexImageAttachments(attachments);
  if (!referenceImageIndexes || referenceImageIndexes.length === 0) return imageAttachments;
  return referenceImageIndexes.flatMap((index) => imageAttachments[index - 1] ?? []);
}

function readPositiveCodexImageSize(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function readCodexImageAttachmentSize(
  attachment: NonNullable<AgentMessage["attachments"]>[number]
): CodexReferenceImageSize | undefined {
  if (attachment.type !== "image") return undefined;
  const width = readPositiveCodexImageSize(attachment.width);
  const height = readPositiveCodexImageSize(attachment.height);
  return width && height ? { width, height } : undefined;
}

function getCodexSelectedImageReferenceSize(
  attachments?: AgentMessage["attachments"],
  referenceImageIndexes?: number[]
) {
  return getCodexSelectedImageAttachments(attachments, referenceImageIndexes).map(readCodexImageAttachmentSize).find(Boolean);
}

function getCodexImageReferenceNodeIds(
  attachments?: AgentMessage["attachments"],
  referenceImageIndexes?: number[]
) {
  return getCodexSelectedImageAttachments(attachments, referenceImageIndexes)
    .map((attachment) => attachment.nodeId || attachment.id)
    .filter((nodeId): nodeId is string => typeof nodeId === "string" && nodeId.trim().length > 0);
}

function hasCodexApiUsableImageAttachment(attachments?: AgentMessage["attachments"]) {
  return getCodexImageAttachments(attachments).some(
    (attachment) =>
      (typeof attachment.imageUrl === "string" && attachment.imageUrl.trim().length > 0) ||
      (typeof attachment.artifactId === "string" && attachment.artifactId.trim().length > 0)
  );
}

function codexApiRequestHasReferenceIndexes(request: CodexApiImageRequest) {
  return (request.referenceImageIndexes?.length ?? 0) > 0;
}

function getCodexApiMarkerAttachments(input: {
  request: CodexApiImageRequest;
  attachments?: AgentMessage["attachments"];
  messages: AgentMessage[];
}) {
  if (!codexApiRequestHasReferenceIndexes(input.request)) return input.attachments;
  if (getCodexImageAttachments(input.attachments).length > 0) return input.attachments;
  return getRecentCompletedCodexImageAttachments(input.messages) ?? input.attachments;
}

function hasMissingCodexApiMarkerReferences(request: CodexApiImageRequest, attachments?: AgentMessage["attachments"]) {
  if (!codexApiRequestHasReferenceIndexes(request)) return false;
  return !hasCodexApiUsableImageAttachment(getCodexSelectedImageAttachments(attachments, request.referenceImageIndexes));
}

function isLikelyCodexImageGenerationRequest(text: string, attachments?: AgentMessage["attachments"]) {
  return shouldExecuteCodexImageIntent(classifyCodexImageIntent(text, attachments));
}

function shouldUseNativeCodexImageDelivery(input: {
  imageExecutionMode: "codex" | "api";
  likelyImageGenerationRequest: boolean;
  imageGenerationSettings?: AgentImageGenerationSettings;
}) {
  if (input.imageExecutionMode !== "codex" || !input.likelyImageGenerationRequest) return false;
  return normalizeCodexImageGenerationSettings(input.imageGenerationSettings).resolution === "1k";
}

function includesOption<T extends readonly string[]>(options: T, value: unknown): value is T[number] {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function isCodexFixedAspectRatio(value: string): value is (typeof CODEX_IMAGE_FIXED_RATIOS)[number] {
  return includesOption(CODEX_IMAGE_FIXED_RATIOS, value);
}

function normalizeCodexImageGenerationSettings(settings?: AgentImageGenerationSettings) {
  const aspectRatio = includesOption(CODEX_IMAGE_SETTING_RATIOS, settings?.aspectRatio) ? settings.aspectRatio : "auto";
  const resolution = includesOption(CODEX_IMAGE_SETTING_RESOLUTIONS, settings?.resolution)
    ? settings.resolution
    : CODEX_FALLBACK_RESOLUTION;
  const quality = includesOption(CODEX_IMAGE_SETTING_QUALITIES, settings?.quality) ? settings.quality : "high";
  const multiplier = includesOption(CODEX_IMAGE_SETTING_MULTIPLIERS, settings?.multiplier) ? settings.multiplier : "1x";
  const model = typeof settings?.model === "string" && settings.model.trim() ? settings.model.trim() : "";
  const count = Math.min(Math.max(Number.parseInt(multiplier, 10) || 1, 1), 8);

  return {
    model,
    aspectRatio,
    resolution,
    quality,
    multiplier,
    count,
    targetSize: isCodexFixedAspectRatio(aspectRatio) ? CODEX_TARGET_SIZE_BY_RESOLUTION_AND_RATIO[resolution][aspectRatio] : null,
  };
}

function inferCodexAspectRatioFromReferenceSize(
  size?: CodexReferenceImageSize
): (typeof CODEX_IMAGE_FIXED_RATIOS)[number] | undefined {
  const width = readPositiveCodexImageSize(size?.width);
  const height = readPositiveCodexImageSize(size?.height);
  if (!width || !height) return undefined;

  const referenceRatio = width / height;
  return CODEX_IMAGE_RATIO_CANDIDATES.reduce(
    (best, candidate) => {
      const score = Math.abs(Math.log(referenceRatio / candidate.value));
      return score < best.score ? { ratio: candidate.ratio, score } : best;
    },
    { ratio: "1:1" as (typeof CODEX_IMAGE_FIXED_RATIOS)[number], score: Number.POSITIVE_INFINITY }
  ).ratio;
}

function resolveCodexEffectiveAspectRatio(
  normalized: ReturnType<typeof normalizeCodexImageGenerationSettings>,
  referenceImageSize?: CodexReferenceImageSize
): (typeof CODEX_IMAGE_FIXED_RATIOS)[number] {
  return normalized.aspectRatio === "auto"
    ? inferCodexAspectRatioFromReferenceSize(referenceImageSize) ?? "1:1"
    : normalized.aspectRatio;
}

function codexApiImageToolUseId(placeholderId: string) {
  return `codex_api_image_${placeholderId}`;
}

function normalizeCodexApiImageRequestCount(count: number | undefined, fallback: number) {
  if (typeof count !== "number" || !Number.isFinite(count)) return fallback;
  return Math.min(8, Math.max(1, Math.floor(count)));
}

function formatCodexApiImageToolDetail(
  settings: AgentImageGenerationSettings | undefined,
  count: number | undefined,
  referenceCount: number
) {
  const normalized = normalizeCodexImageGenerationSettings(settings);
  const resolvedCount = normalizeCodexApiImageRequestCount(count, normalized.count);
  const parts = [
    normalized.model || "default model",
    normalized.aspectRatio === "auto" ? "auto ratio" : normalized.aspectRatio,
    normalized.resolution.toUpperCase(),
    normalized.quality,
    `${resolvedCount} image${resolvedCount === 1 ? "" : "s"}`,
  ];
  if (referenceCount > 0) parts.push(`${referenceCount} reference${referenceCount === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function describeCodexAspectRatio(aspectRatio: string) {
  if (aspectRatio === "21:9") return "21:9 ultra-wide horizontal landscape frame";
  if (aspectRatio === "16:9") return "16:9 wide horizontal landscape frame";
  if (aspectRatio === "9:21") return "9:21 ultra-tall vertical mobile frame";
  if (aspectRatio === "9:16") return "9:16 vertical mobile frame";
  if (aspectRatio === "1:1") return "1:1 square frame";
  const [width, height] = aspectRatio.split(":").map((part) => Number.parseFloat(part));
  if (Number.isFinite(width) && Number.isFinite(height) && height > 0) {
    return width > height ? `${aspectRatio} horizontal frame` : width < height ? `${aspectRatio} vertical frame` : `${aspectRatio} square frame`;
  }
  return `${aspectRatio} frame`;
}

function codexOrientationGuard(aspectRatio: string) {
  const [width, height] = aspectRatio.split(":").map((part) => Number.parseFloat(part));
  if (!Number.isFinite(width) || !Number.isFinite(height) || height <= 0) return "";
  if (width / height >= 1.6) {
    return "The final image must be landscape/wide. Do not create a portrait, tall, or square image; if the subject is a person, place the person inside a wide scene with enough horizontal environment.";
  }
  if (height / width >= 1.6) {
    return "The final image must be vertical/tall. Do not create a landscape, wide, or square image.";
  }
  return "";
}

function codexPlaceholderSizeForSettings(settings?: AgentImageGenerationSettings, referenceImageSize?: CodexReferenceImageSize) {
  const normalized = normalizeCodexImageGenerationSettings(settings);
  const effectiveAspectRatio = resolveCodexEffectiveAspectRatio(normalized, referenceImageSize);
  const targetSize = CODEX_TARGET_SIZE_BY_RESOLUTION_AND_RATIO[normalized.resolution][effectiveAspectRatio];
  if (!targetSize) return { w: 320, h: 320 };
  const [width, height] = targetSize.split("x").map((part) => Number.parseFloat(part));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { w: 320, h: 320 };
  const maxSide = 360;
  const minSide = 120;
  if (width >= height) {
    return { w: maxSide, h: Math.max(minSide, Math.round(maxSide * (height / width))) };
  }
  return { w: Math.max(minSide, Math.round(maxSide * (width / height))), h: maxSide };
}

function buildCodexImageSettingsInstruction(
  settings?: AgentImageGenerationSettings,
  imageExecutionMode: "codex" | "api" = "codex",
  imageDeliveryMode: CodexImageDeliveryMode = "final-marker",
  referenceImageSize?: CodexReferenceImageSize
) {
  const normalized = normalizeCodexImageGenerationSettings(settings);
  const effectiveAspectRatio = resolveCodexEffectiveAspectRatio(normalized, referenceImageSize);
  const effectiveTargetSize = CODEX_TARGET_SIZE_BY_RESOLUTION_AND_RATIO[normalized.resolution][effectiveAspectRatio];
  const aspectRatioDescription =
    normalized.aspectRatio === "auto"
      ? `${describeCodexAspectRatio(effectiveAspectRatio)} resolved from Auto${referenceImageSize ? " using the first selected reference image" : " with no selected reference image"}`
      : describeCodexAspectRatio(effectiveAspectRatio);
  const orientationGuard = codexOrientationGuard(effectiveAspectRatio);
  const targetSizeDescription = effectiveTargetSize
    ? `${normalized.resolution.toUpperCase()} (${effectiveTargetSize})`
    : normalized.resolution.toUpperCase();
  const finalDeliveryTier = normalized.resolution.toUpperCase();
  if (imageExecutionMode === "api") {
    const lines = [
      "Minflow API image mode is ON for this turn.",
      "Use normal Codex judgment; API image mode only changes the image execution backend.",
      "Do not call the image-generation tool in this mode.",
      "Do not inspect repository files, run shell commands, check dimensions, upscale locally, or use MINFLOW_FINAL_IMAGE just to prepare the image request.",
      `- Preferred aspect ratio: ${aspectRatioDescription}.`,
      `- Preferred output tier: ${finalDeliveryTier}.`,
      `- Preferred output count: ${normalized.count} image${normalized.count === 1 ? "" : "s"}.`,
      "If the request needs image creation or editing, emit exactly one MINFLOW_API_IMAGE_REQUEST marker with a compact JSON object and nothing else inside the marker.",
      "Use referenceImageIndexes only when the request depends on attached canvas images.",
      "If the user is only chatting, analyzing, or asking for a prompt/text answer, answer naturally and do not emit the marker.",
      "Keep the visible answer short, natural, and user-facing; do not mention sidecar routing or API plumbing.",
    ];
    if (normalized.model) lines.splice(3, 0, `- Preferred image model name: ${normalized.model}.`);
    if (orientationGuard) lines.push(`- Composition preference: ${orientationGuard}`);
    return lines.join("\n");
  }

  if (imageDeliveryMode === "native") {
    const lines = [
      "Minflow image output preferences:",
      "Only apply these preferences if you independently decide this turn needs image generation or image editing. Ignore them for normal chat, image analysis, or prompt-writing requests.",
      `- Preferred aspect ratio: ${aspectRatioDescription}.`,
      `- Preferred output tier: ${finalDeliveryTier}.`,
      `- Preferred output count: ${normalized.count} image${normalized.count === 1 ? "" : "s"}.`,
      "Use the normal Codex image-generation path for this 1K turn. Do not check dimensions, run local upscaling, or use MINFLOW_FINAL_IMAGE. Minflow will import the imageGeneration result directly.",
      "Do not call an image-generation tool only because these preferences are present.",
    ];
    if (normalized.model) lines.splice(2, 0, `- Preferred image model if the tool supports choosing one: ${normalized.model}.`);
    if (orientationGuard) lines.push(`- Composition preference: ${orientationGuard}`);
    return lines.join("\n");
  }

  const finalTargetLine = effectiveTargetSize
    ? `- Exact final target size: ${targetSizeDescription}.`
    : `- Final target size: ${finalDeliveryTier} tier, preserving the generated image's natural aspect ratio.`;
  const workflowLines = [
    "- Generate the image directly at the selected final target size whenever possible.",
    "- Check the generated image dimensions once.",
    "- If the generated file already reaches the selected final target size, save and deliver it directly.",
    "- If the generated file is smaller than the selected final target size, run one local high-quality upscaling step to the target size.",
    "- After upscaling, save the upscaled file as the final image and immediately emit MINFLOW_FINAL_IMAGE.",
    "- Do not run repeated dimension checks, clarity inspections, retries, or extra processing after the final file is ready.",
  ];
  const finalMarkerGuard =
    "- Use MINFLOW_FINAL_IMAGE only for the final file from this workflow: the direct generated file if it reached the target size, or the upscaled file if upscaling was needed. Do not mark smaller drafts or intermediate files.";
  const lines = [
    "Minflow image output preferences:",
    "Only apply these preferences if you independently decide this turn needs image generation or image editing. Ignore them for normal chat, image analysis, or prompt-writing requests.",
    `- Preferred aspect ratio: ${aspectRatioDescription}.`,
    "Final image delivery workflow:",
    ...workflowLines,
    "- Save the final finished image under the working directory, preferably in outputs/.",
    "- After the final file is ready, include exactly one marker per final image: MINFLOW_FINAL_IMAGE: <relative-or-absolute-path-to-final-image>.",
    finalMarkerGuard,
    "- After providing the final image marker and a short final answer, stop instead of continuing to search or retry.",
    "- Do not narrate repeated progress steps in the final answer. Keep the visible final answer short.",
    `- Final delivery tier: ${finalDeliveryTier}.`,
    finalTargetLine,
    `- Preferred output count: ${normalized.count} image${normalized.count === 1 ? "" : "s"}.`,
    "Do not call an image-generation tool only because these preferences are present. If you do use an image tool, the image returned to Minflow should match the selected final delivery tier.",
  ];
  if (normalized.model) lines.splice(2, 0, `- Preferred image model if the tool supports choosing one: ${normalized.model}.`);
  if (orientationGuard) lines.push(`- Composition preference: ${orientationGuard}`);
  return lines.join("\n");
}

function buildCodexRequestText(input: {
  text: string;
  attachments?: AgentMessage["attachments"];
  imageGenerationSettings?: AgentImageGenerationSettings;
  imageExecutionMode?: "codex" | "api";
  imageDeliveryMode?: CodexImageDeliveryMode;
}) {
  const shouldAttachImageSettings =
    input.imageExecutionMode === "api" ||
    CODEX_ATTACH_IMAGE_SETTINGS_HINT_EVERY_TURN ||
    isLikelyCodexImageGenerationRequest(input.text, input.attachments);
  if (!shouldAttachImageSettings) {
    return input.text;
  }

  const referenceImageIndexes = getCodexNumberedImageReferenceIndexes(normalizeCodexIntentText(input.text));
  const referenceImageSize = getCodexSelectedImageReferenceSize(input.attachments, referenceImageIndexes);
  return `${input.text}\n\nAdditional Minflow context:\n${buildCodexImageSettingsInstruction(
    input.imageGenerationSettings,
    input.imageExecutionMode ?? "codex",
    input.imageDeliveryMode ?? "final-marker",
    referenceImageSize
  )}`;
}

function createEmptyCodexSession(): CodexSidecarChatSession {
  return createEmptyAgentChatSession();
}

function createEmptyState(): CodexSidecarState {
  const session = createEmptyCodexSession();
  return {
    activeSessionId: session.id,
    sessions: [session],
    messages: [],
  };
}

function isLegacyRuntimeErrorMessage(message: AgentMessage) {
  return message.role === "assistant" && message.content.trim() === "registry.latestEventId is not a function" && !message.attachments?.length;
}

function isSettledCodexRuntimeStatus(status?: CodexSidecarStatus | null) {
  return status === "ready" || status === "stopped" || status === "error";
}

function normalizeMessages(messages: AgentMessage[]) {
  return messages.filter((message) => !isLegacyRuntimeErrorMessage(message));
}

function normalizeState(value: unknown): CodexSidecarState {
  const candidate = value && typeof value === "object" ? (value as Partial<CodexSidecarChatFile>) : {};
  const sessions = Array.isArray(candidate.sessions)
    ? candidate.sessions.map((session) => ({ ...session, messages: normalizeMessages(session.messages) }))
    : [];
  if (sessions.length === 0) return createEmptyState();
  const activeSession =
    sessions.find((session) => session.id === candidate.activeSessionId) ??
    sessions.find((session) => session.messages.length > 0) ??
    sessions[0];
  return {
    activeSessionId: activeSession.id,
    sessions,
    messages: activeSession.messages,
  };
}

function threadIdForConnectionMode(session: CodexSidecarChatSession | undefined, mode: CodexSidecarConnectionMode) {
  return session?.threadIds?.[mode] ?? (mode === "default" ? session?.threadId : undefined) ?? "";
}

function threadPatchForConnectionMode(
  session: CodexSidecarChatSession | undefined,
  mode: CodexSidecarConnectionMode,
  threadId: string
): Partial<CodexSidecarChatSession> {
  return {
    threadId,
    threadIds: {
      ...(session?.threadIds ?? {}),
      [mode]: threadId,
    },
  };
}

function syncActiveSession(state: CodexSidecarState, messages: AgentMessage[], patch?: Partial<CodexSidecarChatSession>): CodexSidecarState {
  return {
    ...state,
    messages,
    sessions: state.sessions.map((session) =>
      session.id === state.activeSessionId
        ? {
            ...session,
            ...patch,
            title: deriveAgentChatSessionTitle(messages, session.title || "New session"),
            updatedAt: new Date().toISOString(),
            messages,
          }
        : session
    ),
  };
}

function findAssistantMessageIndex(messages: AgentMessage[], targetMessageId?: string | null) {
  if (targetMessageId) {
    const targetIndex = messages.findIndex((message) => message.id === targetMessageId && message.role === "assistant");
    if (targetIndex >= 0) return targetIndex;
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "assistant") return index;
  }
  return -1;
}

function hasAssistantMessagePayload(message?: AgentMessage | null) {
  return Boolean(message?.content.trim() || message?.attachments?.length || message?.processBlocks?.length);
}

function withActiveProcessMeta(message: AgentMessage): AgentMessage {
  return {
    ...message,
    processMeta: {
      ...(message.processMeta ?? {}),
      startedAt: message.processMeta?.startedAt ?? Date.now(),
      collapsed: false,
    },
  };
}

function withActiveProcessMetaUnlessCompleted(message: AgentMessage): AgentMessage {
  return message.processMeta?.completedAt ? message : withActiveProcessMeta(message);
}

function withCompletedProcessMeta(message: AgentMessage, completedAt = Date.now()): AgentMessage {
  const createdAtMs = new Date(message.createdAt).getTime();
  return {
    ...message,
    processMeta: {
      ...(message.processMeta ?? {}),
      startedAt: message.processMeta?.startedAt ?? (Number.isFinite(createdAtMs) ? createdAtMs : completedAt),
      completedAt,
      collapsed: true,
    },
  };
}

function sanitizeCodexProcessText(value: string, limit = MAX_CODEX_PROCESS_TEXT_LENGTH) {
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]")
    .slice(0, limit);
}

function trimCodexProcessText(value: string | null | undefined, limit = MAX_CODEX_PROCESS_NOTE_LENGTH) {
  return sanitizeCodexProcessText(value ?? "", limit).trim();
}

function boundedProcessBlocks(blocks: AgentMessageProcessBlock[]) {
  return blocks.slice(-MAX_CODEX_PROCESS_BLOCKS);
}

function appendAssistantProcessBlock(
  messages: AgentMessage[],
  block: AgentMessageProcessBlock,
  targetMessageId?: string | null
) {
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index >= 0) {
    const message = next[index];
    next[index] = withActiveProcessMeta({
      ...message,
      processBlocks: boundedProcessBlocks([...(message.processBlocks ?? []), block]),
    });
    return next;
  }

  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: "",
    createdAt: new Date().toISOString(),
    processBlocks: [block],
    processMeta: {
      startedAt: Date.now(),
      collapsed: false,
    },
  });
  return next;
}

function appendAssistantThinkingStart(messages: AgentMessage[], targetMessageId?: string | null) {
  return appendAssistantProcessBlock(
    messages,
    {
      id: createMessageId("codex_thinking"),
      type: "thinking",
      text: "",
      active: true,
      startedAt: Date.now(),
      collapsed: false,
    },
    targetMessageId
  );
}

function appendAssistantThinkingDelta(messages: AgentMessage[], text: string, targetMessageId?: string | null) {
  const delta = sanitizeCodexProcessText(text);
  if (!delta) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) {
    return appendAssistantProcessBlock(
      messages,
      {
        id: createMessageId("codex_thinking"),
        type: "thinking",
        text: delta,
        active: true,
        startedAt: Date.now(),
        collapsed: false,
      },
      targetMessageId
    );
  }

  const message = next[index];
  const blocks = [...(message.processBlocks ?? [])];
  let thinkingIndex = -1;
  for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
    const block = blocks[blockIndex];
    if (block.type === "thinking" && block.active) {
      thinkingIndex = blockIndex;
      break;
    }
  }

  if (thinkingIndex < 0) {
    blocks.push({
      id: createMessageId("codex_thinking"),
      type: "thinking",
      text: delta,
      active: true,
      startedAt: Date.now(),
      collapsed: false,
    });
  } else {
    const block = blocks[thinkingIndex];
    if (block.type === "thinking") {
      blocks[thinkingIndex] = {
        ...block,
        text: sanitizeCodexProcessText(`${block.text}${delta}`),
      };
    }
  }

  next[index] = withActiveProcessMeta({ ...message, processBlocks: boundedProcessBlocks(blocks) });
  return next;
}

function stopAssistantThinkingBlock(messages: AgentMessage[], targetMessageId?: string | null) {
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  const message = next[index];
  const blocks = [...(message.processBlocks ?? [])];
  for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
    const block = blocks[blockIndex];
    if (block.type === "thinking" && block.active) {
      const startedAt = block.startedAt ?? Date.now();
      blocks[blockIndex] = {
        ...block,
        active: false,
        durationMs: Math.max(0, Date.now() - startedAt),
        collapsed: true,
      };
      next[index] = withActiveProcessMeta({ ...message, processBlocks: blocks });
      return next;
    }
  }
  return messages;
}

function codexToolBlockId(toolUseId: string) {
  const safeId = toolUseId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `codex_tool_${safeId || Date.now().toString(36)}`;
}

function appendAssistantToolStart(
  messages: AgentMessage[],
  toolUseId: string,
  name: string,
  detail?: string | null,
  targetMessageId?: string | null
) {
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  const cleanToolUseId = toolUseId || createMessageId("codex_tool_use");
  const cleanName = trimCodexProcessText(name, 160) || "Tool";
  const cleanDetail = trimCodexProcessText(detail, MAX_CODEX_PROCESS_NOTE_LENGTH);
  const block: AgentMessageProcessBlock = {
    id: codexToolBlockId(cleanToolUseId),
    type: "tool",
    toolUseId: cleanToolUseId,
    name: cleanName,
    status: "running",
    ...(cleanDetail ? { detail: cleanDetail } : {}),
  };
  if (index < 0) return appendAssistantProcessBlock(messages, block, targetMessageId);

  const message = next[index];
  const blocks = message.processBlocks ?? [];
  const existingIndex = blocks.findIndex((item) => item.type === "tool" && item.toolUseId === cleanToolUseId);
  const processBlocks =
    existingIndex >= 0
      ? blocks.map((item, itemIndex) => (itemIndex === existingIndex ? { ...block, result: item.type === "tool" ? item.result : null } : item))
      : [...blocks, block];
  next[index] = withActiveProcessMeta({ ...message, processBlocks: boundedProcessBlocks(processBlocks) });
  return next;
}

function markAssistantToolDone(
  messages: AgentMessage[],
  toolUseId: string,
  result?: string | null,
  targetMessageId?: string | null,
  status: CodexTerminalToolStatus = "done"
) {
  if (!toolUseId) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  const message = next[index];
  const cleanResult = trimCodexProcessText(result, MAX_CODEX_PROCESS_NOTE_LENGTH);
  const processBlocks = (message.processBlocks ?? []).map((block) =>
    block.type === "tool" && block.toolUseId === toolUseId
      ? {
          ...block,
          status,
          ...(cleanResult ? { result: cleanResult } : {}),
        }
      : block
  );
  next[index] = withActiveProcessMeta({ ...message, processBlocks });
  return next;
}

function referenceDisplayPath(value: string) {
  const normalized = value.replace(/\\/g, "/");
  const referenceIndex = normalized.lastIndexOf("references/");
  if (referenceIndex >= 0) return normalized.slice(referenceIndex);
  return normalized.split("/").filter(Boolean).at(-1) ?? normalized;
}

function appendAssistantReferenceImagesNote(messages: AgentMessage[], paths: string[], targetMessageId?: string | null) {
  const displayPaths = paths.map(referenceDisplayPath).filter(Boolean);
  if (displayPaths.length === 0) return messages;
  const visiblePaths = displayPaths.slice(0, 3).join(", ");
  const extraCount = displayPaths.length > 3 ? ` +${displayPaths.length - 3}` : "";
  return appendAssistantProcessBlock(
    messages,
    {
      id: createMessageId("codex_reference_note"),
      type: "note",
      level: "info",
      text: trimCodexProcessText(`Read ${visiblePaths}${extraCount}`),
    },
    targetMessageId
  );
}

function appendAssistantProcessNote(
  messages: AgentMessage[],
  level: "info" | "warn" | "error",
  text: string,
  targetMessageId?: string | null
) {
  const cleanText = trimCodexProcessText(text);
  if (!cleanText) return messages;
  return appendAssistantProcessBlock(
    messages,
    {
      id: createMessageId("codex_process_note"),
      type: "note",
      level,
      text: cleanText,
    },
    targetMessageId
  );
}

function upsertAssistantProcessNote(
  messages: AgentMessage[],
  noteId: string,
  level: "info" | "warn" | "error",
  text: string,
  targetMessageId?: string | null,
  limit = MAX_CODEX_PROCESS_NOTE_LENGTH
) {
  const cleanText = trimCodexProcessText(text, limit);
  if (!noteId || !cleanText) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  const block: AgentMessageProcessBlock = {
    id: noteId,
    type: "note",
    level,
    text: cleanText,
  };
  if (index < 0) return appendAssistantProcessBlock(messages, block, targetMessageId);

  const message = next[index];
  const blocks = message.processBlocks ?? [];
  const existingIndex = blocks.findIndex((item) => item.type === "note" && item.id === noteId);
  const processBlocks =
    existingIndex >= 0
      ? blocks.map((item, itemIndex) => (itemIndex === existingIndex ? block : item))
      : [...blocks, block];
  next[index] = withActiveProcessMeta({ ...message, processBlocks: boundedProcessBlocks(processBlocks) });
  return next;
}

function upsertAssistantFinalImagePromptNote(
  messages: AgentMessage[],
  request: CodexApiImageRequest,
  count: number,
  referenceCount: number,
  targetMessageId?: string | null
) {
  const lines = [
    CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX,
    `count=${Math.max(1, Math.floor(count))}`,
    `references=${Math.max(0, Math.floor(referenceCount))}`,
    "",
    request.prompt,
  ];
  return upsertAssistantProcessNote(
    messages,
    "codex_final_image_prompt_note",
    "info",
    lines.join("\n"),
    targetMessageId,
    MAX_CODEX_PROCESS_TEXT_LENGTH
  );
}

function formatCodexUsageNote(inputTokens: number, outputTokens: number) {
  const input = Number.isFinite(inputTokens) ? Math.max(0, Math.round(inputTokens)) : 0;
  const output = Number.isFinite(outputTokens) ? Math.max(0, Math.round(outputTokens)) : 0;
  return `Token 用量：输入 ${input}，输出 ${output}`;
}

function formatCodexRateLimitNote(input: {
  usedPercent: number;
  resetsAt?: number | null;
  secondaryUsedPercent?: number | null;
  secondaryResetsAt?: number | null;
  reached?: string | null;
}) {
  const primary = Number.isFinite(input.usedPercent) ? Math.round(input.usedPercent) : 0;
  const secondary = typeof input.secondaryUsedPercent === "number" && Number.isFinite(input.secondaryUsedPercent)
    ? `，次级 ${Math.round(input.secondaryUsedPercent)}%`
    : "";
  const reached = input.reached ? `，已触达 ${input.reached}` : "";
  const resetAt = typeof input.resetsAt === "number" && Number.isFinite(input.resetsAt)
    ? new Date(input.resetsAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
    : "";
  return `Codex 限额：${primary}%${secondary}${reached}${resetAt ? `，${resetAt} 重置` : ""}`;
}

function appendAssistantPlanBlock(
  messages: AgentMessage[],
  explanation: string | null | undefined,
  steps: { step: string; status: string }[],
  targetMessageId?: string | null
) {
  const cleanExplanation = trimCodexProcessText(explanation, MAX_CODEX_PROCESS_NOTE_LENGTH);
  const cleanSteps = steps
    .map((step) => ({
      step: trimCodexProcessText(step.step, 300),
      status: trimCodexProcessText(step.status, 60) || "pending",
    }))
    .filter((step) => step.step)
    .slice(0, 12);
  if (!cleanExplanation && cleanSteps.length === 0) return messages;

  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  const block: AgentMessageProcessBlock = {
    id: createMessageId("codex_plan"),
    type: "plan",
    ...(cleanExplanation ? { explanation: cleanExplanation } : {}),
    steps: cleanSteps,
  };
  if (index < 0) return appendAssistantProcessBlock(messages, block, targetMessageId);

  const message = next[index];
  const blocks = [...(message.processBlocks ?? [])];
  let lastPlanIndex = -1;
  for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
    if (blocks[blockIndex].type === "plan") {
      lastPlanIndex = blockIndex;
      break;
    }
  }
  if (lastPlanIndex >= 0) {
    blocks[lastPlanIndex] = { ...block, id: blocks[lastPlanIndex].id };
  } else {
    blocks.push(block);
  }
  next[index] = withActiveProcessMeta({ ...message, processBlocks: boundedProcessBlocks(blocks) });
  return next;
}

function settleAssistantProcessBlocks(
  messages: AgentMessage[],
  targetMessageId?: string | null,
  terminalToolStatus: CodexTerminalToolStatus = "done"
) {
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  const message = next[index];
  const completedAt = Date.now();
  const processBlocks = (message.processBlocks ?? []).map((block) => {
    if (block.type === "thinking" && block.active) {
      const startedAt = block.startedAt ?? completedAt;
      return {
        ...block,
        active: false,
        durationMs: Math.max(0, completedAt - startedAt),
        collapsed: true,
      };
    }
    if (block.type === "tool" && block.status === "running") {
      return { ...block, status: terminalToolStatus };
    }
    return block;
  });
  next[index] = withCompletedProcessMeta({ ...message, processBlocks }, completedAt);
  return next;
}

function hasActiveAssistantProcess(message: AgentMessage) {
  return Boolean(
    message.processBlocks?.some(
      (block) => (block.type === "thinking" && block.active) || (block.type === "tool" && block.status === "running")
    ) ||
      message.attachments?.some((attachment) => attachment.type === "image" && attachment.status === "generating") ||
      (message.processMeta?.startedAt && !message.processMeta.completedAt)
  );
}

function findLatestActiveAssistantMessageId(messages: AgentMessage[]) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== "assistant") continue;
    if (hasActiveAssistantProcess(message)) return message.id;
  }
  return null;
}

function settleAllActiveAssistantProcessBlocks(messages: AgentMessage[], terminalToolStatus: CodexTerminalToolStatus = "done") {
  return messages.reduce((nextMessages, message) => {
    if (message.role !== "assistant" || !hasActiveAssistantProcess(message)) return nextMessages;
    return settleAssistantProcessBlocks(nextMessages, message.id, terminalToolStatus);
  }, messages);
}

function settleAssistantImageActivity(messages: AgentMessage[], targetMessageId?: string | null) {
  return targetMessageId ? settleAssistantProcessBlocks(messages, targetMessageId) : settleAllActiveAssistantProcessBlocks(messages);
}

function settleAssistantTerminalProcess(
  messages: AgentMessage[],
  targetMessageId: string | null | undefined,
  terminalToolStatus: CodexTerminalToolStatus,
  errorMessage?: string | null
) {
  const terminalNoteLevel = terminalToolStatus === "error" ? "error" : terminalToolStatus === "cancelled" ? "warn" : null;
  const cleanTerminalNote = terminalNoteLevel ? trimCodexProcessText(errorMessage, MAX_CODEX_PROCESS_NOTE_LENGTH) : "";
  let messagesWithTerminalNote = messages;
  if (terminalNoteLevel && cleanTerminalNote) {
    messagesWithTerminalNote = upsertAssistantProcessNote(
      messages,
      "codex_turn_terminal_note",
      terminalNoteLevel,
      cleanTerminalNote,
      targetMessageId
    );
  }
  return targetMessageId
    ? settleAssistantProcessBlocks(messagesWithTerminalNote, targetMessageId, terminalToolStatus)
    : settleAllActiveAssistantProcessBlocks(messagesWithTerminalNote, terminalToolStatus);
}

function appendAssistantText(messages: AgentMessage[], text: string, targetMessageId?: string | null) {
  if (!text) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index >= 0) {
    const message = next[index];
    const baseContent = text.startsWith("\n\nCodex") ? removeCodexImageGeneratingText(message.content) : message.content;
    next[index] = { ...message, content: `${baseContent}${text}` };
    return next;
  }
  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: text,
    createdAt: new Date().toISOString(),
  });
  return next;
}

function removeEmptyAssistantMessage(messages: AgentMessage[], targetMessageId?: string | null) {
  if (targetMessageId) {
    const target = messages.find((message) => message.id === targetMessageId);
    if (target?.role !== "assistant" || hasAssistantMessagePayload(target)) return messages;
    return messages.filter((message) => message.id !== targetMessageId);
  }
  const tail = messages.at(-1);
  if (tail?.role !== "assistant" || hasAssistantMessagePayload(tail)) return messages;
  return messages.slice(0, -1);
}

function removeCodexImageGeneratingText(content: string) {
  return content.split(CODEX_IMAGE_GENERATING_TEXT).join("");
}

function isInternalApiImageVisibleText(content: string) {
  const normalized = content.toLowerCase();
  return (
    normalized.includes("api image mode") ||
    normalized.includes("minflow api") ||
    normalized.includes("api 出图") ||
    normalized.includes("api 生图") ||
    normalized.includes("api模式") ||
    normalized.includes("api 模式") ||
    normalized.includes("不调用内置生图工具") ||
    normalized.includes("整理成") && normalized.includes("api")
  );
}

function isApiImageProgressVisibleText(content: string) {
  const normalized = content.replace(/\s+/g, "").toLowerCase();
  return content.length <= 80 && (normalized.includes("正在生成图片") || normalized.includes("generatingimage"));
}

function cleanApiImageVisibleText(content: string | null | undefined, fallback: string) {
  const cleaned = removeCodexImageGeneratingText(content ?? "").trim();
  if (!cleaned || isInternalApiImageVisibleText(cleaned) || isApiImageProgressVisibleText(cleaned)) return fallback;
  return cleaned;
}

function completeAssistantApiImageMessage(messages: AgentMessage[], targetMessageId?: string | null) {
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  const message = next[index];
  const completionText = "已生成，图片已放到画布。";
  const currentContent = cleanApiImageVisibleText(message.content, "");
  const content =
    currentContent && !/已生成|生成完成|已放到画布/.test(currentContent)
      ? `${currentContent}\n\n${completionText}`
      : currentContent || completionText;
  next[index] = { ...message, content };
  return next;
}

function codexPlaceholderAttachmentId(placeholderId: string) {
  return `codex_image_placeholder_${placeholderId}`;
}

function appendAssistantImageGenerationStarted(
  messages: AgentMessage[],
  placeholderId: string,
  targetMessageId?: string | null,
  placement?: CodexGeneratingImagePlacement | void
) {
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  const attachmentId = codexPlaceholderAttachmentId(placeholderId);
  const attachment = {
    id: attachmentId,
    type: "image" as const,
    label: "Codex 生成图",
    status: "generating" as const,
    placeholderId,
    ...(placement?.nodeId ? { nodeId: placement.nodeId } : {}),
  };

  if (index >= 0) {
    const message = next[index];
    const existingAttachments = message.attachments ?? [];
    const attachments = existingAttachments.some(
      (existing) => existing.placeholderId === placeholderId || existing.id === attachmentId
    )
      ? existingAttachments.map((existing) =>
          existing.placeholderId === placeholderId || existing.id === attachmentId
            ? existing.status === "completed"
              ? { ...existing, nodeId: placement?.nodeId ?? existing.nodeId }
              : { ...existing, ...attachment, nodeId: placement?.nodeId ?? existing.nodeId }
            : existing
        )
      : [...existingAttachments, attachment];
    next[index] = withActiveProcessMeta({ ...message, attachments });
    return next;
  }
  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: "",
    createdAt: new Date().toISOString(),
    attachments: [attachment],
    processMeta: {
      startedAt: Date.now(),
      collapsed: false,
    },
  });
  return next;
}

function codexImageAttachmentId(eventId: number) {
  return `codex_image_event_${eventId}`;
}

function hasCodexImageAttachment(messages: AgentMessage[], eventId: number, placeholderId?: string | null) {
  const attachmentId = codexImageAttachmentId(eventId);
  return messages.some((message) =>
    message.attachments?.some(
      (attachment) => attachment.id === attachmentId || (placeholderId && attachment.placeholderId === placeholderId && attachment.status === "completed")
    )
  );
}

function isFinalCodexGeneratedImageEvent(event: CodexSidecarGeneratedImageEvent) {
  const hasImagePayload =
    (typeof event.savedPath === "string" && event.savedPath.trim().length > 0) ||
    (typeof event.result === "string" && event.result.trim().length > 0);
  return event.final === true && (event.source === "final-marker" || event.source === "native-image-generation") && hasImagePayload;
}

function appendAssistantGeneratedImage(
  messages: AgentMessage[],
  eventId: number,
  placement?: CodexGeneratedImagePlacement | void,
  targetMessageId?: string | null,
  placeholderId?: string | null
) {
  const attachment = placement && (placement.imageUrl || placement.mediaRef || placement.artifactId || placement.nodeId)
    ? {
        id: codexImageAttachmentId(eventId),
        type: "image" as const,
        label: placement.imageName || "Codex 生成图",
        ...(placement.imageUrl ? { imageUrl: placement.imageUrl } : {}),
        ...(placement.mediaRef ? { mediaRef: placement.mediaRef } : {}),
        status: "completed" as const,
        ...(placeholderId ? { placeholderId } : {}),
        ...(placement.artifactId ? { artifactId: placement.artifactId } : {}),
        ...(placement.nodeId ? { nodeId: placement.nodeId } : {}),
        ...(placement.width ? { width: placement.width } : {}),
        ...(placement.height ? { height: placement.height } : {}),
      }
    : null;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);

  if (index >= 0) {
    const message = next[index];
    const existingAttachments = message.attachments ?? [];
    const attachments = attachment
      ? placeholderId
        ? existingAttachments.some((existing) => existing.placeholderId === placeholderId)
          ? existingAttachments.map((existing) => (existing.placeholderId === placeholderId ? { ...existing, ...attachment, id: existing.id } : existing))
          : [...existingAttachments, attachment]
        : [...existingAttachments, attachment]
      : existingAttachments;
    next[index] = withActiveProcessMetaUnlessCompleted({
      ...message,
      content: removeCodexImageGeneratingText(message.content),
      ...(attachments?.length ? { attachments } : {}),
    });
    return next;
  }

  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: "",
    createdAt: new Date().toISOString(),
    ...(attachment ? { attachments: [attachment] } : {}),
    processMeta: {
      startedAt: Date.now(),
      collapsed: false,
    },
  });
  return next;
}

function markAssistantGeneratedImageFailed(messages: AgentMessage[], placeholderId: string | null | undefined, targetMessageId?: string | null) {
  if (!placeholderId) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  const message = next[index];
  const attachments = message.attachments?.map((attachment) =>
    attachment.placeholderId === placeholderId ? { ...attachment, status: "failed" as const } : attachment
  );
  next[index] = withActiveProcessMetaUnlessCompleted({ ...message, ...(attachments?.length ? { attachments } : {}) });
  return next;
}

function hasCompletedAssistantImage(message?: AgentMessage | null) {
  return Boolean(
    message?.attachments?.some(
      (attachment) =>
        attachment.type === "image" &&
        attachment.status === "completed" &&
        Boolean(attachment.imageUrl || attachment.artifactId || attachment.nodeId)
    )
  );
}

function getRecentCompletedCodexImageAttachments(messages: AgentMessage[], limit = MAX_CODEX_REFERENCE_IMAGES): AgentMessage["attachments"] {
  const attachments: NonNullable<AgentMessage["attachments"]> = [];
  const seen = new Set<string>();
  for (let messageIndex = messages.length - 1; messageIndex >= 0 && attachments.length < limit; messageIndex -= 1) {
    const message = messages[messageIndex];
    if (message?.role !== "assistant") continue;
    const imageAttachments = (message.attachments ?? []).filter(
      (attachment) =>
        attachment.type === "image" &&
        attachment.status === "completed" &&
        Boolean(attachment.imageUrl || attachment.artifactId || attachment.nodeId)
    );
    for (let index = imageAttachments.length - 1; index >= 0 && attachments.length < limit; index -= 1) {
      const attachment = imageAttachments[index];
      const key = attachment.nodeId || attachment.artifactId || attachment.imageUrl || attachment.id;
      if (seen.has(key)) continue;
      seen.add(key);
      attachments.push(attachment);
    }
  }
  return attachments.length > 0 ? attachments.reverse() : undefined;
}

function removeAssistantPendingImagePlaceholder(
  messages: AgentMessage[],
  placeholderId: string | null | undefined,
  targetMessageId?: string | null
) {
  if (!placeholderId) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  const message = next[index];
  const attachments = (message.attachments ?? []).filter(
    (attachment) => !(attachment.placeholderId === placeholderId && attachment.status !== "completed")
  );
  const nextMessage: AgentMessage = { ...message };
  if (attachments.length > 0) {
    nextMessage.attachments = attachments;
  } else {
    delete nextMessage.attachments;
  }
  next[index] = nextMessage;
  return next;
}

function settlePendingAssistantImagePlaceholder(
  messages: AgentMessage[],
  placeholderId: string | null | undefined,
  targetMessageId?: string | null
) {
  if (!placeholderId) return messages;
  const index = findAssistantMessageIndex(messages, targetMessageId);
  const message = index >= 0 ? messages[index] : null;
  if (hasCompletedAssistantImage(message)) {
    return removeAssistantPendingImagePlaceholder(messages, placeholderId, targetMessageId);
  }
  return markAssistantGeneratedImageFailed(messages, placeholderId, targetMessageId);
}

function sanitizeCodexContextLine(value: string, maxLength = 500) {
  return sanitizeCodexProcessText(value, maxLength)
    .replace(/```/g, "'''")
    .replace(/\s+/g, " ")
    .trim();
}

function findPreviousUserMessage(messages: AgentMessage[], beforeIndex: number) {
  for (let index = beforeIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "user") return message;
  }
  return null;
}

function buildRecentMinflowGenerationContext(messages: AgentMessage[]) {
  const events: string[] = [];
  for (let index = messages.length - 1; index >= 0 && events.length < 3; index -= 1) {
    const assistantMessage = messages[index];
    if (assistantMessage?.role !== "assistant" || !hasCompletedAssistantImage(assistantMessage)) continue;
    const userMessage = findPreviousUserMessage(messages, index);
    const prompt = sanitizeCodexContextLine(userMessage?.content ?? "");
    const imageAttachments = (assistantMessage.attachments ?? []).filter(
      (attachment) => attachment.type === "image" && attachment.status === "completed"
    );
    const imageSummary = imageAttachments
      .slice(0, 3)
      .map((attachment, imageIndex) => {
        const parts = [
          `image ${imageIndex + 1}`,
          attachment.label ? `label=${sanitizeCodexContextLine(attachment.label, 120)}` : "",
          attachment.nodeId ? `nodeId=${sanitizeCodexContextLine(attachment.nodeId, 120)}` : "",
          attachment.artifactId ? `artifactId=${sanitizeCodexContextLine(attachment.artifactId, 120)}` : "",
        ].filter(Boolean);
        return parts.join(", ");
      })
      .join("; ");
    events.push(
      `- Recent generated image ${events.length + 1}: user prompt=${prompt ? `"${prompt}"` : "(unknown)"}; ${imageSummary || "image attachment completed"}.`
    );
  }

  if (events.length === 0) return "";
  return [
    "Recent Minflow canvas generation context from this chat:",
    ...events,
    "Use this only to resolve natural references like just now, the previous image, this scene, or that generated image. Do not treat it as a new request.",
  ].join("\n");
}

function withRecentMinflowGenerationContext(text: string, messages: AgentMessage[]) {
  const context = buildRecentMinflowGenerationContext(messages);
  if (!context) return text;
  return `${context}\n\nCurrent user message:\n${text}`;
}

function replaceAssistantMessageContent(messages: AgentMessage[], targetMessageId: string | null | undefined, content: string) {
  if (!targetMessageId) return messages;
  const next = [...messages];
  const index = findAssistantMessageIndex(next, targetMessageId);
  if (index < 0) return messages;
  next[index] = { ...next[index], content };
  return next;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read Codex reference image."));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Failed to read Codex reference image."));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(blob);
  });
}

async function imageAttachmentToCodexReference(
  attachment: NonNullable<AgentMessage["attachments"]>[number]
): Promise<CodexReferenceImagePayload | null> {
  if (attachment.type !== "image") return null;
  if (attachment.referenceStatus === "unreadable") return null;
  const imageUrl = attachment.imageUrl?.trim() ?? "";
  const mediaRef = attachment.mediaRef?.trim() ?? "";
  const artifactId = attachment.artifactId?.trim() ?? "";
  if (!imageUrl && !artifactId && !mediaRef) return null;
  if (mediaRef) {
    return {
      id: attachment.id,
      label: attachment.label || "Image",
      mediaRef,
    } satisfies CodexReferenceImagePayload;
  }
  if (imageUrl.startsWith("/api/asset-media/") || imageUrl.startsWith("/api/history-media/")) {
    return {
      id: attachment.id,
      label: attachment.label || "Image",
      imageUrl,
    } satisfies CodexReferenceImagePayload;
  }
  let dataUrl = "";
  if (imageUrl) {
    dataUrl = imageUrl.startsWith("data:image/")
      ? imageUrl
      : await fetch(imageUrl)
          .then((response) => {
            if (!response.ok) throw new Error("Failed to read Codex reference image.");
            return response.blob();
          })
          .then(blobToDataUrl)
          .catch(() => "");
  }
  if (!dataUrl && artifactId) {
    dataUrl = await getWorkflowAsset(artifactId)
      .then((asset) => {
        if (!asset?.blob || asset.kind !== "image") throw new Error("Failed to read Codex reference image.");
        return blobToDataUrl(asset.blob);
      })
      .catch(() => "");
  }
  if (!dataUrl.startsWith("data:image/")) return null;
  return {
    id: attachment.id,
    label: attachment.label || "Image",
    dataUrl,
  } satisfies CodexReferenceImagePayload;
}

async function prepareCodexReferenceImages(
  attachments?: AgentMessage["attachments"],
  diagnosticTraceId?: string,
  options: { requireReadableReference?: boolean } = {}
) {
  const imageAttachments = (attachments ?? []).filter((attachment) => attachment.type === "image").slice(0, MAX_CODEX_REFERENCE_IMAGES);
  const readableImageAttachments = imageAttachments.filter((attachment) => attachment.referenceStatus !== "unreadable");
  const references = await Promise.all(
    readableImageAttachments.map(async (attachment) => {
      try {
        return await imageAttachmentToCodexReference(attachment);
      } catch {
        return null;
      }
    })
  );
  const preparedReferences = references.filter((reference): reference is CodexReferenceImagePayload => Boolean(reference));
  logCodexDiagnostic(diagnosticTraceId, "client.references.converted", {
    imageAttachments: imageAttachments.length,
    skippedUnreadableImageAttachments: imageAttachments.length - readableImageAttachments.length,
    preparedReferenceImages: preparedReferences.length,
    mediaRefReferenceImages: preparedReferences.filter((reference) => Boolean(reference.mediaRef)).length,
    requireReadableReference: options.requireReadableReference === true,
  });
  if (options.requireReadableReference && imageAttachments.length > 0 && preparedReferences.length === 0) {
    throw new Error("图片引用没有可读取的 Minflow 本地图片地址，请重新复制或拖入图片后再试。");
  }
  return preparedReferences;
}

export function useCodexSidecarAgent({
  projectId,
  enabled,
  onImageGenerationStarted,
  onImageGenerated,
  onApiImageRequest,
}: UseCodexSidecarAgentOptions) {
  const effectiveProjectId = useMemo(() => projectKey(projectId), [projectId]);
  const [chat, setChat] = useState<CodexSidecarState>(() => createEmptyState());
  const [loadedProjectId, setLoadedProjectId] = useState("");
  const [info, setInfo] = useState<CodexSidecarInfo | null>(null);
  const [status, setStatus] = useState<CodexSidecarStatus>("idle");
  const [isDetecting, setIsDetecting] = useState(false);
  const [connectionSettings, setConnectionSettings] = useState<CodexSidecarPublicSettings | null>(null);
  const [connectionSettingsLoaded, setConnectionSettingsLoaded] = useState(false);
  const [codexModels, setCodexModels] = useState<CodexSidecarModelInfo[]>([]);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef(0);
  const startKeyRef = useRef("");
  const autoDetectKeyRef = useRef("");
  const onImageGenerationStartedRef = useRef(onImageGenerationStarted);
  const onImageGeneratedRef = useRef(onImageGenerated);
  const onApiImageRequestRef = useRef(onApiImageRequest);
  const handledImageEventIdsRef = useRef(new Set<number>());
  const codexApiImageEventIdRef = useRef(1_000_000);
  const chatRef = useRef(chat);
  const connectionModeRef = useRef<CodexSidecarConnectionMode>("default");
  const activeAssistantMessageIdRef = useRef<string | null>(null);
  const activeDiagnosticTraceIdRef = useRef<string | null>(null);
  const activeDiagnosticStartedAtRef = useRef(0);
  const activeDiagnosticEventFlagsRef = useRef({
    thinking: false,
    text: false,
    tool: false,
    generation: false,
    referenceImages: false,
  });
  const assistantMessageIdByPlaceholderRef = useRef(new Map<string, string>());
  const pendingImagePlaceholderIdsRef = useRef(new Set<string>());
  const activeApiImageTurnRef = useRef<{
    assistantMessageId: string | null;
    attachments?: AgentMessage["attachments"];
    imageGenerationSettings?: AgentImageGenerationSettings;
    diagnosticTraceId?: string;
    handled: boolean;
  } | null>(null);
  const activeApiImageAbortControllerRef = useRef<AbortController | null>(null);
  const activeApiImageRunIdRef = useRef<string | null>(null);
  const cancelledApiImageRunIdsRef = useRef<Set<string>>(new Set());
  const cancelledTurnTraceIdsRef = useRef<Set<string>>(new Set());
  const turnSubmittedRef = useRef(false);

  useEffect(() => {
    onImageGenerationStartedRef.current = onImageGenerationStarted;
    onImageGeneratedRef.current = onImageGenerated;
    onApiImageRequestRef.current = onApiImageRequest;
  }, [onApiImageRequest, onImageGenerated, onImageGenerationStarted]);

  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);

  useEffect(() => {
    connectionModeRef.current = connectionSettings?.mode ?? "default";
  }, [connectionSettings?.mode]);

  const activeSession = useMemo(
    () => chat.sessions.find((session) => session.id === chat.activeSessionId) ?? chat.sessions[0],
    [chat.activeSessionId, chat.sessions]
  );

  const loadChat = useCallback(async () => {
    const [codexChat, runtimeSnapshot] = await Promise.all([
      readCodexSidecarChat(effectiveProjectId),
      readCodexSidecarEvents(effectiveProjectId, -1).catch(() => ({ session: null })),
    ]);
    const normalizedState = normalizeState(codexChat);
    const runtimeIsRunning = runtimeSnapshot.session?.status === "running";
    const recoveredSessions = runtimeIsRunning
      ? normalizedState.sessions
      : normalizedState.sessions.map((session) => {
          const recovered = recoverInterruptedCodexMessages(session.messages);
          return recovered.changed ? { ...session, messages: recovered.messages } : session;
        });
    const activeSession = recoveredSessions.find((session) => session.id === normalizedState.activeSessionId);
    const recoveredState = {
      ...normalizedState,
      sessions: recoveredSessions,
      messages: activeSession?.messages ?? normalizedState.messages,
    };
    setChat(recoveredState);
    setLoadedProjectId(effectiveProjectId);
    setCodexModels([]);
    cursorRef.current = -1;
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
  }, [effectiveProjectId]);

  const saveChat = useCallback(
    async (nextChat: CodexSidecarState) => {
      if (loadedProjectId !== effectiveProjectId) return;
      await writeCodexSidecarChat(effectiveProjectId, {
        version: 1,
        projectId: effectiveProjectId,
        updatedAt: new Date().toISOString(),
        activeSessionId: nextChat.activeSessionId,
        sessions: nextChat.sessions,
        messages: nextChat.messages,
      });
    },
    [effectiveProjectId, loadedProjectId]
  );

  const loadConnectionSettings = useCallback(async () => {
    try {
      const settings = await readCodexSidecarSettings();
      setConnectionSettings(settings);
      setConnectionSettingsLoaded(true);
      return settings;
    } catch (settingsError) {
      setConnectionSettingsLoaded(true);
      setError(settingsError instanceof Error ? settingsError.message : "Failed to load Codex connection settings.");
      return null;
    }
  }, []);

  const saveConnectionSettings = useCallback(
    async (input: CodexSidecarSettingsWriteInput) => {
      const settings = await writeCodexSidecarSettings(input);
      setConnectionSettings(settings);
      setConnectionSettingsLoaded(true);
      return settings;
    },
    []
  );

  const testIndependentConnection = useCallback(async (input: { baseUrl: string; apiKey?: string; model: string }) => {
    setIsTestingConnection(true);
    try {
      const payload = await testCodexSidecarIndependentConnection(input);
      if (payload.settings) setConnectionSettings(payload.settings);
      return payload.result;
    } finally {
      setIsTestingConnection(false);
    }
  }, []);

  const detect = useCallback(async () => {
    setIsDetecting(true);
    setStatus((current) => (current === "ready" || current === "running" ? current : "checking"));
    try {
      const info = await detectCodexSidecarRuntime();
      setInfo(info);
      setError(info.error && !info.version ? info.error : null);
      setStatus(info.version ? "available" : info.found && info.error ? "error" : "missing");
      return info;
    } catch (detectError) {
      const message = detectError instanceof Error ? detectError.message : "Failed to detect Codex CLI.";
      setError(message);
      setStatus("error");
      return { found: false, path: null, version: null, error: message };
    } finally {
      setIsDetecting(false);
    }
  }, []);

  const refreshModels = useCallback(async () => {
    try {
      const models = await listCodexSidecarModels(effectiveProjectId);
      setCodexModels(models);
      return models;
    } catch {
      setCodexModels([]);
      return [];
    }
  }, [effectiveProjectId]);

  useEffect(() => {
    if (!enabled || (status !== "ready" && status !== "running")) return;
    const timer = window.setTimeout(() => {
      void refreshModels();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [enabled, refreshModels, status]);

  const startSession = useCallback(async (modeOverride?: CodexSidecarConnectionMode, diagnosticTraceId?: string) => {
    const startedAt = codexDiagnosticNow();
    if (!enabled || loadedProjectId !== effectiveProjectId || !activeSession || !connectionSettingsLoaded) {
      logCodexDiagnostic(diagnosticTraceId, "client.session.skip", {
        reason: !enabled ? "disabled" : loadedProjectId !== effectiveProjectId ? "project-not-loaded" : !activeSession ? "no-session" : "settings-not-loaded",
      });
      return;
    }
    const mode = modeOverride ?? connectionModeRef.current;
    const threadId = threadIdForConnectionMode(activeSession, mode);
    const startKey = `${effectiveProjectId}:${activeSession.id}:${mode}:${threadId}`;
    if (startKeyRef.current === startKey) {
      logCodexDiagnosticDuration(diagnosticTraceId, "client.session.reuse", startedAt, {
        mode,
        hasThreadId: Boolean(threadId),
      });
      return;
    }
    setStatus("starting");
    setError(null);
    logCodexDiagnostic(diagnosticTraceId, "client.session.start", {
      mode,
      hasThreadId: Boolean(threadId),
    });
    const session = await startCodexSidecarSession({
      projectId: effectiveProjectId,
      sessionId: activeSession.id,
      threadId: threadId || null,
      diagnosticTraceId,
    });
    logCodexDiagnosticDuration(diagnosticTraceId, "client.session.ready", startedAt, {
      mode,
      status: session.status,
      returnedThreadId: Boolean(session.threadId),
    });
    cursorRef.current = -1;
    startKeyRef.current = `${effectiveProjectId}:${activeSession.id}:${mode}:${session.threadId}`;
    setStatus(session.status === "running" ? "running" : "ready");
    setChat((current) =>
      current.activeSessionId === activeSession.id
        ? syncActiveSession(current, current.messages, threadPatchForConnectionMode(activeSession, mode, session.threadId))
        : current
    );
    void refreshModels();
  }, [activeSession, connectionSettingsLoaded, effectiveProjectId, enabled, loadedProjectId, refreshModels]);

  const launchCodexApiImageRequest = useCallback((input: {
    request: CodexApiImageRequest;
    targetMessageId?: string | null;
    attachments?: AgentMessage["attachments"];
    imageGenerationSettings?: AgentImageGenerationSettings;
    visibleText?: string | null;
    diagnosticTraceId?: string | null;
  }) => {
    const targetMessageId = input.targetMessageId ?? activeAssistantMessageIdRef.current;
    const normalizedSettings = normalizeCodexImageGenerationSettings(input.imageGenerationSettings);
    const requestedCount = normalizeCodexApiImageRequestCount(input.request.count, normalizedSettings.count);
    const launchedAt = Date.now();
    const diagnosticTraceId = input.diagnosticTraceId ?? null;
    if (diagnosticTraceId && cancelledTurnTraceIdsRef.current.has(diagnosticTraceId)) {
      return false;
    }
    const selectedImageAttachments = getCodexSelectedImageAttachments(input.attachments, input.request.referenceImageIndexes);
    const referenceImageSize = selectedImageAttachments.map(readCodexImageAttachmentSize).find(Boolean);
    const placeholderSize = codexPlaceholderSizeForSettings(input.imageGenerationSettings, referenceImageSize);
    const referenceNodeIds = getCodexImageReferenceNodeIds(input.attachments, input.request.referenceImageIndexes);
    const placeholderIds = Array.from({ length: requestedCount }, () => createCodexImagePlaceholderId());
    const primaryPlaceholderId = placeholderIds[0] ?? createCodexImagePlaceholderId();
    const batchRunId = `codex-api-${primaryPlaceholderId}`;
    const toolUseId = codexApiImageToolUseId(primaryPlaceholderId);
    const apiImageToolDetail = formatCodexApiImageToolDetail(
      input.imageGenerationSettings,
      requestedCount,
      selectedImageAttachments.length
    );
    const batchItems = placeholderIds.map((placeholderId, index) => ({
      placeholderId,
      runId: requestedCount === 1 ? batchRunId : `${batchRunId}-${index + 1}`,
      startedEvent: {
        kind: "generationStarted" as const,
        placeholderId,
        x: 0,
        y: 0,
        w: placeholderSize.w,
        h: placeholderSize.h,
        referenceNodeIds,
        diagnosticTraceId,
      } satisfies CodexSidecarGenerationStartedEvent,
    }));
    const abortController = new AbortController();
    const isApiImageRunCancelled = (runId?: string) =>
      abortController.signal.aborted ||
      cancelledApiImageRunIdsRef.current.has(batchRunId) ||
      Boolean(runId && cancelledApiImageRunIdsRef.current.has(runId)) ||
      Boolean(diagnosticTraceId && cancelledTurnTraceIdsRef.current.has(diagnosticTraceId));
    const throwIfApiImageRunCancelled = (runId?: string) => {
      if (isApiImageRunCancelled(runId)) throw new Error("API 出图已取消。");
    };
    activeApiImageAbortControllerRef.current = abortController;
    activeApiImageRunIdRef.current = batchRunId;
    cancelledApiImageRunIdsRef.current.delete(batchRunId);
    batchItems.forEach((item) => {
      cancelledApiImageRunIdsRef.current.delete(item.runId);
      assistantMessageIdByPlaceholderRef.current.set(item.placeholderId, targetMessageId ?? "");
      pendingImagePlaceholderIdsRef.current.add(item.placeholderId);
    });

    const finishApiImageBatchState = (nextStatus: Extract<CodexSidecarStatus, "ready" | "stopped">) => {
      batchItems.forEach((item) => {
        pendingImagePlaceholderIdsRef.current.delete(item.placeholderId);
        assistantMessageIdByPlaceholderRef.current.delete(item.placeholderId);
        cancelledApiImageRunIdsRef.current.delete(item.runId);
      });
      cancelledApiImageRunIdsRef.current.delete(batchRunId);
      if (diagnosticTraceId) cancelledTurnTraceIdsRef.current.delete(diagnosticTraceId);
      if (activeApiImageRunIdRef.current === batchRunId) activeApiImageRunIdRef.current = null;
      if (activeApiImageAbortControllerRef.current === abortController) activeApiImageAbortControllerRef.current = null;
      activeApiImageTurnRef.current = null;
      if (activeAssistantMessageIdRef.current === targetMessageId) activeAssistantMessageIdRef.current = null;
      if (activeDiagnosticTraceIdRef.current === diagnosticTraceId) {
        activeDiagnosticTraceIdRef.current = null;
        activeDiagnosticStartedAtRef.current = 0;
      }
      turnSubmittedRef.current = false;
      setIsSending(false);
      setStatus(nextStatus);
      setError(null);
    };

    const failApiImageBatchBeforeRequests = (message: string) => {
      setChat((current) => {
        const failedMessages = batchItems.reduce(
          (messages, item) => markAssistantGeneratedImageFailed(messages, item.placeholderId, targetMessageId),
          appendAssistantText(current.messages, `\n\n${message}`, targetMessageId)
        );
        const next = syncActiveSession(
          current,
          settleAssistantImageActivity(
            markAssistantToolDone(failedMessages, toolUseId, message, targetMessageId, "error"),
            targetMessageId
          )
        );
        chatRef.current = next;
        return next;
      });
      finishApiImageBatchState("ready");
    };

    setChat((current) => {
      const cleanedContent = cleanApiImageVisibleText(input.visibleText, "正在生成图片。");
      const cleanedMessages = replaceAssistantMessageContent(current.messages, targetMessageId, cleanedContent);
      const messagesWithImageActivity = batchItems.reduce(
        (messages, item) => appendAssistantImageGenerationStarted(messages, item.placeholderId, targetMessageId),
        cleanedMessages
      );
      const next = syncActiveSession(
        current,
        appendAssistantToolStart(messagesWithImageActivity, toolUseId, "Minflow API Image", apiImageToolDetail, targetMessageId)
      );
      chatRef.current = next;
      return next;
    });

    const startedHandler = onImageGenerationStartedRef.current;
    const imageHandler = onApiImageRequestRef.current;
    if (!startedHandler) {
      failApiImageBatchBeforeRequests("API 出图占位入口还没有准备好。");
      return true;
    }
    if (!imageHandler) {
      failApiImageBatchBeforeRequests("API 出图入口还没有准备好。");
      return true;
    }

    const startedPlacementPromises = batchItems.map((item) =>
      Promise.resolve(startedHandler(item.startedEvent)).then(
        (placement) => {
          setChat((current) => {
            const next = syncActiveSession(
              current,
              appendAssistantImageGenerationStarted(current.messages, item.placeholderId, targetMessageId, placement)
            );
            chatRef.current = next;
            return next;
          });
        },
        () => undefined
      )
    );

    void (async () => {
      await Promise.allSettled(startedPlacementPromises);

      let successCount = 0;
      let failureCount = 0;
      let cancelled = false;
      let lastErrorMessage = "";

      for (const item of batchItems) {
        if (isApiImageRunCancelled(item.runId)) {
          cancelled = true;
          break;
        }

        try {
          const placement = await imageHandler({
            ...input.request,
            count: 1,
            placeholderId: item.placeholderId,
            runId: item.runId,
            attachments: input.attachments,
            imageGenerationSettings: input.imageGenerationSettings,
            signal: abortController.signal,
            throwIfCancelled: () => throwIfApiImageRunCancelled(item.runId),
            diagnosticTraceId: diagnosticTraceId ?? undefined,
          });

          if (isApiImageRunCancelled(item.runId)) {
            cancelled = true;
            break;
          }

          successCount += 1;
          pendingImagePlaceholderIdsRef.current.delete(item.placeholderId);
          assistantMessageIdByPlaceholderRef.current.delete(item.placeholderId);
          cancelledApiImageRunIdsRef.current.delete(item.runId);
          const eventId = codexApiImageEventIdRef.current++;
          setChat((current) => {
            const next = syncActiveSession(
              current,
              appendAssistantGeneratedImage(current.messages, eventId, placement, targetMessageId, item.placeholderId)
            );
            chatRef.current = next;
            return next;
          });
        } catch (imageError) {
          const itemCancelled = isApiImageRunCancelled(item.runId);
          cancelled = itemCancelled;
          failureCount += 1;
          lastErrorMessage = itemCancelled ? "API 出图已取消。" : imageError instanceof Error ? imageError.message : "API 出图失败。";
          pendingImagePlaceholderIdsRef.current.delete(item.placeholderId);
          assistantMessageIdByPlaceholderRef.current.delete(item.placeholderId);
          cancelledApiImageRunIdsRef.current.delete(item.runId);
          setChat((current) => {
            const next = syncActiveSession(
              current,
              markAssistantGeneratedImageFailed(current.messages, item.placeholderId, targetMessageId)
            );
            chatRef.current = next;
            return next;
          });
          if (itemCancelled) break;
        }
      }

      if (cancelled) {
        const message = successCount > 0 ? "API 出图已取消，已完成的图片已放到画布。" : "API 出图已取消。";
        const pendingPlaceholderIds = batchItems
          .map((item) => item.placeholderId)
          .filter((placeholderId) => pendingImagePlaceholderIdsRef.current.has(placeholderId));
        setChat((current) => {
          const messagesWithCancelText = replaceAssistantMessageContent(current.messages, targetMessageId, message);
          const messagesWithFailedPlaceholders = pendingPlaceholderIds.reduce(
            (messages, placeholderId) => markAssistantGeneratedImageFailed(messages, placeholderId, targetMessageId),
            messagesWithCancelText
          );
          const next = syncActiveSession(
            current,
            settleAssistantImageActivity(
              markAssistantToolDone(messagesWithFailedPlaceholders, toolUseId, message, targetMessageId, "cancelled"),
              targetMessageId
            )
          );
          chatRef.current = next;
          return next;
        });
        finishApiImageBatchState("stopped");
        console.info("[codex-api-image] ended", {
          runId: batchRunId,
          status: "cancelled",
          elapsedMs: Date.now() - launchedAt,
        });
        logCodexDiagnosticDuration(diagnosticTraceId, "client.api_image.ended", launchedAt, {
          runId: batchRunId,
          status: "cancelled",
          error: message,
        });
        return;
      }

      if (successCount > 0) {
        setChat((current) => {
          const resultText =
            failureCount > 0
              ? `Generated ${successCount}/${batchItems.length} image${successCount === 1 ? "" : "s"} and placed them on canvas.`
              : "Generated and placed on canvas.";
          const messagesWithToolDone = markAssistantToolDone(current.messages, toolUseId, resultText, targetMessageId);
          const messagesWithCompletion = completeAssistantApiImageMessage(messagesWithToolDone, targetMessageId);
          const messagesWithPartialFailure =
            failureCount > 0
              ? appendAssistantText(messagesWithCompletion, `\n\n其中 ${failureCount} 张生成失败。`, targetMessageId)
              : messagesWithCompletion;
          const next = syncActiveSession(
            current,
            settleAssistantImageActivity(messagesWithPartialFailure, targetMessageId)
          );
          chatRef.current = next;
          return next;
        });
        finishApiImageBatchState("ready");
        console.info("[codex-api-image] completed", {
          runId: batchRunId,
          requestedCount: batchItems.length,
          successCount,
          failureCount,
          elapsedMs: Date.now() - launchedAt,
        });
        logCodexDiagnosticDuration(diagnosticTraceId, "client.api_image.completed", launchedAt, {
          runId: batchRunId,
          requestedCount: batchItems.length,
          successCount,
          failureCount,
        });
        return;
      }

      const message = lastErrorMessage || "API 出图失败。";
      setChat((current) => {
        const messagesWithFailure = appendAssistantText(current.messages, `\n\n${message}`, targetMessageId);
        const next = syncActiveSession(
          current,
          settleAssistantImageActivity(
            markAssistantToolDone(messagesWithFailure, toolUseId, message, targetMessageId, "error"),
            targetMessageId
          )
        );
        chatRef.current = next;
        return next;
      });
      finishApiImageBatchState("ready");
      console.info("[codex-api-image] ended", {
        runId: batchRunId,
        status: "failed",
        elapsedMs: Date.now() - launchedAt,
      });
      logCodexDiagnosticDuration(diagnosticTraceId, "client.api_image.ended", launchedAt, {
        runId: batchRunId,
        status: "failed",
        error: message,
      });
    })();

    setStatus("running");
    setError(null);
    setIsSending(true);
    logCodexDiagnostic(diagnosticTraceId, "client.api_image.started", {
      runId: batchRunId,
      placeholderCount: batchItems.length,
      promptLength: input.request.prompt.length,
      referenceImageIndexes: input.request.referenceImageIndexes?.length ?? 0,
      imageAttachmentCount: input.attachments?.filter((attachment) => attachment.type === "image").length ?? 0,
    });
    console.info("[codex-api-image] started", {
      runId: batchRunId,
      requestedCount: batchItems.length,
      hasReferences: Boolean(input.attachments?.some((attachment) => attachment.type === "image")),
    });
    return true;
  }, []);

  const startActiveApiImageRequest = useCallback(() => {
    const turn = activeApiImageTurnRef.current;
    if (!turn || turn.handled) return false;
    const targetMessageId = turn.assistantMessageId ?? activeAssistantMessageIdRef.current;
    const targetMessage = targetMessageId ? chatRef.current.messages.find((message) => message.id === targetMessageId) : undefined;
    const extracted = extractCodexApiImageRequests(targetMessage?.content ?? "");
    const request = extracted.requests[0];
    if (!request) return false;

    const markerAttachments = getCodexApiMarkerAttachments({
      request,
      attachments: turn.attachments,
      messages: chatRef.current.messages,
    });
    turn.handled = true;
    const requestedCount = normalizeCodexApiImageRequestCount(request.count, normalizeCodexImageGenerationSettings(turn.imageGenerationSettings).count);
    const promptReferenceCount = (markerAttachments ?? []).filter((attachment) => attachment.type === "image").length;
    setChat((current) => {
      const next = syncActiveSession(
        current,
        upsertAssistantFinalImagePromptNote(
          current.messages,
          request,
          requestedCount,
          promptReferenceCount,
          targetMessageId
        )
      );
      chatRef.current = next;
      return next;
    });
    if (hasMissingCodexApiMarkerReferences(request, markerAttachments)) {
      logCodexDiagnostic(turn.diagnosticTraceId, "client.turn.api_image_missing_reference", {
        reason: "api-marker-reference-required",
        referenceImageIndexes: request.referenceImageIndexes?.length ?? 0,
      });
      setChat((current) => {
        const nextMessages = settleAssistantProcessBlocks(
          appendAssistantText(current.messages, "\n\n请先选择或引用要修改/参考的图片，再用 API 模式生成。", targetMessageId),
          targetMessageId
        );
        const next = syncActiveSession(current, nextMessages);
        chatRef.current = next;
        return next;
      });
      return false;
    }

    return launchCodexApiImageRequest({
      request,
      targetMessageId,
      attachments: markerAttachments,
      imageGenerationSettings: turn.imageGenerationSettings,
      visibleText: extracted.cleanedText,
      diagnosticTraceId: turn.diagnosticTraceId,
    });
  }, [launchCodexApiImageRequest]);

  const handleEvents = useCallback((events: CodexSidecarEventEnvelope[]) => {
    if (events.length === 0) return;
    setChat((current) => {
      let next = current;
      for (const envelope of events) {
        if (envelope.sessionId !== next.activeSessionId) continue;
        const targetMessageId = activeAssistantMessageIdRef.current;
        switch (envelope.event.kind) {
          case "sessionInit":
            next = syncActiveSession(
              next,
              next.messages,
              threadPatchForConnectionMode(
                next.sessions.find((session) => session.id === next.activeSessionId),
                connectionModeRef.current,
                envelope.event.threadId
              )
            );
            break;
          case "textDelta":
            if (!activeDiagnosticEventFlagsRef.current.text) {
              activeDiagnosticEventFlagsRef.current.text = true;
              logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.events.first_text", activeDiagnosticStartedAtRef.current);
            }
            next = syncActiveSession(next, appendAssistantText(next.messages, envelope.event.text, targetMessageId));
            break;
          case "referenceImages":
            if (!targetMessageId) break;
            if (!activeDiagnosticEventFlagsRef.current.referenceImages) {
              activeDiagnosticEventFlagsRef.current.referenceImages = true;
              logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.events.reference_images", activeDiagnosticStartedAtRef.current, {
                count: envelope.event.count,
              });
            }
            next = syncActiveSession(
              next,
              appendAssistantReferenceImagesNote(next.messages, envelope.event.paths, targetMessageId)
            );
            break;
          case "thinkingStart":
            if (!targetMessageId) break;
            if (!activeDiagnosticEventFlagsRef.current.thinking) {
              activeDiagnosticEventFlagsRef.current.thinking = true;
              logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.events.first_thinking", activeDiagnosticStartedAtRef.current);
            }
            next = syncActiveSession(next, appendAssistantThinkingStart(next.messages, targetMessageId));
            break;
          case "thinkingDelta":
            if (!targetMessageId) break;
            next = syncActiveSession(next, appendAssistantThinkingDelta(next.messages, envelope.event.text, targetMessageId));
            break;
          case "thinkingStop":
            if (!targetMessageId) break;
            next = syncActiveSession(next, stopAssistantThinkingBlock(next.messages, targetMessageId));
            break;
          case "toolStart":
            if (!targetMessageId) break;
            if (!activeDiagnosticEventFlagsRef.current.tool) {
              activeDiagnosticEventFlagsRef.current.tool = true;
              logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.events.first_tool", activeDiagnosticStartedAtRef.current, {
                toolName: envelope.event.toolName,
              });
            }
            next = syncActiveSession(
              next,
              appendAssistantToolStart(
                next.messages,
                envelope.event.toolUseId,
                envelope.event.toolName,
                envelope.event.detail,
                targetMessageId
              )
            );
            break;
          case "toolStop":
            if (!targetMessageId) break;
            next = syncActiveSession(
              next,
              markAssistantToolDone(next.messages, envelope.event.toolUseId, null, targetMessageId, envelope.event.status ?? "done")
            );
            break;
          case "toolResult":
            if (!targetMessageId) break;
            next = syncActiveSession(
              next,
              markAssistantToolDone(
                next.messages,
                envelope.event.toolUseId,
                envelope.event.content,
                targetMessageId,
                envelope.event.status ?? "done"
              )
            );
            break;
          case "planUpdated":
            if (!targetMessageId) break;
            next = syncActiveSession(
              next,
              appendAssistantPlanBlock(
                next.messages,
                envelope.event.explanation,
                envelope.event.steps,
                targetMessageId
              )
            );
            break;
          case "permissionRequest":
            if (!targetMessageId) break;
            next = syncActiveSession(
              next,
              upsertAssistantProcessNote(
                next.messages,
                "codex_permission_note",
                "info",
                `已自动批准 Codex 权限请求：${envelope.event.summary}`,
                targetMessageId
              )
            );
            break;
          case "usage":
            if (!targetMessageId) break;
            next = syncActiveSession(
              next,
              upsertAssistantProcessNote(
                next.messages,
                "codex_usage_note",
                "info",
                formatCodexUsageNote(envelope.event.inputTokens, envelope.event.outputTokens),
                targetMessageId
              )
            );
            break;
          case "rateLimits":
            if (!targetMessageId) break;
            next = syncActiveSession(
              next,
              upsertAssistantProcessNote(
                next.messages,
                "codex_rate_limit_note",
                envelope.event.reached || envelope.event.usedPercent >= 90 ? "warn" : "info",
                formatCodexRateLimitNote(envelope.event),
                targetMessageId
              )
            );
            break;
          case "log":
            if (!targetMessageId) break;
            if (envelope.event.level !== "info") {
              next = syncActiveSession(
                next,
                appendAssistantProcessNote(
                  next.messages,
                  envelope.event.level,
                  envelope.event.message,
                  targetMessageId
                )
              );
            }
            break;
          case "turnComplete": {
            const terminalToolStatus = envelope.event.status === "completed" ? "done" : "error";
            next = syncActiveSession(
              next,
              settleAssistantTerminalProcess(next.messages, targetMessageId, terminalToolStatus, envelope.event.error)
            );
            break;
          }
          case "error":
            next = syncActiveSession(
              next,
              settleAssistantTerminalProcess(next.messages, targetMessageId, "error", envelope.event.message)
            );
            break;
          case "sessionComplete": {
            const terminalToolStatus = envelope.event.ok ? "done" : "error";
            next = syncActiveSession(
              next,
              settleAssistantTerminalProcess(next.messages, targetMessageId, terminalToolStatus, envelope.event.ok ? null : envelope.event.message)
            );
            break;
          }
          default:
            break;
        }
      }
      chatRef.current = next;
      return next;
    });

    for (const envelope of events) {
      const isActiveSessionEvent = envelope.sessionId === chatRef.current.activeSessionId;
      switch (envelope.event.kind) {
        case "generationStarted": {
          if (!isActiveSessionEvent) break;
          if (activeApiImageTurnRef.current) break;
          const event = envelope.event;
          if (!activeDiagnosticEventFlagsRef.current.generation) {
            activeDiagnosticEventFlagsRef.current.generation = true;
            logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.events.generation_started", activeDiagnosticStartedAtRef.current, {
              placeholderId: event.placeholderId,
            });
          }
          const targetMessageId = activeAssistantMessageIdRef.current;
          if (targetMessageId) {
            assistantMessageIdByPlaceholderRef.current.set(event.placeholderId, targetMessageId);
          }
          pendingImagePlaceholderIdsRef.current.add(event.placeholderId);
          setChat((current) =>
            syncActiveSession(
              current,
              appendAssistantImageGenerationStarted(current.messages, event.placeholderId, targetMessageId)
            )
          );
          const handler = onImageGenerationStartedRef.current;
          if (handler) {
            void Promise.resolve(handler(event)).then(
              (placement) => {
                setChat((current) =>
                  syncActiveSession(
                    current,
                    appendAssistantImageGenerationStarted(current.messages, event.placeholderId, targetMessageId, placement)
                  )
                );
              },
              () => undefined
            );
          }
          break;
        }
        case "imageGenerated": {
          if (!isActiveSessionEvent) break;
          if (activeApiImageTurnRef.current) break;
          const event = envelope.event;
          if (!isFinalCodexGeneratedImageEvent(event)) break;
          if (handledImageEventIdsRef.current.has(envelope.id)) break;
          if (hasCodexImageAttachment(chatRef.current.messages, envelope.id, event.placeholderId)) break;
          logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.events.image_generated", activeDiagnosticStartedAtRef.current, {
            source: event.source,
            hasSavedPath: Boolean(event.savedPath),
            hasResult: Boolean(event.result),
            placeholderId: event.placeholderId,
          });
          handledImageEventIdsRef.current.add(envelope.id);
          if (event.placeholderId) pendingImagePlaceholderIdsRef.current.delete(event.placeholderId);
          const handler = onImageGeneratedRef.current;
          const targetMessageId = event.placeholderId
            ? assistantMessageIdByPlaceholderRef.current.get(event.placeholderId) ?? activeAssistantMessageIdRef.current
            : activeAssistantMessageIdRef.current;
          if (!handler) {
            setChat((current) =>
              syncActiveSession(
                current,
                appendAssistantText(
                  current.messages,
                  "\n\nCodex generated an image, but the canvas is not ready to place it.",
                  targetMessageId
                )
              )
            );
            break;
          }
          void Promise.resolve(handler(event)).then(
            (placement) => {
              setChat((current) =>
                syncActiveSession(
                  current,
                  appendAssistantGeneratedImage(current.messages, envelope.id, placement, targetMessageId, event.placeholderId)
                )
              );
              if (event.placeholderId) assistantMessageIdByPlaceholderRef.current.delete(event.placeholderId);
            },
            (imageError) => {
              const message = imageError instanceof Error ? imageError.message : "Codex image placement failed.";
              setChat((current) =>
                syncActiveSession(
                  current,
                  markAssistantGeneratedImageFailed(
                    appendAssistantText(current.messages, `\n\nCodex 图片已生成，但放到画布失败：${message}`, targetMessageId),
                    event.placeholderId,
                    targetMessageId
                  )
                )
              );
              if (event.placeholderId) assistantMessageIdByPlaceholderRef.current.delete(event.placeholderId);
            }
          );
          break;
        }
        case "turnComplete":
          if (startActiveApiImageRequest()) {
            turnSubmittedRef.current = false;
            setStatus("running");
            setError(null);
            break;
          }
          logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.turn.complete", activeDiagnosticStartedAtRef.current, {
            status: envelope.event.status,
            error: envelope.event.error,
          });
          if (pendingImagePlaceholderIdsRef.current.size > 0) {
            const pendingPlaceholderIds = Array.from(pendingImagePlaceholderIdsRef.current);
            const fallbackMessageId = activeAssistantMessageIdRef.current;
            setChat((current) => {
              const nextMessages = pendingPlaceholderIds.reduce((messages, placeholderId) => {
                return settlePendingAssistantImagePlaceholder(
                  messages,
                  placeholderId,
                  assistantMessageIdByPlaceholderRef.current.get(placeholderId) ?? fallbackMessageId
                );
              }, current.messages);
              return syncActiveSession(current, nextMessages);
            });
            pendingPlaceholderIds.forEach((placeholderId) => assistantMessageIdByPlaceholderRef.current.delete(placeholderId));
            pendingImagePlaceholderIdsRef.current.clear();
          }
          setIsSending(false);
          turnSubmittedRef.current = false;
          activeAssistantMessageIdRef.current = null;
          activeDiagnosticTraceIdRef.current = null;
          activeDiagnosticStartedAtRef.current = 0;
          activeApiImageTurnRef.current = null;
          setStatus(envelope.event.status === "completed" ? "ready" : "error");
          setError(envelope.event.error ?? null);
          break;
        case "error":
          logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.turn.error", activeDiagnosticStartedAtRef.current, {
            error: envelope.event.message,
          });
          setIsSending(false);
          turnSubmittedRef.current = false;
          activeAssistantMessageIdRef.current = null;
          activeDiagnosticTraceIdRef.current = null;
          activeDiagnosticStartedAtRef.current = 0;
          activeApiImageTurnRef.current = null;
          setStatus("error");
          setError(envelope.event.message);
          break;
        case "sessionComplete":
          logCodexDiagnosticDuration(activeDiagnosticTraceIdRef.current, "client.session.complete", activeDiagnosticStartedAtRef.current, {
            ok: envelope.event.ok,
            message: envelope.event.message,
          });
          setIsSending(false);
          turnSubmittedRef.current = false;
          activeAssistantMessageIdRef.current = null;
          activeDiagnosticTraceIdRef.current = null;
          activeDiagnosticStartedAtRef.current = 0;
          activeApiImageTurnRef.current = null;
          setStatus(envelope.event.ok ? "stopped" : "error");
          setError(envelope.event.ok ? null : envelope.event.message);
          break;
        case "status":
          setStatus(activeApiImageAbortControllerRef.current && !activeApiImageAbortControllerRef.current.signal.aborted
            ? "running"
            : envelope.event.state === "running" ? "running" : "ready");
          break;
        default:
          break;
      }
    }
  }, [startActiveApiImageRequest]);

  const pollEvents = useCallback(async () => {
    const payload = await readCodexSidecarEvents(effectiveProjectId, cursorRef.current);
    cursorRef.current = payload.cursor;
    handleEvents(payload.events);
    const snapshotStatus = payload.session?.status ?? null;
    if (payload.events.length === 0 && snapshotStatus) {
      setStatus((current) =>
        activeApiImageAbortControllerRef.current && !activeApiImageAbortControllerRef.current.signal.aborted
          ? "running"
          : current === "running" || current === "starting" || snapshotStatus === "running"
            ? snapshotStatus
            : current
      );
      if (snapshotStatus === "ready" || snapshotStatus === "stopped") setError(null);
    }
    if (payload.events.length === 0 && isSending && turnSubmittedRef.current && (!snapshotStatus || isSettledCodexRuntimeStatus(snapshotStatus))) {
      if (!snapshotStatus || snapshotStatus === "ready" || snapshotStatus === "stopped") {
        setIsSending(false);
        turnSubmittedRef.current = false;
        const targetMessageId = activeAssistantMessageIdRef.current;
        activeAssistantMessageIdRef.current = null;
        activeDiagnosticTraceIdRef.current = null;
        activeDiagnosticStartedAtRef.current = 0;
        activeApiImageTurnRef.current = null;
        setStatus(snapshotStatus ?? "stopped");
        setChat((current) =>
          syncActiveSession(
            current,
            appendAssistantText(current.messages, "\n\nCodex 这轮已经结束，但没有返回可显示内容。请重新连接后再试。", targetMessageId)
          )
        );
      } else if (snapshotStatus === "error") {
        setIsSending(false);
        turnSubmittedRef.current = false;
        const targetMessageId = activeAssistantMessageIdRef.current;
        activeAssistantMessageIdRef.current = null;
        activeDiagnosticTraceIdRef.current = null;
        activeDiagnosticStartedAtRef.current = 0;
        activeApiImageTurnRef.current = null;
        setStatus("error");
        setChat((current) =>
          syncActiveSession(
            current,
            appendAssistantText(current.messages, "\n\nCodex 这轮已经结束，但没有返回可显示内容。请重新连接后再试。", targetMessageId)
          )
        );
      }
    }
  }, [effectiveProjectId, handleEvents, isSending]);

  const primeEventCursor = useCallback(async () => {
    if (cursorRef.current >= 0) return;
    const payload = await readCodexSidecarEvents(effectiveProjectId, -1);
    cursorRef.current = payload.cursor;
  }, [effectiveProjectId]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadChat().catch((loadError) => {
        setError(loadError instanceof Error ? loadError.message : "Failed to load Codex chat.");
        setLoadedProjectId(effectiveProjectId);
        setChat(createEmptyState());
      });
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [effectiveProjectId, loadChat]);

  useEffect(() => {
    if (!enabled) return;
    const timeoutId = window.setTimeout(() => {
      void loadConnectionSettings();
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [enabled, loadConnectionSettings]);

  useEffect(() => {
    if (loadedProjectId !== effectiveProjectId) return;
    const timeoutId = window.setTimeout(() => {
      void saveChat(chat).catch((saveError) => {
        console.warn("[codex-sidecar-agent] failed to save chat", saveError);
      });
    }, SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [chat, effectiveProjectId, loadedProjectId, saveChat]);

  useEffect(() => {
    if (!enabled || loadedProjectId !== effectiveProjectId || !activeSession || !connectionSettingsLoaded) return;
    const mode = connectionModeRef.current;
    const autoDetectKey = `${effectiveProjectId}:${activeSession.id}:${mode}`;
    if (autoDetectKeyRef.current === autoDetectKey) return;
    autoDetectKeyRef.current = autoDetectKey;
    const timeoutId = window.setTimeout(() => {
      void detect().then((detected) => {
        if (detected.version) {
          void startSession().catch((startError) => {
            setStatus("error");
            setError(startError instanceof Error ? startError.message : "Failed to start Codex session.");
          });
        }
      });
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [activeSession, connectionSettingsLoaded, detect, effectiveProjectId, enabled, loadedProjectId, startSession]);

  useEffect(() => {
    if (!enabled || loadedProjectId !== effectiveProjectId) return;
    const intervalId = window.setInterval(() => {
      void pollEvents().catch((pollError) => {
        console.warn("[codex-sidecar-agent] failed to poll events", pollError);
      });
    }, POLL_INTERVAL_MS);
    void pollEvents().catch(() => {});
    return () => window.clearInterval(intervalId);
  }, [effectiveProjectId, enabled, loadedProjectId, pollEvents]);

  const createChatSession = useCallback(() => {
    setChat((current) => {
      if (isSending || current.messages.length === 0) return current;
      const nextSession = createEmptyCodexSession();
      const synced = syncActiveSession(current, current.messages);
      cursorRef.current = -1;
      startKeyRef.current = "";
      return {
        activeSessionId: nextSession.id,
        messages: [],
        sessions: [nextSession, ...synced.sessions],
      };
    });
  }, [isSending]);

  const switchChatSession = useCallback(
    (sessionId: string) => {
      if (isSending) return;
      setChat((current) => {
        const target = current.sessions.find((session) => session.id === sessionId);
        if (!target || target.id === current.activeSessionId) return current;
        const synced = syncActiveSession(current, current.messages);
        cursorRef.current = -1;
        startKeyRef.current = "";
        return {
          ...synced,
          activeSessionId: target.id,
          messages: target.messages,
        };
      });
    },
    [isSending]
  );

  const deleteChatSession = useCallback(
    (sessionId: string) => {
      if (isSending) return;
      setChat((current) => {
        const synced = syncActiveSession(current, current.messages);
        const remaining = synced.sessions.filter((session) => session.id !== sessionId);
        const fallback = remaining[0] ?? createEmptyCodexSession();
        const nextActive = sessionId === current.activeSessionId ? fallback : remaining.find((session) => session.id === current.activeSessionId) ?? fallback;
        return {
          activeSessionId: nextActive.id,
          sessions: remaining.length > 0 ? remaining : [nextActive],
          messages: nextActive.messages,
        };
      });
    },
    [isSending]
  );

  const sendMessage = useCallback(
    async (displayMessage: string, options?: SendOptions) => {
      const now = new Date().toISOString();
      const rawRequestText = options?.requestMessage?.trim() || displayMessage.trim();
      if (!rawRequestText || !activeSession) return;
      const diagnosticTraceId = createCodexDiagnosticTraceId("codex_turn");
      cancelledTurnTraceIdsRef.current.delete(diagnosticTraceId);
      const sendStartedAt = codexDiagnosticNow();
      const codexImageIntent = classifyCodexImageIntent(rawRequestText, options?.attachments);
      const likelyImageGenerationRequest = shouldExecuteCodexImageIntent(codexImageIntent);
      const apiImageModeEnabled = options?.apiImageModeEnabled === true;
      const readableImageReferencesRequired = shouldRequireReadableCodexImageReferences(
        rawRequestText,
        options?.attachments,
        codexImageIntent
      );
      const imageExecutionMode = apiImageModeEnabled ? "api" : "codex";
      const codexSidecarReferenceAttachments = options?.attachments;
      const imageDeliveryMode: CodexImageDeliveryMode = shouldUseNativeCodexImageDelivery({
        imageExecutionMode,
        likelyImageGenerationRequest,
        imageGenerationSettings: options?.imageGenerationSettings,
      })
        ? "native"
        : "final-marker";
      const requestText = withRecentMinflowGenerationContext(buildCodexRequestText({
        text: rawRequestText,
        attachments: codexSidecarReferenceAttachments,
        imageGenerationSettings: options?.imageGenerationSettings,
        imageExecutionMode,
        imageDeliveryMode,
      }), chatRef.current.messages);
      const imageAttachmentCount = options?.attachments?.filter((attachment) => attachment.type === "image").length ?? 0;
      const sidecarImageAttachmentCount =
        codexSidecarReferenceAttachments?.filter((attachment) => attachment.type === "image").length ?? 0;
      logCodexDiagnostic(diagnosticTraceId, "client.turn.submit", {
        projectId: effectiveProjectId,
        sessionId: activeSession.id,
        messageLength: rawRequestText.length,
        requestLength: requestText.length,
        attachmentCount: options?.attachments?.length ?? 0,
        imageAttachmentCount,
        intent: codexImageIntent,
        likelyImageGenerationRequest,
        readableImageReferencesRequired,
        apiImageModeEnabled,
        directApiImage: false,
        apiImageMarkerMode: imageExecutionMode === "api",
        apiImageReferenceRouting: imageExecutionMode === "api" ? "codex-marker" : "codex",
        apiImageReferenceCount: sidecarImageAttachmentCount,
        imageExecutionMode,
        imageDeliveryMode,
        settingsRatio: options?.imageGenerationSettings?.aspectRatio,
        settingsResolution: options?.imageGenerationSettings?.resolution,
        settingsCount: options?.imageGenerationSettings?.multiplier,
      });
      turnSubmittedRef.current = false;
      setIsSending(true);
      setError(null);
      const anticipatedImagePlaceholderId = CODEX_PRECREATE_IMAGE_PLACEHOLDERS && likelyImageGenerationRequest
        ? createCodexImagePlaceholderId()
        : null;
      const userMessage: AgentMessage = {
        id: createMessageId("codex_user_message"),
        role: "user",
        content: displayMessage,
        createdAt: now,
        ...(options?.attachments?.length ? { attachments: options.attachments } : {}),
      };
      const assistantMessage: AgentMessage = {
        id: createMessageId("codex_assistant_message"),
        role: "assistant",
        content: "",
        createdAt: new Date().toISOString(),
        processMeta: {
          startedAt: Date.now(),
          collapsed: false,
        },
      };
      activeAssistantMessageIdRef.current = assistantMessage.id;
      activeDiagnosticTraceIdRef.current = diagnosticTraceId;
      activeDiagnosticStartedAtRef.current = sendStartedAt;
      activeDiagnosticEventFlagsRef.current = {
        thinking: false,
        text: false,
        tool: false,
        generation: false,
        referenceImages: false,
      };
      activeApiImageAbortControllerRef.current = null;
      activeApiImageTurnRef.current = null;
      if (anticipatedImagePlaceholderId) {
        assistantMessageIdByPlaceholderRef.current.set(anticipatedImagePlaceholderId, assistantMessage.id);
        pendingImagePlaceholderIdsRef.current.add(anticipatedImagePlaceholderId);
      }
      setChat((current) => {
        const messages = [...current.messages, userMessage, assistantMessage];
        return syncActiveSession(
          current,
          anticipatedImagePlaceholderId
            ? appendAssistantImageGenerationStarted(messages, anticipatedImagePlaceholderId, assistantMessage.id)
            : messages
        );
      });
      if (anticipatedImagePlaceholderId) {
        const anticipatedReferenceImageIndexes = getCodexNumberedImageReferenceIndexes(normalizeCodexIntentText(rawRequestText));
        const anticipatedReferenceImageSize = getCodexSelectedImageReferenceSize(options?.attachments, anticipatedReferenceImageIndexes);
        const placeholderSize = codexPlaceholderSizeForSettings(options?.imageGenerationSettings, anticipatedReferenceImageSize);
        const event: CodexSidecarGenerationStartedEvent = {
          kind: "generationStarted",
          placeholderId: anticipatedImagePlaceholderId,
          x: 0,
          y: 0,
          w: placeholderSize.w,
          h: placeholderSize.h,
          diagnosticTraceId,
        };
        const handler = onImageGenerationStartedRef.current;
        if (handler) {
          void Promise.resolve(handler(event)).then(
            (placement) => {
              setChat((current) =>
                syncActiveSession(
                  current,
                  appendAssistantImageGenerationStarted(current.messages, anticipatedImagePlaceholderId, assistantMessage.id, placement)
                )
              );
            },
            () => undefined
          );
        }
      }

      if (imageExecutionMode === "api") {
        activeApiImageTurnRef.current = {
          assistantMessageId: assistantMessage.id,
          attachments: codexSidecarReferenceAttachments,
          imageGenerationSettings: options?.imageGenerationSettings,
          diagnosticTraceId,
          handled: false,
        };
      }

      try {
        const referencePrepareStartedAt = codexDiagnosticNow();
        const referenceImages = await prepareCodexReferenceImages(codexSidecarReferenceAttachments, diagnosticTraceId, {
          requireReadableReference: readableImageReferencesRequired,
        });
        logCodexDiagnosticDuration(diagnosticTraceId, "client.references.prepared", referencePrepareStartedAt, {
          requestedImageAttachments: sidecarImageAttachmentCount,
          preparedReferenceImages: referenceImages.length,
          readableImageReferencesRequired,
        });
        await startSession(undefined, diagnosticTraceId);
        const cursorStartedAt = codexDiagnosticNow();
        await primeEventCursor();
        logCodexDiagnosticDuration(diagnosticTraceId, "client.events.cursor_ready", cursorStartedAt);
        const sendRouteStartedAt = codexDiagnosticNow();
        logCodexDiagnostic(diagnosticTraceId, "client.sidecar_send.start", {
          referenceImages: referenceImages.length,
          imageExecutionMode,
          imageDeliveryMode,
        });
        await sendCodexSidecarMessage({
          projectId: effectiveProjectId,
          sessionId: activeSession.id,
          messageId: userMessage.id,
          text: requestText,
          referenceImages,
          anticipatedImagePlaceholderId,
          imageExecutionMode,
          imageDeliveryMode,
          imageReferencesRequired: readableImageReferencesRequired,
          diagnosticTraceId,
          ...(codexSidecarReferenceAttachments?.length ? { attachments: codexSidecarReferenceAttachments } : {}),
        });
        logCodexDiagnosticDuration(diagnosticTraceId, "client.sidecar_send.accepted", sendRouteStartedAt, {
          totalElapsedMs: codexDiagnosticNow() - sendStartedAt,
        });
        turnSubmittedRef.current = true;
        setStatus("running");
      } catch (sendError) {
        const message = errorMessageFromUnknown(sendError, "Failed to send Codex message.");
        logCodexDiagnosticDuration(diagnosticTraceId, "client.turn.failed_before_run", sendStartedAt, {
          error: message,
        });
        setIsSending(false);
        turnSubmittedRef.current = false;
        const targetMessageId = activeAssistantMessageIdRef.current;
        activeAssistantMessageIdRef.current = null;
        activeDiagnosticTraceIdRef.current = null;
        activeDiagnosticStartedAtRef.current = 0;
        activeApiImageTurnRef.current = null;
        activeApiImageAbortControllerRef.current = null;
        activeApiImageRunIdRef.current = null;
        if (anticipatedImagePlaceholderId) {
          pendingImagePlaceholderIdsRef.current.delete(anticipatedImagePlaceholderId);
          assistantMessageIdByPlaceholderRef.current.delete(anticipatedImagePlaceholderId);
        }
        setStatus("error");
        setError(message);
        setChat((current) =>
          syncActiveSession(
            current,
            anticipatedImagePlaceholderId
              ? markAssistantGeneratedImageFailed(appendAssistantText(current.messages, message, targetMessageId), anticipatedImagePlaceholderId, targetMessageId)
              : appendAssistantText(current.messages, message, targetMessageId)
          )
        );
      }
    },
    [activeSession, effectiveProjectId, primeEventCursor, startSession]
  );

  const refreshChatSessions = useCallback(async () => {
    await loadChat();
  }, [loadChat]);

  const interrupt = useCallback(async () => {
    const diagnosticTraceId = activeDiagnosticTraceIdRef.current;
    const diagnosticStartedAt = activeDiagnosticStartedAtRef.current;
    if (diagnosticTraceId) cancelledTurnTraceIdsRef.current.add(diagnosticTraceId);
    const activeApiImageRunId = activeApiImageRunIdRef.current;
    if (activeApiImageRunId) cancelledApiImageRunIdsRef.current.add(activeApiImageRunId);
    activeApiImageAbortControllerRef.current?.abort();
    const targetMessageId = activeAssistantMessageIdRef.current ?? findLatestActiveAssistantMessageId(chatRef.current.messages);
    const pendingPlaceholderIds = Array.from(pendingImagePlaceholderIdsRef.current);
    const placeholderTargets = new Map(assistantMessageIdByPlaceholderRef.current);
    setIsSending(false);
    turnSubmittedRef.current = false;
    activeAssistantMessageIdRef.current = null;
    activeDiagnosticTraceIdRef.current = null;
    activeDiagnosticStartedAtRef.current = 0;
    activeApiImageTurnRef.current = null;
    activeApiImageAbortControllerRef.current = null;
    activeApiImageRunIdRef.current = null;
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
    pendingImagePlaceholderIdsRef.current.clear();
    assistantMessageIdByPlaceholderRef.current.clear();
    setStatus("stopped");
    setError(null);
    logCodexDiagnosticDuration(diagnosticTraceId, "client.turn.interrupted", diagnosticStartedAt, {
      pendingPlaceholders: pendingPlaceholderIds.length,
    });
    setChat((current) => {
      if (!targetMessageId && pendingPlaceholderIds.length === 0) return current;
      const settledMessages = targetMessageId
        ? settleAssistantTerminalProcess(current.messages, targetMessageId, "cancelled", "Codex 已停止当前轮次。")
        : current.messages;
      const messagesWithFailedPlaceholders = pendingPlaceholderIds.reduce((messages, placeholderId) => {
        return settlePendingAssistantImagePlaceholder(messages, placeholderId, placeholderTargets.get(placeholderId) ?? targetMessageId);
      }, settledMessages);
      const next = syncActiveSession(
        current,
        targetMessageId ? removeEmptyAssistantMessage(messagesWithFailedPlaceholders, targetMessageId) : messagesWithFailedPlaceholders
      );
      chatRef.current = next;
      return next;
    });
    await interruptCodexSidecar(effectiveProjectId).catch(() => undefined);
  }, [effectiveProjectId]);

  const stopSession = useCallback(async () => {
    const diagnosticTraceId = activeDiagnosticTraceIdRef.current;
    const diagnosticStartedAt = activeDiagnosticStartedAtRef.current;
    if (diagnosticTraceId) cancelledTurnTraceIdsRef.current.add(diagnosticTraceId);
    const activeApiImageRunId = activeApiImageRunIdRef.current;
    if (activeApiImageRunId) cancelledApiImageRunIdsRef.current.add(activeApiImageRunId);
    setIsSending(false);
    turnSubmittedRef.current = false;
    activeApiImageAbortControllerRef.current?.abort();
    activeApiImageAbortControllerRef.current = null;
    activeApiImageRunIdRef.current = null;
    activeApiImageTurnRef.current = null;
    activeDiagnosticTraceIdRef.current = null;
    activeDiagnosticStartedAtRef.current = 0;
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
    cursorRef.current = -1;
    await stopCodexSidecarSession(effectiveProjectId).catch(() => undefined);
    setStatus("stopped");
    logCodexDiagnosticDuration(diagnosticTraceId, "client.session.stopped", diagnosticStartedAt);
  }, [effectiveProjectId]);

  const reconnect = useCallback(async (mode?: CodexSidecarConnectionMode) => {
    const targetMode = mode ?? connectionModeRef.current;
    if (mode) {
      await saveConnectionSettings({ mode });
    }
    await stopSession();
    const detected = await detect();
    if (!detected.version) return detected;
    await startSession(targetMode).catch((startError) => {
      setStatus("error");
      setError(startError instanceof Error ? startError.message : "Failed to start Codex session.");
    });
    return detected;
  }, [detect, saveConnectionSettings, startSession, stopSession]);

  const staleCodexShimEnoentError = isStaleCodexShimEnoentError(error, info);
  const effectiveError = staleCodexShimEnoentError ? null : error;
  const effectiveStatus = staleCodexShimEnoentError && status === "error" ? "available" : status;

  return {
    messages: chat.messages,
    chatSessions: chat.sessions,
    activeChatSessionId: chat.activeSessionId,
    activeThreadId: threadIdForConnectionMode(activeSession, connectionSettings?.mode ?? "default") || activeSession?.threadId || null,
    isSending,
    error: effectiveError,
    info,
    status: effectiveStatus,
    isDetecting,
    connectionSettings,
    connectionSettingsLoaded,
    codexModels,
    isTestingConnection,
    saveConnectionSettings,
    testIndependentConnection,
    detect,
    reconnect,
    refreshModels,
    stopSession,
    createChatSession,
    switchChatSession,
    deleteChatSession,
    refreshChatSessions,
    sendMessage,
    interrupt,
  };
}
