"use client";

import { ArrowUp, BookOpen, Box, ChevronDown, Image as ImageIcon, LoaderCircle, Plus, SmilePlus, Sparkles, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { AgentMessageAttachment } from "./agent-types";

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
  isSending: boolean;
  quickActions: string[];
  templateActions?: AgentComposerTemplateAction[];
  imageReferences?: AgentComposerImageReference[];
  onEditWithImageReferences?: () => void;
  onClearImageReferences?: () => void;
  onRemoveImageReference?: (nodeId: string) => void;
  onSubmit: (message: string, options?: { requestMessage?: string; attachments?: AgentMessageAttachment[] }) => Promise<void>;
};

export type AgentComposerImageReference = {
  nodeId: string;
  title: string;
  imageUrl?: string;
};

type ComposerSkill = {
  id: string;
  title: string;
  description: string;
  category: string;
  prompt: string;
  icon: "template" | "quick";
};

const skillCategories = ["Video", "Social Media", "E-Commerce", "Branding"] as const;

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

export default function AgentComposer({
  isSending,
  quickActions,
  templateActions = [],
  imageReferences = [],
  onEditWithImageReferences,
  onClearImageReferences,
  onRemoveImageReference,
  onSubmit,
}: AgentComposerProps) {
  const [draft, setDraft] = useState("");
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [selectedSkill, setSelectedSkill] = useState<ComposerSkill | null>(null);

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

  const submit = async (message: string) => {
    const trimmed = message.trim();
    const hasImageReferences = imageReferences.length > 0;
    if ((!trimmed && !selectedSkill && !hasImageReferences) || isSending) return;
    const requestMessage = selectedSkill
      ? `${selectedSkill.prompt}${trimmed ? `\n\n用户补充：${trimmed}` : ""}`
      : trimmed || "请根据我引用的图片继续处理。";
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
      ...imageReferences.map((reference) => ({
        id: reference.nodeId,
        type: "image" as const,
        label: reference.title || "Image",
        imageUrl: reference.imageUrl,
      })),
    ];
    setDraft("");
    setSkillsOpen(false);
    setSelectedSkill(null);
    const submitPromise = onSubmit(displayMessage, { requestMessage, attachments });
    onClearImageReferences?.();
    await submitPromise;
  };

  return (
    <div className="mf-panel relative shrink-0 border-t border-white/8 bg-[#1d1d20]/98 p-3 shadow-[0_-18px_40px_rgba(0,0,0,0.24)]">
      {skillsOpen ? (
        <div className="absolute bottom-[104px] left-3 right-3 z-20 overflow-hidden rounded-2xl border border-white/12 bg-[#242528]/98 text-zinc-100 shadow-[0_18px_70px_rgba(0,0,0,0.48)] backdrop-blur-xl">
          <div className="px-4 pt-4">
            <div className="text-sm font-semibold text-white">Skills</div>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {skillCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-white/18 hover:bg-white/[0.08] hover:text-white"
                >
                  {category === "Video" ? <Box className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {category}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2 max-h-[270px] overflow-y-auto px-3 pb-3">
            {skills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                disabled={isSending}
                onClick={() => {
                  setSelectedSkill(skill);
                  setSkillsOpen(false);
                }}
                className="grid w-full grid-cols-[40px_minmax(0,1fr)] gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-[#9bff8a]">
                  {skill.icon === "template" ? <BookOpen className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-zinc-100">{skill.title}</span>
                  <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-zinc-500">{skill.description}</span>
                </span>
              </button>
            ))}
            {skills.length === 0 ? <div className="px-3 py-8 text-center text-sm text-zinc-500">暂无可用 Skills。</div> : null}
          </div>
        </div>
      ) : null}

      <div className="mf-input rounded-[22px] border border-white/10 bg-[#242528] p-3">
        {selectedSkill ? (
          <div className="mb-2 flex">
            <span className="inline-flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-xs text-zinc-200">
              {selectedSkill.icon === "template" ? <BookOpen className="h-3.5 w-3.5 text-[#9bff8a]" /> : <Sparkles className="h-3.5 w-3.5 text-[#9bff8a]" />}
              <span className="min-w-0 truncate">{selectedSkill.title}</span>
              <button
                type="button"
                onClick={() => setSelectedSkill(null)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-white/10 hover:text-white"
                aria-label="移除 Skill"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          </div>
        ) : null}
        {imageReferences.length > 0 ? (
          <div className="mb-2 flex max-h-[92px] flex-wrap gap-2 overflow-y-auto pr-1">
            {imageReferences.map((reference) => (
              <span
                key={reference.nodeId}
                className="inline-flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1 text-xs text-zinc-300"
              >
                <span className="h-7 w-7 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black/20">
                  {reference.imageUrl ? (
                    <span className="block h-full w-full bg-cover bg-center" style={{ backgroundImage: `url(${reference.imageUrl})` }} />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-zinc-500">
                      <ImageIcon className="h-3.5 w-3.5" />
                    </span>
                  )}
                </span>
                <span className="min-w-0 truncate">{reference.title || "Image"}</span>
                {onRemoveImageReference ? (
                  <button
                    type="button"
                    onClick={() => onRemoveImageReference(reference.nodeId)}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-white/10 hover:text-white"
                    aria-label="移除图片引用"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
        <textarea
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
          rows={2}
          placeholder="请输入你的设计需求"
          className="min-h-[54px] w-full resize-none bg-transparent text-sm leading-6 text-zinc-200 outline-none placeholder:text-zinc-500"
        />

        <div className="mt-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/8 hover:text-white"
              aria-label="添加"
            >
              <Plus className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSkillsOpen((current) => !current)}
              className="group relative flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/8 hover:text-white"
              aria-label="Skills"
            >
              <BookOpen className="h-5 w-5" />
              <span className="pointer-events-none absolute bottom-9 left-1/2 hidden -translate-x-1/2 rounded-md bg-black px-2 py-1 text-xs font-medium text-white group-hover:block">
                Skills
              </span>
            </button>
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/8 hover:text-white"
              aria-label="表情"
            >
              <SmilePlus className="h-5 w-5" />
            </button>
            <button type="button" className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-sm text-zinc-100 hover:bg-white/8">
              Agent <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void submit(draft)}
            disabled={isSending || (!draft.trim() && !selectedSkill && imageReferences.length === 0)}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-zinc-500"
            aria-label="发送 Agent 指令"
          >
            {isSending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
