"use client";

import { ArrowUp, ChevronDown, LoaderCircle, Sparkles, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApiSettingsModelOptions, type WorkflowApiModelOption } from "../api-settings/use-api-settings-model-options";
import type { WorkflowImageParams } from "../workflow-types";

export type RedrawProcessMode = "auto" | "manual";

type ImageRedrawPromptBarProps = {
  layout?: "node" | "workspace";
  prompt: string;
  error: string | null;
  imageParams: WorkflowImageParams;
  processMode: RedrawProcessMode;
  isSubmitting: boolean;
  onPromptChange: (prompt: string) => void;
  onUpdateParams: (params: Partial<WorkflowImageParams>) => void;
  onProcessModeChange: (mode: RedrawProcessMode) => void;
  onSubmit: () => void;
};

const resolutions: WorkflowImageParams["resolution"][] = ["1k", "2k", "4k"];
const qualityOptions: Array<{ value: WorkflowImageParams["quality"]; label: string }> = [
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
];
const imageCountOptions = [
  { value: "1x", label: "1张" },
  { value: "2x", label: "2张" },
  { value: "4x", label: "4张" },
  { value: "8x", label: "8张" },
] as const;

export function normalizeRedrawImageMultiplier(multiplier: string) {
  return imageCountOptions.some((option) => option.value === multiplier) ? multiplier : "1x";
}

function getModelOptionKey(option: Pick<WorkflowApiModelOption, "model" | "providerId">) {
  return `${option.providerId ?? "legacy"}:${option.model}`;
}

function isGptImage2Model(model: string) {
  const normalized = model.trim().toLowerCase().replace(/\s+/g, "-");
  return normalized === "gpt-image-2" || normalized.startsWith("gpt-image-2-") || normalized.startsWith("gpt-image-2_");
}

