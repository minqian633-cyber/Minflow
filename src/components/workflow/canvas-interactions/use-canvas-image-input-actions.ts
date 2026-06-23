import {
  useCallback,
  useEffect,
  useRef,
  type ChangeEvent,
  type Dispatch,
  type DragEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
} from "react";
import { getClipboardImagePastePayload, type ClipboardImageSource } from "../clipboard-images";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createWorkflowNode } from "../workflow-data";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowModal,
} from "../workflow-types";
import {
  buildWorkflowImageArtifact,
  getWorkflowImageArtifactId,
  getFirstImageFile,
  hasImageFileTransfer,
  isImageFile,
  readImageFile,
  readImageUrlForCanvas,
  type PreparedPastedWorkflowImage,
  type UploadedWorkflowImage,
} from "./canvas-image-input-helpers";

type CanvasPoint = { x: number; y: number };
type ReferenceMenuState = { position: CanvasPoint; sourceNodeId: string } | null;
type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  groups?: WorkflowCanvasGroup[],
  assetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;
type UpdateNodeOutputArtifacts = (
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) => WorkflowCanvasNode["data"]["outputs"];

type UseCanvasImageInputActionsParams = {
  activeModal: WorkflowModal | null;
  selectedNodeId: string | null;
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  screenToFlowPosition: (point: CanvasPoint) => CanvasPoint;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  updateNodeOutputArtifacts: UpdateNodeOutputArtifacts;
  setAddMenuPosition: Dispatch<SetStateAction<CanvasPoint | null>>;
  setReferenceMenu: Dispatch<SetStateAction<ReferenceMenuState>>;
  showNotice: (message: string) => void;
  isEditableEventTarget: (target: EventTarget | null) => boolean;
};

function getNodeIdFromEventTarget(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) return null;
  return target.closest(".react-flow__node")?.getAttribute("data-id") ?? null;
}

