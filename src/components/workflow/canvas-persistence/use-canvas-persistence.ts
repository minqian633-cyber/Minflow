import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { createCanvasHistoryState, type CanvasHistoryState, type CanvasSelectionSnapshot, type CanvasSnapshot } from "../canvas-history";
import {
  buildServerWorkflowDocument,
  buildWorkflowDocument,
  WORKFLOW_STORAGE_KEY,
} from "../workflow-data";
import {
  readCanvasProjectMeta,
  readProjectDocument,
  readProjectDocumentFromServer,
  saveProjectDocument,
  saveProjectDocumentToServer,
  stripVolatileHistoryForLocalStorage,
} from "../project-storage";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowDocument,
} from "../workflow-types";
import {
  hydrateWorkflowNodeAssets,
  isWorkflowStorageQuotaError,
  readLegacyWorkflowDocument,
} from "./workflow-document-hydration";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type SetCanvasViewport = (
  viewport: WorkflowDocument["viewport"],
  options: { duration: number }
) => Promise<boolean> | void;

type CanvasPersistenceAutoSaveState = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  canvasHistory: CanvasHistoryState;
  workflowName: string;
};

export type CanvasProjectLoadPhase = "loading" | "hydrating" | "applying" | "ready" | "error";

export type CanvasProjectLoadState = {
  projectId: string | null;
  phase: CanvasProjectLoadPhase;
  completedItems?: number;
  totalItems?: number;
};

type UseCanvasPersistenceOptions = {
  projectId?: string;
  workflowIdRef: MutableRefObject<string>;
  createDocument: () => WorkflowDocument;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  clearInterruptedImageGeneration: (node: WorkflowCanvasNode, message: string) => WorkflowCanvasNode;
  setCanvasHistory: Dispatch<SetStateAction<CanvasHistoryState>>;
  setWorkflowName: Dispatch<SetStateAction<string>>;
  setViewport: SetCanvasViewport;
  showNotice: (message: string) => void;
  trackAssetObjectUrl: (url: string) => string;
  autoSaveState: CanvasPersistenceAutoSaveState;
};

type QueuedProjectDocumentSave = {
  targetProjectId: string;
  document: WorkflowDocument;
  manual: boolean;
  documentSignature: string;
  serverDocument?: WorkflowDocument;
  loadGeneration: number;
};

const WORKFLOW_AUTO_SAVE_DEBOUNCE_MS = 900;
const WORKFLOW_AUTO_SAVE_IDLE_TIMEOUT_MS = 2400;

function createProjectLoadState(projectId?: string): CanvasProjectLoadState {
  return projectId
    ? { projectId, phase: "loading" }
    : { projectId: null, phase: "ready" };
}

function createWorkflowDocumentPersistenceSnapshot(document: WorkflowDocument) {
  const serverDocument = buildServerWorkflowDocument(document);
  const signature = JSON.stringify({
    version: serverDocument.version,
    id: serverDocument.id,
    name: serverDocument.name,
    nodes: serverDocument.nodes,
    edges: serverDocument.edges,
    canvasGroups: serverDocument.canvasGroups,
    canvasAssetRefs: serverDocument.canvasAssetRefs,
    assets: serverDocument.assets,
    viewport: serverDocument.viewport,
    history: serverDocument.history,
  });

  return { serverDocument, signature };
}

function getWorkflowDocumentPersistenceSignature(document: WorkflowDocument) {
  return createWorkflowDocumentPersistenceSnapshot(document).signature;
}

function requestWorkflowIdleCallback(callback: () => void) {
  if (typeof window.requestIdleCallback !== "function") {
    const timer = window.setTimeout(callback, 0);
    return () => window.clearTimeout(timer);
  }

  const handle = window.requestIdleCallback(callback, { timeout: WORKFLOW_AUTO_SAVE_IDLE_TIMEOUT_MS });
  return () => window.cancelIdleCallback(handle);
}