export default function ImageRedrawPromptBar({
  layout = "node",
  prompt,
  error,
  imageParams,
  processMode,
  isSubmitting,
  onPromptChange,
  onUpdateParams,
  onProcessModeChange,
  onSubmit,
}: ImageRedrawPromptBarProps) {
  const apiModelOptions = useApiSettingsModelOptions();
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const countRef = useRef<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [countOpen, setCountOpen] = useState(false);
  const selectedRawModel = imageParams.model.trim() || "gpt-image-2";
  const selectedProviderId = imageParams.providerId?.trim() || undefined;
  const modelOptions = useMemo(() => {
    const hasSelected = apiModelOptions.imageModels.some(
      (option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? "")
    );
    if (hasSelected) return apiModelOptions.imageModels;
    return [
      {
        model: selectedRawModel,
        providerId: selectedProviderId,
        label: selectedRawModel,
        capability: "image" as const,
      },
      ...apiModelOptions.imageModels,
    ];
  }, [apiModelOptions.imageModels, selectedProviderId, selectedRawModel]);
  const selectedModelOption =
    modelOptions.find(
      (option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? "")
    ) ?? modelOptions[0];
  const supportsImageQuality = selectedModelOption?.supportsImageQuality ?? isGptImage2Model(selectedRawModel);
  const selectedImageCount = normalizeRedrawImageMultiplier(imageParams.multiplier);
  const qualityLabel = qualityOptions.find((option) => option.value === imageParams.quality)?.label ?? "高";
  const imageCountLabel = imageCountOptions.find((option) => option.value === selectedImageCount)?.label ?? "1张";
  const isWorkspace = layout === "workspace";

  useEffect(() => {
    if (!settingsOpen && !countOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (settingsRef.current?.contains(event.target) || countRef.current?.contains(event.target)) return;
      setSettingsOpen(false);
      setCountOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [countOpen, settingsOpen]);

  return (
    <div
      className={`mf-node-redraw-prompt nodrag nopan absolute z-40 rounded-2xl border border-white/10 bg-[#202123]/96 text-zinc-200 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl ${
        isWorkspace
          ? "left-full top-1/2 ml-4 flex min-h-[500px] max-h-[min(820px,calc(100vh-80px))] w-[min(340px,28vw)] -translate-y-1/2 flex-col overflow-visible"
          : "left-1/2 top-full mt-3 w-[min(780px,calc(100vw-96px))] -translate-x-1/2"
      }`}
    >
      <div className={`${isWorkspace ? "flex min-h-0 flex-1 flex-col" : "min-h-[88px]"} px-3 py-3`}>
        <textarea
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          placeholder="描述你要如何修改选中区域"
          className={`block w-full resize-none rounded-xl border border-transparent bg-transparent px-2 py-1.5 text-[14px] leading-6 text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-white/10 focus:bg-white/[0.03] ${
            isWorkspace ? "min-h-[158px] flex-1" : "h-[68px]"
          }`}
        />
        {error ? <div className="mt-1 px-2 text-xs text-red-300">{error}</div> : null}
      </div>
      <div className={`${isWorkspace ? "flex flex-col items-stretch gap-2" : "flex items-center gap-2"} min-h-[46px] shrink-0 border-t border-white/8 px-3 py-2`}>
        <label className={`flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-1.5 py-1.5 text-[13px] font-semibold hover:bg-white/7 ${isWorkspace ? "w-full" : ""}`}>
          <Sparkles className="h-3.5 w-3.5" />
          <select
            value={getModelOptionKey(selectedModelOption)}
            onChange={(event) => {
              const option = modelOptions.find((candidate) => getModelOptionKey(candidate) === event.target.value);
              if (option) onUpdateParams({ model: option.model, providerId: option.providerId });
            }}
            className={`truncate bg-transparent outline-none ${isWorkspace ? "w-full" : "max-w-[188px]"}`}
          >
            {modelOptions.map((option) => (
              <option key={getModelOptionKey(option)} value={getModelOptionKey(option)} className="bg-[#202123] text-zinc-100">
                {option.providerName ? `${option.label} · ${option.providerName}` : option.label}
              </option>
            ))}
          </select>
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
        </label>
        <div className={isWorkspace ? "flex w-full items-center gap-2" : "contents"}>
        <div ref={settingsRef} className={isWorkspace ? "relative min-w-0 flex-1" : "relative"}>
          <button
            type="button"
            onClick={() => {
              setSettingsOpen((open) => !open);
              setCountOpen(false);
            }}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2 py-1.5 text-[13px] outline-none hover:bg-white/12 ${isWorkspace ? "w-full" : ""}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            原图 · {supportsImageQuality ? `${qualityLabel} · ` : ""}{imageParams.resolution.toUpperCase()}
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
          </button>
          {settingsOpen ? (
            <div className={`absolute z-40 w-[276px] rounded-2xl border border-white/10 bg-[#242424]/98 p-3 text-zinc-300 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl ${isWorkspace ? "bottom-[calc(100%+8px)] left-0" : "bottom-[calc(100%+10px)] left-0"}`}>
              <div className="mb-3 text-sm font-semibold text-zinc-400">分辨率</div>
              <div className="mb-4 grid grid-cols-3 gap-2">
                {resolutions.map((resolution) => (
                  <button
                    key={resolution}
                    type="button"
                    onClick={() => onUpdateParams({ resolution })}
                    className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
                      imageParams.resolution === resolution
                        ? "border-white/70 bg-white/12 text-white"
                        : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                    }`}
                  >
                    {resolution.toUpperCase()}
                  </button>
                ))}
              </div>
              {supportsImageQuality ? (
                <>
                  <div className="mb-3 text-sm font-semibold text-zinc-400">图像质量</div>
                  <div className="grid grid-cols-3 gap-2">
                    {qualityOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => onUpdateParams({ quality: option.value })}
                        className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
                          imageParams.quality === option.value
                            ? "border-white/70 bg-white/12 text-white"
                            : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
        <div ref={countRef} className={isWorkspace ? "relative w-24 shrink-0" : "relative"}>
          <button
            type="button"
            onClick={() => {
              setCountOpen((open) => !open);
              setSettingsOpen(false);
            }}
            disabled={isSubmitting}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2 py-1.5 text-[13px] font-semibold outline-none transition hover:bg-white/12 disabled:cursor-wait disabled:opacity-70 ${isWorkspace ? "w-full" : ""}`}
          >
            {imageCountLabel}
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
          </button>
          {countOpen ? (
            <div className={`absolute z-40 w-20 overflow-hidden rounded-xl border border-white/10 bg-[#242424]/98 py-1 text-center text-sm font-semibold text-zinc-300 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl ${isWorkspace ? "bottom-[calc(100%+8px)] right-0" : "bottom-[calc(100%+8px)] right-0"}`}>
              {imageCountOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onUpdateParams({ multiplier: option.value });
                    setCountOpen(false);
                  }}
                  className={`block w-full px-3 py-2 transition ${
                    selectedImageCount === option.value ? "bg-white/12 text-white" : "hover:bg-white/8 hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        </div>
        <div className={`flex shrink-0 rounded-xl bg-white/8 p-0.5 text-[13px] font-semibold ${isWorkspace ? "w-full" : ""}`}>
          {(
            [
              {
                value: "auto",
                label: "自动",
                description: "自动合成：按涂抹遮罩把 AI 结果合回原图，仅保留选区改动",
              },
              {
                value: "manual",
                label: "手动",
                description: "手动模式：仍按涂抹区域生成，保留原始结果供 PS 后期叠加",
              },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              title={option.description}
              aria-label={option.description}
              onClick={() => onProcessModeChange(option.value)}
              disabled={isSubmitting}
              className={`rounded-[10px] px-2.5 py-1.5 transition disabled:cursor-wait disabled:opacity-70 ${isWorkspace ? "flex-1" : ""} ${
                processMode === option.value
                  ? "bg-[#52ffd5] text-zinc-950 shadow-[0_0_18px_rgba(82,255,213,0.2)]"
                  : "text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className={`${isWorkspace ? "w-full" : "ml-auto"} flex shrink-0 items-center gap-1.5`}>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting}
            className={`flex h-9 ${isWorkspace ? "w-full rounded-xl" : "w-9 rounded-full"} items-center justify-center border border-white/35 bg-white text-zinc-950 shadow-[0_8px_26px_rgba(255,255,255,0.16)] transition hover:scale-105 hover:bg-zinc-100 active:scale-95 disabled:cursor-wait ${
              isSubmitting ? "bg-[#8bffdf] text-zinc-950 shadow-[0_0_24px_rgba(82,255,213,0.28)]" : ""
            }`}
            aria-label={isSubmitting ? "正在重绘" : "提交重绘"}
          >
            {isSubmitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
