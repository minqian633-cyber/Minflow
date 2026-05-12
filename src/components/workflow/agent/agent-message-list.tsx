"use client";

import { Bot, Image as ImageIcon, Sparkles, User } from "lucide-react";
import { useEffect, useRef } from "react";
import type { AgentMessage } from "./agent-types";

type AgentMessageListProps = {
  messages: AgentMessage[];
  isSending: boolean;
};

export default function AgentMessageList({ messages, isSending }: AgentMessageListProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const safeMessages = Array.isArray(messages)
    ? messages.filter((message): message is AgentMessage => Boolean(message) && typeof message === "object")
    : [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [safeMessages.length, isSending]);

  if (safeMessages.length === 0) {
    return (
      <div className="flex h-full items-end justify-center px-6 py-8 text-center text-sm leading-6 text-zinc-500">
        你可以让我创建节点、改 prompt、连线、反推图片 prompt，或者搭一条 Hero 创作流程。
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="flex min-h-full flex-col justify-end gap-3 px-4 py-4">
        {safeMessages.map((message, index) => {
          const isAssistant = message.role !== "user";
          const content = typeof message.content === "string" && message.content.trim() ? message.content : "这条消息暂时没有内容。";
          const attachments = Array.isArray(message.attachments) ? message.attachments : [];
          return (
            <div key={message.id || `message_${index}`} className={`flex gap-3 ${isAssistant ? "justify-start" : "justify-end"}`}>
              {isAssistant ? (
                <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#8dff9b] text-zinc-950">
                  <Bot className="h-4 w-4" />
                </span>
              ) : null}
              <div
                className={[
                  "min-w-0 max-w-[85%] overflow-hidden whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-6 [overflow-wrap:anywhere]",
                  isAssistant ? "bg-white/6 text-zinc-100" : "bg-[#72ff8b] text-zinc-950",
                ].join(" ")}
              >
                {attachments.length > 0 ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {attachments.map((attachment) => (
                      <span
                        key={`${attachment.type}_${attachment.id}`}
                        className={[
                          "inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-xs leading-none",
                          isAssistant ? "bg-white/8 text-zinc-200" : "bg-white/45 text-zinc-900",
                        ].join(" ")}
                      >
                        {attachment.type === "image" ? (
                          attachment.imageUrl ? (
                            <span className="h-4 w-4 shrink-0 overflow-hidden rounded bg-cover bg-center" style={{ backgroundImage: `url(${attachment.imageUrl})` }} />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                          )
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="max-w-[150px] truncate">{attachment.label}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
                {content}
              </div>
              {!isAssistant ? (
                <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-zinc-200">
                  <User className="h-4 w-4" />
                </span>
              ) : null}
            </div>
          );
        })}
        {isSending ? <div className="text-xs text-zinc-500">Agent 正在处理这条指令...</div> : null}
        <div ref={endRef} aria-hidden="true" />
      </div>
    </div>
  );
}
