"use client";

import { ArrowUp, BookOpen, Box, ChevronDown, Globe2, Image as ImageIcon, LoaderCircle, Sparkles, Square, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApiSettingsModelOptions } from "../api-settings/use-api-settings-model-options";
import AgentImageSettingsPopover, {
  DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS,
  fallbackAgentImageModelOptions,
  getAgentImageModelOptionKey,
  getAgentImageSettingsModelKey,
} from "./agent-image-settings-popover";
import type { AgentImageGenerationSettings, AgentMessageAttachment } from "./agent-types";

type AgentComposerTemplateAction = {
  templateId: string;
  label: string;
  shortDescription: string;
  longDescription: string;
  category: string;
  requiredSelectionLabel: string;
  estimatedNodeCount: number;
  estimatedToolCallCount: number;
  riskLevel: string;
  prompt: string;
  previewSummary: string;
  recommendedNextActions: string[];
};

type AgentComposerProps = {
  engine?: "minflow" | "codex";
  isSending: boolean;
  quickActions: string[];
  templateActions?: AgentComposerTemplateAction[];
  imageReferences?: AgentComposerImageReference[];
  implicitImageReferences?: AgentComposerImageReference[];
  onEditWithImageReferences?: () => void;
  onClearImageReferences?: () => void;
  onRemoveImageReference?: (nodeId: string) => void;
  imageGenerationSettings?: AgentImageGenerationSettings;
  onImageGenerationSettingsChange?: (settings: AgentImageGenerationSettings) => void;
  onStop?: () => Promise<void> | void;
  onSubmit: (
    message: string,
    options?: {
      requestMessage?: string;
      attachments?: AgentMessageAttachment[];
      imageGenerationSettings?: AgentImageGenerationSettings;
      webSearchEnabled?: boolean;
      apiImageModeEnabled?: boolean;
    }
  ) => Promise<void>;
};

const WEB_SEARCH_STORAGE_KEY = "minflow.agent.webSearchEnabled";
const CODEX_API_IMAGE_MODE_STORAGE_KEY = "minflow.codexAgent.apiImageModeEnabled";

export type AgentComposerImageReference = {
  nodeId: string;
  title: string;
  imageUrl?: string;
  mediaRef?: string;
  artifactId?: string;
  width?: number;
  height?: number;
};

type ComposerSkill = {
  id: string;
  title: string;
  description: string;
  category: string;
  prompt: string;
  icon: "template" | "quick";
};
type AgentImageGenerationSettingsUpdate =
  | AgentImageGenerationSettings
  | ((current: AgentImageGenerationSettings) => AgentImageGenerationSettings);

const skillCategories = ["Video", "Social Media", "E-Commerce", "Branding"] as const;
const TEXTAREA_MIN_HEIGHT = 36;
const TEXTAREA_MAX_HEIGHT = 120;

