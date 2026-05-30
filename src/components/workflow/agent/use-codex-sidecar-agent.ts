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
  CodexSidecarConnectionTestResult,
  CodexSidecarPublicSettings,
} from "@/lib/codex-sidecar/codex-settings-types";
import { createEmptyAgentChatSession, deriveAgentChatSessionTitle } from "@/lib/workflow-agent/agent-chat-sessions";
import type { AgentImageGenerationSettings, AgentMessage } from "@/lib/workflow-agent/agent-types";
import { getWorkflowAsset } from "../workflow-storage";

type SendOptions = {
  requestMessage?: string;
  attachments?: AgentMessage["attachments"];
  imageGenerationSettings?: AgentImageGenerationSettings;
};

type CodexReferenceImagePayload = {
  id: string;
  label: string;
  dataUrl?: string;
  imageUrl?: string;
};

type CodexSidecarState = {
  activeSessionId: string;
  sessions: CodexSidecarChatSession[];
  messages: AgentMessage[];
};

type CodexSidecarSessionSnapshot = {
  projectId: string;
  sessionId: string;
  threadId: string;
  status: CodexSidecarStatus;
} | null;

type UseCodexSidecarAgentOptions = {
  projectId?: string;
  enabled: boolean;
  onImageGenerationStarted?: (
    event: CodexSidecarGenerationStartedEvent
  ) => Promise<CodexGeneratingImagePlacement | void> | CodexGeneratingImagePlacement | void;
  onImageGenerated?: (event: CodexSidecarGeneratedImageEvent) => Promise<CodexGeneratedImagePlacement | void> | CodexGeneratedImagePlacement | void;
};

type CodexGeneratingImagePlacement = {
  nodeId?: string;
};

type CodexGeneratedImagePlacement = {
  imageUrl?: string;
  imageName?: string;
  nodeId?: string;
  artifactId?: string;
};

const SAVE_DEBOUNCE_MS = 350;
const POLL_INTERVAL_MS = 500;
const MAX_CODEX_REFERENCE_IMAGES = 6;
const CODEX_IMAGE_GENERATING_TEXT = "\n\n正在生成图片...";
const CODEX_IMAGE_SETTING_RATIOS = ["1:1", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "16:9", "9:16", "21:9", "9:21"] as const;
const CODEX_IMAGE_SETTING_RESOLUTIONS = ["1k", "2k", "4k"] as const;
const CODEX_IMAGE_SETTING_QUALITIES = ["low", "medium", "high"] as const;
const CODEX_IMAGE_SETTING_MULTIPLIERS = ["1x", "2x", "4x", "8x"] as const;
const CODEX_TARGET_SIZE_BY_RESOLUTION_AND_RATIO: Record<
  (typeof CODEX_IMAGE_SETTING_RESOLUTIONS)[number],
  Record<(typeof CODEX_IMAGE_SETTING_RATIOS)[number], string>
> = {
  "1k": {
    "1:1": "1024x1024",
    "3:4": "768x1024",
    "4:3": "1024x768",
    "2:3": "768x1152",
    "3:2": "1152x768",
    "4:5": "1024x1280",
    "5:4": "1280x1024",
    "16:9": "1536x864",
    "9:16": "864x1536",
    "21:9": "1536x658",
    "9:21": "658x1536",
  },
  "2k": {
    "1:1": "2048x2048",
    "3:4": "1536x2048",
    "4:3": "2048x1536",
    "2:3": "1360x2048",
    "3:2": "2048x1360",
    "4:5": "1640x2048",
    "5:4": "2048x1640",
    "16:9": "2048x1152",
    "9:16": "1152x2048",
    "21:9": "2048x880",
    "9:21": "880x2048",
  },
  "4k": {
    "1:1": "2880x2880",
    "3:4": "2048x3072",
    "4:3": "3072x2048",
    "2:3": "2048x3072",
    "3:2": "3072x2048",
    "4:5": "2048x3072",
    "5:4": "3072x2048",
    "16:9": "3840x2160",
    "9:16": "2160x3840",
    "21:9": "3840x1648",
    "9:21": "1648x3840",
  },
};

