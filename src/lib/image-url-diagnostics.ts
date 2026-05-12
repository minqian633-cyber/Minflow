export type ImageUrlKind = "non_string" | "empty" | "data_url" | "blob_url" | "absolute_url" | "relative_url" | "unknown_string";

export function classifyImageUrl(value: unknown): ImageUrlKind {
  if (typeof value !== "string") return "non_string";

  const normalized = value.trim();
  if (!normalized) return "empty";
  if (normalized.startsWith("data:image/")) return "data_url";
  if (normalized.startsWith("blob:")) return "blob_url";
  if (normalized.startsWith("http://") || normalized.startsWith("https://")) return "absolute_url";
  if (normalized.startsWith("/")) return "relative_url";
  return "unknown_string";
}

export function summarizeImageUrl(value: unknown) {
  if (typeof value !== "string") {
    return {
      type: "non_string" as const,
      length: 0,
      preview: String(value),
    };
  }

  return {
    type: classifyImageUrl(value),
    length: value.length,
    preview: value.slice(0, 120),
  };
}

export function isPotentiallyConsumableImageUrl(value: unknown) {
  if (typeof value !== "string") return false;

  const normalized = value.trim();
  if (!normalized) return false;
  if (normalized.startsWith("blob:")) return false;

  return (
    normalized.startsWith("data:image/") ||
    normalized.startsWith("http://") ||
    normalized.startsWith("https://") ||
    normalized.startsWith("/")
  );
}

export function toAbsoluteImageUrl(url: string, origin: string) {
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:image/")) {
    return url;
  }

  if (url.startsWith("/")) {
    return new URL(url, origin).toString();
  }

  return url;
}
