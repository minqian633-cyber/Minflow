import type { ApiSettingsProviderProtocol } from "./api-settings-providers";

export type ImageGenerationAspectRatio =
  | "1:1"
  | "3:4"
  | "4:3"
  | "2:3"
  | "3:2"
  | "4:5"
  | "5:4"
  | "16:9"
  | "9:16"
  | "21:9"
  | "9:21";

export type ImageGenerationResolution = "1K" | "2K" | "4K";
export type ImageGenerationQuality = "low" | "medium" | "high";
export type ImageGenerationProfileId = "openai_size" | "openai_compatible_size" | "gemini_image_config" | "volcengine_size";
export type ImageGenerationCustomSizeMap = Partial<Record<ImageGenerationResolution, Partial<Record<ImageGenerationAspectRatio, string>>>>;
export type ImageGenerationLayoutSizeSource = "profile" | "custom";

type ImageGenerationSizeTableKind = "default" | "reference";

export type ImageGenerationProfile = {
  id: ImageGenerationProfileId;
  sizeTable: ImageGenerationSizeTableKind;
  supportsQuality: boolean;
};

export type ImageGenerationLayout = {
  profile: ImageGenerationProfile;
  profileId: ImageGenerationProfileId;
  size: string;
  sizeSource: ImageGenerationLayoutSizeSource;
  aspectRatio: ImageGenerationAspectRatio;
  imageSize: ImageGenerationResolution;
  supportsQuality: boolean;
};

export const imageGenerationAspectRatios = new Set<ImageGenerationAspectRatio>([
  "1:1",
  "3:4",
  "4:3",
  "2:3",
  "3:2",
  "4:5",
  "5:4",
  "16:9",
  "9:16",
  "21:9",
  "9:21",
]);

export const imageGenerationProfileOptions: Array<{ id: ImageGenerationProfileId; label: string }> = [
  { id: "openai_size", label: "OpenAI Images" },
  { id: "openai_compatible_size", label: "OpenAI Compatible" },
  { id: "gemini_image_config", label: "Gemini / Banana" },
  { id: "volcengine_size", label: "Volcengine / Seedream" },
];

const imageGenerationProfileIds = new Set<ImageGenerationProfileId>(imageGenerationProfileOptions.map((option) => option.id));

const imageGenerationProfiles: Record<ImageGenerationProfileId, ImageGenerationProfile> = {
  openai_size: { id: "openai_size", sizeTable: "default", supportsQuality: true },
  openai_compatible_size: { id: "openai_compatible_size", sizeTable: "default", supportsQuality: true },
  gemini_image_config: { id: "gemini_image_config", sizeTable: "reference", supportsQuality: false },
  volcengine_size: { id: "volcengine_size", sizeTable: "default", supportsQuality: false },
};

const defaultSizeByResolutionAndRatio: Record<ImageGenerationResolution, Record<ImageGenerationAspectRatio, string>> = {
  "1K": {
    "1:1": "1024x1024",
    "3:4": "768x1024",
    "4:3": "1024x768",
    "2:3": "768x1152",
    "3:2": "1152x768",
    "4:5": "1024x1280",
    "5:4": "1280x1024",
    "16:9": "1536x864",
    "9:16": "864x1536",
    "21:9": "1536x658",
    "9:21": "658x1536",
  },
  "2K": {
    "1:1": "2048x2048",
    "3:4": "2048x2048",
    "4:3": "2048x2048",
    "2:3": "2048x2048",
    "3:2": "2048x2048",
    "4:5": "2048x2048",
    "5:4": "2048x2048",
    "16:9": "2048x2048",
    "9:16": "2048x2048",
    "21:9": "2048x2048",
    "9:21": "2048x2048",
  },
  "4K": {
    "1:1": "2880x2880",
    "3:4": "2048x3072",
    "4:3": "3072x2048",
    "2:3": "2048x3072",
    "3:2": "3072x2048",
    "4:5": "2048x3072",
    "5:4": "3072x2048",
    "16:9": "3840x2160",
    "9:16": "2160x3840",
    "21:9": "3840x2160",
    "9:21": "2160x3840",
  },
};

const referenceSizeByResolutionAndRatio: Record<ImageGenerationResolution, Record<ImageGenerationAspectRatio, string>> = {
  "1K": {
    "1:1": "1024x1024",
    "3:4": "1008x1344",
    "4:3": "1344x1008",
    "2:3": "1024x1536",
    "3:2": "1536x1024",
    "4:5": "1024x1280",
    "5:4": "1280x1024",
    "16:9": "1280x720",
    "9:16": "720x1280",
    "21:9": "1536x658",
    "9:21": "658x1536",
  },
  "2K": {
    "1:1": "2048x2048",
    "3:4": "1536x2048",
    "4:3": "2048x1536",
    "2:3": "1360x2048",
    "3:2": "2048x1360",
    "4:5": "1632x2040",
    "5:4": "2040x1632",
    "16:9": "2048x1152",
    "9:16": "1152x2048",
    "21:9": "2048x878",
    "9:21": "878x2048",
  },
  "4K": {
    "1:1": "4096x4096",
    "3:4": "3072x4096",
    "4:3": "4096x3072",
    "2:3": "3072x4608",
    "3:2": "4608x3072",
    "4:5": "3264x4080",
    "5:4": "4080x3264",
    "16:9": "5504x3072",
    "9:16": "3072x5504",
    "21:9": "5504x2360",
    "9:21": "2360x5504",
  },
};

