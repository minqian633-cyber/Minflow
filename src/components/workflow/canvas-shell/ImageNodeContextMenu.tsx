"use client";

import { FileText, Send, WandSparkles } from "lucide-react";

export function ImageNodeContextMenu({
  position,
  highlighted,
  onToggleHighlight,
  onSendToCanvas,
  onAddAsset,
}: {
  position: { x: number; y: number };
  highlighted: boolean;
  onToggleHighlight: () => void;
  onSendToCanvas: () => void;
  onAddAsset: () => void;
}) {
  return (
    <div
      className="mf-image-context-menu absolute z-[70] w-56 rounded-xl border px-2 py-2 text-sm font-semibold shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl"
      style={{ left: position.x, top: position.y }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="mf-image-context-menu-title px-3 pb-2 pt-1 text-xs font-medium">操作</div>
      <button
        type="button"
        className="mf-image-context-menu-item flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition"
        onClick={onToggleHighlight}
      >
        <WandSparkles className="h-4 w-4 shrink-0" />
        <span>{highlighted ? "取消高亮" : "高亮显示"}</span>
      </button>
      <button
        type="button"
        className="mf-image-context-menu-item flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition"
        onClick={onSendToCanvas}
      >
        <Send className="h-4 w-4 shrink-0" />
        <span>发送画布</span>
      </button>
      <button
        type="button"
        className="mf-image-context-menu-item flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition"
        onClick={onAddAsset}
      >
        <FileText className="h-4 w-4 shrink-0" />
        <span>加入资产</span>
      </button>
    </div>
  );
}

