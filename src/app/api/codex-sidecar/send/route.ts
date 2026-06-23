import { NextResponse } from "next/server";
import { getCodexSidecarRegistry } from "@/lib/codex-sidecar/codex-runtime";
import { readCodexSidecarChatFile } from "@/lib/codex-sidecar/codex-chat-store";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { codexDiagnosticNow, logCodexDiagnostic, logCodexDiagnosticDuration } from "@/lib/codex-sidecar/codex-diagnostics";

export const runtime = "nodejs";

function textField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function booleanField(value: unknown) {
  return value === true || value === "true";
}

function referenceImagesField(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const dataUrl = textField(record.dataUrl);
    const imageUrl = textField(record.imageUrl);
    const mediaRef = textField(record.mediaRef);
    if (
      !dataUrl.startsWith("data:image/") &&
      !imageUrl.startsWith("/api/asset-media/") &&
      !imageUrl.startsWith("/api/history-media/") &&
      !mediaRef
    ) {
      return [];
    }
    return [
      {
        id: textField(record.id),
        label: textField(record.label),
        ...(dataUrl.startsWith("data:image/") ? { dataUrl } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(mediaRef ? { mediaRef } : {}),
      },
    ];
  });
}

function imageAttachmentReferenceImagesField(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    if (record.type !== "image") return [];
    if (record.referenceStatus === "unreadable") return [];
    return referenceImagesField([
      {
        id: record.id,
        label: record.label,
        imageUrl: record.imageUrl,
        mediaRef: record.mediaRef,
      },
    ]);
  });
}

function countImageAttachments(value: unknown) {
  if (!Array.isArray(value)) return { total: 0, unreadable: 0 };
  return value.reduce(
    (count, item: unknown) => {
      if (!item || typeof item !== "object") return count;
      const record = item as Record<string, unknown>;
      if (record.type !== "image") return count;
      return {
        total: count.total + 1,
        unreadable: count.unreadable + (record.referenceStatus === "unreadable" ? 1 : 0),
      };
    },
    { total: 0, unreadable: 0 }
  );
}

function hasImageAttachment(value: unknown) {
  if (!Array.isArray(value)) return false;
  return value.some((item: unknown) => {
    if (!item || typeof item !== "object") return false;
    return (item as Record<string, unknown>).type === "image";
  });
}

function imageExecutionModeField(value: unknown) {
  return value === "api" ? "api" : "codex";
}

function imageDeliveryModeField(value: unknown) {
  return value === "native" ? "native" : "final-marker";
}

async function savedSessionImageReferences(projectId: string, sessionId: string, input: { messageId?: string; text?: string }) {
  const codexChat = await readCodexSidecarChatFile(projectId).catch(() => null);
  const session = codexChat?.sessions.find((item) => item.id === sessionId);
  const messages = session?.messages ?? [];
  const messageId = textField(input.messageId);
  const text = textField(input.text);

  if (messageId) {
    const message = messages.find((item) => item.role === "user" && item.id === messageId);
    if (message) return imageAttachmentReferenceImagesField(message.attachments);
  }

  if (text) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role !== "user" || message.content !== text) continue;
      const references = imageAttachmentReferenceImagesField(message.attachments);
      if (references.length > 0) return references;
      break;
    }
  }

  return [];
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const startedAt = codexDiagnosticNow();
    const projectId = assertSafeCanvasProjectId(textField(body.projectId));
    const sessionId = textField(body.sessionId);
    const messageId = textField(body.messageId);
    const text = textField(body.text);
    const diagnosticTraceId = textField(body.diagnosticTraceId);
    const anticipatedImagePlaceholderId = textField(body.anticipatedImagePlaceholderId);
    const imageExecutionMode = imageExecutionModeField(body.imageExecutionMode);
    const imageDeliveryMode = imageDeliveryModeField(body.imageDeliveryMode);
    const imageReferencesRequired = booleanField(body.imageReferencesRequired);
    const referenceImages = referenceImagesField(body.referenceImages);
    const attachmentReferenceImages = imageAttachmentReferenceImagesField(body.attachments);
    const imageAttachmentCounts = countImageAttachments(body.attachments);
    const hasRequestAttachments = Array.isArray(body.attachments);
    if (!sessionId) return NextResponse.json({ error: "sessionId is required." }, { status: 400 });
    if (!text) return NextResponse.json({ error: "text is required." }, { status: 400 });
    const savedReferenceImages =
      !hasRequestAttachments && referenceImages.length === 0 && attachmentReferenceImages.length === 0
        ? await savedSessionImageReferences(projectId, sessionId, { messageId, text })
        : [];
    const nextReferenceImages =
      referenceImages.length > 0 ? referenceImages : attachmentReferenceImages.length > 0 ? attachmentReferenceImages : savedReferenceImages;
    const referenceSource =
      referenceImages.length > 0 ? "referenceImages" : attachmentReferenceImages.length > 0 ? "attachments" : savedReferenceImages.length > 0 ? "saved-chat" : "none";
    logCodexDiagnostic(diagnosticTraceId, "route.send.received", {
      projectId,
      sessionId,
      messageId: messageId || null,
      textLength: text.length,
      requestedReferenceImages: referenceImages.length,
      attachmentReferenceImages: attachmentReferenceImages.length,
      savedReferenceImages: savedReferenceImages.length,
      nextReferenceImages: nextReferenceImages.length,
      referenceSource,
      imageExecutionMode,
      imageDeliveryMode,
      imageReferencesRequired,
      hasImageAttachment: imageAttachmentCounts.total > 0,
      unreadableImageAttachments: imageAttachmentCounts.unreadable,
    });
    if (imageReferencesRequired && hasImageAttachment(body.attachments) && nextReferenceImages.length === 0) {
      logCodexDiagnosticDuration(diagnosticTraceId, "route.send.rejected", startedAt, {
        reason: "image-attachment-without-readable-reference",
      });
      return NextResponse.json({ error: "图片引用没有可读取的 Minflow 本地图片地址，请重新复制或拖入图片后再试。" }, { status: 400 });
    }
    if (!imageReferencesRequired && hasImageAttachment(body.attachments) && nextReferenceImages.length === 0) {
      logCodexDiagnostic(diagnosticTraceId, "route.send.references_soft_missing", {
        reason: "image-attachment-without-readable-reference",
      });
    }
    if (nextReferenceImages.length > 0) {
      console.info("[codex-sidecar/send] prepared image references", {
        projectId,
        sessionId,
        messageId: messageId || null,
        count: nextReferenceImages.length,
        source: referenceSource,
      });
    }

    await getCodexSidecarRegistry().send({
      projectId,
      sessionId,
      text,
      referenceImages: nextReferenceImages,
      anticipatedImagePlaceholderId,
      imageExecutionMode,
      imageDeliveryMode,
      imageReferencesRequired,
      diagnosticTraceId,
    });
    logCodexDiagnosticDuration(diagnosticTraceId, "route.send.accepted", startedAt, {
      referenceImages: nextReferenceImages.length,
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to send Codex message." },
      { status: 400 }
    );
  }
}
