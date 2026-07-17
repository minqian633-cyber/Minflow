"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUp, LoaderCircle } from "lucide-react";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import { MultiAngleEditor } from "./MultiAngleEditor";
import type { MultiAngleEditorValue } from "./multi-angle-editor-state";
import { resolveMultiAngleOutputSize } from "./multi-angle-output-size";

export type MultiAngleEditorOverlayProps = {
  node: WorkflowCanvasNode;
  onChange: (value: MultiAngleEditorValue) => void;
  onClose: () => void;
  onGenerate: (value: MultiAngleEditorValue) => Promise<unknown>;
  onCancel?: () => void;
  value: MultiAngleEditorValue;
};

export function MultiAngleEditorOverlay({
  node,
  onChange,
  onClose,
  onGenerate,
  onCancel,
  value,
}: MultiAngleEditorOverlayProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imageParams = node.data.params as WorkflowImageParams;
  const outputSize = resolveMultiAngleOutputSize({
    sourceWidth: imageParams.sourceImageWidth,
    sourceHeight: imageParams.sourceImageHeight,
    fallbackAspectRatio: imageParams.aspectRatio,
    fallbackResolution: imageParams.resolution,
  });

  const closeEditor = useCallback(() => {
    if (isSubmitting) onCancel?.();
    onClose();
  }, [isSubmitting, onCancel, onClose]);

  const submitGeneration = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await onGenerate(value);
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "多角度图片生成失败。");
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeEditor();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeEditor]);

  if (!imageParams.sourceImageUrl) return null;

  return (
    <div
      aria-label="多角度编辑器弹层"
      aria-modal="true"
      className="mf-multi-angle-overlay nodrag nopan nowheel nokey absolute inset-0 z-[1850] flex items-center justify-center bg-black/68 p-6 backdrop-blur-sm"
      data-testid="multi-angle-editor-overlay"
      onPointerDown={closeEditor}
      role="dialog"
    >
      <div className="max-h-full max-w-full" onPointerDown={(event) => event.stopPropagation()}>
        <MultiAngleEditor
          actions={
            <>
              {error ? (
                <span className="mf-multi-angle-error max-w-56 text-right text-xs text-red-300" role="alert">
                  {error}
                </span>
              ) : null}
              <button
                aria-label={isSubmitting ? "正在生成多角度图片" : "生成多角度图片"}
                className="mf-multi-angle-generate-button inline-flex h-9 items-center gap-2 rounded-lg border border-white/35 bg-white px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-70"
                disabled={isSubmitting}
                onClick={submitGeneration}
                type="button"
              >
                {isSubmitting ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowUp className="h-3.5 w-3.5" />
                )}
                {isSubmitting ? "生成中" : "生成"}
              </button>
            </>
          }
          disabled={isSubmitting}
          imageLabel={imageParams.sourceImageName || node.data.title || "当前图片"}
          imageUrl={imageParams.sourceImageUrl}
          onChange={onChange}
          onClose={closeEditor}
          outputSize={outputSize}
          value={value}
        />
      </div>
    </div>
  );
}
