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

function createDesktopAbortError() {
  const error = new Error("IMAGE_GENERATION_CANCELLED");
  error.name = "AbortError";
  return error;
}

function createDesktopImageRequestId() {
  const randomId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `image-${Date.now()}-${randomId}`;
}

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) {
    throw createDesktopAbortError();
  }
}

async function raceDesktopInvokeWithAbort<T>(
  invokePromise: Promise<T>,
  signal: AbortSignal | undefined,
  cancelDesktopRequest: () => Promise<unknown>
): Promise<T> {
  if (!signal) return invokePromise;

  let cleanup = () => {};
  const abortPromise = new Promise<never>((_, reject) => {
    if (signal.aborted) {
      void cancelDesktopRequest().catch(() => undefined);
      reject(createDesktopAbortError());
      return;
    }

    const handleAbort = () => {
      void cancelDesktopRequest().catch(() => undefined);
      reject(createDesktopAbortError());
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    cleanup = () => signal.removeEventListener("abort", handleAbort);
  });

  try {
    return await Promise.race([invokePromise, abortPromise]);
  } finally {
    cleanup();
  }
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
    throwIfAborted(options?.signal);
    const invoke = await getTauriInvoke();
    throwIfAborted(options?.signal);
    const requestId = createDesktopImageRequestId();
    const invokePromise = invoke<DesktopImagePayload>("run_desktop_ai_image", {
      input: request,
      requestId,
    });
    const payload = await raceDesktopInvokeWithAbort(invokePromise, options?.signal, () =>
      invoke<boolean>("cancel_desktop_ai_image", { requestId })
    );
    return normalizeDesktopPayload(payload);
  }

  return requestWebImageGeneration(request, options);
}
