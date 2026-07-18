"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, LoaderCircle } from "lucide-react";
import type { WorkflowApiModelOption } from "../api-settings/use-api-settings-model-options";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import { MultiAngleEditor } from "./MultiAngleEditor";
import { buildMultiAngleAiPromptBasisKey } from "./multi-angle-ai-prompt";
import { requestMultiAngleAiPrompt } from "./multi-angle-ai-prompt-client";
import type { MultiAngleEditorValue } from "./multi-angle-editor-state";
import { resolveMultiAngleOutputSize } from "./multi-angle-output-size";

export type MultiAngleEditorOverlayProps = {
  node: WorkflowCanvasNode;
  onChange: (value: MultiAngleEditorValue) => void;
  onClose: () => void;
  onGenerate: (value: MultiAngleEditorValue) => Promise<unknown>;
  onCancel?: () => void;
  resolveSourceImageUrl?: (sourceImageUrl: string) => Promise<string>;
  value: MultiAngleEditorValue;
};

export function MultiAngleEditorOverlay({
  node,
  onChange,
  onClose,
  onGenerate,
  onCancel,
  resolveSourceImageUrl,
  value,
}: MultiAngleEditorOverlayProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isGeneratingAiPrompt, setIsGeneratingAiPrompt] = useState(false);
  const [aiPromptError, setAiPromptError] = useState<string | null>(null);
  const aiPromptRequestIdRef = useRef(0);
  const valueRef = useRef(value);
  const imageParams = node.data.params as WorkflowImageParams;
  const outputSize = resolveMultiAngleOutputSize({
    sourceWidth: imageParams.sourceImageWidth,
    sourceHeight: imageParams.sourceImageHeight,
    fallbackAspectRatio: imageParams.aspectRatio,
    fallbackResolution: imageParams.resolution,
  });

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const closeEditor = useCallback(() => {
    aiPromptRequestIdRef.current += 1;
    if (isSubmitting) onCancel?.();
    onClose();
  }, [isSubmitting, onCancel, onClose]);

  const submitGeneration = async () => {
    if (isSubmitting || isGeneratingAiPrompt) return;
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

  const submitAiPrompt = async (
    option: Pick<WorkflowApiModelOption, "model" | "providerId">
  ) => {
    if (isSubmitting || isGeneratingAiPrompt || !imageParams.sourceImageUrl) return;
    const requestId = aiPromptRequestIdRef.current + 1;
    aiPromptRequestIdRef.current = requestId;
    setIsGeneratingAiPrompt(true);
    setAiPromptError(null);
    try {
      const requestValue = valueRef.current;
      const result = await requestMultiAngleAiPrompt(
        {
          sourceImageUrl: imageParams.sourceImageUrl,
          camera: requestValue.camera,
          presetId: requestValue.presetId,
          userPrompt: requestValue.userPrompt,
          model: option.model,
          providerId: option.providerId,
          mock: process.env.NEXT_PUBLIC_MINFLOW_WORKFLOW_AGENT_MOCK_AI === "true",
        },
        { resolveSourceImageUrl }
      );
      if (aiPromptRequestIdRef.current !== requestId) return;

      const currentValue = valueRef.current;
      const currentBasisKey = buildMultiAngleAiPromptBasisKey({
        camera: currentValue.camera,
        presetId: currentValue.presetId,
      });
      if (currentBasisKey !== result.basisKey) {
        setAiPromptError("视角已经变化，请重新生成 AI 提示词。");
        return;
      }
      onChange({
        ...currentValue,
        reasoningModel: option.model,
        reasoningProviderId: option.providerId,
        aiPrompt: result.aiPrompt,
        aiPromptBasisKey: result.basisKey,
      });
    } catch (requestError) {
      if (aiPromptRequestIdRef.current !== requestId) return;
      setAiPromptError(
        requestError instanceof Error ? requestError.message : "AI 提示词生成失败，请稍后重试。"
      );
    } finally {
      if (aiPromptRequestIdRef.current === requestId) setIsGeneratingAiPrompt(false);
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
                disabled={isSubmitting || isGeneratingAiPrompt}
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
          aiPromptError={aiPromptError}
          disabled={isSubmitting || isGeneratingAiPrompt}
          imageLabel={imageParams.sourceImageName || node.data.title || "当前图片"}
          imageUrl={imageParams.sourceImageUrl}
          isGeneratingAiPrompt={isGeneratingAiPrompt}
          onChange={onChange}
          onClose={closeEditor}
          onGenerateAiPrompt={submitAiPrompt}
          outputSize={outputSize}
          value={value}
        />
      </div>
    </div>
  );
}
