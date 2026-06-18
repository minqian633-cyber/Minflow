import { useCallback, useEffect, type MutableRefObject } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { canUseDesktopAssetStorage, saveDesktopMediaToDownloads } from "../desktop-asset-storage";
import { getWorkflowAsset, loadWorkflowAssetObjectUrl } from "../workflow-storage";
import {
  NODE_IMAGE_DOWNLOAD_EVENT,
  NODE_IMAGE_PREVIEW_EVENT,
  NODE_IMAGE_SET_PRIMARY_EVENT,
  type NodeImageDownloadEventDetail,
  type NodeImagePreviewEventDetail,
  type NodeImageSetPrimaryEventDetail,
} from "./workflow-node-event-contracts";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
} from "../workflow-types";

export type NodeImagePreviewState = {
  imageUrl: string;
  title: string;
  width?: number;
  height?: number;
};

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseNodeImageActionsOptions = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  trackAssetObjectUrl: (url: string) => string;
  showNotice: (message: string) => void;
  setNodeImagePreview: (preview: NodeImagePreviewState | null) => void;
};

function getNodeImageFileName(node: WorkflowCanvasNode, params: WorkflowImageParams) {
  return params.sourceImageName || `${node.data.title || node.id}.png`;
}

export function useNodeImageActions({
  nodesRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  trackAssetObjectUrl,
  showNotice,
  setNodeImagePreview,
}: UseNodeImageActionsOptions) {
  const openWorkflowNodeImagePreview = useCallback(
    async (nodeId: string) => {
      const node = nodesRef.current.find((currentNode) => currentNode.id === nodeId);
      if (!node || node.data.kind !== "image") return;

      const imageParams = node.data.params as WorkflowImageParams;
      let imageUrl = imageParams.sourceImageUrl;
      let width = imageParams.sourceImageWidth;
      let height = imageParams.sourceImageHeight;

      if (!imageUrl && imageParams.sourceImageArtifactId) {
        const asset = await loadWorkflowAssetObjectUrl(imageParams.sourceImageArtifactId).catch(() => null);
        if (asset) {
          imageUrl = trackAssetObjectUrl(asset.url);
          width = width || asset.asset.width;
          height = height || asset.asset.height;
        }
      }

      if (!imageUrl) {
        showNotice("这个节点还没有可查看的图片。");
        return;
      }

      setNodeImagePreview({
        imageUrl,
        title: imageParams.sourceImageName || node.data.title || "Image",
        width,
        height,
      });
    },
    [nodesRef, setNodeImagePreview, showNotice, trackAssetObjectUrl]
  );

  const setWorkflowNodePrimaryImage = useCallback(
    (nodeId: string, artifactId: string) => {
      const before = getCurrentCanvasSnapshot();
      const targetNode = before.nodes.find((currentNode) => currentNode.id === nodeId);
      if (!targetNode || targetNode.data.kind !== "image") return;

      const targetArtifact = (targetNode.data.artifacts ?? []).find(
        (artifact) => artifact.id === artifactId && artifact.kind === "image" && typeof artifact.url === "string" && artifact.url.trim()
      );
      if (!targetArtifact?.url) {
        showNotice("没有找到这张图片。");
        return;
      }

      const currentParams = targetNode.data.params as WorkflowImageParams;
      if (currentParams.sourceImageArtifactId === targetArtifact.id && currentParams.sourceImageUrl === targetArtifact.url) return;

      const nextParams: WorkflowImageParams = {
        ...currentParams,
        sourceKind: "generated",
        sourceImageUrl: targetArtifact.url,
        sourceImageName: targetArtifact.label,
        sourceImageArtifactId: targetArtifact.id,
        sourceImageWidth: targetArtifact.width,
        sourceImageHeight: targetArtifact.height,
      };

      const nextNodes = before.nodes.map((currentNode): WorkflowCanvasNode => {
        if (currentNode.id === nodeId && currentNode.data.kind === "image") {
          return {
            ...currentNode,
            data: {
              ...currentNode.data,
              params: nextParams,
            },
          };
        }

        const references = currentNode.data.references ?? [];
        let hasUpdatedReference = false;
        const nextReferences = references.map((reference) => {
          if (reference.sourceNodeId !== nodeId) return reference;
          hasUpdatedReference = true;
          return {
            ...reference,
            label: targetArtifact.label,
            imageUrl: targetArtifact.url,
            imageName: targetArtifact.label,
            imageArtifactId: targetArtifact.id,
          };
        });

        if (!hasUpdatedReference) return currentNode;
        return {
          ...currentNode,
          data: {
            ...currentNode.data,
            references: nextReferences,
          },
        };
      });

      applyCanvasStateChange("设置图片主图", createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection), before);
      showNotice("已设为主图。");
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, showNotice]
  );

  const downloadWorkflowNodeImage = useCallback(
    async (nodeId: string, artifactId?: string) => {
      const node = nodesRef.current.find((currentNode) => currentNode.id === nodeId);
      if (!node || node.data.kind !== "image") return;

      const imageParams = node.data.params as WorkflowImageParams;
      const artifact = artifactId ? (node.data.artifacts ?? []).find((item) => item.id === artifactId && item.kind === "image") : null;
      const fileName = artifact?.label || getNodeImageFileName(node, imageParams);

      try {
        showNotice("正在保存节点图片...");

        let imageBlob: Blob | null = null;
        const imageArtifactId = artifact?.id || imageParams.sourceImageArtifactId;
        const imageUrl = artifact?.url || imageParams.sourceImageUrl;
        if (imageArtifactId) {
          const asset = await getWorkflowAsset(imageArtifactId).catch(() => null);
          imageBlob = asset?.blob ?? null;
        }

        if (!imageBlob && imageUrl) {
          const response = await fetch(imageUrl);
          if (!response.ok) throw new Error("读取节点图片失败");
          imageBlob = await response.blob();
        }

        if (!imageBlob || imageBlob.size === 0) {
          throw new Error("这个节点没有可下载的图片。");
        }

        if (canUseDesktopAssetStorage()) {
          const payload = await saveDesktopMediaToDownloads({
            blob: imageBlob,
            fileName,
            mimeType: imageBlob.type,
          });
          showNotice(`节点图片已保存到 ${payload.filePath}`);
          return;
        }

        const formData = new FormData();
        formData.append("file", imageBlob, fileName);
        formData.append("fileName", fileName);

        const response = await fetch("/api/workflow/node-image-download", {
          method: "POST",
          body: formData,
        });
        const payload = (await response.json().catch(() => null)) as { error?: string; filePath?: string } | null;

        if (!response.ok || !payload?.filePath) {
          throw new Error(payload?.error || "节点图片保存失败");
        }

        showNotice(`节点图片已保存到 ${payload.filePath}`);
      } catch (error) {
        showNotice(error instanceof Error ? error.message : "节点图片保存失败");
      }
    },
    [nodesRef, showNotice]
  );

  useEffect(() => {
    const handleNodeImageDownload = (event: Event) => {
      const detail = (event as CustomEvent<NodeImageDownloadEventDetail>).detail;
      if (!detail?.nodeId) return;
      void downloadWorkflowNodeImage(detail.nodeId, detail.artifactId);
    };

    const handleNodeImagePreview = (event: Event) => {
      const detail = (event as CustomEvent<NodeImagePreviewEventDetail>).detail;
      if (!detail?.nodeId) return;
      void openWorkflowNodeImagePreview(detail.nodeId);
    };

    const handleNodeImageSetPrimary = (event: Event) => {
      const detail = (event as CustomEvent<NodeImageSetPrimaryEventDetail>).detail;
      if (!detail?.nodeId || !detail.artifactId) return;
      setWorkflowNodePrimaryImage(detail.nodeId, detail.artifactId);
    };

    window.addEventListener(NODE_IMAGE_DOWNLOAD_EVENT, handleNodeImageDownload as EventListener);
    window.addEventListener(NODE_IMAGE_PREVIEW_EVENT, handleNodeImagePreview as EventListener);
    window.addEventListener(NODE_IMAGE_SET_PRIMARY_EVENT, handleNodeImageSetPrimary as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_DOWNLOAD_EVENT, handleNodeImageDownload as EventListener);
      window.removeEventListener(NODE_IMAGE_PREVIEW_EVENT, handleNodeImagePreview as EventListener);
      window.removeEventListener(NODE_IMAGE_SET_PRIMARY_EVENT, handleNodeImageSetPrimary as EventListener);
    };
  }, [downloadWorkflowNodeImage, openWorkflowNodeImagePreview, setWorkflowNodePrimaryImage]);
}
