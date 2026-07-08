"use client";

import { useEffect, useState } from "react";
import { Bell, Share2, UserCircle } from "lucide-react";
import { ApiSettingsWorkspace } from "../api-settings/ApiSettingsWorkspace";

export type TopBarProps = {
  workflowName: string;
  lastSavedAt: string | null;
  onNameChange: (name: string) => void;
  onToggleAssistant: () => void;
  onOpenProjects: () => void;
  onCreateProject: () => void;
  onDeleteProject: () => void;
  onExportProject: () => void;
  canDeleteProject: boolean;
  apiSettingsOpen: boolean;
  onCloseApiSettings: () => void;
};

export function TopBar({
  workflowName,
  lastSavedAt,
  onNameChange,
  onToggleAssistant,
  onOpenProjects,
  onCreateProject,
  onDeleteProject,
  onExportProject,
  canDeleteProject,
  apiSettingsOpen,
  onCloseApiSettings,
}: TopBarProps) {
  const [logoMenuOpen, setLogoMenuOpen] = useState(false);

  useEffect(() => {
    if (!logoMenuOpen) return;

    const closeMenu = () => setLogoMenuOpen(false);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, [logoMenuOpen]);

  return (
    <>
      <header
        className="mf-topbar absolute right-0 top-0 z-30 flex h-10 items-center justify-between px-4 text-zinc-200 transition-[left] duration-500"
        style={{ left: "calc(var(--mf-canvas-studio-sidebar-width, 80px) + 12px)" }}
      >
        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setLogoMenuOpen((open) => !open);
              }}
              className="mf-canvas-logo-button flex h-[26px] items-center gap-1 whitespace-nowrap rounded-md border border-white/8 bg-[#202126]/90 px-2 text-[10px] font-black text-white shadow-[0_10px_32px_rgba(0,0,0,0.28)] backdrop-blur transition hover:bg-white/10"
              aria-label="打开我的画布菜单"
            >
              <span className="relative flex h-3.5 w-4 items-center justify-center">
                <span className="mf-canvas-logo-mark absolute h-2.5 w-3.5 -skew-x-12 rounded-sm border-2 border-white" />
                <span className="absolute right-0 top-0 h-1 w-1 rounded-sm bg-[#52ffd5]" />
              </span>
              <span>我的画布</span>
            </button>

            {logoMenuOpen ? (
              <div
                className="mf-canvas-logo-menu absolute left-0 top-8 z-50 w-36 overflow-hidden rounded-lg border py-1 text-[11px] font-bold shadow-[0_18px_64px_rgba(0,0,0,0.18)] backdrop-blur-xl"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenProjects();
                  }}
                  className="mf-canvas-logo-menu-item block w-full px-3 py-2 text-left transition"
                >
                  全部项目
                </button>
                <div className="my-1 h-px bg-[var(--mf-panel-border)]" />
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateProject();
                  }}
                  className="mf-canvas-logo-menu-item block w-full px-3 py-2 text-left transition"
                >
                  创建新项目
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onExportProject();
                  }}
                  className="mf-canvas-logo-menu-item block w-full px-3 py-2 text-left transition"
                >
                  导出项目包
                </button>
                <button
                  type="button"
                  disabled={!canDeleteProject}
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onDeleteProject();
                  }}
                  className="mf-canvas-logo-menu-item block w-full px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
                >
                  删除项目
                </button>
              </div>
            ) : null}
          </div>
          <input
            value={workflowName}
            onChange={(event) => onNameChange(event.target.value)}
            className="w-[144px] bg-transparent text-[15px] font-semibold tracking-normal text-white outline-none placeholder:text-zinc-600"
            placeholder="Untitled"
            aria-label="工作流名称"
          />
          {lastSavedAt ? <span className="hidden text-[10px] text-zinc-500 md:inline">已自动保存 {lastSavedAt}</span> : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" className="relative rounded-md bg-[#202126] p-1 text-zinc-300 hover:bg-white/10" title="通知">
            <Bell className="h-3 w-3" />
            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-red-500" />
          </button>
          <button type="button" className="flex items-center gap-1 rounded-md bg-[#202126] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10">
            <Share2 className="h-3 w-3" />
            分享
          </button>
          <button
            type="button"
            onClick={onToggleAssistant}
            className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-blue-500/70 bg-[#202126] text-blue-300 shadow-[0_0_14px_rgba(70,120,255,0.45)]"
            title="AI 助手"
          >
            <UserCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>
      <ApiSettingsWorkspace open={apiSettingsOpen} onClose={onCloseApiSettings} />
    </>
  );
}
