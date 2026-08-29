import type { AgentMessage, AgentMessageProcessBlock } from "@/lib/workflow-agent/agent-types";

function hasUnsettledProcess(message: AgentMessage) {
  return Boolean(
    message.processBlocks?.some(
      (block) =>
        (block.type === "thinking" && block.active) ||
        (block.type === "tool" && block.status === "running")
    ) ||
      message.attachments?.some(
        (attachment) => attachment.type === "image" && attachment.status === "generating"
      ) ||
      (message.processMeta?.startedAt && !message.processMeta.completedAt)
  );
}

function processStartedAt(message: AgentMessage, fallback: number) {
  const blockStartedAt = (message.processBlocks ?? [])
    .filter((block): block is Extract<AgentMessageProcessBlock, { type: "thinking" }> => block.type === "thinking")
    .map((block) => block.startedAt)
    .find((value): value is number => typeof value === "number" && Number.isFinite(value));
  return message.processMeta?.startedAt ?? blockStartedAt ?? fallback;
}

/**
 * A persisted Codex message cannot still be running after the page/process that
 * owned its turn has been reloaded. Close that orphaned lifecycle once so the
 * UI shows a fixed interrupted duration instead of counting from an old date.
 */
export function recoverInterruptedCodexMessages(messages: AgentMessage[], recoveredAt = Date.now()) {
  let changed = false;
  const nextMessages = messages.map((message) => {
    if (message.role !== "assistant" || !hasUnsettledProcess(message)) return message;

    changed = true;
    const startedAt = processStartedAt(message, recoveredAt);
    const processBlocks = (message.processBlocks ?? []).map((block) => {
      if (block.type === "thinking" && block.active) {
        return {
          ...block,
          active: false,
          durationMs: Math.max(0, recoveredAt - (block.startedAt ?? startedAt)),
          collapsed: true,
        };
      }
      if (block.type === "tool" && block.status === "running") {
        return { ...block, status: "cancelled" as const };
      }
      return block;
    });
    const attachments = message.attachments?.map((attachment) =>
      attachment.type === "image" && attachment.status === "generating"
        ? { ...attachment, status: "cancelled" as const }
        : attachment
    );

    return {
      ...message,
      ...(processBlocks.length > 0 ? { processBlocks } : {}),
      ...(attachments?.length ? { attachments } : {}),
      processMeta: {
        ...(message.processMeta ?? {}),
        startedAt,
        completedAt: recoveredAt,
        collapsed: true,
      },
    };
  });

  return { messages: nextMessages, changed };
}
