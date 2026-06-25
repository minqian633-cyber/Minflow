import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  createDesktopProject,
  deleteDesktopProject,
  ensureDesktopApiSettingsFile,
  getDesktopProbe,
  listDesktopProjects,
  readDesktopApiSettingsStatus,
  readDesktopProject,
  readProbeDocument,
  writeDesktopProject,
  writeProbeDocument,
  type CanvasProjectMeta,
  type DesktopApiSettingsStatus,
  type DesktopProbe,
  type DesktopProjectList,
  type ProbeDocument,
  type StoredDesktopProject,
} from "./tauri";
import { useReleaseSmokeProbe } from "./use-release-smoke-probe";

type CommandState = "idle" | "loading" | "ready" | "error";
type ShellView = "diagnostics" | "project-home" | "workflow-canvas";

const DesktopWorkflowCanvasShell = lazy(() => import("./DesktopWorkflowCanvasShell"));
const SharedProjectHomeProbe = lazy(() => import("./SharedProjectHomeProbe"));

const fallbackText = "Minflow Tauri desktop write test";
const sampleProjectName = "Phase 1 data-layer project";

function formatTime(value: number): string {
  if (value <= 0) {
    return "Not written yet";
  }

  return new Date(value).toLocaleString("zh-CN");
}

function formatStamp(value: string): string {
  if (!value) {
    return "Not written yet";
  }

  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return new Date(numeric).toLocaleString("zh-CN");
  }

  return value;
}

function statusText(value: boolean): string {
  return value ? "yes" : "no";
}

function projectLabel(project: CanvasProjectMeta): string {
  return `${project.name} (${project.id})`;
}

function ShellLoadingFallback() {
  return (
    <main className="app-shell">
      <section className="workspace">
        <div className="masthead">
          <p className="eyebrow">Loading</p>
          <h1>Opening Minflow</h1>
          <p className="summary">Loading the desktop canvas shell...</p>
        </div>
      </section>
    </main>
  );
}

