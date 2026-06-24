"use client";

import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createWorkflowAssetObjectUrl, getWorkflowAsset } from "../workflow-storage";
import type { AgentMessage, AgentMessageProcessBlock } from "./agent-types";

type AgentMessageAttachment = NonNullable<AgentMessage["attachments"]>[number];

type AgentMessageListProps = {
  messages: AgentMessage[];
  isSending: boolean;
  onImageAttachmentClick?: (attachment: AgentMessageAttachment) => void;
  onImageAttachmentReferenceClick?: (attachment: AgentMessageAttachment) => void;
};

type MessageFeedback = "up" | "down";
type MessageActionKind = "adjust" | MessageFeedback;
type MessageActionNotice = {
  messageId: string;
  kind: MessageActionKind;
  text: string;
};

type ProcessDisplayRow =
  | {
      id: string;
      type: "thinking";
      status: "running" | "done";
      label: string;
      detail?: string | null;
      text: string;
      active: boolean;
    }
  | {
      id: string;
      type: "row";
      status: "running" | "done" | "error" | "cancelled";
      label: string;
      detail?: string | null;
      result?: string | null;
      steps?: Array<{ step: string; status: string }>;
      defaultExpanded?: boolean;
    }
  | {
      id: string;
      type: "note";
      status: "done" | "error";
      level: "info" | "warn" | "error";
      label: string;
      detail?: string | null;
    };

const PHRASE_ROTATE_MS = 12_000;
const CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX = "MINFLOW_PROCESS_FINAL_IMAGE_PROMPT:";
const GENERAL_STREAMING_PHRASES = [
  "正在思考…",
  "正在整理回复…",
  "正在处理请求…",
  "正在检查上下文…",
] as const;
const IMAGE_STREAMING_PHRASES = [
  "正在生成图片…",
  "正在处理图片…",
  "正在等待图片结果…",
] as const;
const MAX_PROCESS_VISIBLE_ROWS = 14;

function formatMessageTime(value: string | number) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatProcessDuration(durationMs: number) {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  if (totalSeconds < 60) return `${totalSeconds}秒`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds > 0 ? `${minutes}分${seconds}秒` : `${minutes}分`;
}

