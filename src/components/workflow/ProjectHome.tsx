"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, MoreHorizontal, Plus } from "lucide-react";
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
  readProjectDocument,
  type CanvasProjectMeta,
} from "./project-storage";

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

export default function ProjectHome() {
  const router = useRouter();
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [projects, setProjects] = useState<CanvasProjectMeta[]>([]);
  const [projectStoreMessage, setProjectStoreMessage] = useState<string | null>(null);
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [coverTargetProjectId, setCoverTargetProjectId] = useState<string | null>(null);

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
    router.push(`/canvas/project/${encodeURIComponent(projectId)}`);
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
    router.push(`/canvas/project/${encodeURIComponent(project.id)}`);
  };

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

  return (
    <main className="min-h-screen bg-[#121212] px-6 py-10 text-zinc-100">
      <div className="mx-auto w-full max-w-[1420px]">
        <header className="mb-9 flex items-center gap-4 text-sm font-semibold">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-1 rounded-full px-1 py-1 text-zinc-300 transition hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
            返回
          </button>
          <div className="h-4 w-px bg-white/20" />
          <h1 className="text-base font-bold text-white">全部项目</h1>
        </header>

        {projectStoreMessage ? (
          <div className="mb-5 rounded-lg border border-amber-300/25 bg-amber-300/10 px-4 py-3 text-sm font-semibold text-amber-100">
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

        <section className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-x-5 gap-y-8">
          <button
            type="button"
            onClick={createProject}
            className="group block w-full self-start p-0 text-left align-top"
          >
            <div className="flex aspect-[16/9] items-center justify-center rounded-xl border border-white/12 bg-gradient-to-br from-[#2a2d31] to-[#1b1e22] shadow-[0_18px_50px_rgba(0,0,0,0.26)] transition group-hover:border-[#52ffd5]/50 group-hover:bg-[#24282d]">
              <div className="flex flex-col items-center gap-3 text-white">
                <Plus className="h-6 w-6" />
                <span className="text-sm font-bold">开始创作</span>
              </div>
            </div>
            <div className="mt-4 text-sm font-semibold text-zinc-300">创建新的画布项目</div>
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
                <div className="aspect-[16/9] overflow-hidden rounded-xl border border-white/10 bg-[#242424] shadow-[0_18px_50px_rgba(0,0,0,0.24)] transition group-hover:border-white/22">
                  <ProjectCover project={project} />
                </div>
                <div className="mt-3 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-zinc-100">{project.name}</div>
                    <div className="mt-2 text-sm text-zinc-500">{formatProjectDate(project.updatedAt)}</div>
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
                className="absolute bottom-7 right-0 flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>

              {openMenuProjectId === project.id ? (
                <div
                  className="absolute right-2 top-[calc(100%-24px)] z-40 w-44 rounded-xl border border-white/12 bg-[#343434] py-2 text-sm font-semibold text-white shadow-[0_18px_70px_rgba(0,0,0,0.55)]"
                  onClick={(event) => event.stopPropagation()}
                >
                  <button type="button" onClick={() => openProject(project.id)} className="block w-full px-5 py-2.5 text-left hover:bg-white/8">
                    打开
                  </button>
                  <button type="button" onClick={() => renameProject(project)} className="block w-full px-5 py-2.5 text-left hover:bg-white/8">
                    重命名
                  </button>
                  <button type="button" onClick={() => chooseCover(project)} className="block w-full px-5 py-2.5 text-left hover:bg-white/8">
                    修改封面
                  </button>
                  <button type="button" onClick={() => duplicateProject(project)} className="block w-full px-5 py-2.5 text-left hover:bg-white/8">
                    创建副本
                  </button>
                  <button type="button" onClick={() => deleteProject(project)} className="block w-full px-5 py-2.5 text-left hover:bg-white/8">
                    删除项目
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </section>

        <div className="py-16 text-center text-sm font-semibold text-zinc-600">没有更多了</div>
      </div>
    </main>
  );
}