function parseCanvasProjectHref(href: string): string | null {
  try {
    const url = new URL(href, window.location.origin);
    const match = url.pathname.match(/^\/canvas\/project\/([^/]+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function isCanvasProjectsHref(href: string): boolean {
  try {
    const url = new URL(href, window.location.origin);
    return url.pathname === "/canvas/projects";
  } catch {
    return false;
  }
}

function getInitialCanvasProjectId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return parseCanvasProjectHref(window.location.href);
}

function shouldOpenDiagnosticsShell(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    const url = new URL(window.location.href);
    return url.pathname === "/diagnostics" || url.searchParams.get("diagnostics") === "1" || url.hash === "#diagnostics";
  } catch {
    return false;
  }
}

function getInitialShellView(projectId: string | null): ShellView {
  if (projectId) return "workflow-canvas";
  return shouldOpenDiagnosticsShell() ? "diagnostics" : "workflow-canvas";
}

export default function App() {
  useReleaseSmokeProbe();

  const initialCanvasProjectId = useMemo(() => getInitialCanvasProjectId(), []);
  const [probe, setProbe] = useState<DesktopProbe | null>(null);
  const [document, setDocument] = useState<ProbeDocument | null>(null);
  const [projects, setProjects] = useState<DesktopProjectList | null>(null);
  const [selectedProject, setSelectedProject] = useState<StoredDesktopProject | null>(null);
  const [apiSettings, setApiSettings] = useState<DesktopApiSettingsStatus | null>(null);
  const [draft, setDraft] = useState(fallbackText);
  const [projectNote, setProjectNote] = useState("Phase 1 command write check");
  const [shellView, setShellView] = useState<ShellView>(() => getInitialShellView(initialCanvasProjectId));
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initialCanvasProjectId);
  const [capturedProjectRoute, setCapturedProjectRoute] = useState<string | null>(null);
  const [state, setState] = useState<CommandState>("idle");
  const [error, setError] = useState<string | null>(null);

  const canSave = useMemo(() => draft.trim().length > 0 && state !== "loading", [draft, state]);
  const canWriteProject = useMemo(() => Boolean(selectedProject) && state !== "loading", [selectedProject, state]);

  async function refreshData() {
    const [nextProbe, nextDocument, nextProjects, nextApiSettings] = await Promise.all([
      getDesktopProbe(),
      readProbeDocument(),
      listDesktopProjects(),
      readDesktopApiSettingsStatus(),
    ]);

    setProbe(nextProbe);
    setDocument(nextDocument);
    setDraft(nextDocument.content || fallbackText);
    setProjects(nextProjects);
    setApiSettings(nextApiSettings);

    if (selectedProject && nextProjects.projects.some((project) => project.id === selectedProject.meta.id)) {
      const refreshedProject = await readDesktopProject(selectedProject.meta.id);
      setSelectedProject(refreshedProject);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setState("loading");
      setError(null);

      try {
        const [nextProbe, nextDocument, nextProjects, nextApiSettings] = await Promise.all([
          getDesktopProbe(),
          readProbeDocument(),
          listDesktopProjects(),
          readDesktopApiSettingsStatus(),
        ]);

        if (cancelled) {
          return;
        }

        setProbe(nextProbe);
        setDocument(nextDocument);
        setDraft(nextDocument.content || fallbackText);
        setProjects(nextProjects);
        setApiSettings(nextApiSettings);
        setState("ready");
      } catch (err) {
        if (cancelled) {
          return;
        }

        setError(err instanceof Error ? err.message : String(err));
        setState("error");
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  async function runCommand(action: () => Promise<void>) {
    setState("loading");
    setError(null);

    try {
      await action();
      setState("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState("error");
    }
  }

  async function handleSaveProbe() {
    await runCommand(async () => {
      const nextDocument = await writeProbeDocument(draft);
      setDocument(nextDocument);
    });
  }

  async function handleCreateProject() {
    await runCommand(async () => {
      const project = await createDesktopProject(sampleProjectName);
      setSelectedProject(project);
      await refreshData();
    });
  }

  async function handleSelectProject(projectId: string) {
    await runCommand(async () => {
      setSelectedProject(await readDesktopProject(projectId));
    });
  }

  async function handleWriteProject() {
    if (!selectedProject) {
      return;
    }

    await runCommand(async () => {
      const updatedAt = Date.now().toString();
      const nextDocument = {
        ...selectedProject.document,
        updatedAt,
        phase1Note: projectNote,
      };
      const project = await writeDesktopProject({
        projectId: selectedProject.meta.id,
        document: nextDocument,
        meta: {
          name: selectedProject.meta.name,
          createdAt: selectedProject.meta.createdAt,
          updatedAt,
        },
      });

      setSelectedProject(project);
      await refreshData();
    });
  }

  async function handleDeleteProject() {
    if (!selectedProject) {
      return;
    }

    await runCommand(async () => {
      const nextProjects = await deleteDesktopProject(selectedProject.meta.id);
      setSelectedProject(null);
      setProjects(nextProjects);
    });
  }

  async function handleEnsureApiSettings() {
    await runCommand(async () => {
      setApiSettings(await ensureDesktopApiSettingsFile());
    });
  }

  function openProjectHomeShell() {
    setCapturedProjectRoute(null);
    setShellView("project-home");
  }

  function closeProjectHomeShell() {
    setShellView("diagnostics");
  }

  function openWorkflowProjectRoute(href: string) {
    const projectId = parseCanvasProjectHref(href);
    setCapturedProjectRoute(href);

    if (!projectId && isCanvasProjectsHref(href)) {
      window.history.pushState(null, "", href);
      setActiveProjectId(null);
      setShellView("workflow-canvas");
      return;
    }

    if (!projectId) {
      setShellView("diagnostics");
      return;
    }

    window.history.pushState(null, "", href);
    setActiveProjectId(projectId);
    setShellView("workflow-canvas");
  }

  function handleProjectHomeNavigation(href: string) {
    openWorkflowProjectRoute(href);
  }

  function closeWorkflowCanvas() {
    window.history.pushState(null, "", "/canvas/projects");
    setActiveProjectId(null);
    setShellView("workflow-canvas");
  }

  if (shellView === "project-home") {
    return (
      <Suspense fallback={<ShellLoadingFallback />}>
        <SharedProjectHomeProbe
          open={true}
          variant="page"
          onClose={closeProjectHomeShell}
          onNavigateToProject={handleProjectHomeNavigation}
        />
      </Suspense>
    );
  }

  if (shellView === "workflow-canvas") {
    return (
      <Suspense fallback={<ShellLoadingFallback />}>
        <DesktopWorkflowCanvasShell
          key={activeProjectId ?? "project-home"}
          projectId={activeProjectId ?? undefined}
          initialProjectHomeOpen={!activeProjectId}
          onBackToProjects={closeWorkflowCanvas}
          onOpenProjectRoute={openWorkflowProjectRoute}
        />
      </Suspense>
    );
  }

  return (
    <main className="app-shell">
      <section className="workspace">
        <div className="masthead">
          <p className="eyebrow">Phase 2F</p>
          <h1>Minflow Tauri Data Layer</h1>
          <p className="summary">
            Verifies WebView2, Rust commands, project JSON storage, redacted API settings status, and the shared
            ProjectHome and WorkflowCanvas shells without touching the existing Next.js canvas runtime.
          </p>
        </div>

        <div className="grid">
          <section className="panel">
            <div className="panel-heading">
              <h2>Runtime</h2>
              <span className={`status status-${state}`}>{state}</span>
            </div>
            <dl className="facts">
              <div>
                <dt>Runtime</dt>
                <dd>{probe?.runtime ?? "Detecting"}</dd>
              </div>
              <div>
                <dt>Data dir</dt>
                <dd>{probe?.dataDir ?? "Detecting"}</dd>
              </div>
              <div>
                <dt>Probe file</dt>
                <dd>{probe?.probeFile ?? "Detecting"}</dd>
              </div>
              <div>
                <dt>Probe updated</dt>
                <dd>{formatTime(document?.updatedAtMs ?? 0)}</dd>
              </div>
            </dl>
            {error ? <p className="error">{error}</p> : null}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <h2>Probe Write</h2>
            </div>
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button type="button" onClick={handleSaveProbe} disabled={!canSave}>
              Write probe document
            </button>
          </section>

          <section className="panel wide">
            <div className="panel-heading">
              <h2>Desktop Projects</h2>
              <span className="count">{projects?.projects.length ?? 0} projects</span>
            </div>
            <div className="actions">
              <button type="button" onClick={handleCreateProject} disabled={state === "loading"}>
                Create sample project
              </button>
              <button type="button" className="secondary" onClick={() => void runCommand(refreshData)} disabled={state === "loading"}>
                Refresh data layer
              </button>
            </div>
            <p className="note">Project JSON files are stored under: {projects?.dataDir ?? "Detecting"}</p>
            <div className="project-list">
              {projects?.projects.length ? (
                projects.projects.map((project) => (
                  <button
                    type="button"
                    className={`project-button ${selectedProject?.meta.id === project.id ? "selected" : ""}`}
                    key={project.id}
                    onClick={() => void handleSelectProject(project.id)}
                  >
                    <span>{project.name}</span>
                    <small>{formatStamp(project.updatedAt)}</small>
                  </button>
                ))
              ) : (
                <p className="empty">No desktop projects yet.</p>
              )}
            </div>
            {selectedProject ? (
              <div className="selected-project">
                <h3>{projectLabel(selectedProject.meta)}</h3>
                <dl className="facts compact">
                  <div>
                    <dt>File</dt>
                    <dd>{selectedProject.filePath}</dd>
                  </div>
                  <div>
                    <dt>Updated</dt>
                    <dd>{formatStamp(selectedProject.meta.updatedAt)}</dd>
                  </div>
                </dl>
                <textarea value={projectNote} onChange={(event) => setProjectNote(event.target.value)} />
                <div className="actions">
                  <button type="button" onClick={handleWriteProject} disabled={!canWriteProject}>
                    Write project JSON
                  </button>
                  <button type="button" className="danger" onClick={handleDeleteProject} disabled={state === "loading"}>
                    Delete selected project
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          <section className="policy">
            <h2>API Settings Safety</h2>
            <p>{probe?.settingsPolicy ?? "Real API keys stay behind Rust commands; UI receives redacted status only."}</p>
            <dl className="facts compact">
              <div>
                <dt>Settings file</dt>
                <dd>{apiSettings?.filePath ?? "Detecting"}</dd>
              </div>
              <div>
                <dt>Exists</dt>
                <dd>{statusText(apiSettings?.exists ?? false)}</dd>
              </div>
              <div>
                <dt>Global base URL</dt>
                <dd>{statusText(apiSettings?.global.hasBaseUrl ?? false)}</dd>
              </div>
              <div>
                <dt>Global API key</dt>
                <dd>{statusText(apiSettings?.global.hasApiKey ?? false)}</dd>
              </div>
              <div>
                <dt>Model keys</dt>
                <dd>{apiSettings?.modelCredentialCount ?? 0}</dd>
              </div>
              <div>
                <dt>Provider credentials</dt>
                <dd>{apiSettings?.providerCredentialCount ?? 0}</dd>
              </div>
            </dl>
            {apiSettings?.diagnostic ? <p className="note">{apiSettings.diagnostic}</p> : null}
            <button type="button" onClick={handleEnsureApiSettings} disabled={state === "loading"}>
              Ensure empty settings file
            </button>
          </section>

          <section className="policy">
            <h2>Shared ProjectHome Shell</h2>
            <p>
              Opens the real Minflow ProjectHome component from the Tauri/Vite shell. Project route clicks are captured
              and routed into the desktop WorkflowCanvas shell.
            </p>
            {capturedProjectRoute ? (
              <p className="note">Captured ProjectHome route: {capturedProjectRoute}</p>
            ) : null}
            <button type="button" onClick={openProjectHomeShell}>
              Open real ProjectHome shell
            </button>
          </section>
        </div>
      </section>
    </main>
  );
}
