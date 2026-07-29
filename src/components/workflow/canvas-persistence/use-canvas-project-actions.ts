import { useCallback, useRef, useState, type ChangeEvent, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { createCanvasHistoryState, type CanvasHistoryState, type CanvasSelectionSnapshot, type CanvasSnapshot } from "../canvas-history";
import {
  buildWorkflowDocument,
  normalizeWorkflowDocument,
  WORKFLOW_STORAGE_KEY,
} from "../workflow-data";
import {
  exportWorkflowProjectPackage,
  importWorkflowProjectPackage,
  type WorkflowProjectPackageExportProgress,
} from "./workflow-project-package";
import { canUseDesktopProjectPackageExport, saveDesktopProjectPackage } from "./desktop-project-package-export";
import { buildWorkflowProjectPackageMergeSnapshot } from "./workflow-project-package-merge";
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

type CanvasPoint = {
  x: number;
  y: number;
};

type ApplyCanvasStateChange = (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;

export type CanvasProjectExportState =
  | { phase: "preparing" }
  | { phase: "collecting-assets"; completedItems: number; totalItems: number }
  | { phase: "compressing"; percent: number }
  | { phase: "selecting-location" }
  | { phase: "writing-file" }
  | { phase: "starting-download" };

function waitForCanvasProjectExportPaint() {
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      resolve();
    };
    const fallbackTimer = window.setTimeout(finish, 160);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(finish);
    });
  });
}