export function normalizeImageGenerationAspectRatio(value: unknown): ImageGenerationAspectRatio {
  const ratio = typeof value === "string" ? value.trim() : "";
  return imageGenerationAspectRatios.has(ratio as ImageGenerationAspectRatio) ? (ratio as ImageGenerationAspectRatio) : "1:1";
}

export function normalizeImageGenerationResolution(value: unknown): ImageGenerationResolution {
  const resolution = typeof value === "string" ? value.trim().toUpperCase() : "";
  return resolution === "2K" || resolution === "4K" ? resolution : "1K";
}

export function normalizeImageGenerationQuality(value: unknown): ImageGenerationQuality {
  const quality = typeof value === "string" ? value.trim().toLowerCase() : "";
  return quality === "low" || quality === "medium" || quality === "high" ? quality : "high";
}

export function normalizeImageGenerationSize(value: unknown): string | undefined {
  const size = typeof value === "string" ? value.trim() : "";
  const match = size.match(/^(\d{2,5})\s*[xX*]\s*(\d{2,5})$/);
  if (!match) return undefined;

  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return undefined;
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) return undefined;

  return `${width}x${height}`;
}

export function normalizeImageGenerationProfileId(value: unknown): ImageGenerationProfileId | undefined {
  const profileId = typeof value === "string" ? value.trim() : "";
  return imageGenerationProfileIds.has(profileId as ImageGenerationProfileId) ? (profileId as ImageGenerationProfileId) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeImageGenerationCustomSizeMap(value: unknown): ImageGenerationCustomSizeMap | undefined {
  if (!isRecord(value)) return undefined;

  const entries = Array.from(imageGenerationAspectRatios).flatMap((ratio) => {
    const ratioEntries = (["1K", "2K", "4K"] as const).flatMap((resolution) => {
      const size = normalizeImageGenerationSize(isRecord(value[resolution]) ? value[resolution][ratio] : undefined);
      return size ? ([[resolution, ratio, size]] as const) : [];
    });
    return ratioEntries;
  });

  if (entries.length === 0) return undefined;

  const next: ImageGenerationCustomSizeMap = {};
  for (const [resolution, ratio, size] of entries) {
    next[resolution] = {
      ...(next[resolution] ?? {}),
      [ratio]: size,
    };
  }
  return next;
}

function resolveCustomImageGenerationSize(
  customSizeMap: ImageGenerationCustomSizeMap | undefined,
  resolution: ImageGenerationResolution,
  ratio: ImageGenerationAspectRatio
) {
  return normalizeImageGenerationSize(customSizeMap?.[resolution]?.[ratio]);
}

export function getImageGenerationProfileById(profileId: ImageGenerationProfileId): ImageGenerationProfile {
  return imageGenerationProfiles[profileId];
}

export function isGptImageModelId(model: string | undefined) {
  return (model || "").trim().toLowerCase().startsWith("gpt-image");
}

function isGeminiImageModelId(model: string | undefined) {
  const normalized = model?.trim().toLowerCase() ?? "";
  return normalized.includes("banana") || (normalized.includes("gemini") && normalized.includes("image"));
}

function isVolcengineImageModelId(model: string | undefined) {
  const normalized = model?.trim().toLowerCase() ?? "";
  return normalized.includes("seedream") || normalized.includes("doubao-seedream");
}

export function resolveImageGenerationProfile(input: {
  model?: string;
  protocol?: ApiSettingsProviderProtocol;
  profileId?: ImageGenerationProfileId;
}): ImageGenerationProfile {
  if (input.profileId) {
    return getImageGenerationProfileById(input.profileId);
  }

  if (isGptImageModelId(input.model)) {
    return getImageGenerationProfileById("openai_size");
  }

  if (input.protocol === "gemini" || isGeminiImageModelId(input.model)) {
    return getImageGenerationProfileById("gemini_image_config");
  }

  if (input.protocol === "volcengine" || isVolcengineImageModelId(input.model)) {
    return getImageGenerationProfileById("volcengine_size");
  }

  return getImageGenerationProfileById("openai_compatible_size");
}

export function resolveImageGenerationLayout(input: {
  ratio: ImageGenerationAspectRatio;
  resolution: ImageGenerationResolution;
  model?: string;
  protocol?: ApiSettingsProviderProtocol;
  profileId?: ImageGenerationProfileId;
  customSizeMap?: ImageGenerationCustomSizeMap;
}): ImageGenerationLayout {
  const profile = resolveImageGenerationProfile(input);
  const sizeTable = profile.sizeTable === "reference" ? referenceSizeByResolutionAndRatio : defaultSizeByResolutionAndRatio;
  const customSize = resolveCustomImageGenerationSize(input.customSizeMap, input.resolution, input.ratio);
  const size = customSize ?? sizeTable[input.resolution][input.ratio];

  return {
    profile,
    profileId: profile.id,
    size,
    sizeSource: customSize ? "custom" : "profile",
    aspectRatio: input.ratio,
    imageSize: input.resolution,
    supportsQuality: profile.supportsQuality,
  };
}
