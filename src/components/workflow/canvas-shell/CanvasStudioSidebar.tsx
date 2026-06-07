"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import {
  Box,
  ChevronDown,
  Globe2,
  Grid2X2,
  ImageIcon,
  Link2,
  MessageSquare,
  Moon,
  PencilLine,
  Sun,
  Workflow,
  Zap,
} from "lucide-react";
import type { WorkflowTheme } from "./canvas-view-constants";

export type CanvasStudioSidebarItemId =
  | "text-to-image"
  | "enhance"
  | "image-edit"
  | "angle"
  | "online"
  | "chat"
  | "canvas"
  | "assets"
  | "api-settings"
  | "version";

type SidebarItem = {
  id: CanvasStudioSidebarItemId;
  label: string;
  icon: ComponentType<{ className?: string }>;
};

type SidebarFooterItem = Omit<SidebarItem, "id"> & {
  id: CanvasStudioSidebarItemId | "theme";
};

const PINNED_STORAGE_KEY = "minflow.canvasSidebar.pinned";
const LOCAL_COLLAPSED_STORAGE_KEY = "minflow.canvasSidebar.localCollapsed";
const MINFLOW_LOGO_DATA_URL =
  "data:image/png;base64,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";

const localItems: SidebarItem[] = [
  { id: "text-to-image", label: "文生图", icon: ImageIcon },
  { id: "enhance", label: "细节增强", icon: Zap },
  { id: "image-edit", label: "图片编辑", icon: PencilLine },
  { id: "angle", label: "角度控制", icon: Box },
];

const mainItems: SidebarItem[] = [
  { id: "online", label: "在线生图", icon: Globe2 },
  { id: "chat", label: "GPT 对话", icon: MessageSquare },
  { id: "canvas", label: "无限画布", icon: Grid2X2 },
  { id: "assets", label: "素材库", icon: Workflow },
];

function readStoredBoolean(key: string) {
  if (typeof window === "undefined") return false;

  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeStoredBoolean(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Best-effort only; the sidebar should still work without storage.
  }
}

function sidebarTextClass(expanded: boolean) {
  return [
    "min-w-0 overflow-hidden whitespace-nowrap text-left transition-[max-width,opacity] duration-300",
    expanded
      ? "max-w-[132px] opacity-100 delay-100"
      : "max-w-0 opacity-0",
  ].join(" ");
}

function navButtonWidthClass(expanded: boolean) {
  return expanded ? "w-[188px]" : "w-12";
}

function footerButtonWidthClass(expanded: boolean) {
  return expanded ? "w-[172px] gap-2" : "w-11 gap-0";
}

function SidebarNavButton({
  item,
  expanded,
  active,
  onSelect,
}: {
  item: SidebarItem;
  expanded: boolean;
  active: boolean;
  onSelect: (id: CanvasStudioSidebarItemId) => void;
}) {
  const Icon = item.icon;

  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-pressed={active}
      title={item.label}
      className={[
        "flex h-12 items-center overflow-hidden rounded-[18px] pl-3.5 text-[14px] font-semibold transition-[width,background-color,color] duration-300",
        navButtonWidthClass(expanded),
        active
          ? "bg-[var(--mf-text)] text-[var(--mf-canvas-bg)]"
          : "text-[var(--mf-text-muted)] hover:bg-[var(--mf-button-hover)] hover:text-[var(--mf-text)]",
      ].join(" ")}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className={["ml-4", sidebarTextClass(expanded)].join(" ")}>{item.label}</span>
    </button>
  );
}

function SidebarFooterButton({
  item,
  expanded,
  active,
  onSelect,
}: {
  item: SidebarFooterItem;
  expanded: boolean;
  active: boolean;
  onSelect: (id: SidebarFooterItem["id"]) => void;
}) {
  const Icon = item.icon;

  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-pressed={active}
      title={item.label}
      className={[
        "flex h-9 items-center justify-center overflow-hidden rounded-full border border-[var(--mf-panel-border)] text-[12px] font-bold transition-[width,gap,background-color,color,border-color] duration-300",
        footerButtonWidthClass(expanded),
        active
          ? "bg-[var(--mf-text)] text-[var(--mf-canvas-bg)]"
          : "bg-transparent text-[var(--mf-text-muted)] hover:border-[var(--mf-text-muted)] hover:bg-[var(--mf-button-hover)] hover:text-[var(--mf-text)]",
      ].join(" ")}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className={sidebarTextClass(expanded)}>{item.label}</span>
    </button>
  );
}