function safeText(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function formatCategory(value: unknown) {
  const category = safeText(value, "workflow").toLowerCase();
  if (category.includes("ecommerce") || category.includes("commerce") || category.includes("image")) return "E-Commerce";
  if (category.includes("website") || category.includes("branding")) return "Branding";
  if (category.includes("video")) return "Video";
  return "Social Media";
}

function normalizeImplicitImageReferenceIntent(text: string) {
  return text
    .toLowerCase()
    .replace(/[，。！？、；：]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shouldAttachImplicitImageReferences(text: string) {
  const normalized = normalizeImplicitImageReferenceIntent(text);
  if (!normalized) return false;

  const noReferenceTerms = [
    "不要使用参考图",
    "不要使用任何参考图",
    "不要用参考图",
    "不要用任何参考图",
    "不使用参考图",
    "不使用任何参考图",
    "不用参考图",
    "无需参考图",
    "不带参考图",
    "no reference image",
    "without reference image",
    "do not use reference image",
    "don't use reference image",
  ];
  if (noReferenceTerms.some((term) => normalized.includes(term))) return false;

  const contextSearchText = [
    "当前图片模型",
    "当前图像模型",
    "当前生图模型",
    "当前出图模型",
    "当前图片生成模型",
    "当前图像生成模型",
    "current image model",
    "current image generation model",
  ].reduce((value, term) => value.replaceAll(term, " "), normalized);

  const terms = [
    "这张图",
    "这张图片",
    "这张照片",
    "这个图",
    "当前图",
    "当前图片",
    "选中图",
    "选中的图",
    "选中图片",
    "引用图",
    "参考图",
    "原图",
    "把这张",
    "按这张",
    "参考这张",
    "根据这张",
    "图生图",
    "改图",
    "修图",
    "重绘",
    "换背景",
    "去背景",
    "this image",
    "this picture",
    "selected image",
    "current image",
    "reference image",
    "edit this image",
    "change this image",
    "use this image",
  ];

  return terms.some((term) => contextSearchText.includes(term));
}

export default function AgentComposer({
  engine = "minflow",
  isSending,
  quickActions,
  templateActions = [],
  imageReferences = [],
  implicitImageReferences = [],
  onEditWithImageReferences,
  onClearImageReferences,
  onRemoveImageReference,
  imageGenerationSettings: controlledImageGenerationSettings,
  onImageGenerationSettingsChange,
  onStop,
  onSubmit,
}: AgentComposerProps) {
  const [draft, setDraft] = useState("");
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [selectedSkillCategory, setSelectedSkillCategory] = useState<string | null>(null);
  const [selectedSkill, setSelectedSkill] = useState<ComposerSkill | null>(null);
  const [imageModelOpen, setImageModelOpen] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(WEB_SEARCH_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [codexApiImageModeEnabled, setCodexApiImageModeEnabled] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(CODEX_API_IMAGE_MODE_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [uncontrolledImageGenerationSettings, setUncontrolledImageGenerationSettings] = useState<AgentImageGenerationSettings>(
    DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS
  );
  const imageGenerationSettings = controlledImageGenerationSettings ?? uncontrolledImageGenerationSettings;
  const updateImageGenerationSettings = useCallback(
    (next: AgentImageGenerationSettingsUpdate) => {
      const resolved = typeof next === "function" ? next(imageGenerationSettings) : next;
      if (onImageGenerationSettingsChange) {
        onImageGenerationSettingsChange(resolved);
        return;
      }
      setUncontrolledImageGenerationSettings(resolved);
    },
    [imageGenerationSettings, onImageGenerationSettingsChange]
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageModelRef = useRef<HTMLDivElement | null>(null);
  const apiModelOptions = useApiSettingsModelOptions();

  const safeQuickActions = useMemo(
    () => (Array.isArray(quickActions) ? quickActions.filter((action) => typeof action === "string" && action.trim()) : []),
    [quickActions]
  );
  const safeTemplateActions = useMemo(
    () =>
      Array.isArray(templateActions)
        ? templateActions.filter(
            (action) =>
              action &&
              typeof action.templateId === "string" &&
              action.templateId.trim() &&
              typeof action.prompt === "string" &&
              action.prompt.trim()
          )
        : [],
    [templateActions]
  );
  const skills = useMemo<ComposerSkill[]>(() => {
    const templateSkills = safeTemplateActions.map((action, index) => ({
      id: safeText(action.templateId, `template_${index}`),
      title: safeText(action.label, "未命名 Skill"),
      description: safeText(action.shortDescription || action.previewSummary, "点击后会让 Agent 使用这项能力继续处理当前画布。"),
      category: formatCategory(action.category),
      prompt: action.prompt,
      icon: "template" as const,
    }));
    const quickSkills = safeQuickActions.slice(0, 4).map((action, index) => ({
      id: `quick_${index}`,
      title: action,
      description: "常用画布操作，可直接交给 Agent 执行。",
      category: "Branding",
      prompt: action,
      icon: "quick" as const,
    }));

    return [...templateSkills, ...quickSkills];
  }, [safeQuickActions, safeTemplateActions]);
  const visibleSkills = useMemo(
    () => (selectedSkillCategory ? skills.filter((skill) => skill.category === selectedSkillCategory) : skills),
    [selectedSkillCategory, skills]
  );
  const isCodexEngine = engine === "codex";
  const useApiImageModelOptions = apiModelOptions.loaded && apiModelOptions.imageModels.length > 0;
  const imageModelOptions = useMemo(
    () => (useApiImageModelOptions ? apiModelOptions.imageModels : fallbackAgentImageModelOptions),
    [apiModelOptions.imageModels, useApiImageModelOptions]
  );
  const rawSelectedImageModelKey = getAgentImageSettingsModelKey(imageGenerationSettings);
  const exactSelectedImageModelOption = imageModelOptions.find((option) => getAgentImageModelOptionKey(option) === rawSelectedImageModelKey);
  const selectedImageModelOption =
    exactSelectedImageModelOption ??
    (useApiImageModelOptions
      ? imageModelOptions[0]
      : imageModelOptions.find((option) => option.model === imageGenerationSettings.model));
  const effectiveImageGenerationSettings =
    selectedImageModelOption && useApiImageModelOptions && !exactSelectedImageModelOption
      ? {
          ...imageGenerationSettings,
          model: selectedImageModelOption.model,
          providerId: selectedImageModelOption.providerId,
        }
      : imageGenerationSettings;
  const selectedImageModelKey = getAgentImageSettingsModelKey(effectiveImageGenerationSettings);
  const selectedImageModelLabel =
    selectedImageModelOption?.label ?? safeText(effectiveImageGenerationSettings.model, DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS.model);
  const imageModelDisabled = isCodexEngine && !codexApiImageModeEnabled;

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, TEXTAREA_MIN_HEIGHT), TEXTAREA_MAX_HEIGHT);
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > TEXTAREA_MAX_HEIGHT ? "auto" : "hidden";
  }, [draft, selectedSkill, imageReferences.length]);

  useEffect(() => {
    if (!imageModelOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (imageModelRef.current?.contains(event.target)) return;
      setImageModelOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [imageModelOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WEB_SEARCH_STORAGE_KEY, webSearchEnabled ? "true" : "false");
    } catch {
      // Best effort only.
    }
  }, [webSearchEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CODEX_API_IMAGE_MODE_STORAGE_KEY, codexApiImageModeEnabled ? "true" : "false");
    } catch {
      // Best effort only.
    }
  }, [codexApiImageModeEnabled]);

  const submit = async (message: string) => {
    const trimmed = message.trim();
    const requestMessage = selectedSkill
      ? `${selectedSkill.prompt}${trimmed ? `\n\n用户补充：${trimmed}` : ""}`
      : trimmed || "请根据我引用的图片继续处理。";
    const effectiveImageReferences =
      imageReferences.length > 0
        ? imageReferences
        : shouldAttachImplicitImageReferences(requestMessage)
          ? implicitImageReferences
          : [];
    const hasImageReferences = effectiveImageReferences.length > 0;
    if ((!trimmed && !selectedSkill && !hasImageReferences) || isSending) return;
    const displayMessage = trimmed || (selectedSkill ? `使用 ${selectedSkill.title}` : "请根据我引用的图片继续处理。");
    const attachments: AgentMessageAttachment[] = [
      ...(selectedSkill
        ? [
            {
              id: selectedSkill.id,
              type: "skill" as const,
              label: selectedSkill.title,
            },
          ]
        : []),
      ...effectiveImageReferences.map((reference) => ({
        id: reference.nodeId,
        type: "image" as const,
        label: reference.title || "Image",
        nodeId: reference.nodeId,
        imageUrl: reference.imageUrl,
        mediaRef: reference.mediaRef,
        artifactId: reference.artifactId,
        width: reference.width,
        height: reference.height,
      })),
    ];
    setDraft("");
    setSkillsOpen(false);
    setImageModelOpen(false);
    setSelectedSkill(null);
    const executionImageGenerationSettings = { ...effectiveImageGenerationSettings };
    delete executionImageGenerationSettings.multiplier;
    const submitPromise = onSubmit(displayMessage, {
      requestMessage,
      attachments,
      imageGenerationSettings: executionImageGenerationSettings,
      ...(isCodexEngine ? { apiImageModeEnabled: codexApiImageModeEnabled } : { webSearchEnabled }),
    });
    onClearImageReferences?.();
    await submitPromise;
  };

  return (
    <div className="mf-agent-composer relative shrink-0 bg-[#1d1d20] px-3 pb-3 pt-1.5">
      {skillsOpen ? (
        <div className="absolute bottom-[calc(100%+8px)] left-3 right-3 z-20 overflow-hidden rounded-xl border border-white/12 bg-[#202124]/98 text-zinc-100 shadow-[0_14px_56px_rgba(0,0,0,0.48)] backdrop-blur-xl">
          <div className="px-3 pt-3">
            <div className="text-xs font-semibold text-white">Skills</div>
            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
              {skillCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setSelectedSkillCategory((current) => (current === category ? null : category))}
                  className={[
                    "inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition",
                    selectedSkillCategory === category
                      ? "border-white/30 bg-white/[0.14] text-white"
                      : "border-white/10 bg-white/[0.04] text-zinc-300 hover:border-white/18 hover:bg-white/[0.08] hover:text-white",
                  ].join(" ")}
                  aria-pressed={selectedSkillCategory === category}
                >
                  {category === "Video" ? <Box className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                  {category}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2 max-h-[216px] overflow-y-auto px-2.5 pb-2.5">
            {visibleSkills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                disabled={isSending}
                onClick={() => {
                  setSelectedSkill(skill);
                  setSkillsOpen(false);
                }}
                className="grid w-full grid-cols-[32px_minmax(0,1fr)] gap-2 rounded-lg px-1.5 py-2 text-left transition hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-[#9bff8a]">
                  {skill.icon === "template" ? <BookOpen className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-zinc-100">{skill.title}</span>
                  <span className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-zinc-500">{skill.description}</span>
                </span>
              </button>
            ))}
            {visibleSkills.length === 0 ? <div className="px-3 py-6 text-center text-xs text-zinc-500">暂无可用 Skills。</div> : null}
          </div>
        </div>
      ) : null}

      <div className="mf-agent-input rounded-xl border border-white/12 bg-[#1d1d20] p-2.5 shadow-[0_12px_30px_rgba(0,0,0,0.28)]">
        {selectedSkill ? (
          <div className="mb-1.5 flex">
            <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-1 text-[10px] text-zinc-200">
              {selectedSkill.icon === "template" ? <BookOpen className="h-3 w-3 text-[#9bff8a]" /> : <Sparkles className="h-3 w-3 text-[#9bff8a]" />}
              <span className="min-w-0 truncate">{selectedSkill.title}</span>
              <button
                type="button"
                onClick={() => setSelectedSkill(null)}
                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-white/10 hover:text-white"
                aria-label="移除 Skill"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          </div>
        ) : null}
        {imageReferences.length > 0 ? (
          <div className="mb-1.5 flex max-h-[58px] flex-wrap gap-1 overflow-y-auto pr-1">
            {imageReferences.map((reference) => (
              <span
                key={reference.nodeId}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-1 text-[10px] text-zinc-300"
              >
                <span className="h-4 w-4 shrink-0 overflow-hidden rounded border border-white/10 bg-black/20">
                  {reference.imageUrl ? (
                    <span className="block h-full w-full bg-cover bg-center" style={{ backgroundImage: `url(${reference.imageUrl})` }} />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-zinc-500">
                      <ImageIcon className="h-2.5 w-2.5" />
                    </span>
                  )}
                </span>
                <span className="min-w-0 truncate">{reference.title || "Image"}</span>
                {onRemoveImageReference ? (
                  <button
                    type="button"
                    onClick={() => onRemoveImageReference(reference.nodeId)}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-white/10 hover:text-white"
                    aria-label="移除图片引用"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
        <div className="min-w-0">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (imageReferences.length > 0) {
                onEditWithImageReferences?.();
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit(draft);
              }
            }}
            rows={1}
            aria-label="Agent 输入"
            className="mt-0.5 w-full resize-none bg-transparent text-[12px] leading-5 text-zinc-100 outline-none placeholder:text-[#9aa0aa]"
            style={{ height: TEXTAREA_MIN_HEIGHT }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[10px] text-[#9aa0aa]">
            <button
              type="button"
              onClick={() => setSkillsOpen((current) => !current)}
              className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 text-zinc-200 transition hover:bg-white/[0.08] hover:text-white"
              aria-label="Skills"
            >
              <Sparkles className="h-3 w-3 text-[#d8ff6b]" />
              Agent
            </button>
            <AgentImageSettingsPopover
              value={effectiveImageGenerationSettings}
              onChange={updateImageGenerationSettings}
            />
            <button
              type="button"
              onClick={() => {
                if (isCodexEngine) {
                  setCodexApiImageModeEnabled((current) => !current);
                  return;
                }
                setWebSearchEnabled((current) => !current);
              }}
              className="mf-agent-web-mode inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 text-zinc-200 transition hover:bg-white/[0.08] hover:text-white"
              role="switch"
              aria-checked={isCodexEngine ? codexApiImageModeEnabled : webSearchEnabled}
              aria-label={isCodexEngine ? "API模式" : "联网搜索"}
              data-enabled={(isCodexEngine ? codexApiImageModeEnabled : webSearchEnabled) ? "true" : "false"}
            >
              <Globe2 className="h-3 w-3" />
              <span className="whitespace-nowrap">{isCodexEngine ? "API模式" : "联网搜索"}</span>
              <span className="mf-agent-web-mode-switch ml-0.5 flex h-[13px] w-[23px] items-center rounded-full bg-white/12 p-[2px] transition">
                <span className="mf-agent-web-mode-knob h-[9px] w-[9px] rounded-full bg-zinc-400 shadow-[0_1px_3px_rgba(0,0,0,0.28)] transition" />
              </span>
            </button>
            <div ref={imageModelRef} className="relative min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  if (imageModelDisabled) return;
                  setImageModelOpen((current) => !current);
                  setSkillsOpen(false);
                }}
                disabled={imageModelDisabled}
                className={[
                  "mf-agent-image-model inline-flex h-[22px] w-full min-w-0 max-w-[150px] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 text-zinc-200 transition hover:bg-white/[0.08] hover:text-white",
                  imageModelDisabled ? "cursor-not-allowed opacity-45 hover:bg-white/[0.04] hover:text-zinc-200" : "",
                ].join(" ")}
                aria-haspopup="listbox"
                aria-expanded={!imageModelDisabled && imageModelOpen}
                aria-label="选择图片模型"
              >
                <Box className="h-3 w-3 shrink-0 text-[#60a5fa]" />
                <span className="min-w-0 truncate">{selectedImageModelLabel}</span>
                <ChevronDown className={["h-3 w-3 shrink-0 text-zinc-500 transition", imageModelOpen ? "rotate-180" : ""].join(" ")} />
              </button>
              {imageModelOpen && !imageModelDisabled ? (
                <div
                  className="mf-agent-image-model-menu absolute bottom-[calc(100%+8px)] left-0 z-[80] w-[190px] overflow-hidden rounded-xl border border-white/12 bg-[#202124]/98 py-1 text-xs font-medium text-zinc-200 shadow-[0_18px_56px_rgba(0,0,0,0.48)] backdrop-blur-xl"
                  role="listbox"
                >
                  {imageModelOptions.map((option) => {
                    const optionKey = getAgentImageModelOptionKey(option);
                    const selected = selectedImageModelKey === optionKey;
                    return (
                      <button
                        key={optionKey}
                        type="button"
                        onClick={() => {
                          updateImageGenerationSettings((current) => ({ ...current, model: option.model, providerId: option.providerId }));
                          setImageModelOpen(false);
                        }}
                        className={[
                          "block w-full px-3 py-2 text-left transition",
                          selected ? "bg-white/12 text-white" : "hover:bg-white/[0.08] hover:text-white",
                        ].join(" ")}
                        role="option"
                        aria-selected={selected}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isSending) {
                void onStop?.();
                return;
              }
              void submit(draft);
            }}
            disabled={isSending ? !onStop : !draft.trim() && !selectedSkill && imageReferences.length === 0}
            className={[
              "mf-agent-submit flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full transition disabled:cursor-not-allowed",
              isSending
                ? "border border-rose-300/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 disabled:border-white/10 disabled:bg-white/10 disabled:text-zinc-600"
                : "bg-white text-zinc-950 hover:bg-zinc-200 disabled:bg-white/10 disabled:text-zinc-600",
            ].join(" ")}
            aria-label={isSending ? "停止 Agent 任务" : "发送 Agent 指令"}
          >
            {isSending ? onStop ? <Square className="h-2.5 w-2.5 fill-current" /> : <LoaderCircle className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
          </button>
        </div>
      </div>
    </div>
  );
}
