"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Cpu } from "lucide-react";
import type { AgentChatModelOption } from "./use-agent-chat-model-options";

export default function AgentChatModelSelector({
  options,
  selected,
  loaded,
  error,
  onSelect,
}: {
  options: AgentChatModelOption[];
  selected: AgentChatModelOption | null;
  loaded: boolean;
  error: string | null;
  onSelect: (option: AgentChatModelOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const label = selected?.label ?? (error ? "模型列表不可用" : loaded ? "未配置 Chat 模型" : "读取 Chat 模型…");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative min-w-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex w-full max-w-[140px] items-center gap-1.5 rounded-full border border-[var(--mf-panel-border)] bg-[var(--mf-agent-chip-bg)] px-2.5 py-1.5 text-xs text-[var(--mf-text)] shadow-[var(--mf-agent-chip-shadow)] transition hover:bg-[var(--mf-agent-chip-hover)] disabled:cursor-not-allowed disabled:opacity-60"
        aria-label="选择 Agent Chat 模型"
        title={error ?? (selected ? `${selected.label} · ${selected.providerName ?? "Chat"}` : label)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={options.length === 0}
      >
        <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--mf-agent-native-icon-text)]" />
        <span className="truncate">{label}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-[var(--mf-text-muted)] transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && options.length > 0 ? (
        <div
          role="menu"
          aria-label="Agent Chat 模型"
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
            const index = items.findIndex((item) => item === document.activeElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
              : (index + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
            items[next]?.focus();
          }}
          className="absolute right-0 top-[calc(100%+8px)] z-50 max-h-[min(360px,calc(100vh-120px))] w-[238px] overflow-y-auto overscroll-contain rounded-xl border border-[var(--mf-panel-border)] bg-[var(--mf-agent-menu-bg)] p-1.5 text-[var(--mf-text)] shadow-[var(--mf-panel-shadow)]"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-[var(--mf-text-muted)]">Agent Chat 模型</div>
          {options.map((option) => {
            const isSelected = selected?.id === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                autoFocus={isSelected || (!selected && option === options[0])}
                onClick={() => {
                  onSelect(option);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-xs transition ${
                  isSelected ? "bg-[var(--mf-agent-selected-bg)]" : "hover:bg-[var(--mf-agent-session-hover)]"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{option.label}</span>
                  {option.providerName ? <span className="mt-0.5 block truncate text-[10px] text-[var(--mf-text-muted)]">{option.providerName}</span> : null}
                </span>
                {isSelected ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--mf-agent-native-icon-text)]" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