function AgentImageAttachmentCards({
  attachments,
  onImageAttachmentClick,
}: {
  attachments: AgentMessage["attachments"];
  onImageAttachmentClick?: (attachment: AgentMessageAttachment) => void;
}) {
  const imageAttachments = useMemo(
    () => (attachments ?? []).filter((attachment) => attachment.type === "image"),
    [attachments]
  );
  const artifactIds = useMemo(
    () =>
      Array.from(
        new Set(
          imageAttachments
            .filter((attachment) => !attachment.imageUrl && attachment.artifactId)
            .map((attachment) => attachment.artifactId as string)
        )
      ),
    [imageAttachments]
  );
  const [artifactUrls, setArtifactUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    async function loadArtifactThumbnails() {
      const entries = await Promise.all(
        artifactIds.map(async (artifactId) => {
          const asset = await getWorkflowAsset(artifactId).catch(() => null);
          if (!asset) return null;
          const url = createWorkflowAssetObjectUrl(asset);
          createdUrls.push(url);
          return [artifactId, url] as const;
        })
      );
      if (cancelled) {
        createdUrls.forEach((url) => URL.revokeObjectURL(url));
        return;
      }
      setArtifactUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => Boolean(entry))));
    }

    if (artifactIds.length > 0) {
      void loadArtifactThumbnails();
    }

    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [artifactIds]);

  if (imageAttachments.length === 0) return null;
  const carousel = imageAttachments.length > 1;

  return (
    <div className={carousel ? "mt-2 overflow-x-auto pb-1" : "mt-2 space-y-1"}>
      <div className={carousel ? "flex w-max max-w-full gap-2 pr-1" : "space-y-1"}>
        {imageAttachments.map((attachment) => {
        const artifactUrl = attachment.artifactId && artifactIds.includes(attachment.artifactId) ? artifactUrls[attachment.artifactId] : undefined;
        const thumbnailUrl = attachment.imageUrl || artifactUrl;
        const isGenerating = attachment.status === "generating" && !thumbnailUrl;
        const isFailed = attachment.status === "failed";
        const statusText = isGenerating ? "正在生成图片..." : isFailed ? "生成失败" : "已生成 -> 在画布查看";
        const canFocus = Boolean(onImageAttachmentClick && (attachment.nodeId || attachment.placeholderId || attachment.artifactId || attachment.imageUrl));
        if (thumbnailUrl && !isFailed) {
          return (
            <button
              type="button"
              key={`image_card_${attachment.id}`}
              onClick={() => onImageAttachmentClick?.(attachment)}
              disabled={!canFocus}
              className="group mt-1 inline-block w-fit max-w-[180px] shrink-0 rounded-xl text-left transition disabled:cursor-default"
              title={canFocus ? "在画布中定位图片" : undefined}
            >
              <span className="inline-flex max-w-[180px] items-center justify-center overflow-hidden rounded-xl shadow-sm transition">
                {/* Preserve the generated image ratio instead of cropping it into a file-card square. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbnailUrl}
                  alt={attachment.label || "Codex 生成图"}
                  className="block max-h-[190px] max-w-[180px] rounded-xl object-contain"
                />
              </span>
              <span className="mt-1 block max-w-full truncate text-[11px] text-zinc-500 dark:text-zinc-500">
                {attachment.label || "Codex 生成图"} · 在画布查看
              </span>
            </button>
          );
        }
        const toneClass = isGenerating
          ? "border-zinc-200 border-dashed bg-zinc-50 text-zinc-500 enabled:hover:bg-zinc-50 dark:border-white/10 dark:bg-white/[0.035] dark:text-zinc-400"
          : isFailed
            ? "border-rose-200 bg-rose-50 text-rose-700 enabled:hover:bg-rose-100 dark:border-rose-300/20 dark:bg-rose-500/10 dark:text-rose-200"
            : "border-rose-200 bg-rose-50 text-rose-950 enabled:hover:border-rose-300 enabled:hover:bg-rose-100 dark:border-rose-300/20 dark:bg-rose-500/10 dark:text-rose-100 dark:enabled:hover:border-rose-200/40 dark:enabled:hover:bg-rose-500/15";

        return (
          <button
            type="button"
            key={`image_card_${attachment.id}`}
            onClick={() => onImageAttachmentClick?.(attachment)}
            disabled={!canFocus}
            className={`flex items-center gap-2 rounded-lg border p-1.5 text-left text-xs transition disabled:cursor-default ${carousel ? "w-[156px] shrink-0" : "max-w-[95%]"} ${toneClass}`}
            title={canFocus ? "在画布中定位图片" : undefined}
          >
            {thumbnailUrl ? (
              <span
                className="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-white/10 bg-zinc-900 bg-cover bg-center"
                style={{
                  backgroundImage: `url(${thumbnailUrl})`,
                }}
              />
            ) : isGenerating ? (
              <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-zinc-300/60 bg-zinc-100 dark:border-white/10 dark:bg-zinc-900">
                <span className="absolute inset-0 animate-pulse bg-gradient-to-r from-zinc-100 via-white to-zinc-200 dark:from-zinc-800 dark:via-zinc-700 dark:to-zinc-900" />
                <span className="absolute inset-y-0 -left-8 w-8 animate-[mf-codex-image-shimmer_1.15s_ease-in-out_infinite] bg-white/70 blur-md dark:bg-white/18" />
                <LoaderCircle className="relative h-3.5 w-3.5 animate-spin text-zinc-400" />
              </span>
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-white text-rose-500 dark:border-white/10 dark:bg-zinc-900 dark:text-rose-200">
                <ImageIcon className="h-4 w-4" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{attachment.label || "Codex 生成图"}</span>
              <span className="mt-0.5 block text-[11px] opacity-80">{statusText}</span>
            </span>
          </button>
        );
        })}
      </div>
    </div>
  );
}

function AgentMessageReferenceChip({
  attachment,
  onImageAttachmentReferenceClick,
}: {
  attachment: AgentMessageAttachment;
  onImageAttachmentReferenceClick?: (attachment: AgentMessageAttachment) => void;
}) {
  if (attachment.type !== "image") {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-1 text-[10px] leading-none text-zinc-300">
        <Sparkles className="h-3 w-3 shrink-0 text-[#9aff75]" />
        <span className="max-w-[150px] truncate">{attachment.label}</span>
      </span>
    );
  }

  const chipContent = (
    <>
      <span className="h-4 w-4 shrink-0 overflow-hidden rounded border border-black/15 bg-black/10 dark:border-white/10 dark:bg-black/20">
        {attachment.imageUrl ? (
          <span className="block h-full w-full bg-cover bg-center" style={{ backgroundImage: `url(${attachment.imageUrl})` }} />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-zinc-500 dark:text-zinc-400">
            <ImageIcon className="h-2.5 w-2.5" />
          </span>
        )}
      </span>
      <span className="min-w-0 truncate">{attachment.label || "Image"}</span>
    </>
  );

  if (!onImageAttachmentReferenceClick) {
    return (
      <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-black/15 bg-white px-1.5 py-1 text-[10px] leading-none text-zinc-700 shadow-sm dark:border-white/12 dark:bg-white/[0.05] dark:text-zinc-300">
        {chipContent}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onImageAttachmentReferenceClick(attachment)}
      className="inline-flex max-w-full items-center gap-1 rounded-md border border-black/15 bg-white px-1.5 py-1 text-[10px] leading-none text-zinc-700 shadow-sm transition hover:border-black/30 hover:bg-zinc-50 dark:border-white/12 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-white/25 dark:hover:bg-white/[0.09]"
      title="再次引用这张图片"
    >
      {chipContent}
    </button>
  );
}

type MessageContentPart =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "code";
      language: string;
      code: string;
    };

function looksLikeReusablePromptBlock(value: string) {
  const trimmed = value.trim();
  if (trimmed.length < 48) return false;
  if (/^(是否|要不要|需要我|你想|如果你想|我可以)/.test(trimmed)) return false;
  return true;
}

function splitPromptLikeText(text: string): MessageContentPart[] | null {
  const normalized = text.replace(/\r\n/g, "\n");
  const labelRegex = /(^|\n)([^\n]{0,48}(?:提示词|prompt)[^\n]{0,48}(?:[:：]|如下[:：]?|如下\s*)\s*)/gi;
  let match: RegExpExecArray | null;
  let bestMatch: RegExpExecArray | null = null;

  while ((match = labelRegex.exec(normalized)) !== null) {
    bestMatch = match;
  }

  if (!bestMatch) return null;
  if (/(核心|解释|作用|问题|分析|意思|含义)/.test(bestMatch[2])) return null;
  const splitIndex = bestMatch.index + bestMatch[1].length + bestMatch[2].length;
  const before = normalized.slice(0, splitIndex);
  const prompt = normalized.slice(splitIndex).trim();
  if (!looksLikeReusablePromptBlock(prompt)) return null;

  return [
    ...(before ? [{ type: "text" as const, text: before }] : []),
    { type: "code" as const, language: "prompt", code: prompt },
  ];
}

function pushTextPart(parts: MessageContentPart[], text: string) {
  if (!text) return;
  const promptParts = splitPromptLikeText(text);
  if (promptParts) {
    parts.push(...promptParts);
    return;
  }
  parts.push({ type: "text", text });
}

function parseMessageContentParts(content: string): MessageContentPart[] {
  const parts: MessageContentPart[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      pushTextPart(parts, content.slice(lastIndex, match.index));
    }
    parts.push({
      type: "code",
      language: match[1]?.trim() || "text",
      code: match[2] ?? "",
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    pushTextPart(parts, content.slice(lastIndex));
  }

  return parts.length > 0 ? parts : [{ type: "text", text: content }];
}

async function copyTextToClipboard(text: string) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  }
}

function CopyTextButton({
  text,
  className,
  ariaLabel = "复制",
}: {
  text: string;
  className?: string;
  ariaLabel?: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        void copyTextToClipboard(text).then((ok) => {
          if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }
        });
      }}
      className={
        className ??
        "mf-agent-copy-button inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
      }
      aria-label={ariaLabel}
      title="复制"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex = /(`[^`\n]+`|\*\*[^*\n]+?\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}_code_${match.index}`}
          className="mf-agent-inline-code rounded px-1 py-0.5 text-[12px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else {
      nodes.push(
        <strong key={`${keyPrefix}_bold_${match.index}`} className="mf-agent-assistant-strong font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function AssistantMarkdownText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const nodes: ReactNode[] = [];
  let paragraph: string[] = [];
  let index = 0;

  const flushParagraph = () => {
    const raw = paragraph.join("\n").trim();
    if (!raw) {
      paragraph = [];
      return;
    }
    const key = `p_${nodes.length}`;
    nodes.push(
      <p key={key} className="whitespace-pre-wrap break-words">
        {renderInlineMarkdown(raw, key)}
      </p>
    );
    paragraph = [];
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      index += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      const key = `h_${nodes.length}`;
      nodes.push(
        <div
          key={key}
          className={heading[1].length === 1 ? "mt-3 text-base font-semibold" : "mt-2 text-sm font-semibold"}
        >
          {renderInlineMarkdown(heading[2], key)}
        </div>
      );
      index += 1;
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*]\s+/, "").trim());
        index += 1;
      }
      nodes.push(
        <ul key={`ul_${nodes.length}`} className="list-disc space-y-1 pl-5">
          {items.map((item, itemIndex) => (
            <li key={`li_${itemIndex}`}>{renderInlineMarkdown(item, `ul_${nodes.length}_${itemIndex}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+[.)]\s+/, "").trim());
        index += 1;
      }
      nodes.push(
        <ol key={`ol_${nodes.length}`} className="list-decimal space-y-1 pl-5">
          {items.map((item, itemIndex) => (
            <li key={`oli_${itemIndex}`}>{renderInlineMarkdown(item, `ol_${nodes.length}_${itemIndex}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushParagraph();
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^>\s?/, ""));
        index += 1;
      }
      const key = `quote_${nodes.length}`;
      nodes.push(
        <blockquote
          key={key}
          className="mf-agent-blockquote border-l-2 pl-3"
        >
          {renderInlineMarkdown(quoteLines.join("\n").trim(), key)}
        </blockquote>
      );
      continue;
    }

    paragraph.push(line);
    index += 1;
  }

  flushParagraph();
  return <div className="space-y-2">{nodes}</div>;
}

function AssistantMessageContent({ content }: { content: string }) {
  const parts = useMemo(() => parseMessageContentParts(content), [content]);

  return (
    <div className="mf-agent-assistant-content max-w-[95%] text-[13px] leading-5 [overflow-wrap:anywhere]">
      {parts.map((part, index) => {
        if (part.type === "text") {
          if (!part.text) return null;
          return <AssistantMarkdownText key={`text_${index}`} text={part.text} />;
        }

        return (
          <div
            key={`code_${index}`}
            className="mf-agent-code-block my-2 overflow-hidden rounded-lg border shadow-sm"
          >
            <div className="mf-agent-code-header flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]">
              <span className="truncate">{part.language || "text"}</span>
              <CopyTextButton text={part.code.trim()} ariaLabel="复制代码块" />
            </div>
            <pre className="max-h-[320px] overflow-auto p-3 text-[12px] leading-5">
              <code>{part.code.trim()}</code>
            </pre>
          </div>
        );
      })}
    </div>
  );
}

function isImageGenerationToolName(name: string) {
  const normalized = name.toLowerCase().replace(/[\s_-]+/g, "");
  return normalized.includes("imagegeneration") || normalized.includes("生成图") || normalized.includes("生图");
}

function stripAnsiCodes(value: string) {
  return value
    .replace(/\u001b\[[0-9;]*m/g, "")
    .replace(/\[[0-9;]+m/g, "")
    .trim();
}

function shortPath(value: string) {
  const normalized = stripAnsiCodes(value).replace(/\\/g, "/");
  const referenceIndex = normalized.lastIndexOf("references/");
  if (referenceIndex >= 0) return normalized.slice(referenceIndex);
  const dataIndex = normalized.lastIndexOf(".minflow-data/");
  if (dataIndex >= 0) {
    const parts = normalized.slice(dataIndex).split("/").filter(Boolean);
    return parts.length > 3 ? `.../${parts.slice(-3).join("/")}` : parts.join("/");
  }
  const parts = normalized.split("/").filter(Boolean);
  return parts.slice(-2).join("/") || normalized;
}

function extractReferencePath(value: string | null | undefined) {
  return extractReferencePaths(value)[0] ?? null;
}

function extractReferencePaths(value: string | null | undefined): string[] {
  if (!value) return [];
  const normalized = stripAnsiCodes(value).replace(/\\/g, "/");
  return normalized.match(/references\/[^\s'",)]+/gi) ?? [];
}

function isReferenceReadBlock(block: AgentMessageProcessBlock) {
  if (block.type === "note") return extractReferencePaths(block.text);
  if (block.type !== "tool") return [];
  if (block.name.toLowerCase() !== "read" && block.name.toLowerCase() !== "imageview") return [];
  return extractReferencePaths(block.detail || block.result || "");
}

function isInternalCodexLog(text: string) {
  const clean = stripAnsiCodes(text).toLowerCase();
  return (
    clean.includes("codex_models_manager") ||
    clean.includes("codex_") ||
    (clean.includes("error") && clean.includes("2026-")) ||
    clean.includes("command timed out") ||
    clean.includes("timed out after") ||
    clean.includes("panic") ||
    clean.includes("traceback")
  );
}

function cleanToolDetail(name: string, detail: string | null | undefined) {
  const clean = stripAnsiCodes(detail ?? "").replace(/\s+/g, " ");
  if (!clean) return null;
  if (clean.startsWith("--- name:") || clean.includes('description: "Generate or edit raster images')) return null;
  if (isImageGenerationToolName(name)) return null;
  if (extractReferencePath(clean)) return shortPath(clean);
  if (/^[A-Z]:[\\/]/i.test(clean) || clean.includes(".minflow-data") || clean.includes("references/")) return shortPath(clean);
  return clean.length > 110 ? `${clean.slice(0, 110)}...` : clean;
}

function cleanToolResult(name: string, result: string | null | undefined) {
  const clean = stripAnsiCodes(result ?? "");
  if (!clean || isImageGenerationToolName(name) || isInternalCodexLog(clean)) return null;
  return clean.length > 2000 ? `${clean.slice(0, 2000)}...` : clean;
}

function summarizeToolResult(result: string | null | undefined) {
  const clean = stripAnsiCodes(result ?? "").replace(/\s+/g, " ");
  if (!clean) return null;
  return clean.length > 110 ? `${clean.slice(0, 110)}...` : clean;
}

function cleanToolName(name: string) {
  if (isImageGenerationToolName(name)) return "生成图片";
  if (name.toLowerCase() === "imageview") return "Read";
  return name || "Tool";
}

function appendReferenceRow(rows: ProcessDisplayRow[], referenceCounts: Map<string, number>, sequence: number) {
  if (referenceCounts.size === 0) return;
  const entries = Array.from(referenceCounts.entries());
  const totalReads = entries.reduce((sum, [, count]) => sum + count, 0);
  const label = `读取参考图 ${entries.length} 张`;
  const detail =
    entries.length === 1
      ? `${shortPath(entries[0][0])}${totalReads > 1 ? ` · 读取 ${totalReads} 次` : ""}`
      : `共读取 ${totalReads} 次`;
  rows.push({
    id: `reference-images-${sequence}`,
    type: "row",
    status: "done",
    label,
    detail,
  });
}

function appendInternalLogRow(rows: ProcessDisplayRow[], count: number) {
  if (count <= 0) return;
  void rows;
}

function parseFinalImagePromptProcessNote(text: string) {
  const clean = stripAnsiCodes(text);
  if (!clean.startsWith(CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX)) return null;
  const body = clean.slice(CODEX_FINAL_IMAGE_PROMPT_PROCESS_PREFIX.length).trimStart();
  const lines = body.split(/\r?\n/);
  let count = 1;
  let references = 0;
  let promptStartIndex = 0;

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    if (!trimmed) {
      promptStartIndex = index + 1;
      break;
    }
    const countMatch = /^count=(\d+)$/i.exec(trimmed);
    if (countMatch) {
      count = Math.max(1, Number.parseInt(countMatch[1] ?? "1", 10) || 1);
      promptStartIndex = index + 1;
      continue;
    }
    const referencesMatch = /^references=(\d+)$/i.exec(trimmed);
    if (referencesMatch) {
      references = Math.max(0, Number.parseInt(referencesMatch[1] ?? "0", 10) || 0);
      promptStartIndex = index + 1;
      continue;
    }
    break;
  }

  const prompt = lines.slice(promptStartIndex).join("\n").trim();
  if (!prompt) return null;
  const detailParts = [`${count} 张图`];
  if (references > 0) detailParts.push(`参考图 ${references} 张`);
  return {
    prompt,
    detail: detailParts.join(" · "),
  };
}

function normalizePlanStepStatus(status: string) {
  const normalized = status.toLowerCase().replace(/[\s_-]+/g, "");
  if (normalized.includes("completed") || normalized.includes("done") || normalized.includes("success")) return "completed";
  if (normalized.includes("running") || normalized.includes("inprogress") || normalized.includes("active")) return "running";
  if (normalized.includes("failed") || normalized.includes("error") || normalized.includes("blocked")) return "failed";
  if (normalized.includes("skipped") || normalized.includes("cancelled")) return "skipped";
  return "pending";
}

function formatPlanStepStatus(status: string) {
  switch (normalizePlanStepStatus(status)) {
    case "completed":
      return "完成";
    case "running":
      return "进行中";
    case "failed":
      return "失败";
    case "skipped":
      return "跳过";
    default:
      return "等待";
  }
}

function countCompletedPlanSteps(steps: Array<{ step: string; status: string }>) {
  return steps.filter((step) => normalizePlanStepStatus(step.status) === "completed").length;
}

function isPlanProcessRow(row: ProcessDisplayRow): row is Extract<ProcessDisplayRow, { type: "row" }> {
  return row.type === "row" && row.label === "计划更新";
}

function compactProcessRows(rows: ProcessDisplayRow[]) {
  if (rows.length <= MAX_PROCESS_VISIBLE_ROWS) return rows;
  const headCount = 4;
  const tailCount = MAX_PROCESS_VISIBLE_ROWS - headCount - 1;
  const hiddenCount = Math.max(0, rows.length - headCount - tailCount);
  return [
    ...rows.slice(0, headCount),
    {
      id: "process-omitted",
      type: "note" as const,
      status: "done" as const,
      level: "info" as const,
      label: `已折叠 ${hiddenCount} 条中间过程`,
      detail: null,
    },
    ...rows.slice(-tailCount),
  ];
}

function buildProcessRows(
  blocks: AgentMessageProcessBlock[],
  now: number,
  options?: { compact?: boolean }
): ProcessDisplayRow[] {
  const rows: ProcessDisplayRow[] = [];
  const referenceCounts = new Map<string, number>();
  const seenThinkingText = new Set<string>();
  let referenceInserted = false;
  let referenceRowSequence = 0;
  let internalLogCount = 0;
  let internalLogInserted = false;

  const flushReferences = () => {
    appendReferenceRow(rows, referenceCounts, referenceRowSequence);
    referenceRowSequence += 1;
    referenceCounts.clear();
  };
  const flushInternalLogs = () => {
    appendInternalLogRow(rows, internalLogCount);
    internalLogCount = 0;
  };

  for (const block of blocks) {
    const referencePaths = isReferenceReadBlock(block);
    if (referencePaths?.length) {
      referencePaths.forEach((referencePath) => {
        referenceCounts.set(referencePath, (referenceCounts.get(referencePath) ?? 0) + 1);
      });
      referenceInserted = true;
      continue;
    }

    if (referenceInserted && referenceCounts.size > 0) flushReferences();

    if (block.type === "note") {
      const finalImagePrompt = parseFinalImagePromptProcessNote(block.text);
      if (finalImagePrompt) {
        if (referenceCounts.size > 0) flushReferences();
        if (internalLogCount > 0) flushInternalLogs();
        rows.push({
          id: block.id,
          type: "row",
          status: "done",
          label: "最终生图提示词",
          detail: finalImagePrompt.detail,
          result: finalImagePrompt.prompt,
          defaultExpanded: true,
        });
        continue;
      }

      if (isInternalCodexLog(block.text)) {
        internalLogCount += 1;
        internalLogInserted = true;
        continue;
      }
    }

    if (internalLogInserted && internalLogCount > 0) flushInternalLogs();

    if (block.type === "thinking") {
      const duration = block.active ? now - (block.startedAt ?? now) : block.durationMs ?? 0;
      const cleanText = stripAnsiCodes(block.text);
      const hasText = Boolean(cleanText.trim());
      if (!block.active && !hasText && duration < 1000) continue;

      const textSignature = cleanText.replace(/\s+/g, " ").trim().slice(0, 220).toLowerCase();
      if (textSignature && seenThinkingText.has(textSignature)) continue;
      if (textSignature) seenThinkingText.add(textSignature);

      rows.push({
        id: block.id,
        type: "thinking",
        status: block.active ? "running" : "done",
        label: block.active ? "思考中…" : "已思考",
        detail: duration > 0 ? formatProcessDuration(duration) : null,
        text: cleanText,
        active: block.active,
      });
      continue;
    }

    if (block.type === "tool") {
      const result = cleanToolResult(block.name, block.result);
      const detail = cleanToolDetail(block.name, block.detail) ?? summarizeToolResult(result);
      rows.push({
        id: block.id,
        type: "row",
        status:
          block.status === "running"
            ? "running"
            : block.status === "error"
              ? "error"
              : block.status === "cancelled"
                ? "cancelled"
                : "done",
        label: cleanToolName(block.name),
        detail,
        result,
      });
      continue;
    }

    if (block.type === "plan") {
      const completed = countCompletedPlanSteps(block.steps);
      const total = block.steps.length;
      rows.push({
        id: block.id,
        type: "row",
        status: "done",
        label: "计划更新",
        detail: total > 0 ? `${completed}/${total}` : block.explanation ?? null,
        steps: block.steps,
      });
      continue;
    }

    const cleanText = stripAnsiCodes(block.text);
    rows.push({
      id: block.id,
      type: "note",
      status: block.level === "error" ? "error" : "done",
      level: block.level,
      label: block.level === "info" ? cleanText : "提醒",
      detail: block.level === "info" ? null : cleanText,
    });
  }

  if (referenceCounts.size > 0) flushReferences();
  if (internalLogCount > 0) flushInternalLogs();
  return options?.compact === false ? rows : compactProcessRows(rows);
}

function isActiveProcessBlock(block: AgentMessageProcessBlock) {
  return (block.type === "thinking" && block.active) || (block.type === "tool" && block.status === "running");
}

function getProcessStartedAt(message: AgentMessage, now: number) {
  if (message.processMeta?.startedAt) return message.processMeta.startedAt;
  const firstThinking = message.processBlocks?.find((block) => block.type === "thinking" && block.startedAt);
  if (firstThinking?.type === "thinking" && firstThinking.startedAt) return firstThinking.startedAt;
  const createdAt = new Date(message.createdAt).getTime();
  return Number.isFinite(createdAt) ? createdAt : now;
}

function getProcessCompletedAt(message: AgentMessage, now: number) {
  if (messageHasActiveProcess(message)) return now;
  if (message.processMeta?.completedAt) return message.processMeta.completedAt;

  const inferredTimes = (message.processBlocks ?? [])
    .map((block) => {
      if (block.type !== "thinking" || !block.startedAt) return null;
      return block.startedAt + (block.durationMs ?? 0);
    })
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  if (inferredTimes.length > 0) return Math.max(...inferredTimes);

  const createdAt = new Date(message.createdAt).getTime();
  if (Number.isFinite(createdAt)) return createdAt;
  return getProcessStartedAt(message, now);
}

function getVisibleMessageTime(message: AgentMessage, isCodexProcessMessage: boolean) {
  if (isCodexProcessMessage && message.processMeta?.completedAt) {
    return formatMessageTime(message.processMeta.completedAt);
  }
  return formatMessageTime(message.createdAt);
}

function hasGeneratingImageAttachment(message: AgentMessage) {
  return Boolean(message.attachments?.some((attachment) => attachment.type === "image" && attachment.status === "generating"));
}

function hasCodexProcessActivity(message: AgentMessage) {
  return Boolean(message.processMeta || message.processBlocks?.length || message.attachments?.some((attachment) => attachment.type === "image" && attachment.placeholderId));
}

function messageHasActiveProcess(message: AgentMessage) {
  return Boolean(
    message.processBlocks?.some(isActiveProcessBlock) ||
      hasGeneratingImageAttachment(message) ||
      (message.processMeta?.startedAt && !message.processMeta.completedAt)
  );
}

function processActivityCount(message: AgentMessage) {
  const imageActivity = message.attachments?.filter((attachment) => attachment.type === "image" && attachment.placeholderId).length ?? 0;
  const metaActivity = message.processMeta?.startedAt ? 1 : 0;
  return (message.processBlocks?.length ?? 0) + imageActivity + metaActivity;
}

function pickStreamingPhrase(pool: readonly string[], seed: number) {
  const index = ((seed % pool.length) + pool.length) % pool.length;
  return pool[index] ?? pool[0] ?? "Codex 正在处理…";
}

function countProcessImages(message: AgentMessage) {
  const imageAttachments = message.attachments?.filter((attachment) => attachment.type === "image") ?? [];
  if (imageAttachments.length > 0) {
    return imageAttachments.filter((attachment) => attachment.status !== "failed").length;
  }
  return message.processBlocks?.filter((block) => block.type === "tool" && isImageGenerationToolName(block.name)).length ?? 0;
}

function buildProcessSummary(message: AgentMessage, now: number) {
  const blocks = message.processBlocks ?? [];
  const rows = buildProcessRows(blocks, now, { compact: false });
  const active = messageHasActiveProcess(message);
  const startedAt = getProcessStartedAt(message, now);
  const completedAt = getProcessCompletedAt(message, now);
  const durationMs = Math.max(0, completedAt - startedAt);
  const parts = [active ? `处理中 ${formatProcessDuration(durationMs)}` : `已处理 ${formatProcessDuration(durationMs)}`];
  const thinkingCount = rows.filter((row) => row.type === "thinking").length;
  const planRows = rows.filter(isPlanProcessRow);
  const planSteps = planRows.flatMap((row) => row.steps ?? []);
  const finalPromptCount = rows.filter((row) => row.type === "row" && row.label === "最终生图提示词").length;
  const toolCount = rows.filter(
    (row) =>
      row.type === "row" &&
      !row.id.startsWith("reference-images") &&
      row.label !== "生成图片" &&
      row.label !== "计划更新" &&
      row.label !== "最终生图提示词"
  ).length;
  const imageCount = countProcessImages(message);
  const referenceRow = rows.find((row) => row.type === "row" && row.id.startsWith("reference-images"));
  const cancelledCount = rows.filter((row) => row.type === "row" && row.status === "cancelled").length;
  const warningCount = rows.filter((row) => row.type === "note" && row.level !== "info").length;

  if (thinkingCount > 0) parts.push(`思考 ${thinkingCount} 次`);
  if (planRows.length > 0) parts.push(planSteps.length > 0 ? `计划 ${countCompletedPlanSteps(planSteps)}/${planSteps.length}` : "计划已更新");
  if (finalPromptCount > 0) parts.push("提示词已整理");
  if (referenceRow) parts.push(referenceRow.label);
  if (toolCount > 0) parts.push(`调用 ${toolCount} 个工具`);
  if (imageCount > 0) parts.push(`生成 ${imageCount} 张图`);
  if (cancelledCount > 0) parts.push(`已取消 ${cancelledCount} 个工具`);
  if (warningCount > 0) parts.push(`提醒 ${warningCount} 条`);
  return parts.join(" · ");
}

function ProcessStatusDot({ active, tone = "neutral" }: { active?: boolean; tone?: "neutral" | "success" | "warn" | "error" }) {
  const toneClass =
    tone === "error"
      ? "bg-rose-500"
      : tone === "warn"
        ? "bg-amber-500"
        : tone === "success"
          ? "bg-emerald-500 dark:bg-[#9aff75]"
          : "bg-zinc-400 dark:bg-zinc-500";
  return <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${toneClass} ${active ? "animate-pulse" : ""}`} />;
}

function AgentProcessBlocks({ message, now }: { message: AgentMessage; now: number }) {
  const blocks = Array.isArray(message.processBlocks) ? message.processBlocks : [];
  const rows = buildProcessRows(blocks, now);
  const hasProcessMeta = Boolean(message.processMeta?.startedAt);
  const [expandedById, setExpandedById] = useState<Record<string, boolean>>({});
  const [manualCollapseState, setManualCollapseState] = useState<{ key: string; value: boolean } | null>(null);
  const active = messageHasActiveProcess(message);
  const defaultCollapsed = active ? false : (message.processMeta?.collapsed ?? true);
  const collapseKey = `${message.id}:${active ? "active" : getProcessCompletedAt(message, now)}`;
  const manualCollapsed = manualCollapseState?.key === collapseKey ? manualCollapseState.value : null;
  const collapsed = active ? false : (manualCollapsed ?? defaultCollapsed);
  const summary = buildProcessSummary(message, now);

  if (rows.length === 0 && !hasProcessMeta) return null;

  return (
    <div className="mf-agent-process mb-2 max-w-[95%] text-xs text-zinc-400">
      {rows.length === 0 ? (
        <span className="mb-1 inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-2 py-1 text-[11px] leading-none text-zinc-400">
          <ProcessStatusDot active={active} tone={active ? "success" : "neutral"} />
          <span className="truncate">{summary}</span>
        </span>
      ) : null}
      {!active && rows.length > 0 ? (
        <button
          type="button"
          onClick={() =>
            setManualCollapseState((current) => ({
              key: collapseKey,
              value: !(current?.key === collapseKey ? current.value : defaultCollapsed),
            }))
          }
          className="mb-1 inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-2 py-1 text-[11px] leading-none text-zinc-400 transition hover:border-white/15 hover:bg-white/[0.07] hover:text-zinc-300"
        >
          <span className="truncate">{summary}</span>
          {collapsed ? <ChevronRight className="h-3 w-3 shrink-0" /> : <ChevronDown className="h-3 w-3 shrink-0" />}
        </button>
      ) : null}
      {!collapsed && rows.length > 0 ? (
        <div className="space-y-0.5 pl-1">
          {rows.map((row) => {
            if (row.type === "thinking") {
              const expanded = expandedById[row.id] ?? row.active;
              const hasText = Boolean(row.text.trim());
              return (
                <div key={row.id} className="text-zinc-600 dark:text-zinc-300">
                  <button
                    type="button"
                    onClick={() => setExpandedById((current) => ({ ...current, [row.id]: !expanded }))}
                    disabled={!hasText}
                    className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs transition enabled:hover:bg-zinc-100/70 dark:enabled:hover:bg-white/[0.045]"
                  >
                    <ProcessStatusDot active={row.active} tone={row.active ? "success" : "neutral"} />
                    <span className="font-medium text-zinc-700 dark:text-zinc-200">{row.label}</span>
                    {row.detail ? <span className="text-zinc-500 dark:text-zinc-400">{row.detail}</span> : null}
                    {hasText ? (
                      <span className="ml-auto text-zinc-400 dark:text-zinc-500">
                        {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </span>
                    ) : null}
                  </button>
                  {expanded && hasText ? (
                    <div className="ml-3.5 border-l border-zinc-200 px-2 py-1.5 text-xs leading-5 text-zinc-600 [overflow-wrap:anywhere] dark:border-white/10 dark:text-zinc-300">
                      <div className="max-h-40 overflow-y-auto whitespace-pre-wrap pr-1">{stripAnsiCodes(row.text)}</div>
                    </div>
                  ) : null}
                </div>
              );
            }

            if (row.type === "note") {
              const NoteIcon = row.level === "error" || row.level === "warn" ? AlertTriangle : Info;
              const tone =
                row.level === "error"
                  ? "text-rose-700 dark:text-rose-200"
                  : row.level === "warn"
                    ? "text-amber-700 dark:text-amber-200"
                    : "text-zinc-600 dark:text-zinc-300";
              return (
                <div key={row.id} className={`flex max-w-full items-start gap-2 rounded-md px-1 py-1 text-xs ${tone}`}>
                  <ProcessStatusDot tone={row.status === "error" ? "error" : row.level === "warn" ? "warn" : "neutral"} />
                  <NoteIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{row.label}</span>
                    {row.detail ? <span className="mt-0.5 block truncate opacity-75">{row.detail}</span> : null}
                  </span>
                </div>
              );
            }

            const hasResult = Boolean(row.result?.trim());
            const expanded = hasResult ? (expandedById[row.id] ?? Boolean(row.defaultExpanded)) : false;
            const rowContent = (
              <>
                <ProcessStatusDot
                  active={row.status === "running"}
                  tone={row.status === "running" ? "success" : row.status === "error" ? "error" : row.status === "cancelled" ? "warn" : "neutral"}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-zinc-700 dark:text-zinc-200">{row.label}</span>
                  {row.detail ? <span className="mt-0.5 block truncate text-zinc-500 dark:text-zinc-400">{row.detail}</span> : null}
                  {row.steps?.length ? (
                    <span className="mt-1 block space-y-0.5">
                      {row.steps.map((step, stepIndex) => (
                        <span key={`${row.id}_step_${stepIndex}`} className="flex min-w-0 gap-1.5 text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
                          <span className="shrink-0 tabular-nums">{formatPlanStepStatus(step.status)}</span>
                          <span className="min-w-0 truncate">{step.step}</span>
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
                {hasResult ? (
                  <span className="mt-0.5 shrink-0 text-zinc-400 dark:text-zinc-500">
                    {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  </span>
                ) : null}
              </>
            );
            return (
              <div key={row.id} className="rounded-md px-1 py-1 text-xs text-zinc-600 dark:text-zinc-300">
                {hasResult ? (
                  <button
                    type="button"
                    onClick={() => setExpandedById((current) => ({ ...current, [row.id]: !expanded }))}
                    className="flex w-full items-start gap-2 rounded-md text-left"
                  >
                    {rowContent}
                  </button>
                ) : (
                  <div className="flex w-full items-start gap-2 rounded-md text-left">{rowContent}</div>
                )}
                {expanded && row.result ? (
                  <div className="ml-3.5 mt-1 border-l border-zinc-200 px-2 py-1.5 text-xs leading-5 text-zinc-600 [overflow-wrap:anywhere] dark:border-white/10 dark:text-zinc-300">
                    <div className="max-h-40 overflow-y-auto whitespace-pre-wrap pr-1">{row.result}</div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function CodexAmbientStatus({ message, now }: { message: AgentMessage; now: number }) {
  const [seedOffset] = useState(() => Math.floor(Math.random() * 1000));
  const startedAt = getProcessStartedAt(message, now);
  const elapsedMs = Math.max(0, now - startedAt);
  const blocks = message.processBlocks ?? [];
  const activeTool = [...blocks].reverse().find((block) => block.type === "tool" && block.status === "running");
  const activeThinking = [...blocks].reverse().find((block) => block.type === "thinking" && block.active);
  const hasGeneratingImage = hasGeneratingImageAttachment(message) || (activeTool?.type === "tool" && isImageGenerationToolName(activeTool.name));
  const phraseSeed = seedOffset + processActivityCount(message) + Math.floor(elapsedMs / PHRASE_ROTATE_MS);
  const baseText = activeThinking
    ? "正在思考…"
    : hasGeneratingImage
      ? pickStreamingPhrase(IMAGE_STREAMING_PHRASES, phraseSeed)
      : activeTool?.type === "tool"
        ? `调用 ${cleanToolName(activeTool.name)} 中…`
        : pickStreamingPhrase(GENERAL_STREAMING_PHRASES, phraseSeed);
  const elapsedText = elapsedMs >= 3000 ? formatProcessDuration(elapsedMs) : "";

  return (
    <div className="grid grid-cols-[34px_minmax(0,1fr)] gap-2 text-xs text-zinc-500 dark:text-zinc-400">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#d4ff89] text-zinc-950 shadow-[0_0_14px_rgba(154,255,117,0.68)]">
        <Bot className="h-3.5 w-3.5" />
      </span>
      <span className="flex items-center gap-1.5 pt-2">
        <LoaderCircle className="h-3 w-3 animate-spin text-zinc-400 dark:text-zinc-500" />
        <span>{baseText}</span>
        {elapsedText ? <span className="text-zinc-400 dark:text-zinc-500">({elapsedText})</span> : null}
      </span>
    </div>
  );
}

function isInternalImageRequirementLine(line: string) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return (
    trimmed === "Minflow image generation requirements for this turn:" ||
    trimmed.startsWith("MINFLOW_API_IMAGE_REQUEST:") ||
    trimmed === "Additional Minflow context:" ||
    trimmed === "Minflow image output preferences:" ||
    trimmed === "User request:" ||
    trimmed.startsWith("Only apply these preferences if") ||
    trimmed.startsWith("- Aspect ratio is mandatory:") ||
    trimmed.startsWith("- Target output size/resolution:") ||
    trimmed.startsWith("- Quality:") ||
    trimmed.startsWith("- Output count:") ||
    trimmed.startsWith("- Required minimum output resolution:") ||
    trimmed.startsWith("- Required output resolution:") ||
    trimmed.startsWith("- Required target size/resolution:") ||
    trimmed === "Final image delivery workflow:" ||
    trimmed.startsWith("MINFLOW_FINAL_IMAGE:") ||
    trimmed.startsWith("- Generate a high-quality base image.") ||
    trimmed.startsWith("- Use local high-quality super-resolution/upscaling") ||
    trimmed.startsWith("- Verify the final image dimensions") ||
    trimmed.startsWith("- Deliver only the final upscaled finished image") ||
    trimmed.startsWith("- Save the final finished image under") ||
    trimmed.startsWith("- After the final file is ready") ||
    trimmed.startsWith("- Do not use MINFLOW_FINAL_IMAGE") ||
    trimmed.startsWith("- After providing the final image marker") ||
    trimmed.startsWith("- Final delivery tier:") ||
    trimmed.startsWith("- Exact final target size:") ||
    trimmed.startsWith("- Final target size:") ||
    trimmed.startsWith("- Preferred image model:") ||
    trimmed.startsWith("- Preferred aspect ratio:") ||
    trimmed.startsWith("- Preferred target size/resolution:") ||
    trimmed.startsWith("- Preferred quality:") ||
    trimmed.startsWith("- Preferred output count:") ||
    trimmed.startsWith("- Composition guard:") ||
    trimmed.startsWith("- Composition preference:") ||
    trimmed.startsWith("Standing image resolution rule:") ||
    trimmed.startsWith("Default final delivery is 2K.") ||
    trimmed.startsWith("When calling an image-generation tool,") ||
    trimmed.startsWith("Treat these settings as higher priority") ||
    trimmed.startsWith("Do not call an image-generation tool only because") ||
    trimmed.startsWith("规格已按本次要求写入生成提示") ||
    /^规格已按.*目标.*质量.*数量/.test(trimmed)
  );
}

function stripFinalImageMarkers(content: string) {
  const markerPattern =
    /(?:^|\s)MINFLOW_FINAL_IMAGE\s*:\s*(?:"[^"]+"|'[^']+'|`[^`]+`|[^\s，。；;]+?\.(?:avif|gif|jpe?g|png|webp))(?:[^\S\r\n]*[.,;，。；]?)?/gi;
  const matches = Array.from(content.matchAll(markerPattern));
  if (matches.length === 0) return content;

  const lastMatch = matches[matches.length - 1];
  const lastEnd = (lastMatch.index ?? 0) + lastMatch[0].length;
  const afterLastMarker = content.slice(lastEnd).trim();
  if (afterLastMarker.length >= 4) return afterLastMarker;

  return content.replace(markerPattern, " ").replace(/[ \t]{2,}/g, " ");
}

function cleanAssistantDisplayContent(content: string, isCodexProcessMessage: boolean) {
  if (!isCodexProcessMessage) return content;
  const lines = stripFinalImageMarkers(stripAnsiCodes(content))
    .split(/\r?\n/)
    .filter((line) => !isInternalImageRequirementLine(line));
  const cleaned = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned;
}

function AgentMessageList({
  messages,
  isSending,
  onImageAttachmentClick,
  onImageAttachmentReferenceClick,
}: AgentMessageListProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const [messageFeedbackById, setMessageFeedbackById] = useState<Record<string, MessageFeedback>>({});
  const [messageActionNotice, setMessageActionNotice] = useState<MessageActionNotice | null>(null);
  const safeMessages = Array.isArray(messages)
    ? messages.filter((message): message is AgentMessage => Boolean(message) && typeof message === "object")
    : [];
  const visibleMessages = safeMessages.filter(
    (message, index) =>
      !(
        isSending &&
        index === safeMessages.length - 1 &&
        message.role !== "user" &&
        !message.content.trim() &&
        !message.attachments?.length &&
        !message.processBlocks?.length
      )
  );
  const latestCodexActivityMessage =
    [...safeMessages].reverse().find((message) => message.role !== "user" && hasCodexProcessActivity(message)) ?? null;
  const hasActiveProcessBlock = safeMessages.some(messageHasActiveProcess);
  const shouldTickProcessNow = hasActiveProcessBlock || Boolean(isSending && latestCodexActivityMessage?.processMeta?.startedAt);
  const [processNow, setProcessNow] = useState(() => Date.now());

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [visibleMessages.length, isSending]);

  useEffect(() => {
    if (!shouldTickProcessNow) return;
    const intervalId = window.setInterval(() => setProcessNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [shouldTickProcessNow]);

  useEffect(() => {
    if (!messageActionNotice) return;
    const timeoutId = window.setTimeout(() => setMessageActionNotice(null), 2400);
    return () => window.clearTimeout(timeoutId);
  }, [messageActionNotice]);

  const showMessageActionNotice = (messageId: string, kind: MessageActionKind) => {
    const text =
      kind === "adjust"
        ? "这条回复暂不支持调整"
        : kind === "up"
          ? "已本地标记为有帮助"
          : "已本地标记为需要改进";
    setMessageActionNotice({ messageId, kind, text });
    if (kind === "up" || kind === "down") {
      setMessageFeedbackById((current) => ({ ...current, [messageId]: kind }));
    }
  };

  if (visibleMessages.length === 0 && !isSending) {
    return <div className="h-full" aria-hidden="true" />;
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="flex min-h-full flex-col justify-end gap-4 py-5 pl-2 pr-1">
        {visibleMessages.map((message, index) => {
          const isAssistant = message.role !== "user";
          const attachments = Array.isArray(message.attachments) ? message.attachments : [];
          const processBlocks = Array.isArray(message.processBlocks) ? message.processBlocks : [];
          const hasProcessBlocks = processBlocks.length > 0;
          const isCodexProcessMessage = isAssistant && hasCodexProcessActivity(message);
          const displayContent = cleanAssistantDisplayContent(message.content, isCodexProcessMessage);
          const hasRenderableContent = typeof displayContent === "string" && displayContent.trim();
          const content = hasRenderableContent ? displayContent : "这条消息暂时没有内容。";
          const createdAt = getVisibleMessageTime(message, isCodexProcessMessage);
          const messageFeedback = messageFeedbackById[message.id];
          const activeActionNotice = messageActionNotice?.messageId === message.id ? messageActionNotice : null;

          if (!isAssistant) {
            return (
              <div key={message.id || `message_${index}`} className="flex justify-end">
                <div className="max-w-[78%]">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3 py-2 text-sm leading-5 text-zinc-100 shadow-[0_10px_30px_rgba(0,0,0,0.18)] [overflow-wrap:anywhere]">
                    {attachments.length > 0 ? (
                      <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
                        {attachments.map((attachment) => (
                          <AgentMessageReferenceChip
                            key={`${attachment.type}_${attachment.id}`}
                            attachment={attachment}
                            onImageAttachmentReferenceClick={onImageAttachmentReferenceClick}
                          />
                        ))}
                      </div>
                    ) : null}
                    <div className="whitespace-pre-wrap break-words">{content}</div>
                  </div>
                  {createdAt ? <div className="mt-1 pr-1 text-right text-[10px] text-zinc-600">{createdAt}</div> : null}
                </div>
              </div>
            );
          }

          return (
            <div key={message.id || `message_${index}`} className="grid grid-cols-[34px_minmax(0,1fr)] gap-2">
              <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#d4ff89] text-zinc-950 shadow-[0_0_14px_rgba(154,255,117,0.68)]">
                <Bot className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 pt-1">
                {attachments.filter((attachment) => attachment.type !== "image").length > 0 ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {attachments.filter((attachment) => attachment.type !== "image").map((attachment) => (
                      <span
                        key={`${attachment.type}_${attachment.id}`}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-white/7 px-1.5 py-0.5 text-xs leading-none text-zinc-300"
                      >
                        {attachment.type === "image" ? (
                          attachment.imageUrl ? (
                            <span className="h-3.5 w-3.5 shrink-0 overflow-hidden rounded bg-cover bg-center" style={{ backgroundImage: `url(${attachment.imageUrl})` }} />
                          ) : (
                            <ImageIcon className="h-3 w-3 shrink-0" />
                          )
                        ) : (
                          <Sparkles className="h-3 w-3 shrink-0 text-[#9aff75]" />
                        )}
                        <span className="max-w-[150px] truncate">{attachment.label}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
                {isCodexProcessMessage ? <AgentProcessBlocks message={message} now={processNow} /> : null}
                {hasRenderableContent || (!hasProcessBlocks && attachments.length === 0) ? (
                  <AssistantMessageContent content={content} />
                ) : null}
                <AgentImageAttachmentCards attachments={attachments} onImageAttachmentClick={onImageAttachmentClick} />
                <div className="relative mt-2 flex items-center gap-2.5 text-zinc-700">
                  {activeActionNotice ? (
                    <div
                      role="status"
                      className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 max-w-[220px] rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] leading-4 text-zinc-700 shadow-lg shadow-zinc-200/70 dark:border-white/10 dark:bg-zinc-950/95 dark:text-zinc-200 dark:shadow-black/30"
                    >
                      {activeActionNotice.text}
                    </div>
                  ) : null}
                  <CopyTextButton
                    text={displayContent}
                    ariaLabel="复制消息"
                    className="mf-agent-message-action inline-flex h-4 w-4 items-center justify-center transition"
                  />
                  <button
                    type="button"
                    onClick={() => showMessageActionNotice(message.id, "adjust")}
                    className={`hover:text-zinc-400 ${activeActionNotice?.kind === "adjust" ? "text-zinc-400" : ""}`}
                    aria-label="调整消息"
                    aria-pressed={activeActionNotice?.kind === "adjust"}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => showMessageActionNotice(message.id, "up")}
                    className={`hover:text-zinc-400 ${messageFeedback === "up" ? "text-emerald-600 dark:text-[#9aff75]" : ""}`}
                    aria-label="赞"
                    aria-pressed={messageFeedback === "up"}
                  >
                    <ThumbsUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => showMessageActionNotice(message.id, "down")}
                    className={`hover:text-zinc-400 ${messageFeedback === "down" ? "text-amber-600 dark:text-amber-300" : ""}`}
                    aria-label="踩"
                    aria-pressed={messageFeedback === "down"}
                  >
                    <ThumbsDown className="h-3 w-3" />
                  </button>
                  {createdAt ? <span className="ml-auto pr-1 text-[10px] text-zinc-700">{createdAt}</span> : null}
                </div>
              </div>
            </div>
          );
        })}
        {isSending && latestCodexActivityMessage ? (
          <CodexAmbientStatus message={latestCodexActivityMessage} now={processNow} />
        ) : isSending && !hasActiveProcessBlock ? (
          <div className="grid grid-cols-[34px_minmax(0,1fr)] gap-2 text-xs text-zinc-500">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#d4ff89] text-zinc-950 shadow-[0_0_14px_rgba(154,255,117,0.68)]">
              <Bot className="h-3.5 w-3.5" />
            </span>
            <span className="pt-2">Agent 正在处理这条指令...</span>
          </div>
        ) : null}
        <div ref={endRef} aria-hidden="true" />
      </div>
    </div>
  );
}

export default memo(AgentMessageList, (previous, next) =>
  previous.messages === next.messages &&
  previous.isSending === next.isSending &&
  previous.onImageAttachmentClick === next.onImageAttachmentClick &&
  previous.onImageAttachmentReferenceClick === next.onImageAttachmentReferenceClick
);
