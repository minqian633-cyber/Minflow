import type { AssetDragPayload } from "../asset-history-types";

export const ASSET_DRAG_MIME = "application/x-minflow-asset";

export function hasAssetDragTransfer(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.types).includes(ASSET_DRAG_MIME);
}

export function readAssetDragPayload(dataTransfer: DataTransfer): AssetDragPayload | null {
  const raw = dataTransfer.getData(ASSET_DRAG_MIME);
  if (!raw) return null;

  try {
    const payload = JSON.parse(raw) as AssetDragPayload;
    if (payload.type !== "asset" || typeof payload.assetId !== "string" || typeof payload.url !== "string") return null;
    return payload;
  } catch {
    return null;
  }
}
