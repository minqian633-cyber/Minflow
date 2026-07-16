"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { resolveDesktopMediaRefUrls } from "../desktop-asset-storage";
import { createWorkflowAssetObjectUrl, getWorkflowAsset } from "../workflow-storage";
import type { AgentMessage, AgentMessageAttachment } from "./agent-types";

export type ResolveAgentImageAttachmentUrl = (
  attachment: AgentMessageAttachment
) => Promise<string | undefined> | string | undefined;

const REDACTED_IMAGE_URLS = new Set(["[inline-image-redacted]", "[data-url-redacted]"]);

function attachmentKey(messageId: string, attachmentId: string) {
  return `${messageId}:${attachmentId}`;
}

function readUsableImageUrl(value?: string) {
  const normalized = value?.trim() ?? "";
  return normalized && !REDACTED_IMAGE_URLS.has(normalized) ? normalized : undefined;
}

export function useAgentAttachmentThumbnailUrls(
  messages: AgentMessage[],
  resolveCanvasImageUrl?: ResolveAgentImageAttachmentUrl
) {
  const imageAttachments = useMemo(
    () =>
      messages.flatMap((message) =>
        (message.attachments ?? [])
          .filter((attachment) => attachment.type === "image")
          .map((attachment) => ({
            attachment,
            key: attachmentKey(message.id, attachment.id),
          }))
      ),
    [messages]
  );
  const [thumbnailUrls, setThumbnailUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const ownedObjectUrls = new Set<string>();

    async function resolveThumbnailUrls() {
      const nextUrls: Record<string, string> = {};
      const resolvedKeys = new Set<string>();

      for (const item of imageAttachments) {
        const imageUrl = readUsableImageUrl(item.attachment.imageUrl);
        if (imageUrl) nextUrls[item.key] = imageUrl;
      }

      const mediaRefs = Array.from(
        new Set(
          imageAttachments
            .map((item) => item.attachment.mediaRef?.trim())
            .filter((mediaRef): mediaRef is string => Boolean(mediaRef))
        )
      );
      if (mediaRefs.length > 0) {
        const mediaRefUrls = await resolveDesktopMediaRefUrls(mediaRefs, {
          preferBlobUrl: true,
          trackObjectUrl: (url) => {
            if (url.startsWith("blob:")) ownedObjectUrls.add(url);
            return url;
          },
        }).catch(() => new Map<string, string>());

        for (const item of imageAttachments) {
          const mediaRef = item.attachment.mediaRef?.trim();
          const mediaUrl = mediaRef ? mediaRefUrls.get(mediaRef) : undefined;
          if (!mediaUrl) continue;
          nextUrls[item.key] = mediaUrl;
          resolvedKeys.add(item.key);
        }
      }

      await Promise.all(
        imageAttachments.map(async (item) => {
          if (resolvedKeys.has(item.key)) return;
          const artifactId = item.attachment.artifactId?.trim();
          if (!artifactId) return;
          const asset = await getWorkflowAsset(artifactId).catch(() => null);
          if (!asset || asset.kind !== "image") return;
          const objectUrl = createWorkflowAssetObjectUrl(asset);
          if (objectUrl.startsWith("blob:")) ownedObjectUrls.add(objectUrl);
          nextUrls[item.key] = objectUrl;
          resolvedKeys.add(item.key);
        })
      );

      if (resolveCanvasImageUrl) {
        await Promise.all(
          imageAttachments.map(async (item) => {
            if (resolvedKeys.has(item.key)) return;
            const canvasUrl = readUsableImageUrl(await resolveCanvasImageUrl(item.attachment));
            if (!canvasUrl) return;
            nextUrls[item.key] = canvasUrl;
            resolvedKeys.add(item.key);
          })
        );
      }

      if (cancelled) {
        ownedObjectUrls.forEach((url) => URL.revokeObjectURL(url));
        return;
      }
      setThumbnailUrls(nextUrls);
    }

    if (imageAttachments.length > 0) {
      void resolveThumbnailUrls();
    }

    return () => {
      cancelled = true;
      ownedObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [imageAttachments, resolveCanvasImageUrl]);

  return useCallback(
    (messageId: string, attachment: AgentMessageAttachment) =>
      thumbnailUrls[attachmentKey(messageId, attachment.id)] ?? readUsableImageUrl(attachment.imageUrl),
    [thumbnailUrls]
  );
}
