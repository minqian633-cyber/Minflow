import type { CodexSidecarGeneratedImageEvent } from "@/lib/codex-sidecar/codex-events";
import { isFinalCodexCanvasImageEvent } from "./codex-canvas-image-event-helpers";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

type DesktopCodexGeneratedImagePayload = {
  fileName?: string;
  filePath?: string;
  mediaRef?: string;
  mimeType?: string;
  sizeBytes?: number;
};

export type LoadedCodexGeneratedImage = {
  fileName: string;
  dataUrl?: string;
  imageUrl?: string;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
};

function canUseDesktopCodexImageBridge() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readPayloadNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

async function loadDesktopCodexGeneratedImage(
  projectId: string,
  event: CodexSidecarGeneratedImageEvent
): Promise<LoadedCodexGeneratedImage> {
  const { convertFileSrc, invoke } = await getTauriCore();
  const payload = await invoke<DesktopCodexGeneratedImagePayload>("load_desktop_codex_generated_image", {
    input: {
      projectId,
      savedPath: event.savedPath ?? null,
      result: event.result ?? null,
    },
  });

  const filePath = readPayloadString(payload.filePath);
  const imageUrl = filePath ? convertFileSrc(filePath) : "";
  if (!imageUrl) throw new Error("Codex desktop image response is missing a file path.");

  const mediaRef = readPayloadString(payload.mediaRef);
  return {
    fileName: readPayloadString(payload.fileName) ?? "codex-generated.png",
    imageUrl,
    mediaRef,
    thumbnailUrl: imageUrl,
    thumbnailRef: mediaRef,
    previewUrl: imageUrl,
    previewRef: mediaRef,
    mimeType: readPayloadString(payload.mimeType),
    sizeBytes: readPayloadNumber(payload.sizeBytes),
  };
}

async function loadWebCodexGeneratedImage(
  projectId: string,
  event: CodexSidecarGeneratedImageEvent
): Promise<LoadedCodexGeneratedImage> {
  const response = await fetch("/api/codex-sidecar/image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      projectId,
      savedPath: event.savedPath ?? null,
      result: event.result ?? null,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : "Failed to load Codex image.";
    throw new Error(message);
  }

  const dataUrl = typeof payload.dataUrl === "string" ? payload.dataUrl : "";
  if (!dataUrl.startsWith("data:image/")) throw new Error("Codex image response is not an image.");

  return {
    dataUrl,
    fileName: readPayloadString(payload.fileName) ?? "codex-generated.png",
    mimeType: readPayloadString(payload.mimeType),
  };
}

// Keep the desktop/Web branching outside the canvas insertion action so the
// action can remain focused on node placement, history, and selection changes.
export async function loadCodexGeneratedImage(
  projectId: string,
  event: CodexSidecarGeneratedImageEvent
): Promise<LoadedCodexGeneratedImage> {
  if (!isFinalCodexCanvasImageEvent(event)) {
    throw new Error("Codex image is not a final Minflow image.");
  }

  if (canUseDesktopCodexImageBridge()) {
    return loadDesktopCodexGeneratedImage(projectId, event);
  }

  return loadWebCodexGeneratedImage(projectId, event);
}