type UseCanvasProjectActionsOptions = {
  projectId?: string;
  workflowName: string;
  workflowIdRef: MutableRefObject<string>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  applyCanvasStateChange: ApplyCanvasStateChange;
  setCanvasHistory: Dispatch<SetStateAction<CanvasHistoryState>>;
  setWorkflowName: Dispatch<SetStateAction<string>>;
  setLastSavedAt: Dispatch<SetStateAction<string | null>>;
  saveWorkflow: (manual?: boolean) => WorkflowDocument | undefined;
  persistProjectDocumentToServer: (targetProjectId: string, document: WorkflowDocument, manual: boolean) => void;
  screenToFlowPosition: (point: CanvasPoint) => CanvasPoint;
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
  getCurrentCanvasSnapshot,
  applyCanvasSnapshot,
  applyCanvasStateChange,
  setCanvasHistory,
  setWorkflowName,
  setLastSavedAt,
  saveWorkflow,
  persistProjectDocumentToServer,
  screenToFlowPosition,
  setViewport,
  showNotice,
  trackAssetObjectUrl,
  navigation,
}: UseCanvasProjectActionsOptions) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const packageExportingRef = useRef(false);
  const packageImportingRef = useRef(false);
  const [projectExportState, setProjectExportState] = useState<CanvasProjectExportState | null>(null);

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

  const exportCurrentProjectPackage = useCallback(async () => {
    if (packageExportingRef.current) return;
    packageExportingRef.current = true;
    let desktopSaveAttempted = false;

    try {
      setProjectExportState({ phase: "preparing" });
      await waitForCanvasProjectExportPaint();
      const workflowDocument = saveWorkflow(true);
      if (!workflowDocument) {
        showNotice("导出失败：当前画布还没有可导出的项目数据。");
        return;
      }

      const result = await exportWorkflowProjectPackage(
        workflowDocument,
        (progress: WorkflowProjectPackageExportProgress) => setProjectExportState(progress)
      );
      if (canUseDesktopProjectPackageExport()) {
        desktopSaveAttempted = true;
        setProjectExportState({ phase: "selecting-location" });
        await waitForCanvasProjectExportPaint();
        const savedPackage = await saveDesktopProjectPackage(result.blob, result.fileName, {
          onPhaseChange: (phase) => setProjectExportState({ phase }),
        });
        if (!savedPackage) return;
        showNotice(
          result.assetCount > 0
            ? `项目包已导出到 ${savedPackage.filePath}，包含 ${result.assetCount} 张图片。`
            : `项目包已导出到 ${savedPackage.filePath}。`
        );
        return;
      }

      setProjectExportState({ phase: "starting-download" });
      await waitForCanvasProjectExportPaint();
      const objectUrl = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = result.fileName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      showNotice(result.assetCount > 0 ? `项目包已导出，包含 ${result.assetCount} 张图片。` : "项目包已导出。");
    } catch (error) {
      console.warn("[workflow-canvas] failed to export project package", error);
      showNotice(
        desktopSaveAttempted
          ? "导出失败：项目包无法保存到所选位置，请检查目录权限和磁盘空间后重试。"
          : "导出失败：有图片资料无法读取，请确认画布图片仍可显示后再试。"
      );
    } finally {
      packageExportingRef.current = false;
      setProjectExportState(null);
    }
  }, [saveWorkflow, showNotice]);

  const applyImportedProjectPackageToCurrentCanvas = useCallback(
    (importedDocument: WorkflowDocument, assetCount: number) => {
      const importedName = importedDocument.name.trim() || "导入项目";
      const documentId = projectId ?? importedDocument.id;
      const importedNodes = importedDocument.nodes.map((node) => ({ ...node, selected: false }));
      const importedEdges = importedDocument.edges.map((edge) => ({ ...edge, selected: false }));
      const storedDocument = buildWorkflowDocument({
        id: documentId,
        name: importedName,
        nodes: importedNodes,
        edges: importedEdges,
        canvasGroups: importedDocument.canvasGroups,
        canvasAssetRefs: importedDocument.canvasAssetRefs,
        assets: importedDocument.assets,
        viewport: importedDocument.viewport,
        history: createCanvasHistoryState(),
      });

      workflowIdRef.current = documentId;
      setWorkflowName(importedName);
      applyCanvasSnapshot(
        createCanvasSnapshotRef.current(
          importedNodes,
          importedEdges,
          {
            selectedNodeId: null,
            selectedNodeIds: [],
            selectedEdgeIds: [],
          },
          importedDocument.canvasGroups,
          importedDocument.canvasAssetRefs
        )
      );
      setCanvasHistory(createCanvasHistoryState());
      setViewport(importedDocument.viewport, { duration: 0 });

      if (projectId) {
        persistProjectDocumentToServer(projectId, storedDocument, true);
        saveProjectDocument(projectId, storedDocument);
      } else {
        localStorage.setItem(WORKFLOW_STORAGE_KEY, JSON.stringify(stripVolatileHistoryForLocalStorage(storedDocument)));
      }

      setLastSavedAt(new Date(storedDocument.updatedAt).toLocaleTimeString("zh-CN", { hour12: false }));
      showNotice(assetCount > 0 ? `项目包已导入，包含 ${assetCount} 张图片。` : "项目包已导入。");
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
      workflowIdRef,
    ]
  );

  const createNewProjectFromImportedPackage = useCallback(
    (importedDocument: WorkflowDocument, assetCount: number) => {
      saveWorkflow(false);

      const importedName = importedDocument.name.trim() || "导入项目";
      const project = createCanvasProject(importedName);
      const document = buildWorkflowDocument({
        id: project.id,
        name: importedName,
        nodes: importedDocument.nodes,
        edges: importedDocument.edges,
        canvasGroups: importedDocument.canvasGroups,
        canvasAssetRefs: importedDocument.canvasAssetRefs,
        assets: importedDocument.assets,
        viewport: importedDocument.viewport,
        history: createCanvasHistoryState(),
      });

      saveProjectDocument(project.id, document);
      persistProjectDocumentToServer(project.id, document, true);
      pushWorkflowRoute(navigation, `/canvas/project/${encodeURIComponent(project.id)}`);
      showNotice(assetCount > 0 ? `项目包已作为新项目导入，包含 ${assetCount} 张图片。` : "项目包已作为新项目导入。");
    },
    [navigation, persistProjectDocumentToServer, saveWorkflow, showNotice]
  );

  const mergeImportedProjectPackageIntoCurrentCanvas = useCallback(
    (importedDocument: WorkflowDocument, assetCount: number, screenPoint: CanvasPoint) => {
      const before = getCurrentCanvasSnapshot();
      const insertCenter = screenToFlowPosition(screenPoint);
      const snapshot = buildWorkflowProjectPackageMergeSnapshot({
        before,
        document: importedDocument,
        insertCenter,
      });

      if (!snapshot) {
        showNotice("导入失败：项目包里没有可合并的节点。");
        return;
      }

      applyCanvasStateChange("合并项目包", snapshot, before);
      showNotice(assetCount > 0 ? `项目包已合并，包含 ${assetCount} 张图片。` : "项目包已合并到当前画布。");
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, screenToFlowPosition, showNotice]
  );

  const importProjectPackageFromCanvasDrop = useCallback(
    async (file: File, screenPoint: CanvasPoint) => {
      if (packageImportingRef.current) return;

      const initialSnapshot = getCurrentCanvasSnapshot();
      const shouldImportIntoEmptyCanvas = initialSnapshot.nodes.length === 0;
      const shouldMergeIntoCurrentCanvas = shouldImportIntoEmptyCanvas
        ? false
        : window.confirm(
            "当前画布已有内容。是否把这个项目包合并到当前画布？\n\n确定：合并到当前画布\n取消：继续选择是否作为新项目打开"
          );
      const shouldOpenAsNewProject = shouldImportIntoEmptyCanvas || shouldMergeIntoCurrentCanvas
        ? false
        : window.confirm("是否把这个项目包作为新项目导入并打开？\n\n确定：新项目打开\n取消：不导入");

      if (!shouldImportIntoEmptyCanvas && !shouldMergeIntoCurrentCanvas && !shouldOpenAsNewProject) return;

      packageImportingRef.current = true;
      try {
        const imported = await importWorkflowProjectPackage(file);

        if (shouldOpenAsNewProject) {
          createNewProjectFromImportedPackage(imported.document, imported.assetCount);
          return;
        }

        if (shouldImportIntoEmptyCanvas) {
          applyImportedProjectPackageToCurrentCanvas(imported.document, imported.assetCount);
          return;
        }

        mergeImportedProjectPackageIntoCurrentCanvas(imported.document, imported.assetCount, screenPoint);
      } catch (error) {
        console.warn("[workflow-canvas] failed to import dropped project package", error);
        showNotice("导入失败：项目包无效，或其中的图片资料无法写入当前环境。");
      } finally {
        packageImportingRef.current = false;
      }
    },
    [
      applyImportedProjectPackageToCurrentCanvas,
      createNewProjectFromImportedPackage,
      getCurrentCanvasSnapshot,
      mergeImportedProjectPackageIntoCurrentCanvas,
      showNotice,
    ]
  );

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
    exportCurrentProjectPackage,
    projectExportState,
    projectExportBlocking: projectExportState !== null,
    importProjectPackageFromCanvasDrop,
    onWorkflowImportInputChange,
  };
}
