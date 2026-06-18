type TauriCoreApi = typeof import("@tauri-apps/api/core");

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

export type LongImageStitchRequest = {
  imageUrls: string[];
};

export type LongImageStitchPayload = {
  ok?: unknown;
  url?: unknown;
  filePath?: unknown;
  mediaRef?: unknown;
  error?: unknown;
};

export type LongImageStitchResponse = {
  ok: boolean;
  payload: LongImageStitchPayload;
};

export function canUseDesktopDetailPageBridge() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

// Desktop builds do not have Next.js API routes, so this facade keeps the Web route as fallback only.
export async function requestDetailPageScreenGeneration(
  request: DetailPageScreenGenerationRequest
): Promise<DetailPageScreenGenerationResponse> {
  if (canUseDesktopDetailPageBridge()) {
    const { invoke } = await getTauriCore();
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

export async function requestLongImageStitch(request: LongImageStitchRequest): Promise<LongImageStitchResponse> {
  if (canUseDesktopDetailPageBridge()) {
    const { convertFileSrc, invoke } = await getTauriCore();
    const payload = await invoke<LongImageStitchPayload>("stitch_desktop_long_image", {
      input: request,
    });
    const filePath = readPayloadString(payload.filePath);
    return {
      ok: payload.ok !== false,
      payload: {
        ...payload,
        url: filePath ? convertFileSrc(filePath) : payload.url,
      },
    };
  }

  const response = await fetch("/api/workflow/long-image-stitch", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  const payload = (await response.json()) as LongImageStitchPayload;

  return {
    ok: response.ok,
    payload,
  };
}
