import type {
  ImageGenerationApiRequestBody,
  ImageGenerationApiResponse,
  ImageGenerationResponsePayload,
} from "../generation/image-generation-command-executor";

type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

type DesktopImagePayload = ImageGenerationResponsePayload & {
  ok?: unknown;
};

export function canUseDesktopAiImageBridge() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriInvoke(): Promise<TauriInvoke> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

function normalizeDesktopPayload(payload: DesktopImagePayload): ImageGenerationApiResponse {
  return {
    ok: payload.ok !== false,
    payload,
  };
}

async function requestWebImageGeneration(
  request: ImageGenerationApiRequestBody,
  options?: { signal?: AbortSignal }
): Promise<ImageGenerationApiResponse> {
  const response = await fetch("/api/ai/image", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    signal: options?.signal,
    body: JSON.stringify(request),
  });
  const payload = (await response.json()) as ImageGenerationResponsePayload;

  return {
    ok: response.ok,
    payload,
  };
}

export async function requestAiImageForWorkflow(
  request: ImageGenerationApiRequestBody,
  options?: { signal?: AbortSignal }
): Promise<ImageGenerationApiResponse> {
  if (canUseDesktopAiImageBridge()) {
    const invoke = await getTauriInvoke();
    const payload = await invoke<DesktopImagePayload>("run_desktop_ai_image", { input: request });
    return normalizeDesktopPayload(payload);
  }

  return requestWebImageGeneration(request, options);
}
