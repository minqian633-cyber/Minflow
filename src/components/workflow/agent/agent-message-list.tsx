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
    <div className="mb-2 space-y-1.5">
      {imageAttachments.map((attachment) => (
        <button
          type="button"
          key={`image_card_${attachment.id}`}
          onClick={() => onImageAttachmentClick?.(attachment)}
          disabled={!onImageAttachmentClick}
          className="flex max-w-[95%] items-center gap-2 rounded-lg border border-rose-300/20 bg-rose-500/10 p-1.5 text-left text-rose-100 transition enabled:hover:border-rose-200/40 enabled:hover:bg-rose-500/15 disabled:cursor-default"
          title={onImageAttachmentClick ? "在画布中定位图片" : undefined}
        >
          {attachment.imageUrl || (attachment.artifactId && artifactIds.includes(attachment.artifactId) ? artifactUrls[attachment.artifactId] : undefined) ? (
            <span
              className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-white/10 bg-zinc-900 bg-cover bg-center"
              style={{
                backgroundImage: `url(${
                  attachment.imageUrl || (attachment.artifactId && artifactIds.includes(attachment.artifactId) ? artifactUrls[attachment.artifactId] : "")
                })`,
              }}
            />
          ) : (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-white/10 bg-zinc-900 text-rose-200">
              <ImageIcon className="h-5 w-5" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold">{attachment.label || "Codex 生成图"}</span>
            <span className="mt-0.5 block text-xs text-rose-200/80">已生成 -&gt; 在画布查看</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export default function AgentMessageList({ messages, isSending, onImageAttachmentClick }: AgentMessageListProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const safeMessages = Array.isArray(messages)
    ? messages.filter((message): message is AgentMessage => Boolean(message) && typeof message === "object")
    : [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [safeMessages.length, isSending]);

  if (safeMessages.length === 0) {
    return <div className="h-full" aria-hidden="true" />;
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="flex min-h-full flex-col justify-end gap-4 py-5 pl-2 pr-1">
        {safeMessages.map((message, index) => {
          const isAssistant = message.role !== "user";
          const content = typeof message.content === "string" && message.content.trim() ? message.content : "这条消息暂时没有内容。";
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
                <AgentImageAttachmentCards attachments={attachments} onImageAttachmentClick={onImageAttachmentClick} />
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
                <div className="max-w-[95%] whitespace-pre-wrap break-words text-[13px] leading-5 text-zinc-100 [overflow-wrap:anywhere]">{content}</div>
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
