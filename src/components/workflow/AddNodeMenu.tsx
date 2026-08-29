"use client";

import { Bot, Box, Grid3X3, History, ImageIcon, Layers3, MessageSquareText, Music2, ScanLine, Type, Upload, Video } from "lucide-react";
import type { WorkflowCanvasNodeKind } from "./workflow-types";

export type AddNodeMenuAction = WorkflowCanvasNodeKind | "detail-page-stitch";

type AddNodeMenuProps = {
  position: { x: number; y: number };
  onAddNode: (kind: AddNodeMenuAction) => void;
  variant?: "add" | "reference";
};

const primaryItems = [
  { kind: "text" as const, title: "文本", subtitle: "脚本、广告词、品牌文案", icon: Type },
  { kind: "agent" as const, title: "Agent", subtitle: "使用 LLM 生成文本结果", icon: Bot },
  { kind: "image" as const, title: "图片", subtitle: "图生图、换背景、参考图", icon: ImageIcon },
  { kind: "model3d" as const, title: "3D 模型", subtitle: "FBX、OBJ、GLB、GLTF", icon: Box },
  { kind: "annotation" as const, title: "标注", subtitle: "画布说明、备注、分区标题", icon: MessageSquareText },
];

const disabledItems = [
  { title: "视频", icon: Video },
  { title: "音频", icon: Music2 },
  { title: "分镜格子", icon: Grid3X3 },
  { title: "AI 应用", icon: Layers3 },
  { title: "上传", icon: Upload },
  { title: "从作品导入", icon: History },
];

const functionItems = [
  {
    kind: "control-map" as const,
    title: "ControlNet",
    subtitle: "Canny、线稿、深度、姿态",
    icon: ScanLine,
  },
  {
    kind: "detail-page-stitch" as const,
    title: "长图拼接",
    subtitle: "按上游连线顺序上下拼图",
    icon: Layers3,
  },
  { title: "分镜格子", icon: Grid3X3 },
  { title: "AI 应用", icon: Layers3 },
];

export default function AddNodeMenu({ position, onAddNode, variant = "add" }: AddNodeMenuProps) {
  const isReference = variant === "reference";
  const menuTop = `min(max(${position.y}px, 80px), max(80px, calc(100vh - ${isReference ? 280 : 710}px)))`;

  return (
    <div
      className="mf-panel absolute z-40 w-[300px] rounded-2xl border border-white/10 bg-[#202123]/96 p-3 text-zinc-200 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl"
      style={{
        left: `min(max(${position.x}px, 16px), calc(100vw - 330px))`,
        top: menuTop,
        maxHeight: `calc(100vh - ${menuTop} - 16px)`,
        overflowY: "auto",
      }}
    >
      <p className="mb-2 px-2 text-xs text-zinc-500">{isReference ? "引用该节点生成" : "添加节点"}</p>
      <div className="space-y-2">
        {primaryItems.filter((item) => !isReference || item.kind === "text" || item.kind === "image" || item.kind === "agent").map((item) => {
          const Icon = item.icon;
          return (
            <button
              type="button"
              key={item.kind}
              onClick={() => onAddNode(item.kind)}
              className="flex w-full items-center gap-4 rounded-xl bg-white/6 px-3 py-3 text-left transition hover:bg-white/10"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/8">
                <Icon className="h-5 w-5 text-zinc-200" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold">{item.title}</span>
                <span className="block truncate text-xs text-zinc-500">{item.subtitle}</span>
              </span>
            </button>
          );
        })}
        {isReference ? (
          <button
            type="button"
            className="flex w-full cursor-not-allowed items-center gap-4 rounded-xl px-3 py-3 text-left text-zinc-500"
            title="视频节点会在后续接入"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/7">
              <Video className="h-5 w-5" />
            </span>
            <span className="text-[15px] font-semibold">视频</span>
          </button>
        ) : null}
      </div>

      {!isReference ? (
        <>
          <p className="mt-5 px-2 text-xs text-zinc-500">功能节点</p>
          <div className="mt-2 space-y-2">
            {functionItems.map((item) => {
              const Icon = item.icon;
              const action = "kind" in item ? item.kind : undefined;
              return (
                <button
                  type="button"
                  key={item.title}
                  onClick={action ? () => onAddNode(action) : undefined}
                  className={[
                    "flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition",
                    action ? "text-zinc-200 hover:bg-white/9" : "text-zinc-400 hover:bg-white/7",
                  ].join(" ")}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/7">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{item.title}</span>
                    {"subtitle" in item ? <span className="block truncate text-xs text-zinc-500">{item.subtitle}</span> : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="my-4 h-px bg-white/8" />
          <p className="px-2 text-xs text-zinc-500">添加资源</p>
          <div className="mt-2 space-y-2">
            {disabledItems.slice(4).map((item) => {
              const Icon = item.icon === History ? Box : item.icon;
              return (
                <button
                  type="button"
                  key={item.title}
                  className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left text-zinc-400 transition hover:bg-white/7"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/7">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="text-[15px] font-semibold">{item.title}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}
