"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, MoreHorizontal, Plus, Upload } from "lucide-react";
import {
  createCanvasProject,
  deleteCanvasProjectFromServer,
  duplicateCanvasProject,
  migrateLocalCanvasProjectsToServer,
  readCanvasProjects,
  readCanvasProjectsFromServer,
  renameCanvasProjectOnServer,
  renameCanvasProject,
  updateCanvasProjectCoverOnServer,
  updateCanvasProjectCover,
  saveProjectDocumentToServer,
  saveProjectDocument,
  readProjectDocument,
  type CanvasProjectMeta,
} from "./project-storage";
import { buildWorkflowDocument } from "./workflow-data";
import { importWorkflowProjectPackage } from "./canvas-persistence/workflow-project-package";
import { backWorkflowRoute, pushWorkflowRoute, type WorkflowNavigation } from "./workflow-navigation";

function formatProjectDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "刚刚";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}/${month}/${day}`;
}

function ProjectCover({ project }: { project: CanvasProjectMeta }) {
  if (project.coverUrl) {
    return (
      <div
        className="h-full w-full bg-cover bg-center"
        style={{ backgroundImage: `url(${project.coverUrl})` }}
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_35%_25%,rgba(82,255,213,0.2),transparent_28%),linear-gradient(135deg,#24272b,#1b1d20_55%,#111315)]">
      <div className="h-16 w-28 rounded-full bg-[#52ffd5]/10 blur-2xl" />
    </div>
  );
}

const PROJECTS_CHANGED_EVENT = "minflow:projects-changed";

function notifyProjectSnapshotChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
  }
}

type ProjectHomeProps = {
  variant?: "page" | "canvas-overlay";
  onBack?: () => void;
  navigation?: WorkflowNavigation;
};

export default function ProjectHome({ variant = "page", onBack, navigation }: ProjectHomeProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const projectPackageInputRef = useRef<HTMLInputElement | null>(null);
  const [projects, setProjects] = useState<CanvasProjectMeta[]>([]);
  const [projectStoreMessage, setProjectStoreMessage] = useState<string | null>(null);
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [coverTargetProjectId, setCoverTargetProjectId] = useState<string | null>(null);
  const [projectPackageImporting, setProjectPackageImporting] = useState(false);

  const refreshProjects = useCallback(async () => {
    const localProjects = readCanvasProjects();
    setProjects(localProjects);

    try {
      const serverProjects = await readCanvasProjectsFromServer();
      const migration = await migrateLocalCanvasProjectsToServer(serverProjects);
      setProjects(migration.projects);
      setProjectStoreMessage(
        migration.failedCount > 0 ? "部分旧项目迁移到本地文件失败，当前仍显示浏览器备份。" : null
      );
    } catch (error) {
      console.warn("[canvas-projects] failed to load server projects; using localStorage fallback", error);
      setProjectStoreMessage("项目文件读取失败，当前显示浏览器备份。");
      setProjects(localProjects);
    }
  }, []);

  useEffect(() => {
    const closeMenu = () => setOpenMenuProjectId(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  useEffect(() => {
    const refreshTimer = window.setTimeout(() => {
      void refreshProjects();
    }, 0);

    const handleProjectsChanged = () => {
      void refreshProjects();
    };

    window.addEventListener("storage", handleProjectsChanged);
    window.addEventListener(PROJECTS_CHANGED_EVENT, handleProjectsChanged);
    return () => {
      window.clearTimeout(refreshTimer);
      window.removeEventListener("storage", handleProjectsChanged);
      window.removeEventListener(PROJECTS_CHANGED_EVENT, handleProjectsChanged);
    };
  }, [refreshProjects]);

  const openProject = (projectId: string) => {
    pushWorkflowRoute(navigation, `/canvas/project/${encodeURIComponent(projectId)}`);
  };

  const createProject = () => {
    const project = createCanvasProject("未命名项目");
    setProjects(readCanvasProjects());
    const document = readProjectDocument(project.id);
    if (document) {
      void saveProjectDocumentToServer(project.id, document, project).catch((error) => {
        console.warn("[canvas-projects] failed to persist new project", error);
        setProjectStoreMessage("新项目已保存在浏览器备份，但本地文件保存失败。");
      });
    }
    pushWorkflowRoute(navigation, `/canvas/project/${encodeURIComponent(project.id)}`);
  };

  const importProjectPackage = useCallback(
    async (file: File) => {
      if (projectPackageImporting) return;
      setProjectPackageImporting(true);
      setProjectStoreMessage(null);

      try {
        const imported = await importWorkflowProjectPackage(file);
        const importedName = imported.document.name.trim() || "导入项目";
        const project = createCanvasProject(importedName);
        const document = buildWorkflowDocument({
          id: project.id,
          name: importedName,
          nodes: imported.document.nodes,
          edges: imported.document.edges,
          canvasGroups: imported.document.canvasGroups,
          canvasAssetRefs: imported.document.canvasAssetRefs,
          assets: imported.document.assets,
          viewport: imported.document.viewport,
          history: { undoStack: [], redoStack: [] },
        });

        saveProjectDocument(project.id, document);
        setProjects(readCanvasProjects());

        await saveProjectDocumentToServer(project.id, document, {
          ...project,
          name: importedName,
          updatedAt: document.updatedAt,
        }).catch((error) => {
          console.warn("[canvas-projects] failed to persist imported project package", error);
          setProjectStoreMessage("项目包已导入到浏览器备份，但本地项目文件保存失败。");
        });

        notifyProjectSnapshotChanged();
        pushWorkflowRoute(navigation, `/canvas/project/${encodeURIComponent(project.id)}`);
      } catch (error) {
        console.warn("[canvas-projects] failed to import project package", error);
        setProjectStoreMessage("导入失败：项目包无效，或其中的图片资料无法写入当前环境。");
      } finally {
        setProjectPackageImporting(false);
        if (projectPackageInputRef.current) projectPackageInputRef.current.value = "";
      }
    },
    [navigation, projectPackageImporting]
  );

  const renameProject = (project: CanvasProjectMeta) => {
    const nextName = window.prompt("请输入新的项目名称", project.name);
    if (nextName === null) return;
    renameCanvasProject(project.id, nextName);
    notifyProjectSnapshotChanged();
    void renameCanvasProjectOnServer(project.id, nextName).catch((error) => {
      console.warn("[canvas-projects] failed to persist project rename", error);
      setProjectStoreMessage("项目已在浏览器备份中重命名，但本地文件保存失败。");
    });
    setOpenMenuProjectId(null);
  };

  const duplicateProject = (project: CanvasProjectMeta) => {
    const duplicatedProject = duplicateCanvasProject(project.id);
    notifyProjectSnapshotChanged();
    const document = readProjectDocument(duplicatedProject.id);
    if (document) {
      void saveProjectDocumentToServer(duplicatedProject.id, document, duplicatedProject).catch((error) => {
        console.warn("[canvas-projects] failed to persist duplicated project", error);
        setProjectStoreMessage("项目副本已保存在浏览器备份，但本地文件保存失败。");
      });
    }
    setOpenMenuProjectId(null);
  };

  const deleteProject = (project: CanvasProjectMeta) => {
    const confirmed = window.confirm(`确定删除「${project.name}」吗？删除后不会进入回收站。`);
    if (!confirmed) return;

    void deleteCanvasProjectFromServer(project.id)
      .then(() => {
        notifyProjectSnapshotChanged();
        setOpenMenuProjectId(null);
      })
      .catch((error) => {
        console.warn("[canvas-projects] failed to delete project file", error);
        setProjectStoreMessage("项目文件删除失败，未删除浏览器备份。");
      });
  };

  const chooseCover = (project: CanvasProjectMeta) => {
    setCoverTargetProjectId(project.id);
    setOpenMenuProjectId(null);
    coverInputRef.current?.click();
  };

  const updateCoverFromFile = (file: File) => {
    const targetProjectId = coverTargetProjectId;
    if (!targetProjectId) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (result) {
        updateCanvasProjectCover(targetProjectId, result);
        setProjects((currentProjects) =>
          currentProjects.map((project) =>
            project.id === targetProjectId
              ? { ...project, coverUrl: result, updatedAt: new Date().toISOString() }
              : project
          )
        );
        void updateCanvasProjectCoverOnServer(targetProjectId, result).then(
          () => {
            notifyProjectSnapshotChanged();
          },
          (error) => {
            console.warn("[canvas-projects] failed to persist project cover", error);
            setProjectStoreMessage("封面保存到本地项目文件失败，请稍后再试。");
          }
        );
      }
      setCoverTargetProjectId(null);
      if (coverInputRef.current) coverInputRef.current.value = "";
    };
    reader.readAsDataURL(file);
  };

  const embedded = variant === "canvas-overlay";

  return (
    <main
      className={[
        "mf-project-home-surface px-6 py-10",
        embedded
          ? "fixed bottom-0 right-0 top-0 z-[35] overflow-y-auto transition-[left] duration-500"
          : "min-h-screen",
      ].join(" ")}
      style={embedded ? { left: "var(--mf-canvas-studio-sidebar-width, 80px)" } : undefined}
    >
      <div className="mx-auto w-full max-w-[1420px]">
        <header className="mb-9 flex items-center gap-4 text-sm font-semibold">
          <button
            type="button"
            onClick={onBack ?? (() => backWorkflowRoute(navigation))}
            className="mf-project-home-back inline-flex items-center gap-1 rounded-full px-1 py-1 transition"
          >
            <ChevronLeft className="h-4 w-4" />
            返回
          </button>
          <div className="mf-project-home-divider h-4 w-px" />
          <h1 className="mf-project-home-title text-base font-bold">全部项目</h1>
        </header>

        {projectStoreMessage ? (
          <div className="mf-project-home-message mb-5 rounded-lg border px-4 py-3 text-sm font-semibold">
            {projectStoreMessage}
          </div>
        ) : null}

        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) updateCoverFromFile(file);
          }}
        />
        <input
          ref={projectPackageInputRef}
          type="file"
          accept=".zip,.minflow.zip,application/zip,application/x-zip-compressed"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importProjectPackage(file);
          }}
        />

        <section className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-x-5 gap-y-8">
          <button
            type="button"
            onClick={createProject}
            className="group block w-full self-start p-0 text-left align-top"
          >
            <div className="mf-project-create-cover flex aspect-[16/9] items-center justify-center rounded-xl border shadow-[0_18px_50px_rgba(0,0,0,0.20)] transition">
              <div className="flex flex-col items-center gap-3">
                <Plus className="h-6 w-6" />
                <span className="text-sm font-bold">开始创作</span>
              </div>
            </div>
            <div className="mf-project-create-title mt-4 text-sm font-semibold">创建新的画布项目</div>
          </button>
          <button
            type="button"
            onClick={() => projectPackageInputRef.current?.click()}
            disabled={projectPackageImporting}
            className="group block w-full self-start p-0 text-left align-top disabled:cursor-wait disabled:opacity-70"
          >
            <div className="mf-project-create-cover flex aspect-[16/9] items-center justify-center rounded-xl border shadow-[0_18px_50px_rgba(0,0,0,0.20)] transition">
              <div className="flex flex-col items-center gap-3">
                <Upload className="h-6 w-6" />
                <span className="text-sm font-bold">{projectPackageImporting ? "正在导入" : "导入项目包"}</span>
              </div>
            </div>
            <div className="mf-project-create-title mt-4 text-sm font-semibold">从 ZIP 导入画布项目</div>
          </button>

          {projects.map((project) => (
            <article
              key={project.id}
              className="group relative min-w-0 self-start"
            >
              <button
                type="button"
                onClick={() => openProject(project.id)}
                className="block w-full p-0 text-left"
              >
                <div className="mf-project-cover aspect-[16/9] overflow-hidden rounded-xl border shadow-[0_18px_50px_rgba(0,0,0,0.18)] transition">
                  <ProjectCover project={project} />
                </div>
                <div className="mt-3 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mf-project-title truncate text-sm font-bold">{project.name}</div>
                    <div className="mf-project-date mt-2 text-sm">{formatProjectDate(project.updatedAt)}</div>
                  </div>
                </div>
              </button>

              <button
                type="button"
                aria-label={`${project.name} 更多操作`}
                onClick={(event) => {
                  event.stopPropagation();
                  setOpenMenuProjectId((current) => (current === project.id ? null : project.id));
                }}
                className="mf-project-more absolute bottom-7 right-0 flex h-8 w-8 items-center justify-center rounded-lg transition"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>

              {openMenuProjectId === project.id ? (
                <div
                  className="mf-project-menu absolute right-2 top-[calc(100%-24px)] z-40 w-44 rounded-xl border py-2 text-sm font-semibold shadow-[0_18px_70px_rgba(0,0,0,0.28)]"
                  onClick={(event) => event.stopPropagation()}
                >
                  <button type="button" onClick={() => openProject(project.id)} className="mf-project-menu-item block w-full px-5 py-2.5 text-left">
                    打开
                  </button>
                  <button type="button" onClick={() => renameProject(project)} className="mf-project-menu-item block w-full px-5 py-2.5 text-left">
                    重命名
                  </button>
                  <button type="button" onClick={() => chooseCover(project)} className="mf-project-menu-item block w-full px-5 py-2.5 text-left">
                    修改封面
                  </button>
                  <button type="button" onClick={() => duplicateProject(project)} className="mf-project-menu-item block w-full px-5 py-2.5 text-left">
                    创建副本
                  </button>
                  <button type="button" onClick={() => deleteProject(project)} className="mf-project-menu-item block w-full px-5 py-2.5 text-left">
                    删除项目
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </section>

        <div className="mf-project-footer py-16 text-center text-sm font-semibold">没有更多了</div>
      </div>
    </main>
  );
}
