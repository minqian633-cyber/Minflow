"use client";

import { ChevronDown, Images, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { WorkflowApiModelOption } from "../api-settings/use-api-settings-model-options";
import type { AgentImageGenerationSettings } from "./agent-types";

type CompleteAgentImageGenerationSettings = Omit<Required<AgentImageGenerationSettings>, "providerId"> & {
  providerId?: string;
};
export type AgentImageModelOption = Pick<WorkflowApiModelOption, "providerId" | "providerName" | "model" | "label">;

export const DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS: CompleteAgentImageGenerationSettings = {
  model: "gpt-image-2",
  aspectRatio: "auto",
  quality: "medium",
  resolution: "1k",
  multiplier: "1x",
};

export const fallbackAgentImageModelOptions: AgentImageModelOption[] = [
  { model: "gpt-image-2", label: "GPT-image-2" },
  { model: "nano banana pro", label: "Nano Banana Pro" },
  { model: "nano banana 2", label: "Nano Banana 2" },
];
const aspectRatios = ["auto", "1:1", "9:16", "16:9", "3:4", "4:3", "3:2", "2:3", "4:5", "5:4", "21:9", "9:21"] as const;
const resolutions: Array<CompleteAgentImageGenerationSettings["resolution"]> = ["1k", "2k", "4k"];
const qualityOptions: Array<{ value: CompleteAgentImageGenerationSettings["quality"]; label: string }> = [
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
];
const imageCountOptions: Array<{ value: CompleteAgentImageGenerationSettings["multiplier"]; label: string }> = [
  { value: "1x", label: "1张" },
  { value: "2x", label: "2张" },
  { value: "4x", label: "4张" },
  { value: "8x", label: "8张" },
];

function getRatioIconClass(ratio: string) {
  if (ratio === "auto") return "h-3 w-5 border-dashed";
  if (ratio === "1:1") return "h-3.5 w-3.5";
  if (ratio === "9:16" || ratio === "3:4" || ratio === "2:3" || ratio === "9:21") return "h-4 w-2.5";
  if (ratio === "16:9" || ratio === "4:3" || ratio === "3:2" || ratio === "21:9") return "h-2.5 w-4";
  return "h-3 w-4";
}

function getRatioLabel(ratio: string) {
  return ratio === "auto" ? "自适应" : ratio;
}

export function getAgentImageModelOptionKey(option: AgentImageModelOption) {
  return `${option.providerId ?? "legacy"}:${option.model}`;
}

export function getAgentImageSettingsModelKey(settings: Pick<AgentImageGenerationSettings, "model" | "providerId">) {
  return `${settings.providerId ?? "legacy"}:${settings.model ?? ""}`;
}

export function normalizeAgentImageGenerationSettings(
  value?: AgentImageGenerationSettings
): CompleteAgentImageGenerationSettings {
  const model = typeof value?.model === "string" && value.model.trim() ? value.model.trim() : DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS.model;
  const providerId = typeof value?.providerId === "string" && value.providerId.trim() ? value.providerId.trim() : undefined;
  const aspectRatio =
    typeof value?.aspectRatio === "string" && aspectRatios.includes(value.aspectRatio as (typeof aspectRatios)[number])
      ? value.aspectRatio
      : DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS.aspectRatio;
  const quality =
    qualityOptions.find((option) => option.value === value?.quality)?.value ??
    DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS.quality;
  const resolution =
    resolutions.find((resolutionOption) => resolutionOption === value?.resolution) ??
    DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS.resolution;
  const multiplier =
    imageCountOptions.find((option) => option.value === value?.multiplier)?.value ??
    DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS.multiplier;

  return {
    model,
    ...(providerId ? { providerId } : {}),
    aspectRatio,
    quality,
    resolution,
    multiplier,
  };
}

type AgentImageSettingsPopoverProps = {
  value: AgentImageGenerationSettings;
  modelOptions?: AgentImageModelOption[];
  onChange: (settings: AgentImageGenerationSettings) => void;
};

export default function AgentImageSettingsPopover({
  value,
  modelOptions = fallbackAgentImageModelOptions,
  onChange,
}: AgentImageSettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const settings = normalizeAgentImageGenerationSettings(value);
  const selectedModelKey = getAgentImageSettingsModelKey(settings);
  const selectedImageModelLabel =
    modelOptions.find((option) => getAgentImageModelOptionKey(option) === selectedModelKey)?.label ??
    modelOptions.find((option) => option.model === settings.model)?.label ??
    settings.model;
  const qualityLabel = qualityOptions.find((option) => option.value === settings.quality)?.label ?? "中";
  const countLabel = imageCountOptions.find((option) => option.value === settings.multiplier)?.label ?? "1张";

  const updateSettings = (patch: Partial<AgentImageGenerationSettings>) => {
    onChange(normalizeAgentImageGenerationSettings({ ...settings, ...patch }));
  };

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        aria-expanded={open}
        aria-label="出图设置"
        title={`出图设置：${selectedImageModelLabel} · ${getRatioLabel(settings.aspectRatio)} · ${settings.resolution.toUpperCase()} · ${qualityLabel} · ${countLabel}`}
        className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 text-zinc-200 transition hover:bg-white/[0.08] hover:text-white"
      >
        <SlidersHorizontal className="h-3 w-3 text-[#52ffd5]" />
        <span className="max-w-[78px] truncate">{getRatioLabel(settings.aspectRatio)}</span>
        <ChevronDown className="h-3 w-3 text-zinc-500" />
      </button>

      {open ? (
        <div className="mf-agent-image-settings-popover absolute bottom-[calc(100%+8px)] right-0 z-[80] w-[260px] origin-bottom-right overflow-hidden rounded-xl border border-white/12 bg-[#202124]/98 text-zinc-100 shadow-[0_18px_56px_rgba(0,0,0,0.48)] backdrop-blur-xl">
          <div className="border-b border-white/8 px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                <Images className="h-3.5 w-3.5 text-[#52ffd5]" />
                出图参数
              </div>
              <div className="text-[10px] text-zinc-500">{settings.resolution.toUpperCase()} · {countLabel}</div>
            </div>
          </div>

          <div className="overflow-y-auto px-3 py-3" style={{ maxHeight: "min(420px, calc(100vh - 120px))" }}>
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">模型</div>
              <div className="grid gap-1.5">
                {modelOptions.map((option) => {
                  const optionKey = getAgentImageModelOptionKey(option);
                  const selected = selectedModelKey === optionKey;
                  return (
                    <button
                      key={optionKey}
                      type="button"
                      onClick={() => updateSettings({ model: option.model, providerId: option.providerId })}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition ${
                        selected
                          ? "border-white/60 bg-white/12 text-white"
                          : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                      }`}
                    >
                      <span className="min-w-0 truncate font-semibold">{option.label}</span>
                      {selected ? <span className="shrink-0 text-[10px] text-[#52ffd5]">当前</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">尺寸</div>
              <div className="grid grid-cols-3 gap-1.5">
                {resolutions.map((resolution) => (
                  <button
                    key={resolution}
                    type="button"
                    onClick={() => updateSettings({ resolution })}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      settings.resolution === resolution
                        ? "border-white/60 bg-white/12 text-white"
                        : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                    }`}
                  >
                    {resolution.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">比例</div>
              <div className="grid grid-cols-4 gap-1.5">
                {aspectRatios.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => updateSettings({ aspectRatio: ratio })}
                    className={`flex h-12 flex-col items-center justify-center gap-1 rounded-lg border text-[11px] transition ${
                      settings.aspectRatio === ratio
                        ? "border-white/60 bg-white/12 text-white"
                        : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                    }`}
                  >
                    <span className={`block rounded-[2px] border border-current ${getRatioIconClass(ratio)}`} />
                    {getRatioLabel(ratio)}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-zinc-400">质量</div>
                <div className="grid grid-cols-3 gap-1">
                  {qualityOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => updateSettings({ quality: option.value })}
                      className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition ${
                        settings.quality === option.value
                          ? "border-white/60 bg-white/12 text-white"
                          : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-zinc-400">数量</div>
                <div className="grid grid-cols-4 gap-1">
                  {imageCountOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => updateSettings({ multiplier: option.value })}
                      className={`rounded-md border px-1.5 py-1.5 text-xs font-semibold transition ${
                        settings.multiplier === option.value
                          ? "border-white/60 bg-white/12 text-white"
                          : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                      }`}
                    >
                      {option.label.replace("张", "")}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
