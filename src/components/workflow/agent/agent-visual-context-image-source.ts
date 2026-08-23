import type { AgentMessageAttachment } from "./agent-types";

export function getAgentAttachmentNodeId(attachment: AgentMessageAttachment) {
  return attachment.nodeId?.trim() || attachment.id.trim();
}

export function resolveAgentVisualContextImageSource(input: {
  nodeImageUrl?: string;
  attachment?: AgentMessageAttachment;
}) {
  const attachmentImageUrl = input.attachment?.imageUrl?.trim();
  if (
    input.attachment?.referenceStatus !== "unreadable" &&
    attachmentImageUrl &&
    !attachmentImageUrl.toLowerCase().startsWith("blob:")
  ) {
    return attachmentImageUrl;
  }

  return input.nodeImageUrl?.trim() || undefined;
}