export function useCanvasImageInputActions({
  activeModal,
  selectedNodeId,
  nodesRef,
  screenToFlowPosition,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  updateNodeOutputArtifacts,
  setAddMenuPosition,
  setReferenceMenu,
  showNotice,
  isEditableEventTarget,
}: UseCanvasImageInputActionsParams) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const lastCanvasPointerRef = useRef<CanvasPoint | null>(null);
  const pasteSerialRef = useRef(0);
  const pendingImageTargetRef = useRef<string | null>(null);

  const applyImageToNode = useCallback(
    (nodeId: string, image: UploadedWorkflowImage) => {
      const before = getCurrentCanvasSnapshot();
      const nextNodes = before.nodes.map((node): WorkflowCanvasNode => {
        if (node.id === nodeId && node.data.kind === "image") {
          const artifact = buildWorkflowImageArtifact(node, image);
          const sourceImageArtifactId = getWorkflowImageArtifactId(node, image);
          return {
            ...node,
            selected: true,
            data: {
              ...node.data,
              status: "ready",
              thumbnailUrl: image.thumbnailUrl ?? node.data.thumbnailUrl,
              params: {
                ...(node.data.params as WorkflowImageParams),
                ...image,
                sourceImageArtifactId,
              },
              artifacts: [artifact, ...(node.data.artifacts ?? []).filter((item) => item.id !== artifact.id)],
              outputs: updateNodeOutputArtifacts(node.data.outputs, "image", [artifact.id]),
            },
          };
        }

        const references = node.data.references ?? [];
        const hasUpdatedReference = references.some((reference) => reference.sourceNodeId === nodeId);

        if (!hasUpdatedReference) return { ...node, selected: false };

        return {
          ...node,
          selected: false,
          data: {
            ...node.data,
            references: references.map((reference) =>
              reference.sourceNodeId === nodeId
                ? {
                    ...reference,
                    label: image.sourceImageName || reference.label,
                    imageUrl: image.sourceImageUrl,
                    imageName: image.sourceImageName,
                    imageArtifactId: getWorkflowImageArtifactId(
                      before.nodes.find((item) => item.id === nodeId) ?? node,
                      image
                    ),
                  }
                : reference
            ),
          },
        };
      });

      applyCanvasStateChange(
        "更新节点图片",
        createCanvasSnapshotRef.current(nextNodes, before.edges, {
          selectedNodeId: nodeId,
          selectedNodeIds: [nodeId],
          selectedEdgeIds: [],
        }),
        before
      );
      setAddMenuPosition(null);
      setReferenceMenu(null);
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, setAddMenuPosition, setReferenceMenu, updateNodeOutputArtifacts]
  );

  const addImageNodeFromUpload = useCallback(
    (image: UploadedWorkflowImage, screenPoint: CanvasPoint) => {
      const position = screenToFlowPosition(screenPoint);
      const before = getCurrentCanvasSnapshot();
      const node = createWorkflowNode("image", position, before.nodes.length);
      const artifact = buildWorkflowImageArtifact(node, image);
      const sourceImageArtifactId = getWorkflowImageArtifactId(node, image);
      const nextNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: {
          ...node.data,
          status: "ready",
          thumbnailUrl: image.thumbnailUrl,
          params: {
            ...(node.data.params as WorkflowImageParams),
            ...image,
            sourceImageArtifactId,
          },
          artifacts: [artifact],
          outputs: updateNodeOutputArtifacts(node.data.outputs, "image", [artifact.id]),
        },
      };

      applyCanvasStateChange(
        "上传图片节点",
        createCanvasSnapshotRef.current(
          [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), nextNode],
          before.edges,
          {
            selectedNodeId: nextNode.id,
            selectedNodeIds: [nextNode.id],
            selectedEdgeIds: [],
          }
        ),
        before
      );

      setAddMenuPosition(null);
      setReferenceMenu(null);
    },
    [
      applyCanvasStateChange,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      screenToFlowPosition,
      setAddMenuPosition,
      setReferenceMenu,
      updateNodeOutputArtifacts,
    ]
  );

  const addImageNodesFromPaste = useCallback(
    (images: PreparedPastedWorkflowImage[], screenPoint: CanvasPoint) => {
      const readyImages = images.filter((image) => image.sourceImageUrl && image.status !== "error");
      if (readyImages.length === 0) return;

      const before = getCurrentCanvasSnapshot();
      const basePosition = screenToFlowPosition(screenPoint);
      const createdNodes: WorkflowCanvasNode[] = readyImages.map((image, index) => {
        const node = createWorkflowNode(
          "image",
          {
            x: basePosition.x + (index % 4) * 36,
            y: basePosition.y + Math.floor(index / 4) * 36,
          },
          before.nodes.length + index
        );
        const artifact = buildWorkflowImageArtifact(node, image);
        const sourceImageArtifactId = getWorkflowImageArtifactId(node, image);

        return {
          ...node,
          selected: true,
          data: {
            ...node.data,
            status: image.status ?? "ready",
            thumbnailUrl: image.thumbnailUrl,
            params: {
              ...(node.data.params as WorkflowImageParams),
              sourceImageUrl: image.sourceImageUrl,
              sourceImageName: image.sourceImageName,
              sourceImageArtifactId,
              sourceImageWidth: image.sourceImageWidth,
              sourceImageHeight: image.sourceImageHeight,
            },
            artifacts: [artifact],
            outputs: updateNodeOutputArtifacts(node.data.outputs, "image", [artifact.id]),
          },
        };
      });

      applyCanvasStateChange(
        readyImages.length > 1 ? "粘贴多张图片" : "粘贴图片",
        createCanvasSnapshotRef.current(
          [...before.nodes.map((node): WorkflowCanvasNode => ({ ...node, selected: false })), ...createdNodes],
          before.edges,
          {
            selectedNodeId: createdNodes[0]?.id ?? null,
            selectedNodeIds: createdNodes.map((node) => node.id),
            selectedEdgeIds: [],
          }
        ),
        before
      );
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, screenToFlowPosition, updateNodeOutputArtifacts]
  );

  const prepareClipboardImageSource = useCallback(async (source: ClipboardImageSource): Promise<PreparedPastedWorkflowImage> => {
    if (source.kind === "file") {
      return readImageFile(source.file);
    }

    return readImageUrlForCanvas(source.url, source.fileName);
  }, []);

  const getPasteScreenPoint = useCallback(() => {
    return lastCanvasPointerRef.current ?? {
      x: window.innerWidth / 2,
      y: Math.max(160, window.innerHeight / 2 - 80),
    };
  }, []);

  const insertClipboardImagesIntoCanvas = useCallback(
    async (sources: ClipboardImageSource[], screenPoint: CanvasPoint) => {
      const pasteSerial = (pasteSerialRef.current += 1);
      const images: PreparedPastedWorkflowImage[] = [];
      let failedCount = 0;

      for (const source of sources) {
        try {
          const image = await prepareClipboardImageSource(source);
          images.push(image);
          if (image.status === "error") failedCount += 1;
        } catch {
          failedCount += 1;
        }
      }

      if (pasteSerial !== pasteSerialRef.current) return;

      const readyImageCount = images.filter((image) => image.sourceImageUrl && image.status !== "error").length;
      if (readyImageCount === 0) {
        showNotice("图片粘贴失败，请换一张图片再试。");
        return;
      }

      addImageNodesFromPaste(images, screenPoint);

      if (failedCount > 0) {
        showNotice(readyImageCount > 1 ? `已粘贴 ${readyImageCount} 张图片，部分图片保存失败。` : "已粘贴图片，但有图片保存失败。");
        return;
      }

      showNotice(readyImageCount > 1 ? `已粘贴 ${readyImageCount} 张图片` : "已粘贴图片");
    },
    [addImageNodesFromPaste, prepareClipboardImageSource, showNotice]
  );

  const loadImageFile = useCallback(
    async (file: File, screenPoint: CanvasPoint, targetNodeId?: string | null) => {
      if (!isImageFile(file)) {
        showNotice("请选择图片文件。");
        return;
      }

      try {
        const image = await readImageFile(file);
        const targetNode = targetNodeId ? nodesRef.current.find((node) => node.id === targetNodeId) : null;

        if (targetNode?.data.kind === "image") {
          applyImageToNode(targetNode.id, image);
        } else {
          addImageNodeFromUpload(image, screenPoint);
        }

        showNotice(`已加载图片：${file.name}`);
      } catch {
        showNotice("图片读取失败，请换一张图片再试。");
      }
    },
    [addImageNodeFromUpload, applyImageToNode, nodesRef, showNotice]
  );

  const openSelectedImagePicker = useCallback(() => {
    const selectedNode = selectedNodeId ? nodesRef.current.find((node) => node.id === selectedNodeId) : null;
    if (!selectedNode || selectedNode.data.kind !== "image") return;
    pendingImageTargetRef.current = selectedNode.id;
    imageInputRef.current?.click();
  }, [nodesRef, selectedNodeId]);

  const onImageInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = getFirstImageFile(event.target.files);
      const targetNodeId = pendingImageTargetRef.current;
      pendingImageTargetRef.current = null;

      if (file) {
        void loadImageFile(file, { x: window.innerWidth / 2, y: Math.max(160, window.innerHeight / 2 - 80) }, targetNodeId);
      }

      event.currentTarget.value = "";
    },
    [loadImageFile]
  );

  const onCanvasImageDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasImageFileTransfer(event.dataTransfer)) return false;

    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    return true;
  }, []);

  const onCanvasImageDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      const file = getFirstImageFile(event.dataTransfer.files);
      if (!file) return false;

      event.preventDefault();
      event.stopPropagation();
      void loadImageFile(file, { x: event.clientX, y: event.clientY }, getNodeIdFromEventTarget(event.target));
      return true;
    },
    [loadImageFile]
  );

  const onCanvasPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!(event.target instanceof HTMLElement)) return;
      if (!event.target.closest(".react-flow")) return;
      if (isEditableEventTarget(event.target)) return;

      lastCanvasPointerRef.current = {
        x: event.clientX,
        y: event.clientY,
      };
    },
    [isEditableEventTarget]
  );

  const handleCanvasPaste = useCallback(
    (event: ClipboardEvent) => {
      if (activeModal) return;
      if (isEditableEventTarget(event.target)) return;
      if (!event.clipboardData) return;

      const payload = getClipboardImagePastePayload(event.clipboardData);
      if (payload.sources.length === 0) {
        if (payload.errors.length > 0) {
          event.preventDefault();
          showNotice(payload.errors[0]);
        }
        return;
      }

      event.preventDefault();
      void insertClipboardImagesIntoCanvas(payload.sources, getPasteScreenPoint());

      if (payload.errors.length > 0) {
        showNotice(payload.errors[0]);
      }
    },
    [activeModal, getPasteScreenPoint, insertClipboardImagesIntoCanvas, isEditableEventTarget, showNotice]
  );

  useEffect(() => {
    window.addEventListener("paste", handleCanvasPaste);
    return () => window.removeEventListener("paste", handleCanvasPaste);
  }, [handleCanvasPaste]);

  return {
    imageInputRef,
    openSelectedImagePicker,
    onImageInputChange,
    onCanvasImageDragOver,
    onCanvasImageDrop,
    onCanvasPointerMove,
  };
}
