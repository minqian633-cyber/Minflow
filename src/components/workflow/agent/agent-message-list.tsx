"use client";

import { Bot, Copy, Image as ImageIcon, SlidersHorizontal, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createWorkflowAssetObjectUrl, getWorkflowAsset } from "../workflow-storage";
import type { AgentMessage } from "./agent-types";

type AgentMessageListProps = {
  messages: AgentMessage[];
  isSending: boolean;
  onImageAttachmentClick?: (attachment: NonNullable<AgentMessage["attachments"]>[number]) => void;
};

function formatMessageTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function AgentImageAttachmentCards({
  attachments,
  onImageAttachmentClick,
}: {
  attachments: AgentMessage["attachments"];
  onImageAttachmentClick?: (attachment: NonNullable<AgentMessage["attachments"]>[number]) => void;
}) {
  const imageAttachments = (attachments ?? []).filter((attachment) => attachment.type === "image");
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

  return (
    <div className="mt-2 space-y-1.5">
      {imageAttachments.map((attachment) => {
        const artifactUrl = attachment.artifactId && artifactIds.includes(attachment.artifactId) ? artifactUrls[attachment.artifactId] : undefined;
        const thumbnailUrl = attachment.imageUrl || artifactUrl;
        const isGenerating = attachment.status === "generating" && !thumbnailUrl;
        const isFailed = attachment.status === "failed";
        const statusText = isGenerating ? "生成中..." : isFailed ? "生成失败" : "已生成 -> 在画布查看";
        const canFocus = Boolean(onImageAttachmentClick && (attachment.nodeId || attachment.placeholderId || attachment.artifactId || attachment.imageUrl));

        return (
          <button
            type="button"
            key={`image_card_${attachment.id}`}
            onClick={() => onImageAttachmentClick?.(attachment)}
            disabled={!canFocus}
            className="flex max-w-[95%] items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-left text-rose-950 transition enabled:hover:border-rose-300 enabled:hover:bg-rose-100 disabled:cursor-default dark:border-rose-300/20 dark:bg-rose-500/10 dark:text-rose-100 dark:enabled:hover:border-rose-200/40 dark:enabled:hover:bg-rose-500/15"
            title={canFocus ? "在画布中定位图片" : undefined}
          >
            {thumbnailUrl ? (
              <span
                className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-white/10 bg-zinc-900 bg-cover bg-center"
                style={{
                  backgroundImage: `url(${thumbnailUrl})`,
                }}
              />
            ) : isGenerating ? (
              <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border border-zinc-300/60 bg-zinc-100 dark:border-white/10 dark:bg-zinc-900">
                <span className="absolute inset-0 animate-pulse bg-gradient-to-r from-zinc-100 via-white to-zinc-200 dark:from-zinc-800 dark:via-zinc-700 dark:to-zinc-900" />
                <span className="absolute inset-y-0 -left-8 w-8 animate-[mf-codex-image-shimmer_1.15s_ease-in-out_infinite] bg-white/70 blur-md dark:bg-white/18" />
              </span>
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-white text-rose-500 dark:border-white/10 dark:bg-zinc-900 dark:text-rose-200">
                <ImageIcon className="h-5 w-5" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{attachment.label || "Codex 生成图"}</span>
              <span className="mt-0.5 block text-xs text-rose-700/80 dark:text-rose-200/80">{statusText}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function AgentMessageList({ messages, isSending, onImageAttachmentClick }: AgentMessageListProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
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
        !message.attachments?.length
      )
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [visibleMessages.length, isSending]);

  if (visibleMessages.length === 0 && !isSending) {
    return <div className="h-full" aria-hidden="true" />;
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="flex min-h-full flex-col justify-end gap-4 py-5 pl-2 pr-1">
        {visibleMessages.map((message, index) => {
          const isAssistant = message.role !== "user";
          const hasRenderableContent = typeof message.content === "string" && message.content.trim();
          const content = hasRenderableContent ? message.content : "这条消息暂时没有内容。";
          const attachments = Array.isArray(message.attachments) ? message.attachments : [];
          const createdAt = formatMessageTime(message.createdAt);

          if (!isAssistant) {
            return (
              <div key={message.id || `message_${index}`} className="flex justify-end">
                <div className="max-w-[78%]">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3 py-2 text-sm leading-5 text-zinc-100 shadow-[0_10px_30px_rgba(0,0,0,0.18)] [overflow-wrap:anywhere]">
                    {attachments.length > 0 ? (
                      <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
                        {attachments.map((attachment) => (
                          <span
                            key={`${attachment.type}_${attachment.id}`}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-white/10 px-1.5 py-0.5 text-xs leading-none text-zinc-200"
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
                {hasRenderableContent || attachments.length === 0 ? (
                  <div className="max-w-[95%] whitespace-pre-wrap break-words text-[13px] leading-5 text-zinc-100 [overflow-wrap:anywhere]">{content}</div>
                ) : null}
                <AgentImageAttachmentCards attachments={attachments} onImageAttachmentClick={onImageAttachmentClick} />
                <div className="mt-2 flex items-center gap-2.5 text-zinc-700">
                  <button type="button" className="hover:text-zinc-400" aria-label="复制消息">
                    <Copy className="h-3 w-3" />
                  </button>
                  <button type="button" className="hover:text-zinc-400" aria-label="调整消息">
                    <SlidersHorizontal className="h-3 w-3" />
                  </button>
                  <button type="button" className="hover:text-zinc-400" aria-label="赞">
                    <ThumbsUp className="h-3 w-3" />
                  </button>
                  <button type="button" className="hover:text-zinc-400" aria-label="踩">
                    <ThumbsDown className="h-3 w-3" />
                  </button>
                  {createdAt ? <span className="ml-auto pr-1 text-[10px] text-zinc-700">{createdAt}</span> : null}
                </div>
              </div>
            </div>
          );
        })}
        {isSending ? (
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
