import { detectDuplicateCanvasAssetRefs, type CanvasAssetGroup } from "../canvas-assets";
import type { WorkflowCanvasAssetRef } from "../workflow-types";
import type { AddCanvasAssetsDialogState, AddCanvasAssetsDialogStats } from "./AddCanvasAssetsDialog";

export function buildAddCanvasAssetsDialogStats({
  dialog,
  group,
  canvasAssetRefs,
}: {
  dialog: AddCanvasAssetsDialogState | null;
  group: CanvasAssetGroup | "all";
  canvasAssetRefs: readonly WorkflowCanvasAssetRef[];
}): AddCanvasAssetsDialogStats | null {
  if (!dialog) return null;
  const duplicateCount =
    group === "all"
      ? 0
      : dialog.candidates.filter((candidate) => detectDuplicateCanvasAssetRefs(canvasAssetRefs, candidate.node.id, group)).length;
  const addableCount = group === "all" ? 0 : Math.max(0, dialog.candidates.length - duplicateCount);

  return {
    selectedCount: dialog.selectedCount,
    imageCount: dialog.imageCount,
    addableCount,
    skippedNonImage: dialog.skippedNonImage,
    skippedUnstable: dialog.skippedUnstable,
    duplicateCount,
  };
}