export function CanvasStudioSidebar({
  theme,
  activeItem,
  onToggleTheme,
  onSelectItem,
}: {
  theme: WorkflowTheme;
  activeItem: CanvasStudioSidebarItemId;
  onToggleTheme: () => void;
  onSelectItem: (id: CanvasStudioSidebarItemId) => void;
}) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [pinned, setPinned] = useState(false);
  const [localCollapsed, setLocalCollapsed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const expanded = pinned || hovered || focusWithin;
  const footerItems: SidebarFooterItem[] = [
    { id: "theme", label: theme === "dark" ? "深色模式" : "亮色模式", icon: theme === "dark" ? Moon : Sun },
    { id: "api-settings", label: "API 设置", icon: Link2 },
  ];

  useEffect(() => {
    const restoreStoredState = window.setTimeout(() => {
      setPinned(readStoredBoolean(PINNED_STORAGE_KEY));
      setLocalCollapsed(readStoredBoolean(LOCAL_COLLAPSED_STORAGE_KEY));
    }, 0);

    return () => window.clearTimeout(restoreStoredState);
  }, []);

  useEffect(() => {
    if (pinned) return;

    const collapseOnOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && sidebarRef.current?.contains(target)) return;

      setHovered(false);
      setFocusWithin(false);
    };

    document.addEventListener("pointerdown", collapseOnOutsidePointerDown, true);
    return () => document.removeEventListener("pointerdown", collapseOnOutsidePointerDown, true);
  }, [pinned]);

  const togglePinned = () => {
    setPinned((current) => {
      const next = !current;
      writeStoredBoolean(PINNED_STORAGE_KEY, next);
      return next;
    });
  };

  const toggleLocalCollapsed = () => {
    setLocalCollapsed((current) => {
      const next = !current;
      writeStoredBoolean(LOCAL_COLLAPSED_STORAGE_KEY, next);
      return next;
    });
  };

  return (
    <aside
      ref={sidebarRef}
      className={[
        "group/sidebar absolute bottom-0 left-0 top-0 z-40 flex flex-col items-center overflow-hidden border-r border-[var(--mf-panel-border)] bg-[var(--mf-panel-bg-strong)] py-7 text-[var(--mf-text)] shadow-[18px_0_48px_rgba(0,0,0,0.12)] backdrop-blur-2xl transition-[width] duration-500",
        expanded ? "w-[220px]" : "w-20",
      ].join(" ")}
      data-canvas-studio-sidebar="true"
      data-pinned={pinned ? "true" : "false"}
      data-expanded={expanded ? "true" : "false"}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        if (!pinned) {
          setFocusWithin(false);
        }
      }}
      onFocus={() => setFocusWithin(true)}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
          setFocusWithin(false);
        }
      }}
      aria-label="Minflow 侧边导航"
    >
      <button
        type="button"
        onClick={togglePinned}
        aria-pressed={pinned}
        title={pinned ? "收起导航栏" : "固定导航栏"}
        className={[
          "mb-8 flex h-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)] text-[var(--mf-text)] shadow-[0_10px_28px_rgba(15,23,42,0.10)] transition-[width,gap,padding,background-color,border-color,box-shadow] duration-500 hover:border-[var(--mf-text-muted)] hover:bg-[var(--mf-button-hover)]",
          expanded ? "w-[176px] gap-3 px-3" : "w-11 gap-0 px-0",
        ].join(" ")}
      >
        <span
          aria-hidden="true"
          className="h-8 w-8 shrink-0 rounded-xl bg-cover bg-center shadow-[0_6px_16px_rgba(15,23,42,0.16)]"
          style={{ backgroundImage: `url(${MINFLOW_LOGO_DATA_URL})` }}
        />
        <span
          className={[
            "min-w-0 overflow-hidden whitespace-nowrap text-left text-[17px] font-extrabold tracking-normal transition-[max-width,opacity,transform] duration-300",
            expanded ? "max-w-[96px] translate-x-0 opacity-100 delay-100" : "max-w-0 -translate-x-1 opacity-0",
          ].join(" ")}
        >
          Minflow
        </span>
      </button>

      <nav className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto overflow-x-hidden px-4">
        <button
          type="button"
          onClick={toggleLocalCollapsed}
          aria-expanded={!localCollapsed}
          title={localCollapsed ? "展开本地功能" : "折叠本地功能"}
          className={[
            "mb-3 flex h-9 items-center overflow-hidden rounded-2xl border border-[var(--mf-panel-border)] pl-3.5 text-[14px] font-bold text-[var(--mf-text-muted)] transition-[width,background-color,color,border-color] duration-300 hover:border-[var(--mf-text-muted)] hover:bg-[var(--mf-button-hover)] hover:text-[var(--mf-text)]",
            navButtonWidthClass(expanded),
          ].join(" ")}
        >
          <ChevronDown className={["h-4 w-4 shrink-0 transition-transform duration-300", localCollapsed ? "-rotate-90" : ""].join(" ")} />
          <span className={["ml-4", sidebarTextClass(expanded)].join(" ")}>本地功能</span>
        </button>

        {!localCollapsed ? (
          <div className="flex w-full flex-col items-center gap-2">
            {localItems.map((item) => (
              <SidebarNavButton key={item.id} item={item} expanded={expanded} active={activeItem === item.id} onSelect={onSelectItem} />
            ))}
          </div>
        ) : null}

        <div className="my-5 h-px w-8 shrink-0 bg-[var(--mf-panel-border)]" />

        <div className="flex w-full flex-col items-center gap-2">
          {mainItems.map((item) => (
            <SidebarNavButton key={item.id} item={item} expanded={expanded} active={activeItem === item.id} onSelect={onSelectItem} />
          ))}
        </div>
      </nav>

      <div className="flex w-full shrink-0 flex-col items-center gap-2 px-5 pb-2 pt-4">
        {footerItems.map((item) => (
          <SidebarFooterButton
            key={item.id}
            item={item}
            expanded={expanded}
            active={item.id !== "theme" && activeItem === item.id}
            onSelect={(id) => {
              if (id === "theme") {
                onToggleTheme();
                return;
              }
              if (id === "api-settings") {
                onSelectItem(id);
                return;
              }
              onSelectItem(id);
            }}
          />
        ))}
        <button
          type="button"
          onClick={() => onSelectItem("version")}
          aria-pressed={activeItem === "version"}
          title="版本"
          className={[
            "mt-1 flex h-[18px] items-center justify-center overflow-hidden rounded-full border border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)] px-2 text-[9px] font-extrabold text-[var(--mf-text-muted)] transition-[width,color,border-color] duration-300 hover:border-[var(--mf-text-muted)] hover:text-[var(--mf-text)]",
            expanded ? "w-[172px]" : "w-11",
          ].join(" ")}
        >
          <span className={expanded ? "hidden" : "inline"}>v0.1</span>
          <span className={expanded ? "inline" : "hidden"}>v0.1.0</span>
        </button>
      </div>
    </aside>
  );
}
