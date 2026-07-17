"use client";

import { useEffect } from "react";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import { MultiAngleEditor } from "./MultiAngleEditor";
import type { MultiAngleEditorValue } from "./multi-angle-editor-state";
import { resolveMultiAngleOutputSize } from "./multi-angle-output-size";

export type MultiAngleEditorOverlayProps = {
  node: WorkflowCanvasNode;
  onChange: (value: MultiAngleEditorValue) => void;
  onClose: () => void;
  value: MultiAngleEditorValue;
};

export function MultiAngleEditorOverlay({
  node,
  onChange,
  onClose,
  value,
}: MultiAngleEditorOverlayProps) {
  const imageParams = node.data.params as WorkflowImageParams;
  const outputSize = resolveMultiAngleOutputSize({
    sourceWidth: imageParams.sourceImageWidth,
    sourceHeight: imageParams.sourceImageHeight,
    fallbackAspectRatio: imageParams.aspectRatio,
    fallbackResolution: imageParams.resolution,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  if (!imageParams.sourceImageUrl) return null;

  return (
    <div
      aria-label="多角度编辑器弹层"
      aria-modal="true"
      className="nodrag nopan nowheel nokey absolute inset-0 z-[1850] flex items-center justify-center bg-black/68 p-6 backdrop-blur-sm"
      data-testid="multi-angle-editor-overlay"
      onPointerDown={onClose}
      role="dialog"
    >
      <div className="max-h-full max-w-full" onPointerDown={(event) => event.stopPropagation()}>
        <MultiAngleEditor
          imageLabel={imageParams.sourceImageName || node.data.title || "当前图片"}
          imageUrl={imageParams.sourceImageUrl}
          onChange={onChange}
          onClose={onClose}
          outputSize={outputSize}
          value={value}
        />
      </div>
    </div>
  );
}
