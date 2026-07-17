"use client";

import { useMemo, type ReactNode } from "react";
import { Camera, Images, RotateCcw, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { useApiSettingsModelOptions, type WorkflowApiModelOption } from "../api-settings/use-api-settings-model-options";
import {
  DEFAULT_MULTI_ANGLE_CAMERA_STATE,
  MULTI_ANGLE_CAMERA_LIMITS,
  normalizeMultiAngleCameraState,
} from "./multi-angle-camera";
import { findMatchingMultiAnglePresetId, getMultiAnglePresetCamera, MULTI_ANGLE_PRESETS } from "./multi-angle-presets";
import { buildMultiAngleAutoPrompt } from "./multi-angle-prompt";
import type { MultiAngleEditorValue } from "./multi-angle-editor-state";
import {
  MULTI_ANGLE_GENERATION_COUNTS,
  type MultiAngleCameraState,
  type MultiAngleGenerationCount,
  type MultiAngleOutputSizeDecision,
  type MultiAnglePresetId,
} from "./multi-angle-types";
import { MultiAngleViewport } from "./MultiAngleViewport";

export type { MultiAngleEditorValue } from "./multi-angle-editor-state";

export type MultiAngleEditorProps = {
  actions?: ReactNode;
  className?: string;
  disabled?: boolean;
  imageLabel?: string;
  imageUrl: string;
  onChange: (value: MultiAngleEditorValue) => void;
  onClose?: () => void;
  outputSize?: MultiAngleOutputSizeDecision;
  value: MultiAngleEditorValue;
};

type CameraControlDefinition = {
  key: keyof MultiAngleCameraState;
  label: string;
  step: number;
  unit: string;
};

const CAMERA_CONTROLS: ReadonlyArray<CameraControlDefinition> = [
  { key: "yaw", label: "水平环绕", step: 1, unit: "°" },
  { key: "pitch", label: "垂直俯仰", step: 1, unit: "°" },
  { key: "distance", label: "相机距离", step: 0.1, unit: "" },
  { key: "fov", label: "镜头视场", step: 1, unit: "°" },
  { key: "roll", label: "画面滚转", step: 1, unit: "°" },
];

function getModelOptionKey(option: Pick<WorkflowApiModelOption, "model" | "providerId">) {
  return `${option.providerId ?? "legacy"}:${option.model}`;
}

function getCameraControlValueLabel(
  definition: CameraControlDefinition,
  value: number
) {
  const normalizedValue = definition.step < 1 ? value.toFixed(1) : Math.round(value).toString();
  return `${normalizedValue}${definition.unit}`;
}

export function MultiAngleEditor({
  actions,
  className,
  disabled = false,
  imageLabel = "当前图片",
  imageUrl,
  onChange,
  onClose,
  outputSize,
  value,
}: MultiAngleEditorProps) {
  const apiModelOptions = useApiSettingsModelOptions();
  const camera = normalizeMultiAngleCameraState(value.camera);
  const autoPrompt = buildMultiAngleAutoPrompt({ camera, presetId: value.presetId });
  const selectedRawModel = value.model.trim() || "gpt-image-2";
  const selectedProviderId = value.providerId?.trim() || undefined;
  const modelOptions = useMemo(() => {
    const hasSelected = apiModelOptions.imageModels.some(
      (option) =>
        option.model === selectedRawModel &&
        (option.providerId ?? "") === (selectedProviderId ?? "")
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
      (option) =>
        option.model === selectedRawModel &&
        (option.providerId ?? "") === (selectedProviderId ?? "")
    ) ?? modelOptions[0];

  const updateCamera = (nextCamera: MultiAngleCameraState) => {
    const normalizedCamera = normalizeMultiAngleCameraState(nextCamera);
    onChange({
      ...value,
      camera: normalizedCamera,
      presetId: findMatchingMultiAnglePresetId(normalizedCamera),
    });
  };

  const updateCameraControl = (key: keyof MultiAngleCameraState, nextValue: number) => {
    updateCamera({ ...camera, [key]: nextValue });
  };

  const applyPreset = (presetId: MultiAnglePresetId) => {
    if (disabled) return;
    onChange({
      ...value,
      camera: presetId === "custom" ? camera : getMultiAnglePresetCamera(presetId),
      presetId,
    });
  };

  const resetCamera = () => {
    if (disabled) return;
    onChange({
      ...value,
      camera: { ...DEFAULT_MULTI_ANGLE_CAMERA_STATE },
      presetId: "custom",
    });
  };

  const updateModel = (optionKey: string) => {
    const option = modelOptions.find((candidate) => getModelOptionKey(candidate) === optionKey);
    if (!option) return;
    onChange({
      ...value,
      camera,
      model: option.model,
      providerId: option.providerId,
    });
  };

  const updateCount = (count: MultiAngleGenerationCount) => {
    onChange({ ...value, camera, count });
  };

  return (
    <section
      aria-label="多角度编辑器"
      className={[
        "mf-multi-angle-editor flex w-[min(980px,calc(100vw-48px))] max-h-[min(820px,calc(100vh-48px))] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#202123]/98 text-zinc-100 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl",
        className ?? "",
      ].join(" ")}
      data-testid="multi-angle-editor"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#52e7c5]/20 bg-[#52e7c5]/10 text-[#66f0d0]">
            <Camera className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-white">多角度编辑器</h2>
              <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] font-bold tracking-[0.16em] text-zinc-500">
                3D CAMERA
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-zinc-500">{imageLabel}</p>
          </div>
        </div>
        {onClose ? (
          <button
            aria-label="关闭多角度编辑器"
            className="rounded-lg p-2 text-zinc-500 transition hover:bg-white/8 hover:text-white"
            onClick={onClose}
            type="button"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        ) : null}
      </header>

      <div className="shrink-0 overflow-x-auto border-b border-white/8 px-5 py-3">
        <div className="flex min-w-max gap-2" aria-label="多角度预设" role="list">
          {MULTI_ANGLE_PRESETS.map((preset) => {
            const selected = value.presetId === preset.id;
            return (
              <button
                aria-pressed={selected}
                className={[
                  "rounded-lg border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
                  selected
                    ? "border-white/20 bg-white/14 text-white"
                    : "border-white/9 bg-white/[0.025] text-zinc-500 hover:border-white/16 hover:bg-white/7 hover:text-zinc-200",
                ].join(" ")}
                disabled={disabled}
                key={preset.id}
                onClick={() => applyPreset(preset.id)}
                title={preset.description}
                type="button"
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(360px,0.95fr)_minmax(360px,1.05fr)]">
          <MultiAngleViewport
            camera={camera}
            disabled={disabled}
            imageUrl={imageUrl}
            onCameraChange={updateCamera}
            onReset={resetCamera}
          />

          <div className="rounded-2xl border border-white/10 bg-black/12 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <SlidersHorizontal className="h-4 w-4 text-zinc-500" />
              相机参数
            </div>
            <div className="mt-4 space-y-4">
              {CAMERA_CONTROLS.map((definition) => {
                const limits = MULTI_ANGLE_CAMERA_LIMITS[definition.key];
                const controlValue = camera[definition.key];
                return (
                  <label className="block" key={definition.key}>
                    <span className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-zinc-400">{definition.label}</span>
                      <span className="min-w-14 rounded-md border border-white/8 bg-black/22 px-2 py-1 text-right font-mono text-[11px] text-zinc-200">
                        {getCameraControlValueLabel(definition, controlValue)}
                      </span>
                    </span>
                    <input
                      aria-label={definition.label}
                      className="mt-2 h-1.5 w-full cursor-pointer accent-[#4de7c5] disabled:cursor-not-allowed"
                      disabled={disabled}
                      max={limits.max}
                      min={limits.min}
                      onChange={(event) =>
                        updateCameraControl(definition.key, Number(event.target.value))
                      }
                      step={definition.step}
                      type="range"
                      value={controlValue}
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-black/12 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-zinc-300">自动视角提示词</p>
              <span className="rounded-full border border-[#52e7c5]/15 bg-[#52e7c5]/8 px-2 py-0.5 text-[9px] font-semibold text-[#65e6ca]">
                实时联动
              </span>
            </div>
            <div
              aria-label="自动视角提示词"
              className="mt-3 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-xl border border-white/8 bg-black/20 px-3.5 py-3 text-xs leading-5 text-zinc-400"
              data-testid="multi-angle-auto-prompt"
            >
              {autoPrompt}
            </div>
          </div>

          <label className="rounded-2xl border border-white/10 bg-black/12 p-4">
            <span className="text-xs font-semibold text-zinc-300">补充提示词</span>
            <span className="ml-2 text-[10px] text-zinc-600">不会被相机参数覆盖</span>
            <textarea
              className="mt-3 min-h-32 w-full resize-none rounded-xl border border-white/8 bg-black/20 px-3.5 py-3 text-xs leading-5 text-zinc-200 outline-none transition placeholder:text-zinc-600 hover:border-white/14 focus:border-[#4de7c5]/45 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={disabled}
              onChange={(event) => onChange({ ...value, camera, userPrompt: event.target.value })}
              placeholder="补充主体、材质或构图要求……"
              value={value.userPrompt}
            />
          </label>
        </div>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-white/10 px-5 py-4">
        <button
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/7 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          disabled={disabled}
          onClick={resetCamera}
          type="button"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重置相机
        </button>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          <div
            aria-label="输出规格"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/9 bg-white/[0.035] px-3 text-xs text-zinc-400"
            title="自动保持原图比例并匹配输出规格"
          >
            <Images className="h-3.5 w-3.5 text-zinc-500" />
            原图 {outputSize ? `${outputSize.aspectRatio} · ${outputSize.resolution.toUpperCase()}` : "· 自动"}
          </div>

          <label className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-lg border border-white/9 bg-white/[0.035] px-2.5 text-xs text-zinc-300">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="sr-only">生成模型</span>
            <select
              aria-label="生成模型"
              className="max-w-48 bg-transparent outline-none disabled:cursor-not-allowed disabled:opacity-50"
              disabled={disabled}
              onChange={(event) => updateModel(event.target.value)}
              value={getModelOptionKey(selectedModelOption)}
            >
              {modelOptions.map((option) => (
                <option
                  className="bg-[#202123] text-zinc-100"
                  key={getModelOptionKey(option)}
                  value={getModelOptionKey(option)}
                >
                  {option.providerName ? `${option.label} · ${option.providerName}` : option.label}
                </option>
              ))}
            </select>
          </label>

          <div
            aria-label="生成数量"
            className="inline-flex h-9 items-center rounded-lg border border-white/9 bg-white/[0.035] p-1"
            role="group"
          >
            {MULTI_ANGLE_GENERATION_COUNTS.map((count) => (
              <button
                aria-pressed={value.count === count}
                className={[
                  "h-7 min-w-9 rounded-md px-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
                  value.count === count
                    ? "bg-white/14 text-white"
                    : "text-zinc-500 hover:bg-white/8 hover:text-zinc-200",
                ].join(" ")}
                disabled={disabled}
                key={count}
                onClick={() => updateCount(count)}
                type="button"
              >
                {count}张
              </button>
            ))}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      </footer>
    </section>
  );
}
