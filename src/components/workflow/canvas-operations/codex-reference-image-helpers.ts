import { classifyImageUrl } from "@/lib/image-url-diagnostics";
import { getWorkflowAsset } from "../workflow-storage";

export function getCodexReferenceImageUrlKind(url?: string) {
  const normalized = url?.trim() ?? "";
  if (!normalized) return "none";
  if (normalized.startsWith("/api/asset-media/")) return "asset-media";
  if (normalized.startsWith("/api/history-media/")) return "history-media";
  return classifyImageUrl(normalized);
}

export async function hasReadableWorkflowImageAsset(artifactId?: string) {
  const normalizedArtifactId = artifactId?.trim();
  if (!normalizedArtifactId) return false;
  const asset = await getWorkflowAsset(normalizedArtifactId).catch(() => null);
  return Boolean(asset?.kind === "image" && asset.blob && asset.blob.size > 0);
}