function projectKey(projectId?: string) {
  return projectId?.trim() || "global";
}

function createMessageId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function createCodexImagePlaceholderId() {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `codex_placeholder_${Date.now()}_${randomId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function isLikelyCodexImageGenerationRequest(text: string, attachments?: AgentMessage["attachments"]) {
  const normalized = text.toLowerCase();
  const hasImageReference = (attachments ?? []).some((attachment) => attachment.type === "image");
  const includesAny = (terms: readonly string[]) => terms.some((term) => normalized.includes(term));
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
    "分镜",
    "脚本",
    "方案",
    "规范",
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
  const creativeVerbTerms = [
    "生成",
    "制作",
    "绘制",
    "设计",
    "创建",
    "generate",
    "create",
    "make",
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
    "logo",
    "icon",
    "character",
    "scene",
  ];
  const isPromptOnlyRequest = includesAny(promptOnlyTerms) && !includesAny(directGenerationWithPromptTerms);
  if (isPromptOnlyRequest) return false;

  const hasExplicitImageGeneration = includesAny(explicitImageGenerationTerms);
  if (hasExplicitImageGeneration) return true;

  const hasEditVerb = includesAny(editVerbTerms);
  const hasAnalysisOnlyIntent = includesAny(analysisOnlyTerms);
  const hasTextGenerationIntent = includesAny(textGenerationTerms);
  if (hasAnalysisOnlyIntent || hasTextGenerationIntent) return false;

  const hasImageTerm = includesAny(imageTerms);
  const hasVisualSubject = includesAny(visualSubjectTerms);
  const hasCreativeVerb = includesAny(creativeVerbTerms);
  return (hasCreativeVerb || hasEditVerb) && (hasImageReference || hasImageTerm || hasVisualSubject);
}

function includesOption<T extends readonly string[]>(options: T, value: unknown): value is T[number] {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function normalizeCodexImageGenerationSettings(settings?: AgentImageGenerationSettings) {
  const aspectRatio = includesOption(CODEX_IMAGE_SETTING_RATIOS, settings?.aspectRatio) ? settings.aspectRatio : "1:1";
  const resolution = includesOption(CODEX_IMAGE_SETTING_RESOLUTIONS, settings?.resolution) ? settings.resolution : "1k";
  const quality = includesOption(CODEX_IMAGE_SETTING_QUALITIES, settings?.quality) ? settings.quality : "medium";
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
    targetSize: CODEX_TARGET_SIZE_BY_RESOLUTION_AND_RATIO[resolution][aspectRatio],
  };
}

function buildCodexImageSettingsInstruction(settings?: AgentImageGenerationSettings) {
  const normalized = normalizeCodexImageGenerationSettings(settings);
  const lines = [
    "Minflow image generation preferences:",
    `- Aspect ratio: ${normalized.aspectRatio}.`,
    `- Target output size/resolution: ${normalized.resolution.toUpperCase()} (${normalized.targetSize}).`,
    `- Quality: ${normalized.quality}.`,
    `- Requested output count: ${normalized.count} image${normalized.count === 1 ? "" : "s"}.`,
    "Treat these as strict user requirements when you generate or edit images. Use attached Minflow reference images as visual references when present.",
  ];
  if (normalized.model) lines.splice(1, 0, `- Preferred image model: ${normalized.model}.`);
  return lines.join("\n");
}

function buildCodexRequestText(input: {
  text: string;
  attachments?: AgentMessage["attachments"];
  imageGenerationSettings?: AgentImageGenerationSettings;
}) {
  if (!isLikelyCodexImageGenerationRequest(input.text, input.attachments)) return input.text;

  return `${input.text}\n\n${buildCodexImageSettingsInstruction(input.imageGenerationSettings)}`;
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
    if (target?.role !== "assistant" || target.content.trim() || target.attachments?.length) return messages;
    return messages.filter((message) => message.id !== targetMessageId);
  }
  const tail = messages.at(-1);
  if (tail?.role !== "assistant" || tail.content.trim() || tail.attachments?.length) return messages;
  return messages.slice(0, -1);
}

function removeCodexImageGeneratingText(content: string) {
  return content.split(CODEX_IMAGE_GENERATING_TEXT).join("");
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
    next[index] = { ...message, attachments };
    return next;
  }
  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: "",
    createdAt: new Date().toISOString(),
    attachments: [attachment],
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

function appendAssistantGeneratedImage(
  messages: AgentMessage[],
  eventId: number,
  placement?: CodexGeneratedImagePlacement | void,
  targetMessageId?: string | null,
  placeholderId?: string | null
) {
  const attachment = placement?.imageUrl
    ? {
        id: codexImageAttachmentId(eventId),
        type: "image" as const,
        label: placement.imageName || "Codex 生成图",
        imageUrl: placement.imageUrl,
        status: "completed" as const,
        ...(placeholderId ? { placeholderId } : {}),
        ...(placement.artifactId ? { artifactId: placement.artifactId } : {}),
        ...(placement.nodeId ? { nodeId: placement.nodeId } : {}),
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
    next[index] = {
      ...message,
      content: removeCodexImageGeneratingText(message.content),
      ...(attachments?.length ? { attachments } : {}),
    };
    return next;
  }

  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: "",
    createdAt: new Date().toISOString(),
    ...(attachment ? { attachments: [attachment] } : {}),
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
  next[index] = { ...message, ...(attachments?.length ? { attachments } : {}) };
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
  const imageUrl = attachment.imageUrl?.trim() ?? "";
  const artifactId = attachment.artifactId?.trim() ?? "";
  if (!imageUrl && !artifactId) return null;
  if (imageUrl.startsWith("/api/asset-media/") || imageUrl.startsWith("/api/history-media/")) {
    return {
      id: attachment.id,
      label: attachment.label || "Image",
      imageUrl,
    } satisfies CodexReferenceImagePayload;
  }
  const dataUrl = imageUrl
    ? imageUrl.startsWith("data:image/")
      ? imageUrl
      : await fetch(imageUrl)
          .then((response) => {
            if (!response.ok) throw new Error("Failed to read Codex reference image.");
            return response.blob();
          })
          .then(blobToDataUrl)
    : await getWorkflowAsset(artifactId).then((asset) => {
        if (!asset?.blob || asset.kind !== "image") throw new Error("Failed to read Codex reference image.");
        return blobToDataUrl(asset.blob);
      });
  if (!dataUrl.startsWith("data:image/")) return null;
  return {
    id: attachment.id,
    label: attachment.label || "Image",
    dataUrl,
  } satisfies CodexReferenceImagePayload;
}

async function prepareCodexReferenceImages(attachments?: AgentMessage["attachments"]) {
  const imageAttachments = (attachments ?? []).filter((attachment) => attachment.type === "image").slice(0, MAX_CODEX_REFERENCE_IMAGES);
  const references = await Promise.all(imageAttachments.map(imageAttachmentToCodexReference));
  const preparedReferences = references.filter((reference): reference is CodexReferenceImagePayload => Boolean(reference));
  if (imageAttachments.length > 0 && preparedReferences.length === 0) {
    throw new Error("引用图片没有可读取的本地图片地址，请重新把图片复制或拖动到画布后再试。");
  }
  return preparedReferences;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : `Request failed: ${response.status}`;
    throw new Error(message);
  }
  return payload as T;
}

export function useCodexSidecarAgent({ projectId, enabled, onImageGenerationStarted, onImageGenerated }: UseCodexSidecarAgentOptions) {
  const effectiveProjectId = useMemo(() => projectKey(projectId), [projectId]);
  const [chat, setChat] = useState<CodexSidecarState>(() => createEmptyState());
  const [loadedProjectId, setLoadedProjectId] = useState("");
  const [info, setInfo] = useState<CodexSidecarInfo | null>(null);
  const [status, setStatus] = useState<CodexSidecarStatus>("idle");
  const [isDetecting, setIsDetecting] = useState(false);
  const [connectionSettings, setConnectionSettings] = useState<CodexSidecarPublicSettings | null>(null);
  const [connectionSettingsLoaded, setConnectionSettingsLoaded] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef(0);
  const startKeyRef = useRef("");
  const autoDetectKeyRef = useRef("");
  const onImageGenerationStartedRef = useRef(onImageGenerationStarted);
  const onImageGeneratedRef = useRef(onImageGenerated);
  const handledImageEventIdsRef = useRef(new Set<number>());
  const chatRef = useRef(chat);
  const connectionModeRef = useRef<CodexSidecarConnectionMode>("default");
  const activeAssistantMessageIdRef = useRef<string | null>(null);
  const assistantMessageIdByPlaceholderRef = useRef(new Map<string, string>());
  const pendingImagePlaceholderIdsRef = useRef(new Set<string>());
  const turnSubmittedRef = useRef(false);

  useEffect(() => {
    onImageGenerationStartedRef.current = onImageGenerationStarted;
    onImageGeneratedRef.current = onImageGenerated;
  }, [onImageGenerated, onImageGenerationStarted]);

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
    const payload = await fetchJson<{ codexChat: CodexSidecarChatFile }>(
      `/api/canvas-projects/${encodeURIComponent(effectiveProjectId)}/codex-agent-chat`
    );
    setChat(normalizeState(payload.codexChat));
    setLoadedProjectId(effectiveProjectId);
    cursorRef.current = -1;
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
  }, [effectiveProjectId]);

  const saveChat = useCallback(
    async (nextChat: CodexSidecarState) => {
      if (loadedProjectId !== effectiveProjectId) return;
      await fetchJson<{ codexChat: CodexSidecarChatFile }>(
        `/api/canvas-projects/${encodeURIComponent(effectiveProjectId)}/codex-agent-chat`,
        {
          method: "PUT",
          body: JSON.stringify({
            codexChat: {
              version: 1,
              projectId: effectiveProjectId,
              updatedAt: new Date().toISOString(),
              activeSessionId: nextChat.activeSessionId,
              sessions: nextChat.sessions,
              messages: nextChat.messages,
            },
          }),
        }
      );
    },
    [effectiveProjectId, loadedProjectId]
  );

  const loadConnectionSettings = useCallback(async () => {
    try {
      const payload = await fetchJson<{ settings: CodexSidecarPublicSettings }>("/api/codex-sidecar/settings");
      setConnectionSettings(payload.settings);
      setConnectionSettingsLoaded(true);
      return payload.settings;
    } catch (settingsError) {
      setConnectionSettingsLoaded(true);
      setError(settingsError instanceof Error ? settingsError.message : "Failed to load Codex connection settings.");
      return null;
    }
  }, []);

  const saveConnectionSettings = useCallback(
    async (input: {
      mode?: CodexSidecarConnectionMode;
      independent?: { baseUrl?: string; apiKey?: string; model?: string; clearApiKey?: boolean };
    }) => {
      const payload = await fetchJson<{ settings: CodexSidecarPublicSettings }>("/api/codex-sidecar/settings", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setConnectionSettings(payload.settings);
      setConnectionSettingsLoaded(true);
      return payload.settings;
    },
    []
  );

  const testIndependentConnection = useCallback(async (input: { baseUrl: string; apiKey?: string; model: string }) => {
    setIsTestingConnection(true);
    try {
      const payload = await fetchJson<{
        result: CodexSidecarConnectionTestResult;
        settings?: CodexSidecarPublicSettings;
      }>("/api/codex-sidecar/settings/test", {
        method: "POST",
        body: JSON.stringify(input),
      });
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
      const payload = await fetchJson<{ info: CodexSidecarInfo }>("/api/codex-sidecar/detect");
      setInfo(payload.info);
      setError(payload.info.error && !payload.info.version ? payload.info.error : null);
      setStatus(payload.info.version ? "available" : payload.info.found && payload.info.error ? "error" : "missing");
      return payload.info;
    } catch (detectError) {
      const message = detectError instanceof Error ? detectError.message : "Failed to detect Codex CLI.";
      setError(message);
      setStatus("error");
      return { found: false, path: null, version: null, error: message };
    } finally {
      setIsDetecting(false);
    }
  }, []);

  const startSession = useCallback(async (modeOverride?: CodexSidecarConnectionMode) => {
    if (!enabled || loadedProjectId !== effectiveProjectId || !activeSession || !connectionSettingsLoaded) return;
    const mode = modeOverride ?? connectionModeRef.current;
    const threadId = threadIdForConnectionMode(activeSession, mode);
    const startKey = `${effectiveProjectId}:${activeSession.id}:${mode}:${threadId}`;
    if (startKeyRef.current === startKey) return;
    setStatus("starting");
    setError(null);
    const payload = await fetchJson<{ session: { threadId: string; status: CodexSidecarStatus } }>("/api/codex-sidecar/session", {
      method: "POST",
      body: JSON.stringify({
        projectId: effectiveProjectId,
        sessionId: activeSession.id,
        threadId: threadId || null,
      }),
    });
    startKeyRef.current = `${effectiveProjectId}:${activeSession.id}:${mode}:${payload.session.threadId}`;
    setStatus(payload.session.status === "running" ? "running" : "ready");
    setChat((current) =>
      current.activeSessionId === activeSession.id
        ? syncActiveSession(current, current.messages, threadPatchForConnectionMode(activeSession, mode, payload.session.threadId))
        : current
    );
  }, [activeSession, connectionSettingsLoaded, effectiveProjectId, enabled, loadedProjectId]);

  const handleEvents = useCallback((events: CodexSidecarEventEnvelope[]) => {
    if (events.length === 0) return;
    setChat((current) => {
      let next = current;
      for (const envelope of events) {
        if (envelope.sessionId !== next.activeSessionId) continue;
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
            next = syncActiveSession(next, appendAssistantText(next.messages, envelope.event.text, activeAssistantMessageIdRef.current));
            break;
          default:
            break;
        }
      }
      return next;
    });

    for (const envelope of events) {
      const isActiveSessionEvent = envelope.sessionId === chatRef.current.activeSessionId;
      switch (envelope.event.kind) {
        case "generationStarted": {
          if (!isActiveSessionEvent) break;
          const event = envelope.event;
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
          const event = envelope.event;
          if (handledImageEventIdsRef.current.has(envelope.id)) break;
          if (hasCodexImageAttachment(chatRef.current.messages, envelope.id, event.placeholderId)) break;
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
          if (pendingImagePlaceholderIdsRef.current.size > 0) {
            const pendingPlaceholderIds = Array.from(pendingImagePlaceholderIdsRef.current);
            const fallbackMessageId = activeAssistantMessageIdRef.current;
            setChat((current) => {
              const nextMessages = pendingPlaceholderIds.reduce((messages, placeholderId) => {
                return markAssistantGeneratedImageFailed(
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
          setStatus(envelope.event.status === "completed" ? "ready" : "error");
          setError(envelope.event.error ?? null);
          break;
        case "error":
          setIsSending(false);
          turnSubmittedRef.current = false;
          activeAssistantMessageIdRef.current = null;
          setStatus("error");
          setError(envelope.event.message);
          break;
        case "sessionComplete":
          setIsSending(false);
          turnSubmittedRef.current = false;
          activeAssistantMessageIdRef.current = null;
          setStatus(envelope.event.ok ? "stopped" : "error");
          setError(envelope.event.ok ? null : envelope.event.message);
          break;
        case "status":
          setStatus(envelope.event.state === "running" ? "running" : "ready");
          break;
        default:
          break;
      }
    }
  }, []);

  const pollEvents = useCallback(async () => {
    const payload = await fetchJson<{ events: CodexSidecarEventEnvelope[]; cursor: number; session: CodexSidecarSessionSnapshot }>(
      `/api/codex-sidecar/events?projectId=${encodeURIComponent(effectiveProjectId)}&cursor=${cursorRef.current}`
    );
    cursorRef.current = payload.cursor;
    handleEvents(payload.events);
    const snapshotStatus = payload.session?.status ?? null;
    if (payload.events.length === 0 && snapshotStatus) {
      setStatus((current) => (current === "running" || current === "starting" || snapshotStatus === "running" ? snapshotStatus : current));
      if (snapshotStatus === "ready" || snapshotStatus === "stopped") setError(null);
    }
    if (payload.events.length === 0 && isSending && turnSubmittedRef.current && (!snapshotStatus || isSettledCodexRuntimeStatus(snapshotStatus))) {
      if (!snapshotStatus || snapshotStatus === "ready" || snapshotStatus === "stopped") {
        setIsSending(false);
        turnSubmittedRef.current = false;
        const targetMessageId = activeAssistantMessageIdRef.current;
        activeAssistantMessageIdRef.current = null;
        setStatus(snapshotStatus ?? "stopped");
        setChat((current) => syncActiveSession(current, removeEmptyAssistantMessage(current.messages, targetMessageId)));
      } else if (snapshotStatus === "error") {
        setIsSending(false);
        turnSubmittedRef.current = false;
        const targetMessageId = activeAssistantMessageIdRef.current;
        activeAssistantMessageIdRef.current = null;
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
    const payload = await fetchJson<{ cursor: number }>(
      `/api/codex-sidecar/events?projectId=${encodeURIComponent(effectiveProjectId)}&cursor=-1`
    );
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
      const requestText = buildCodexRequestText({
        text: rawRequestText,
        attachments: options?.attachments,
        imageGenerationSettings: options?.imageGenerationSettings,
      });
      turnSubmittedRef.current = false;
      setIsSending(true);
      setError(null);
      const anticipatedImagePlaceholderId = isLikelyCodexImageGenerationRequest(rawRequestText, options?.attachments)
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
      };
      activeAssistantMessageIdRef.current = assistantMessage.id;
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
        const event: CodexSidecarGenerationStartedEvent = {
          kind: "generationStarted",
          placeholderId: anticipatedImagePlaceholderId,
          x: 0,
          y: 0,
          w: 320,
          h: 320,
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

      try {
        const referenceImages = await prepareCodexReferenceImages(options?.attachments);
        await startSession();
        await primeEventCursor();
        await fetchJson("/api/codex-sidecar/send", {
          method: "POST",
          body: JSON.stringify({
            projectId: effectiveProjectId,
            sessionId: activeSession.id,
            messageId: userMessage.id,
            text: requestText,
            referenceImages,
            anticipatedImagePlaceholderId,
            ...(options?.attachments?.length ? { attachments: options.attachments } : {}),
          }),
        });
        turnSubmittedRef.current = true;
        setStatus("running");
      } catch (sendError) {
        const message = sendError instanceof Error ? sendError.message : "Failed to send Codex message.";
        setIsSending(false);
        turnSubmittedRef.current = false;
        const targetMessageId = activeAssistantMessageIdRef.current;
        activeAssistantMessageIdRef.current = null;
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
    setIsSending(false);
    turnSubmittedRef.current = false;
    await fetchJson("/api/codex-sidecar/interrupt", {
      method: "POST",
      body: JSON.stringify({ projectId: effectiveProjectId }),
    }).catch(() => undefined);
  }, [effectiveProjectId]);

  const stopSession = useCallback(async () => {
    setIsSending(false);
    turnSubmittedRef.current = false;
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
    await fetchJson("/api/codex-sidecar/session", {
      method: "DELETE",
      body: JSON.stringify({ projectId: effectiveProjectId }),
    }).catch(() => undefined);
    setStatus("stopped");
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

  return {
    messages: chat.messages,
    chatSessions: chat.sessions,
    activeChatSessionId: chat.activeSessionId,
    activeThreadId: threadIdForConnectionMode(activeSession, connectionSettings?.mode ?? "default") || activeSession?.threadId || null,
    isSending,
    error,
    info,
    status,
    isDetecting,
    connectionSettings,
    connectionSettingsLoaded,
    isTestingConnection,
    saveConnectionSettings,
    testIndependentConnection,
    detect,
    reconnect,
    stopSession,
    createChatSession,
    switchChatSession,
    deleteChatSession,
    refreshChatSessions,
    sendMessage,
    interrupt,
  };
}
