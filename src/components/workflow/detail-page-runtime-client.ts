type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export type DetailPageScreenGenerationRequest = {
  screenIndex: number;
  productName: string;
  referenceImages: string[];
  aspectRatio: string;
  resolution: string;
  imageCount: number;
  language: string;
  productDesc?: string;
  designReq?: string;
  screenTitle?: string;
  screenCopy?: string;
  model?: string;
  providerId?: string;
  modelConfigId?: string;
};

export type DetailPageScreenGenerationPayload = {
  success?: unknown;
  dataUrl?: unknown;
  url?: unknown;
  error?: unknown;
};

export type DetailPageScreenGenerationResponse = {
  ok: boolean;
  payload: DetailPageScreenGenerationPayload;
};

export function canUseDesktopDetailPageBridge() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriInvoke(): Promise<TauriInvoke> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

// Desktop builds do not have Next.js API routes, so this facade keeps the Web route as fallback only.
export async function requestDetailPageScreenGeneration(
  request: DetailPageScreenGenerationRequest
): Promise<DetailPageScreenGenerationResponse> {
  if (canUseDesktopDetailPageBridge()) {
    const invoke = await getTauriInvoke();
    const payload = await invoke<DetailPageScreenGenerationPayload>("generate_desktop_detail_page_screen", {
      input: request,
    });
    return {
      ok: payload.success !== false,
      payload,
    };
  }

  const response = await fetch("/api/generate-screen", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  const payload = (await response.json()) as DetailPageScreenGenerationPayload;

  return {
    ok: response.ok,
    payload,
  };
}