export function useCanvasPersistence({
  projectId,
  workflowIdRef,
  createDocument,
  createCanvasSnapshotRef,
  applyCanvasSnapshot,
  clearInterruptedImageGeneration,
  setCanvasHistory,
  setWorkflowName,
  setViewport,
  showNotice,
  trackAssetObjectUrl,
  autoSaveState,
}: UseCanvasPersistenceOptions) {
  const {
    nodes: autoSaveNodes,
    edges: autoSaveEdges,
    canvasGroups: autoSaveCanvasGroups,
    canvasAssetRefs: autoSaveCanvasAssetRefs,
    canvasHistory: autoSaveCanvasHistory,
    workflowName: autoSaveWorkflowName,
  } = autoSaveState;
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [projectLoadState, setProjectLoadState] = useState<CanvasProjectLoadState>(() =>
    createProjectLoadState(projectId)
  );
  const [projectLoadAttempt, setProjectLoadAttempt] = useState(0);
  const restoredRef = useRef(false);
  const activeProjectIdRef = useRef(projectId);
  const activeLoadGenerationRef = useRef(0);
  const lastPersistedWorkflowDocumentSignatureRef = useRef<string | null>(null);
  const workflowStorageQuotaNoticeShownRef = useRef(false);
  const projectFileSaveNoticeShownRef = useRef(false);
  const queuedProjectSaveRef = useRef<QueuedProjectDocumentSave | null>(null);
  const projectSaveInFlightRef = useRef(false);
  const flushQueuedProjectSaveRef = useRef<() => void>(() => undefined);

  const currentProjectLoadState =
    projectId && projectLoadState.projectId !== projectId
      ? createProjectLoadState(projectId)
      : projectLoadState;
  const projectLoadBlocking = Boolean(projectId && currentProjectLoadState.phase !== "ready");

  const flushQueuedProjectSave = useCallback(() => {
    if (projectSaveInFlightRef.current) return;

    const request = queuedProjectSaveRef.current;
    if (!request) return;

    queuedProjectSaveRef.current = null;
    if (!request.manual && lastPersistedWorkflowDocumentSignatureRef.current === request.documentSignature) {
      return;
    }

    projectSaveInFlightRef.current = true;
    void saveProjectDocumentToServer(request.targetProjectId, request.document, undefined, {
      serverDocument: request.serverDocument,
    })
      .then(
        () => {
          if (
            activeProjectIdRef.current === request.targetProjectId &&
            activeLoadGenerationRef.current === request.loadGeneration
          ) {
            lastPersistedWorkflowDocumentSignatureRef.current = request.documentSignature;
          }
          projectFileSaveNoticeShownRef.current = false;
        },
        (error) => {
          console.warn("[workflow-canvas] failed to save project file", error);
          if (request.manual || !projectFileSaveNoticeShownRef.current) {
            showNotice("项目文件保存失败，已保留浏览器备份。");
          }
          projectFileSaveNoticeShownRef.current = true;
        }
      )
      .finally(() => {
        projectSaveInFlightRef.current = false;
        if (queuedProjectSaveRef.current) flushQueuedProjectSaveRef.current();
      });
  }, [showNotice]);

  useEffect(() => {
    flushQueuedProjectSaveRef.current = flushQueuedProjectSave;
  }, [flushQueuedProjectSave]);

  const persistProjectDocumentToServer = useCallback(
    (
      targetProjectId: string,
      document: WorkflowDocument,
      manual: boolean,
      documentSignature = getWorkflowDocumentPersistenceSignature(document),
      serverDocument?: WorkflowDocument
    ) => {
      queuedProjectSaveRef.current = {
        targetProjectId,
        document,
        manual,
        documentSignature,
        serverDocument,
        loadGeneration: activeLoadGenerationRef.current,
      };
      flushQueuedProjectSave();
    },
    [flushQueuedProjectSave]
  );

  const saveWorkflow = useCallback(
    (manual = false) => {
      if (projectLoadBlocking || (!projectId && !restoredRef.current)) {
        if (manual) showNotice("项目仍在加载，完成后才能保存或导出。");
        return undefined;
      }

      const document = createDocument();
      const persistenceSnapshot = createWorkflowDocumentPersistenceSnapshot(document);
      const documentSignature = persistenceSnapshot.signature;
      if (!manual && lastPersistedWorkflowDocumentSignatureRef.current === documentSignature) {
        return document;
      }

      if (projectId) {
        persistProjectDocumentToServer(projectId, document, manual, documentSignature, persistenceSnapshot.serverDocument);
      }
      try {
        if (projectId) {
          saveProjectDocument(projectId, document);
        } else {
          localStorage.setItem(WORKFLOW_STORAGE_KEY, JSON.stringify(stripVolatileHistoryForLocalStorage(document)));
        }
        workflowStorageQuotaNoticeShownRef.current = false;
      } catch (error) {
        if (!isWorkflowStorageQuotaError(error)) {
          if (manual) showNotice("工作流浏览器备份保存失败，请稍后再试。");
          return document;
        }

        if (manual || !workflowStorageQuotaNoticeShownRef.current) {
          showNotice(
            projectId
              ? "浏览器兼容备份空间不足，但本地项目文件仍会优先保存到 .minflow-data/projects。"
              : "浏览器本地空间不足，旧版单画布暂时无法自动保存。请导出 JSON 备份。"
          );
        }
        workflowStorageQuotaNoticeShownRef.current = true;
        return document;
      }
      if (!projectId) {
        lastPersistedWorkflowDocumentSignatureRef.current = documentSignature;
      }
      setLastSavedAt(new Date(document.updatedAt).toLocaleTimeString("zh-CN", { hour12: false }));
      if (manual) showNotice("工作流已保存到本地浏览器。");
      return document;
    },
    [createDocument, persistProjectDocumentToServer, projectId, projectLoadBlocking, showNotice]
  );

  const retryProjectLoad = useCallback(() => {
    if (!projectId) return;
    setProjectLoadState(createProjectLoadState(projectId));
    setProjectLoadAttempt((attempt) => attempt + 1);
  }, [projectId]);

  useEffect(() => {
    activeProjectIdRef.current = projectId;
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    const loadGeneration = activeLoadGenerationRef.current + 1;
    activeLoadGenerationRef.current = loadGeneration;
    restoredRef.current = false;
    lastPersistedWorkflowDocumentSignatureRef.current = null;
    queuedProjectSaveRef.current = null;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setProjectLoadState(createProjectLoadState(projectId));
      void (async () => {
        const isActiveLoad = () =>
          !cancelled &&
          activeLoadGenerationRef.current === loadGeneration &&
          activeProjectIdRef.current === projectId;

        try {
          let document: ReturnType<typeof readLegacyWorkflowDocument> = null;
          let documentLoadedFromServer = false;
          let localFallbackDocumentForServerBackfill: WorkflowDocument | null = null;
          if (projectId) {
            try {
              document = await readProjectDocumentFromServer(projectId);
              documentLoadedFromServer = Boolean(document);
            } catch (error) {
              console.warn("[workflow-canvas] failed to load project file; using localStorage fallback", error);
              showNotice("项目文件读取失败，正在尝试使用浏览器备份。");
            }

            if (!document) {
              document = readProjectDocument(projectId);
              if (document) {
                localFallbackDocumentForServerBackfill = document;
              }
            }
          } else {
            document = readLegacyWorkflowDocument();
          }
          if (document && isActiveLoad()) {
            const persistedDocumentSignature = getWorkflowDocumentPersistenceSignature(document);
            if (documentLoadedFromServer || !projectId) {
              lastPersistedWorkflowDocumentSignatureRef.current = persistedDocumentSignature;
            }
            if (projectId) {
              setProjectLoadState({
                projectId,
                phase: "hydrating",
                totalItems: document.nodes.length,
              });
            }
            let lastHydrationProgressAt = 0;
            const hydratedNodes = await hydrateWorkflowNodeAssets(
              document.nodes,
              trackAssetObjectUrl,
              (progress) => {
                if (!projectId || !isActiveLoad()) return;
                const now = performance.now();
                if (progress.completedItems < progress.totalItems && now - lastHydrationProgressAt < 80) return;
                lastHydrationProgressAt = now;
                setProjectLoadState({
                  projectId,
                  phase: "hydrating",
                  completedItems: progress.completedItems,
                  totalItems: progress.totalItems,
                });
              }
            );
            if (!isActiveLoad()) return;
            const restoredNodes = hydratedNodes.map((node) =>
              clearInterruptedImageGeneration(node, "上次图片生成在页面关闭或刷新时中断，请重新生成。")
            );
            if (projectId && localFallbackDocumentForServerBackfill) {
              const localFallbackBackfillDocument = buildWorkflowDocument({
                id: projectId,
                name: localFallbackDocumentForServerBackfill.name,
                nodes: restoredNodes,
                edges: localFallbackDocumentForServerBackfill.edges,
                canvasGroups: localFallbackDocumentForServerBackfill.canvasGroups,
                canvasAssetRefs: localFallbackDocumentForServerBackfill.canvasAssetRefs,
                assets: localFallbackDocumentForServerBackfill.assets,
                viewport: localFallbackDocumentForServerBackfill.viewport,
                history: localFallbackDocumentForServerBackfill.history,
              });
              const persistenceSnapshot = createWorkflowDocumentPersistenceSnapshot(localFallbackBackfillDocument);
              persistProjectDocumentToServer(
                projectId,
                localFallbackBackfillDocument,
                false,
                persistenceSnapshot.signature,
                persistenceSnapshot.serverDocument
              );
            }

            if (projectId) {
              setProjectLoadState({ projectId, phase: "applying" });
            }
            workflowIdRef.current = projectId ?? document.id;
            setWorkflowName(document.name);
            applyCanvasSnapshot(
              createCanvasSnapshotRef.current(restoredNodes, document.edges, {
                selectedNodeId: null,
                selectedNodeIds: [],
                selectedEdgeIds: [],
              }, document.canvasGroups, document.canvasAssetRefs)
            );
            setCanvasHistory(document.history ?? createCanvasHistoryState());
            setLastSavedAt(new Date(document.updatedAt).toLocaleTimeString("zh-CN", { hour12: false }));
            requestAnimationFrame(() => {
              void Promise.resolve(setViewport(document.viewport, { duration: 0 })).finally(() => {
                if (!isActiveLoad()) return;
                restoredRef.current = true;
                setProjectLoadState({ projectId: projectId ?? null, phase: "ready" });
              });
            });
          } else if (projectId && isActiveLoad()) {
            const project = readCanvasProjectMeta(projectId);
            workflowIdRef.current = projectId;
            setWorkflowName(project?.name ?? "未命名项目");
            setProjectLoadState({ projectId, phase: "error" });
            showNotice("未能安全加载项目，已阻止空画布覆盖原项目。");
          } else if (!projectId && isActiveLoad()) {
            restoredRef.current = true;
            setProjectLoadState({ projectId: null, phase: "ready" });
          }
        } catch (error) {
          console.warn("[workflow-canvas] failed to restore workflow document", error);
          if (!isActiveLoad()) return;
          if (projectId) {
            setProjectLoadState({ projectId, phase: "error" });
            showNotice("未能安全加载项目，已阻止空画布覆盖原项目。");
          } else {
            restoredRef.current = true;
            setProjectLoadState({ projectId: null, phase: "ready" });
          }
        }
      })();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    applyCanvasSnapshot,
    clearInterruptedImageGeneration,
    createCanvasSnapshotRef,
    persistProjectDocumentToServer,
    projectId,
    projectLoadAttempt,
    setCanvasHistory,
    setViewport,
    setWorkflowName,
    showNotice,
    trackAssetObjectUrl,
    workflowIdRef,
  ]);

  useEffect(() => {
    if (projectLoadBlocking || !restoredRef.current) return;
    let cancelIdleSave: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelIdleSave = requestWorkflowIdleCallback(() => saveWorkflow(false));
    }, WORKFLOW_AUTO_SAVE_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      cancelIdleSave?.();
    };
  }, [
    autoSaveCanvasAssetRefs,
    autoSaveCanvasGroups,
    autoSaveCanvasHistory,
    autoSaveEdges,
    autoSaveNodes,
    autoSaveWorkflowName,
    projectLoadBlocking,
    saveWorkflow,
  ]);

  return {
    lastSavedAt,
    setLastSavedAt,
    saveWorkflow,
    persistProjectDocumentToServer,
    projectLoadState: currentProjectLoadState,
    projectLoadBlocking,
    retryProjectLoad,
  };
}
