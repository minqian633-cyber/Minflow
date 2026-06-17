import { useCallback, useRef, type ChangeEvent, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { createCanvasHistoryState, type CanvasHistoryState, type CanvasSelectionSnapshot, type CanvasSnapshot } from "../canvas-history";
import {
  buildWorkflowDocument,
  normalizeWorkflowDocument,
  WORKFLOW_STORAGE_KEY,
} from "../workflow-data";
import {
  createCanvasProject,
  deleteCanvasProject,
  deleteCanvasProjectFromServer,
  readProjectDocument,
  saveProjectDocument,
  stripVolatileHistoryForLocalStorage,
} from "../project-storage";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowDocument,
} from "../workflow-types";
import { pushWorkflowRoute, type WorkflowNavigation } from "../workflow-navigation";
import { hydrateWorkflowNodeAssets } from "./workflow-document-hydration";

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

type UseCanvasProjectActionsOptions = {
  projectId?: string;
  workflowName: string;
  workflowIdRef: MutableRefObject<string>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  setCanvasHistory: Dispatch<SetStateAction<CanvasHistoryState>>;
  setWorkflowName: Dispatch<SetStateAction<string>>;
  setLastSavedAt: Dispatch<SetStateAction<string | null>>;
  saveWorkflow: (manual?: boolean) => WorkflowDocument | undefined;
  persistProjectDocumentToServer: (targetProjectId: string, document: WorkflowDocument, manual: boolean) => void;
  setViewport: SetCanvasViewport;
  showNotice: (message: string) => void;
  trackAssetObjectUrl: (url: string) => string;
  navigation?: Pick<WorkflowNavigation, "push">;
};

export function useCanvasProjectActions({
  projectId,
  workflowName,
  workflowIdRef,
  createCanvasSnapshotRef,
  applyCanvasSnapshot,
  setCanvasHistory,
  setWorkflowName,
  setLastSavedAt,
  saveWorkflow,
  persistProjectDocumentToServer,
  setViewport,
  showNotice,
  trackAssetObjectUrl,
  navigation,
}: UseCanvasProjectActionsOptions) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openProjectHome = useCallback(() => {
    saveWorkflow(false);
    pushWorkflowRoute(navigation, "/canvas/projects");
  }, [navigation, saveWorkflow]);

  const createNewProjectFromCanvas = useCallback(() => {
    saveWorkflow(false);
    const project = createCanvasProject("未命名项目");
    const document = readProjectDocument(project.id);
    if (document) {
      persistProjectDocumentToServer(project.id, document, false);
    }
    pushWorkflowRoute(navigation, `/canvas/project/${encodeURIComponent(project.id)}`);
  }, [navigation, persistProjectDocumentToServer, saveWorkflow]);

  const deleteCurrentProject = useCallback(() => {
    if (!projectId) {
      showNotice("当前是旧版单画布入口，不能作为项目删除。");
      return;
    }

    const confirmed = window.confirm(`确定删除「${workflowName.trim() || "未命名项目"}」吗？删除后不会进入回收站。`);
    if (!confirmed) return;

    void deleteCanvasProjectFromServer(projectId)
      .catch((error) => {
        console.warn("[workflow-canvas] failed to delete project file", error);
        showNotice("项目文件删除失败，未删除浏览器备份。");
        throw error;
      })
      .then(() => {
        deleteCanvasProject(projectId);
        pushWorkflowRoute(navigation, "/canvas/projects");
      })
      .catch(() => undefined);
  }, [navigation, projectId, showNotice, workflowName]);

  const importWorkflow = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const document = normalizeWorkflowDocument(JSON.parse(text));
        if (!document) {
          showNotice("导入失败：JSON 不是有效的 workflow 文档。");
          return;
        }

        const hydratedNodes = await hydrateWorkflowNodeAssets(
          document.nodes.map((node) => ({ ...node, selected: false })),
          trackAssetObjectUrl
        );
        const documentId = projectId ?? document.id;
        const storedDocument = buildWorkflowDocument({
          id: documentId,
          name: document.name,
          nodes: hydratedNodes,
          edges: document.edges,
          canvasGroups: document.canvasGroups,
          canvasAssetRefs: document.canvasAssetRefs,
          viewport: document.viewport,
          history: createCanvasHistoryState(),
        });

        workflowIdRef.current = documentId;
        setWorkflowName(document.name);
        applyCanvasSnapshot(
          createCanvasSnapshotRef.current(hydratedNodes, document.edges, {
            selectedNodeId: null,
            selectedNodeIds: [],
            selectedEdgeIds: [],
          }, document.canvasGroups, document.canvasAssetRefs)
        );
        setCanvasHistory(createCanvasHistoryState());
        setViewport(document.viewport, { duration: 0 });
        if (projectId) {
          persistProjectDocumentToServer(projectId, storedDocument, true);
          saveProjectDocument(projectId, storedDocument);
        } else {
          localStorage.setItem(WORKFLOW_STORAGE_KEY, JSON.stringify(stripVolatileHistoryForLocalStorage(storedDocument)));
        }
        setLastSavedAt(new Date(storedDocument.updatedAt).toLocaleTimeString("zh-CN", { hour12: false }));
        showNotice("工作流 JSON 已导入。");
      } catch {
        showNotice("导入失败：无法解析这个 JSON 文件。");
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [
      applyCanvasSnapshot,
      createCanvasSnapshotRef,
      persistProjectDocumentToServer,
      projectId,
      setCanvasHistory,
      setLastSavedAt,
      setViewport,
      setWorkflowName,
      showNotice,
      trackAssetObjectUrl,
      workflowIdRef,
    ]
  );

  const onWorkflowImportInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) void importWorkflow(file);
    },
    [importWorkflow]
  );

  return {
    fileInputRef,
    openProjectHome,
    createNewProjectFromCanvas,
    deleteCurrentProject,
    onWorkflowImportInputChange,
  };
}
