"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type Dispatch, type DragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import {
  addEdge,
  applyEdgeChanges,
  Background,
  BackgroundVariant,
  BaseEdge,
  getBezierPath,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  ViewportPortal,
  type Connection,
  type EdgeChange,
  type EdgeProps,
  type EdgeTypes,
  type FinalConnectionState,
  type NodeChange,
  type NodeTypes,
  type OnNodeDrag,
  type NodeMouseHandler,
  type OnConnectStartParams,
  type OnSelectionChangeParams,
} from "@xyflow/react";
import {
  Bell,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileText,
  Grid3X3,
  Layers3,
  Link2,
  Map,
  Moon,
  Play,
  Redo2,
  Scan,
  Send,
  Settings2,
  Share2,
  Sun,
  Type,
  Undo2,
  Ungroup,
  UserCircle,
  Video,
  WandSparkles,
  X,
} from "lucide-react";
import WorkflowNode from "./WorkflowNode";
import LeftDock from "./LeftDock";
import AddNodeMenu, { type AddNodeMenuAction } from "./AddNodeMenu";
import BottomPromptBar from "./BottomPromptBar";
import { exportImageCropToBlob } from "./crop/crop-export";
import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop/crop-geometry";
import { WorkflowRedrawProvider } from "./redraw/redraw-context";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "./expand/expand-geometry";
import WorkflowModals, { WorkflowImageLightbox } from "./WorkflowModals";
import AssistantPanel from "./AssistantPanel";
import { useWorkflowAgent } from "./agent/use-workflow-agent";
import type { CodexApiImageGenerationRequest } from "./agent/use-codex-sidecar-agent";
import type { AgentComposerImageReference } from "./agent/agent-composer";
import type { AgentMessageAttachment, AgentToolExecutionResult } from "./agent/agent-types";
import { collectGenerationContext, type GenerationContext } from "@/lib/workflow-agent/generation-context-collector";
import { isAgentUsableImageUrl, resolveAgentUsableImage } from "@/lib/workflow-agent/agent-node-adapters";
import { classifyImageUrl, summarizeImageUrl } from "@/lib/image-url-diagnostics";
import { API_SETTINGS_DEFAULT_MODELS, API_SETTINGS_TABS, type ApiSettingsTab } from "@/lib/api-settings-defaults";
import type { CodexSidecarGeneratedImageEvent, CodexSidecarGenerationStartedEvent } from "@/lib/codex-sidecar/codex-events";
import { codexDiagnosticNow, createCodexDiagnosticTraceId, logCodexDiagnostic, logCodexDiagnosticDuration } from "@/lib/codex-sidecar/codex-diagnostics";
import { assetService, historyService } from "./asset-history-service";
import {
  buildServerWorkflowDocument,
  buildWorkflowDocument,
  createWorkflowNode,
  normalizeWorkflowDocument,
  validateWorkflow,
  WORKFLOW_STORAGE_KEY,
} from "./workflow-data";
import {
  createCanvasProject,
  deleteCanvasProjectFromServer,
  deleteCanvasProject,
  readCanvasProjectMeta,
  readProjectDocumentFromServer,
  readProjectDocument,
  saveProjectDocumentToServer,
  saveProjectDocument,
  stripVolatileHistoryForLocalStorage,
} from "./project-storage";
import { createWorkflowAssetObjectUrl, getWorkflowAsset, loadWorkflowAssetObjectUrl, storeWorkflowImageBlob, storeWorkflowImageUrl } from "./workflow-storage";
import { applyWorkflowImageStableSourceToNode, ensureWorkflowImageStableSourceUrl } from "./workflow-image-source";
import {
  cloneCanvasSnapshot,
  commitCanvasHistoryAction,
  createCanvasHistoryState,
  createCanvasSnapshot,
  getCanvasHistoryKeyboardIntent,
  isCanvasEditableEventTarget,
  redoCanvasHistory,
  undoCanvasHistory,
  type CanvasSelectionSnapshot,
  type CanvasSnapshot,
} from "./canvas-history";
import {
  cleanupWorkflowCanvasGroups,
  createCanvasGroup,
  findWorkflowCanvasGroupForNode,
  getCanvasItemsBounds,
  layoutCanvasItems,
  type CanvasGroupBounds,
  type CanvasLayoutItem,
  type CanvasLayoutMode,
} from "./canvas-groups";
import {
  addCanvasAssetRefs,
  buildSavedFromCanvasAssetPayload,
  cleanupCanvasAssetRefsAfterNodeDelete,
  detectDuplicateCanvasAssetRefs,
  extractCanvasAssetSourceFromHistory,
  extractCanvasAssetSourceFromNode,
  getCanvasAssetCandidateNodes,
  isImageAssetCandidate,
  type CanvasAssetGroup,
  type CanvasAssetSource,
} from "./canvas-assets";
import {
  getClipboardImagePastePayload,
  type ClipboardImageSource,
} from "./clipboard-images";
import {
  calculateNodeSnap,
  createNodeSnapTargets,
  type NodeSnapBounds,
  type NodeSnapGuide,
  type NodeSnapInput,
  type NodeSnapPosition,
} from "./node-snapping";
import {
  createOneClickDetailPageWorkflowTemplate,
  DETAIL_PAGE_MAX_SCREEN_COUNT,
  DETAIL_PAGE_SCREEN_WORKFLOW_ROLE,
  DETAIL_PAGE_STITCH_WORKFLOW_ROLE,
} from "./workflow-detail-page-template";
import {
  createWorkflowNodeReference,
  ensureReferenceForEdge,
  removeReferenceForEdge,
  syncTextModeWithReferences,
  syncNodeReferencesWithEdges,
  upsertWorkflowNodeReference,
  validateEdgeReferenceConsistency,
} from "./workflow-reference-sync";
import type {
  WorkflowArtifact,
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowDocument,
  WorkflowImageParams,
  WorkflowModal,
  WorkflowNodeKind,
  WorkflowNodeParams,
  WorkflowNodeReference,
  WorkflowNodeRunHistoryEntry,
  WorkflowTextParams,
} from "./workflow-types";
import type {
  Asset,
  AssetCategory,
  AssetDragPayload,
  HistoryCounts,
  HistoryItem,
  HistoryMediaType,
  MediaInsertPayload,
} from "./asset-history-types";

const nodeTypes = {
  workflowNode: WorkflowNode,
} satisfies NodeTypes;

function WorkflowConnectionEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.34,
  });
  const isActive = selected || Boolean((data as { active?: boolean } | undefined)?.active);
  const flowEnabled = Boolean((data as { flowEnabled?: boolean } | undefined)?.flowEnabled);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        interactionWidth={28}
        className="workflow-edge-base-path"
        style={{
          stroke: isActive ? "#dfe8f5" : "#87909c",
          strokeWidth: isActive ? 1.65 : 1.35,
          strokeOpacity: isActive ? 0.74 : 0.38,
          filter: isActive ? "drop-shadow(0 0 3px rgba(120, 188, 255, 0.22))" : "none",
        }}
      />
      {isActive && flowEnabled ? (
        <g className="workflow-edge-flow" pointerEvents="none">
          {[0, 1, 2].map((segmentIndex) => (
            <g key={segmentIndex} className={`workflow-edge-flow-segment workflow-edge-flow-segment-${segmentIndex}`}>
              <path className="workflow-edge-flow-comet workflow-edge-flow-glow" d={edgePath} fill="none" pathLength={100} />
              <path className="workflow-edge-flow-comet workflow-edge-flow-body" d={edgePath} fill="none" pathLength={100} />
              <path className="workflow-edge-flow-comet workflow-edge-flow-core" d={edgePath} fill="none" pathLength={100} />
            </g>
          ))}
        </g>
      ) : null}
    </>
  );
}

const edgeTypes = {
  workflow: WorkflowConnectionEdge,
} satisfies EdgeTypes;

const initialNodes: WorkflowCanvasNode[] = [];
const initialEdges: WorkflowCanvasEdge[] = [];
const ASSET_DRAG_MIME = "application/x-minflow-asset";
const DEFAULT_CANVAS_ID = "canvas_001";
const ASSET_HISTORY_LIST_CACHE_TTL_MS = 45_000;
const ASSET_HISTORY_PAGE_LIMIT = 30;
const IMAGE_GENERATION_CANCEL_EVENT = "minai:workflow-cancel-image-generation";
const NODE_RESIZE_HISTORY_EVENT = "minflow:workflow-node-resize-history";
const NODE_IMAGE_DOWNLOAD_EVENT = "minflow:workflow-node-image-download";
const NODE_IMAGE_PREVIEW_EVENT = "minflow:workflow-node-image-preview";
const NODE_IMAGE_SET_PRIMARY_EVENT = "minflow:workflow-node-image-set-primary";
const NODE_IMAGE_REDRAW_SUBMIT_EVENT = "minflow:workflow-node-image-redraw-submit";
const NODE_IMAGE_REDRAW_EXIT_EVENT = "minflow:workflow-node-redraw-exit";
const NODE_IMAGE_EXPAND_SUBMIT_EVENT = "minflow:workflow-node-image-expand-submit";
const NODE_IMAGE_EXPAND_EXIT_EVENT = "minflow:workflow-node-expand-exit";
const NODE_IMAGE_CROP_SUBMIT_EVENT = "minflow:workflow-node-image-crop-submit";
const NODE_IMAGE_CROP_EXIT_EVENT = "minflow:workflow-node-crop-exit";
const CANVAS_GROUP_PADDING = 28;
const CANVAS_GROUP_TOOLBAR_OFFSET = 18;
const CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM = 0.88;
const CANVAS_FLOATING_TOOLBAR_MAX_COUNTER_SCALE = 3.5;
const CANVAS_LAYOUT_GAP = 72;
const CODEX_RESULT_NODE_GAP = 76;
const MODEL_REFERENCE_IMAGE_MAX_DIMENSION = 2048;
const MODEL_REFERENCE_IMAGE_TARGET_BYTES = 2 * 1024 * 1024;
const MODEL_REFERENCE_DATA_URL_MAX_CHARS = Math.ceil((MODEL_REFERENCE_IMAGE_TARGET_BYTES * 4) / 3) + 256_000;
const MODEL_REFERENCE_IMAGE_QUALITY_STEPS = [0.9, 0.82, 0.74, 0.66];
const REDRAW_PIXEL_LOCK_SOURCE_DATA_URL_MAX_CHARS = 18 * 1024 * 1024;
const IMAGE_FRAME_MIN_RATIO = 9 / 16;
const IMAGE_FRAME_MAX_RATIO = 2.15;
const CANVAS_MIN_ZOOM = 0.05;
const CANVAS_MAX_ZOOM = 1.8;
const CANVAS_ZOOM_CONTROL_BASE = 100;
const CANVAS_ZOOM_CONTROL_MIN = Math.round(CANVAS_MIN_ZOOM * CANVAS_ZOOM_CONTROL_BASE);
const CANVAS_ZOOM_CONTROL_MAX = Math.round(CANVAS_MAX_ZOOM * CANVAS_ZOOM_CONTROL_BASE);
const CANVAS_IMAGE_FOCUS_ZOOM = 1.15;
const CANVAS_IMAGE_FOCUS_DURATION_MS = 320;
const IMAGE_PROMPT_BOX_MIN_HEIGHT = 48;
const IMAGE_PROMPT_BOX_MAX_HEIGHT = 280;
type WorkflowTheme = "dark" | "light";
type ImageContextMenuState = {
  nodeId: string;
  position: { x: number; y: number };
};
type NodeImagePreviewState = {
  imageUrl: string;
  title: string;
  width?: number;
  height?: number;
};
type RedrawProcessMode = "auto" | "manual";
type RedrawImageMultiplier = "1x" | "2x" | "4x" | "8x";
type RedrawSubmitEventDetail = {
  nodeId?: string;
  prompt?: string;
  maskDataUrl?: string;
  maskWidth?: number;
  maskHeight?: number;
  multiplier?: string;
  processMode?: RedrawProcessMode;
  onComplete?: (result: { ok: boolean; error?: string }) => void;
};
type ExpandSubmitEventDetail = {
  nodeId?: string;
  prompt?: string;
  sourceFrameSize?: ExpandSize;
  sourceNaturalSize?: ExpandSize;
  targetFrameRect?: ExpandRect;
  marginsCanvas?: ExpandMargins;
  aspectRatioPreset?: ExpandAspectPreset;
  model?: string;
  resolution?: WorkflowImageParams["resolution"];
  count?: number;
  onComplete?: (result: { ok: boolean; error?: string }) => void;
};
type CropSubmitEventDetail = {
  nodeId?: string;
  sourceFrameSize?: CropSize;
  sourceNaturalSize?: CropSize;
  cropFrameRect?: CropRect;
  cropPixelRect?: CropPixelRect;
  aspectRatioPreset?: CropAspectPreset;
  onComplete?: (result: { ok: boolean; error?: string }) => void;
};
type OutpaintGeneratedImageResponse = {
  imageUrl?: unknown;
  width?: unknown;
  height?: unknown;
  sourceRectInOutput?: unknown;
  metadata?: unknown;
};
type OutpaintResponsePayload = {
  ok?: unknown;
  dryRun?: unknown;
  images?: OutpaintGeneratedImageResponse[];
  metadata?: unknown;
  error?: unknown;
};
const DEFAULT_VISUAL_REVERSE_PROMPT =
  "请基于引用图片反推出适合后续生成图片的详细中文提示词。请描述主体、材质、颜色、构图、光影、背景、风格和关键细节。";

type AltDragDuplicateSnapshot = {
  activeNodeId: string;
  beforeSnapshot: CanvasSnapshot;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  idMap: globalThis.Map<string, string>;
  originalPositions: globalThis.Map<string, NodeSnapPosition>;
  sourceNodeByDuplicatedId: globalThis.Map<string, WorkflowCanvasNode>;
  duplicatedNodeIdSet: Set<string>;
  duplicatedNodeIds: string[];
  duplicatedEdgeIds: string[];
  lastDelta: { x: number; y: number };
};

type NodeSnapDragContext = {
  activeNodeId: string;
  targetBounds: NodeSnapBounds[];
  lastSnappedPosition?: NodeSnapPosition;
  lastGuideSignature?: string;
};

type SelectionScreenRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type SelectionNodeScreenRect = {
  nodeId: string;
  rect: SelectionScreenRect;
};

type SelectionDragContext = {
  pointerId: number;
  start: { x: number; y: number };
  current: { x: number; y: number };
  active: boolean;
  nodeScreenRects?: SelectionNodeScreenRect[];
  lastNodeIds?: string[];
  lastEdgeIds?: string[];
};

type SelectionDragSnapshot = {
  nodeIds: string[];
  edgeIds: string[];
  changed: boolean;
};

type GroupDragContext = {
  pointerId: number;
  groupId: string;
  start: { x: number; y: number };
  beforeSnapshot: CanvasSnapshot;
  nodeIds: string[];
  moved: boolean;
};

type AssetListCacheEntry = {
  items: Asset[];
  lastFetchedAt: number;
  isFetching: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  error?: string | null;
  inFlightPromise?: Promise<void>;
};

type HistoryListCacheEntry = {
  items: HistoryItem[];
  counts: HistoryCounts;
  lastFetchedAt: number;
  isFetching: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  error?: string | null;
  inFlightPromise?: Promise<void>;
};

const quickActions = [
  { kind: "text" as const, label: "文字生视频", icon: Type },
  { kind: "image" as const, label: "图片换背景", icon: WandSparkles },
  { kind: "image" as const, label: "首尾帧生视频", icon: Video },
  { kind: "image" as const, label: "我的工作流", icon: FileText },
];

function getClientPoint(event: MouseEvent | TouchEvent): { x: number; y: number } | null {
  if ("changedTouches" in event) {
    const touch = event.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  return { x: event.clientX, y: event.clientY };
}

function isEditableEventTarget(target: EventTarget | null) {
  return isCanvasEditableEventTarget(target);
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(file.name);
}

function shouldTrackNodeParamsHistory(params: Partial<WorkflowNodeParams>): boolean {
  return Object.keys(params).some((key) => key !== "prompt" && key !== "promptBoxHeight");
}

function clampCanvasZoom(zoom: number) {
  return Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, zoom));
}

function zoomToControlValue(zoom: number) {
  return Math.round(clampCanvasZoom(zoom) * CANVAS_ZOOM_CONTROL_BASE);
}

function clampImagePromptBoxHeight(height: number) {
  if (!Number.isFinite(height)) return IMAGE_PROMPT_BOX_MIN_HEIGHT;
  return Math.min(IMAGE_PROMPT_BOX_MAX_HEIGHT, Math.max(IMAGE_PROMPT_BOX_MIN_HEIGHT, Math.round(height)));
}

function getFloatingMenuPosition(point: { x: number; y: number }, size: { width: number; height: number }) {
  const padding = 12;
  const maxX = Math.max(padding, window.innerWidth - size.width - padding);
  const maxY = Math.max(padding, window.innerHeight - size.height - padding);

  return {
    x: Math.min(Math.max(point.x, padding), maxX),
    y: Math.min(Math.max(point.y, padding), maxY),
  };
}

function getSelectionDragRect(selectionDrag: SelectionDragContext | null): SelectionScreenRect | null {
  if (!selectionDrag?.active) return null;

  const { start, current } = selectionDrag;
  return {
    left: Math.min(start.x, current.x),
    top: Math.min(start.y, current.y),
    right: Math.max(start.x, current.x),
    bottom: Math.max(start.y, current.y),
  };
}

function doScreenRectsIntersect(
  first: { left: number; top: number; right: number; bottom: number },
  second: { left: number; top: number; right: number; bottom: number }
) {
  return first.left <= second.right && first.right >= second.left && first.top <= second.bottom && first.bottom >= second.top;
}

function getNodeElementById(nodeId: string) {
  const escapedNodeId = CSS.escape(nodeId);
  return document.querySelector<HTMLElement>(`.react-flow__node[data-id="${escapedNodeId}"]`);
}

function getNodeScreenRects(nodes: WorkflowCanvasNode[]): SelectionNodeScreenRect[] {
  const nodeScreenRects: SelectionNodeScreenRect[] = [];

  for (const node of nodes) {
    if (node.hidden) continue;

    const nodeElement = getNodeElementById(node.id);
    if (!nodeElement) continue;

    const nodeRect = getNodeVisualRect(nodeElement, node);
    if (nodeRect.width <= 0 || nodeRect.height <= 0) continue;

    nodeScreenRects.push({
      nodeId: node.id,
      rect: {
        left: nodeRect.left,
        top: nodeRect.top,
        right: nodeRect.left + nodeRect.width,
        bottom: nodeRect.top + nodeRect.height,
      },
    });
  }

  return nodeScreenRects;
}

function getNodeIdsInsideScreenRect(nodeScreenRects: SelectionNodeScreenRect[], rect: SelectionScreenRect) {
  const nodeIds: string[] = [];

  for (const nodeScreenRect of nodeScreenRects) {
    if (doScreenRectsIntersect(rect, nodeScreenRect.rect)) {
      nodeIds.push(nodeScreenRect.nodeId);
    }
  }

  return nodeIds;
}

function getEdgeIdsConnectedToSelectedNodes(edges: WorkflowCanvasEdge[], selectedNodeIds: ReadonlySet<string>) {
  const edgeIds: string[] = [];

  for (const edge of edges) {
    if (selectedNodeIds.has(edge.source) || selectedNodeIds.has(edge.target)) {
      edgeIds.push(edge.id);
    }
  }

  return edgeIds;
}

function areStringArraysEqual(first: readonly string[] | undefined, second: readonly string[] | undefined) {
  if (first === second) return true;
  if (!first || !second || first.length !== second.length) return false;

  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) return false;
  }

  return true;
}

function getNodeImageFileName(node: WorkflowCanvasNode, params: WorkflowImageParams) {
  return params.sourceImageName || `${node.data.title || node.id}.png`;
}

function createCanvasGroupId() {
  const randomId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `canvas-group-${Date.now()}-${randomId}`;
}

function getWorkflowNodeLayoutItem(node: WorkflowCanvasNode): CanvasLayoutItem {
  const snapInput = getWorkflowNodeSnapInput(node);
  return {
    id: node.id,
    x: node.position.x,
    y: node.position.y,
    width: snapInput.size.width,
    height: snapInput.size.height,
  };
}

function getWorkflowNodeCenter(node: WorkflowCanvasNode) {
  const layoutItem = getWorkflowNodeLayoutItem(node);
  return {
    x: layoutItem.x + layoutItem.width / 2,
    y: layoutItem.y + layoutItem.height / 2,
  };
}

function getCanvasGroupsForNodes(groups: WorkflowCanvasGroup[], nodes: WorkflowCanvasNode[]) {
  return cleanupWorkflowCanvasGroups(groups, nodes.map((node) => node.id));
}

function getCanvasAssetRefsForNodes(refs: WorkflowCanvasAssetRef[], nodes: WorkflowCanvasNode[]) {
  return cleanupCanvasAssetRefsAfterNodeDelete(refs, nodes);
}

function getGroupBounds(group: WorkflowCanvasGroup, nodes: WorkflowCanvasNode[], padding = CANVAS_GROUP_PADDING) {
  const nodeIds = new Set(group.nodeIds);
  const groupNodes = nodes.filter((node) => nodeIds.has(node.id));
  if (groupNodes.length < 2) return null;
  return getCanvasItemsBounds(groupNodes.map(getWorkflowNodeLayoutItem), padding);
}

function getSelectedNodesBounds(nodes: WorkflowCanvasNode[], selectedNodeIds: string[]) {
  const selectedIds = new Set(selectedNodeIds);
  return getCanvasItemsBounds(nodes.filter((node) => selectedIds.has(node.id)).map(getWorkflowNodeLayoutItem));
}

function getAspectRatioValue(aspectRatio?: string) {
  const match = aspectRatio?.match(/^\s*(\d+)\s*:\s*(\d+)\s*$/);
  if (!match) return 1;

  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  return width / height;
}

function getFallbackImageNodeSnapSize(params: WorkflowImageParams) {
  const displayWidth = params.displayImageWidth;
  const displayHeight = params.displayImageHeight;
  if (displayWidth && displayHeight) {
    const rawRatio =
      params.sourceImageWidth && params.sourceImageHeight
        ? params.sourceImageWidth / params.sourceImageHeight
        : displayWidth / displayHeight;
    const ratio = Math.min(Math.max(rawRatio, IMAGE_FRAME_MIN_RATIO), IMAGE_FRAME_MAX_RATIO);

    return {
      width: displayWidth,
      height: Math.round(displayWidth / ratio),
    };
  }

  const rawRatio =
    params.sourceImageWidth && params.sourceImageHeight
      ? params.sourceImageWidth / params.sourceImageHeight
      : getAspectRatioValue(params.aspectRatio);
  const ratio = Math.min(Math.max(rawRatio, IMAGE_FRAME_MIN_RATIO), IMAGE_FRAME_MAX_RATIO);

  if (ratio < 1) {
    const height = 320;
    return {
      width: Math.round(height * ratio),
      height,
    };
  }

  const width = 360;
  return {
    width,
    height: Math.round(width / ratio),
  };
}

function getWorkflowNodeSnapInput(node: WorkflowCanvasNode): NodeSnapInput {
  if (node.data.kind === "image") {
    return {
      id: node.id,
      position: node.position,
      size: getFallbackImageNodeSnapSize(node.data.params as WorkflowImageParams),
    };
  }

  const measuredWidth = node.measured?.width ?? node.width;
  const measuredHeight = node.measured?.height ?? node.height;
  if (measuredWidth && measuredHeight) {
    return {
      id: node.id,
      position: node.position,
      size: {
        width: measuredWidth,
        height: measuredHeight,
      },
    };
  }

  const textParams = node.data.params as WorkflowTextParams;
  return {
    id: node.id,
    position: node.position,
    size: {
      width: Math.max(textParams.textBoxWidth ?? 620, 420),
      height: Math.max(textParams.textBoxHeight ?? 300, 220) + 30,
    },
  };
}

function getFirstImageFile(files: FileList | null): File | null {
  if (!files) return null;
  return Array.from(files).find(isImageFile) ?? null;
}

function hasImageFileTransfer(dataTransfer: DataTransfer): boolean {
  const items = Array.from(dataTransfer.items ?? []);
  if (items.some((item) => item.kind === "file" && (!item.type || item.type.startsWith("image/")))) return true;
  return Boolean(getFirstImageFile(dataTransfer.files));
}

function hasAssetDragTransfer(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.types).includes(ASSET_DRAG_MIME);
}

function readAssetDragPayload(dataTransfer: DataTransfer): AssetDragPayload | null {
  const raw = dataTransfer.getData(ASSET_DRAG_MIME);
  if (!raw) return null;

  try {
    const payload = JSON.parse(raw) as AssetDragPayload;
    if (payload.type !== "asset" || typeof payload.assetId !== "string" || typeof payload.url !== "string") return null;
    return payload;
  } catch {
    return null;
  }
}

type UploadedWorkflowImage = {
  sourceImageUrl: string;
  sourceImageName: string;
  sourceImageArtifactId?: string;
  sourceImageWidth?: number;
  sourceImageHeight?: number;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
};

type PreparedPastedWorkflowImage = UploadedWorkflowImage & {
  status?: WorkflowCanvasNode["data"]["status"];
};

type StableWorkflowImageUploadResult = {
  imageUrl: string;
  width?: number;
  height?: number;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
};

function readImageDimensions(sourceImageUrl: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve, reject) => {
    const previewImage = new window.Image();

    previewImage.onerror = () => reject(new Error("image-size-read-failed"));
    previewImage.onload = () => {
      resolve({
        width: previewImage.naturalWidth || undefined,
        height: previewImage.naturalHeight || undefined,
      });
    };

    previewImage.src = sourceImageUrl;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("image-dataurl-read-failed"));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("image-dataurl-read-failed"));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(blob);
  });
}

async function resolveCanvasAssetSourceForWrite(node: WorkflowCanvasNode, source: CanvasAssetSource): Promise<CanvasAssetSource> {
  if (!source.url.startsWith("blob:")) return source;

  const params = node.data.params as WorkflowImageParams;
  let sourceBlob: Blob | null = null;
  if (params.sourceImageArtifactId) {
    const storedAsset = await getWorkflowAsset(params.sourceImageArtifactId).catch(() => null);
    sourceBlob = storedAsset?.blob ?? null;
  }
  if (!sourceBlob) {
    const response = await fetch(source.url);
    if (!response.ok) throw new Error("canvas-asset-blob-fetch-failed");
    sourceBlob = await response.blob();
  }
  if (!sourceBlob || sourceBlob.size === 0) throw new Error("canvas-asset-empty-blob");

  const dataUrl = await blobToDataUrl(sourceBlob);
  return {
    ...source,
    url: dataUrl,
    previewUrl: dataUrl,
    thumbnailUrl: source.thumbnailUrl?.startsWith("blob:") ? undefined : source.thumbnailUrl,
    mediaRef: undefined,
    thumbnailRef: undefined,
    previewRef: undefined,
    mimeType: sourceBlob.type || source.mimeType,
    sizeBytes: sourceBlob.size || source.sizeBytes,
  };
}

function canvasToDataUrl(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("image-compress-failed"));
          return;
        }
        void blobToDataUrl(blob).then(resolve, reject);
      },
      type,
      quality
    );
  });
}

type ModelReferenceDataUrlOptions = {
  preserveDimensions?: boolean;
};

async function createCompressedModelReferenceDataUrl(bitmap: ImageBitmap, options: ModelReferenceDataUrlOptions = {}) {
  const maxDimension = Math.max(bitmap.width, bitmap.height);
  const scale = options.preserveDimensions ? 1 : Math.min(1, MODEL_REFERENCE_IMAGE_MAX_DIMENSION / maxDimension);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) return null;

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);

  let fallbackDataUrl: string | null = null;
  for (const quality of MODEL_REFERENCE_IMAGE_QUALITY_STEPS) {
    const dataUrl = await canvasToDataUrl(canvas, "image/jpeg", quality);
    fallbackDataUrl = dataUrl;
    if (dataUrl.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return dataUrl;
  }

  return fallbackDataUrl;
}

async function blobToModelReferenceDataUrl(blob: Blob, options: ModelReferenceDataUrlOptions = {}) {
  if (!blob.type.startsWith("image/") || blob.type === "image/gif") {
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl.length > MODEL_REFERENCE_DATA_URL_MAX_CHARS) {
      throw new Error("参考图过大，已中止生成，请压缩后重试。");
    }
    return dataUrl;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl.length > MODEL_REFERENCE_DATA_URL_MAX_CHARS) {
      throw new Error("参考图过大，已中止生成，请压缩后重试。");
    }
    return dataUrl;
  }

  try {
    const maxDimension = Math.max(bitmap.width, bitmap.height);
    const shouldCompress =
      (!options.preserveDimensions && maxDimension > MODEL_REFERENCE_IMAGE_MAX_DIMENSION) ||
      blob.size > MODEL_REFERENCE_IMAGE_TARGET_BYTES;
    if (!shouldCompress) {
      const dataUrl = await blobToDataUrl(blob);
      if (dataUrl.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return dataUrl;
    }

    const compressedDataUrl = await createCompressedModelReferenceDataUrl(bitmap, options);
    if (compressedDataUrl && compressedDataUrl.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return compressedDataUrl;

    throw new Error("参考图过大，已中止生成，请减少参考图数量或压缩图片后重试。");
  } finally {
    bitmap.close();
  }
}

function shouldInlineImageUrlForModel(url: string) {
  return url.startsWith("blob:") || url.startsWith("data:");
}

async function resolveModelImageUrl(url: string, options: ModelReferenceDataUrlOptions = {}) {
  if (url.startsWith("data:") && url.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return url;
  if (!shouldInlineImageUrlForModel(url)) return url;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("无法读取参考图片内容。");
  }

  return blobToModelReferenceDataUrl(await response.blob(), options);
}

async function resolvePixelLockSourceImageUrl(url: string) {
  if (!shouldInlineImageUrlForModel(url)) return url;

  if (url.startsWith("data:image/")) {
    if (url.length <= REDRAW_PIXEL_LOCK_SOURCE_DATA_URL_MAX_CHARS) return url;
    throw new Error("原图数据过大，无法进行像素锁定局部重绘。请先降低图片尺寸后再试。");
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("无法读取局部重绘原图内容。");
  }

  const dataUrl = await blobToDataUrl(await response.blob());
  if (!dataUrl.startsWith("data:image/")) {
    throw new Error("局部重绘原图必须是图片。");
  }

  if (dataUrl.length > REDRAW_PIXEL_LOCK_SOURCE_DATA_URL_MAX_CHARS) {
    throw new Error("原图数据过大，无法进行像素锁定局部重绘。请先降低图片尺寸后再试。");
  }

  return dataUrl;
}

function getImageInputKindForDiagnostics(url: string) {
  return classifyImageUrl(url);
}

function getCodexReferenceImageUrlKind(url?: string) {
  const normalized = url?.trim() ?? "";
  if (!normalized) return "none";
  if (normalized.startsWith("/api/asset-media/")) return "asset-media";
  if (normalized.startsWith("/api/history-media/")) return "history-media";
  return classifyImageUrl(normalized);
}

async function hasReadableWorkflowImageAsset(artifactId?: string) {
  const normalizedArtifactId = artifactId?.trim();
  if (!normalizedArtifactId) return false;
  const asset = await getWorkflowAsset(normalizedArtifactId).catch(() => null);
  return Boolean(asset?.kind === "image" && asset.blob && asset.blob.size > 0);
}

function logWorkflowImageGenerationDiagnostics(input: {
  nodeId: string;
  toolCallTargetNodeId: string;
  promptLength: number;
  diagnostics: GenerationContext["diagnostics"];
  imageUrls: string[];
  finalImageUrls: string[];
  usedOptionsNodes: boolean;
  optionsNodesCount: number;
  stateNodesCount: number;
  targetNodeExistsInOptionsNodes: boolean;
  targetNodeExistsInStateNodes: boolean;
  referencesResolvedFromOptionsNodes: boolean;
}) {
  if (process.env.NODE_ENV !== "development") return;

  console.info("[workflow-canvas:image-generation]", {
    nodeId: input.nodeId,
    toolCallTargetNodeId: input.toolCallTargetNodeId,
    promptLength: input.promptLength,
    usedOptionsNodes: input.usedOptionsNodes,
    optionsNodesCount: input.optionsNodesCount,
    stateNodesCount: input.stateNodesCount,
    targetNodeExistsInOptionsNodes: input.targetNodeExistsInOptionsNodes,
    targetNodeExistsInStateNodes: input.targetNodeExistsInStateNodes,
    referencesResolvedFromOptionsNodes: input.referencesResolvedFromOptionsNodes,
    directReferenceCount: input.diagnostics.directReferenceCount,
    transitiveReferenceCount: input.diagnostics.transitiveReferenceCount,
    referencedTextNodeCount: input.diagnostics.referencedTextNodeCount,
    referencedImageNodeCount: input.diagnostics.referencedImageNodeCount,
    referencedTextPromptCount: input.diagnostics.referencedTextPromptCount,
    referencedImageCount: input.diagnostics.referencedImageCount,
    resolvedImageInputCount: input.diagnostics.resolvedImageInputCount,
    skippedReferenceCount: input.diagnostics.skippedReferenceCount,
    hasReferenceInstruction: input.diagnostics.hasReferenceInstruction,
    referenceInstructionKind: input.diagnostics.referenceInstructionKind,
    finalPromptSectionCount: input.diagnostics.finalPromptSectionCount,
    warningCount: input.diagnostics.warnings.length,
    imageInputKinds: Array.from(new Set(input.imageUrls.map(getImageInputKindForDiagnostics))),
    hasBlobUrl: input.imageUrls.some((url) => url.startsWith("blob:")),
    hasDataUrl: input.imageUrls.some((url) => url.startsWith("data:")),
    finalImageUrlCount: input.finalImageUrls.length,
    finalImageInputKinds: Array.from(new Set(input.finalImageUrls.map(getImageInputKindForDiagnostics))),
  });
}

function upsertNodeHistoryEntry(history: WorkflowNodeRunHistoryEntry[], entry: WorkflowNodeRunHistoryEntry) {
  return [...history.filter((item) => item.id !== entry.id), entry].slice(-10);
}

function upsertNodeArtifact(artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) {
  return [artifact, ...artifacts.filter((item) => item.id !== artifact.id)];
}

function getStableWorkflowImageDimension(
  stableImage: StableWorkflowImageUploadResult | null,
  fallback: { width?: number; height?: number },
  dimension: "width" | "height"
) {
  return stableImage?.[dimension] ?? fallback[dimension];
}

type DetailPageScreenConfig = {
  screenIndex: number;
  screenTitle: string;
  screenGoal: string;
  imageCount: number;
  aspectRatio: string;
  resolution: WorkflowImageParams["resolution"];
  sellingPoints: string;
  designStyle: string;
  analysisSummary: string;
  productNodeIds: string[];
  productImageUrls: string[];
  posterNodeId?: string;
};

function getWorkflowRole(node: WorkflowCanvasNode) {
  return typeof node.data.workflowRole === "string" ? node.data.workflowRole : "";
}

function isDetailPageScreenNode(node: WorkflowCanvasNode) {
  return node.data.kind === "image" && getWorkflowRole(node) === DETAIL_PAGE_SCREEN_WORKFLOW_ROLE;
}

function isDetailPageStitchNode(node: WorkflowCanvasNode) {
  return node.data.kind === "image" && getWorkflowRole(node) === DETAIL_PAGE_STITCH_WORKFLOW_ROLE;
}

function readDetailPageScreenConfig(node: WorkflowCanvasNode): DetailPageScreenConfig | null {
  if (!isDetailPageScreenNode(node) || !node.data.detailPageScreen || typeof node.data.detailPageScreen !== "object") {
    return null;
  }

  const raw = node.data.detailPageScreen as Record<string, unknown>;
  const screenIndex = Number(raw.screenIndex);
  const imageCount = Number(raw.imageCount);
  const productNodeIds = Array.isArray(raw.productNodeIds)
    ? raw.productNodeIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const productImageUrls = Array.isArray(raw.productImageUrls)
    ? raw.productImageUrls.filter((url): url is string => typeof url === "string" && url.trim().length > 0)
    : [];

  if (!Number.isFinite(screenIndex) || screenIndex < 1) return null;

  return {
    screenIndex: Math.floor(screenIndex),
    screenTitle: typeof raw.screenTitle === "string" ? raw.screenTitle : "",
    screenGoal: typeof raw.screenGoal === "string" ? raw.screenGoal : "",
    imageCount: Number.isFinite(imageCount) ? Math.max(1, Math.min(DETAIL_PAGE_MAX_SCREEN_COUNT, Math.floor(imageCount))) : 4,
    aspectRatio: typeof raw.aspectRatio === "string" && raw.aspectRatio.trim() ? raw.aspectRatio.trim() : "9:16",
    resolution:
      raw.resolution === "2k" || raw.resolution === "4k" || raw.resolution === "1k"
        ? raw.resolution
        : "1k",
    sellingPoints: typeof raw.sellingPoints === "string" ? raw.sellingPoints : "",
    designStyle: typeof raw.designStyle === "string" ? raw.designStyle : "",
    analysisSummary: typeof raw.analysisSummary === "string" ? raw.analysisSummary : "",
    productNodeIds,
    productImageUrls,
    posterNodeId: typeof raw.posterNodeId === "string" && raw.posterNodeId.trim() ? raw.posterNodeId.trim() : undefined,
  };
}

function getImageUrlFromCanvasNode(node: WorkflowCanvasNode | undefined) {
  if (!node || node.data.kind !== "image") return "";
  return resolveAgentUsableImage(node)?.imageUrl ?? "";
}

function createLongImageStitchCanvasNode(position: { x: number; y: number }, index: number): WorkflowCanvasNode {
  const node = createWorkflowNode("image", position, index);
  const params = node.data.params as WorkflowImageParams;

  return {
    ...node,
    data: {
      ...node.data,
      title: "详情页长图拼接节点",
      eyebrow: "长图拼接",
      workflowRole: DETAIL_PAGE_STITCH_WORKFLOW_ROLE,
      status: "ready",
      params: {
        ...params,
        prompt: "接收上游多个图片节点输出，按连线顺序从上到下自动拼接成长图。请先把需要拼接的图片节点连到这里，再运行该节点。",
        model: "local-stitch",
        aspectRatio: "9:16",
        quality: "high",
        resolution: "1k",
        displayImageWidth: 260,
        displayImageHeight: 520,
      },
    },
  };
}

function updateNodeOutputArtifacts(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === outputId ? { ...output, artifactIds } : output));
}

async function readImageFile(file: File): Promise<UploadedWorkflowImage> {
  const uploaded = await uploadWorkflowStableImageSource(file, file.name);
  return {
    sourceImageUrl: uploaded.imageUrl,
    sourceImageName: file.name,
    sourceImageWidth: uploaded.width,
    sourceImageHeight: uploaded.height,
    mimeType: uploaded.mimeType,
    sizeBytes: uploaded.sizeBytes,
    mediaRef: uploaded.mediaRef,
    thumbnailUrl: uploaded.thumbnailUrl,
    thumbnailRef: uploaded.thumbnailRef,
    previewUrl: uploaded.previewUrl,
  };
}

async function readImageUrlForCanvas(url: string, fileName: string): Promise<PreparedPastedWorkflowImage> {
  const dimensions: { width?: number; height?: number } = await readImageDimensions(url).catch(() => ({}));

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("asset-fetch-failed");
    const blob = await response.blob();
    const uploaded = await uploadWorkflowStableImageSource(blob, fileName);

    return {
      sourceImageUrl: uploaded.imageUrl,
      sourceImageName: fileName,
      sourceImageWidth: uploaded.width ?? dimensions.width,
      sourceImageHeight: uploaded.height ?? dimensions.height,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes,
      mediaRef: uploaded.mediaRef,
      thumbnailUrl: uploaded.thumbnailUrl,
      thumbnailRef: uploaded.thumbnailRef,
      previewUrl: uploaded.previewUrl,
    };
  } catch {
    return {
      sourceImageUrl: "",
      sourceImageName: fileName,
      sourceImageWidth: dimensions.width,
      sourceImageHeight: dimensions.height,
      status: "error",
    };
  }
}

async function loadCodexGeneratedImage(projectId: string, event: CodexSidecarGeneratedImageEvent) {
  if (!isFinalCodexCanvasImageEvent(event)) {
    throw new Error("Codex image is not a final Minflow image.");
  }

  const response = await fetch("/api/codex-sidecar/image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      projectId,
      savedPath: event.savedPath ?? null,
      result: event.result ?? null,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : "Failed to load Codex image.";
    throw new Error(message);
  }

  const dataUrl = typeof payload.dataUrl === "string" ? payload.dataUrl : "";
  if (!dataUrl.startsWith("data:image/")) throw new Error("Codex image response is not an image.");

  return {
    dataUrl,
    fileName: typeof payload.fileName === "string" && payload.fileName.trim() ? payload.fileName.trim() : "codex-generated.png",
  };
}

function isFinalCodexCanvasImageEvent(event: CodexSidecarGeneratedImageEvent) {
  const hasImagePayload =
    (typeof event.savedPath === "string" && event.savedPath.trim().length > 0) ||
    (typeof event.result === "string" && event.result.trim().length > 0);
  return event.final === true && (event.source === "final-marker" || event.source === "native-image-generation") && hasImagePayload;
}

function doFlowRectsOverlap(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number }
) {
  return first.x < second.x + second.width && first.x + first.width > second.x && first.y < second.y + second.height && first.y + first.height > second.y;
}

function getCodexResultNodePosition(
  sourceNode: WorkflowCanvasNode | undefined,
  fallbackPosition: { x: number; y: number },
  existingNodes: WorkflowCanvasNode[]
) {
  const resultSize = { width: 360, height: 360 };
  const basePosition = sourceNode
    ? (() => {
  const sourceSize = getWorkflowNodeSnapInput(sourceNode).size;
  return {
    x: sourceNode.position.x + sourceSize.width + CODEX_RESULT_NODE_GAP,
    y: sourceNode.position.y,
  };
      })()
    : fallbackPosition;
  let position = basePosition;

  for (let index = 0; index < 80; index += 1) {
    const candidateRect = { ...position, ...resultSize };
    const overlaps = existingNodes.some((node) => {
      if (node.hidden) return false;
      const size = getWorkflowNodeSnapInput(node).size;
      return doFlowRectsOverlap(candidateRect, { x: node.position.x, y: node.position.y, width: size.width, height: size.height });
    });
    if (!overlaps) return position;
    position = {
      x: basePosition.x,
      y: basePosition.y + (index + 1) * (resultSize.height + CANVAS_LAYOUT_GAP),
    };
  }

  return position;
}

function getCodexPlaceholderIdFromNode(node: WorkflowCanvasNode) {
  if (node.data.kind !== "image") return "";
  const params = node.data.params as WorkflowImageParams;
  const metadataPlaceholderId = (node.data.artifacts ?? [])
    .map((artifact) => artifact.metadata?.codexPlaceholderId)
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return (metadataPlaceholderId || params.sourceId || "").trim();
}

function findCodexPlaceholderNode(snapshot: CanvasSnapshot, placeholderId?: string | null) {
  const normalizedPlaceholderId = placeholderId?.trim();
  if (!normalizedPlaceholderId) return null;
  return (
    snapshot.nodes.find(
      (node) => node.data.kind === "image" && getCodexPlaceholderIdFromNode(node) === normalizedPlaceholderId
    ) ?? null
  );
}

function getNodeIdFromEventTarget(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) return null;
  return target.closest(".react-flow__node")?.getAttribute("data-id") ?? null;
}

function getNodeIdAtClientPoint(point: { x: number; y: number }): string | null {
  const elements = document.elementsFromPoint(point.x, point.y);

  for (const element of elements) {
    if (!(element instanceof HTMLElement)) continue;
    const nodeElement = element.closest(".react-flow__node");
    const nodeId = nodeElement?.getAttribute("data-id");
    if (nodeId) return nodeId;
  }

  return null;
}

function cloneWorkflowReferences(references: WorkflowNodeReference[]): WorkflowNodeReference[] {
  return references.map((reference) => ({ ...reference }));
}

function buildCopiedWorkflowNodes(params: {
  sourceNodes: WorkflowCanvasNode[];
  idMap: ReadonlyMap<string, string>;
  positionDelta?: { x: number; y: number };
}) {
  return params.sourceNodes.map((sourceNode) => syncTextModeWithReferences({
    ...sourceNode,
    id: params.idMap.get(sourceNode.id) ?? sourceNode.id,
    selected: true,
    position: {
      x: sourceNode.position.x + (params.positionDelta?.x ?? 0),
      y: sourceNode.position.y + (params.positionDelta?.y ?? 0),
    },
    data: {
      ...sourceNode.data,
      params: { ...sourceNode.data.params },
      references: [],
      suggestions: sourceNode.data.suggestions.map((suggestion) => ({ ...suggestion })),
    },
  }, []));
}

function getNodeSnapGuideSignature(guides: NodeSnapGuide[]) {
  if (guides.length === 0) return "";
  return guides.map((guide) => `${guide.orientation}:${guide.position}:${guide.start}:${guide.end}`).join("|");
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

function readLegacyWorkflowDocument(): WorkflowDocument | null {
  if (typeof window === "undefined") return null;

  const raw = localStorage.getItem(WORKFLOW_STORAGE_KEY);
  if (!raw) return null;

  try {
    const document = normalizeWorkflowDocument(JSON.parse(raw));
    if (document) return document;
  } catch {
    localStorage.removeItem(WORKFLOW_STORAGE_KEY);
  }

  return null;
}

function isWorkflowStorageQuotaError(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

type HydratedWorkflowAsset = {
  url: string;
  fileName: string;
  width?: number;
  height?: number;
};

async function hydrateWorkflowNodeAssets(
  nodes: WorkflowCanvasNode[],
  trackObjectUrl: (url: string) => string
): Promise<WorkflowCanvasNode[]> {
  const assetCache = new globalThis.Map<string, Promise<HydratedWorkflowAsset | null>>();

  const loadAsset = (assetId?: string) => {
    if (!assetId) return Promise.resolve(null);
    const cached = assetCache.get(assetId);
    if (cached) return cached;

    const assetPromise = loadWorkflowAssetObjectUrl(assetId)
      .then((result) => {
        if (!result) return null;

        return {
          url: trackObjectUrl(result.url),
          fileName: result.asset.fileName,
          width: result.asset.width,
          height: result.asset.height,
        };
      })
      .catch(() => null);

    assetCache.set(assetId, assetPromise);
    return assetPromise;
  };

  return Promise.all(
    nodes.map(async (node) => {
      let changed = false;
      let params = node.data.params;

      if (node.data.kind === "image") {
        const imageParams = node.data.params as WorkflowImageParams;
        const asset = imageParams.sourceImageArtifactId ? await loadAsset(imageParams.sourceImageArtifactId) : null;
        const shouldHydrateImageUrl =
          !imageParams.sourceImageUrl || imageParams.sourceImageUrl.startsWith("blob:") || imageParams.sourceImageUrl.startsWith("data:");

        if (asset && shouldHydrateImageUrl) {
          changed = true;
          params = {
            ...imageParams,
            sourceImageUrl: asset.url,
            sourceImageName: imageParams.sourceImageName || asset.fileName,
            sourceImageWidth: imageParams.sourceImageWidth || asset.width,
            sourceImageHeight: imageParams.sourceImageHeight || asset.height,
          };
        }
      }

      const references = await Promise.all(
        (node.data.references ?? []).map(async (reference) => {
          const shouldHydrateReferenceUrl =
            !reference.imageUrl || reference.imageUrl.startsWith("blob:") || reference.imageUrl.startsWith("data:");
          if (!reference.imageArtifactId || !shouldHydrateReferenceUrl) return reference;

          const asset = await loadAsset(reference.imageArtifactId);
          if (!asset) return reference;

          changed = true;
          return {
            ...reference,
            imageUrl: asset.url,
            imageName: reference.imageName || asset.fileName,
          };
        })
      );

      const artifacts = await Promise.all(
        (node.data.artifacts ?? []).map(async (artifact) => {
          const shouldHydrateArtifactUrl =
            !artifact.url || artifact.url.startsWith("blob:") || artifact.url.startsWith("data:");
          if (artifact.kind !== "image" || !shouldHydrateArtifactUrl) return artifact;

          const asset = await loadAsset(artifact.id);
          if (!asset) return artifact;

          changed = true;
          return {
            ...artifact,
            url: asset.url,
            width: artifact.width ?? asset.width,
            height: artifact.height ?? asset.height,
          };
        })
      );

      if (!changed) return node;

      return {
        ...node,
        data: {
          ...node.data,
          params,
          references,
          artifacts,
        },
      };
    })
  );
}

type TopBarProps = {
  workflowName: string;
  lastSavedAt: string | null;
  onNameChange: (name: string) => void;
  onToggleAssistant: () => void;
  onOpenProjects: () => void;
  onCreateProject: () => void;
  onDeleteProject: () => void;
  canDeleteProject: boolean;
};

type ApiSettingsModel = {
  id: string;
  displayName: string;
  modelId: string;
  typeLabel: string;
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
};
type ApiSettingsState = {
  selectedModelIds: Record<ApiSettingsTab, string>;
  globalBaseUrl: string;
  globalApiKey: string;
  models: Record<ApiSettingsTab, ApiSettingsModel[]>;
};
type ApiSettingsNotice = {
  tone: "info" | "success" | "warning" | "error";
  text: string;
} | null;
type ApiSettingsSaveState = "idle" | "saving" | "saved" | "error";
type ApiSettingsTestState = {
  status: "idle" | "testing" | "success" | "failure";
  message?: string;
};

const API_SETTINGS_STORAGE_KEY = "minflow.workflow.apiSettings.v1";

const apiSettingsTabs = API_SETTINGS_TABS;
const apiSettingsModelDefaults = API_SETTINGS_DEFAULT_MODELS;

function getApiSettingsTypeLabel(tab: ApiSettingsTab) {
  return apiSettingsTabs.find((item) => item.id === tab)?.label ?? tab;
}

function getDefaultApiSettingsModel(tab: ApiSettingsTab, modelId: string) {
  return apiSettingsModelDefaults[tab].find((model) => model.id === modelId);
}

function createApiSettingsModel(tab: ApiSettingsTab, defaultModel: (typeof API_SETTINGS_DEFAULT_MODELS)[ApiSettingsTab][number]): ApiSettingsModel {
  return {
    id: defaultModel.id,
    displayName: defaultModel.displayName,
    modelId: defaultModel.defaultModelId,
    typeLabel: getApiSettingsTypeLabel(tab),
    enabled: true,
    apiKey: "",
    baseUrl: "",
  };
}

function createDefaultApiSettingsState(): ApiSettingsState {
  return {
    selectedModelIds: {
      chat: apiSettingsModelDefaults.chat[0]?.id ?? "",
      image: apiSettingsModelDefaults.image[0]?.id ?? "",
      video: "",
    },
    globalBaseUrl: "",
    globalApiKey: "",
    models: {
      chat: apiSettingsModelDefaults.chat.map((model) => createApiSettingsModel("chat", model)),
      image: apiSettingsModelDefaults.image.map((model) => createApiSettingsModel("image", model)),
      video: apiSettingsModelDefaults.video.map((model) => createApiSettingsModel("video", model)),
    },
  };
}

function getApiSettingsModelKey(tab: ApiSettingsTab, modelId: string) {
  return `${tab}:${modelId}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringField(source: Record<string, unknown>, key: string, fallback: string) {
  const value = source[key];
  return typeof value === "string" ? value.trim() : fallback;
}

function readBooleanField(source: Record<string, unknown>, key: string, fallback: boolean) {
  const value = source[key];
  return typeof value === "boolean" ? value : fallback;
}

function normalizeApiSettingsBaseUrlForClient(value: string | undefined) {
  const trimmed = value?.trim().replace(/\/+$/, "") ?? "";
  if (!trimmed) return "";

  return trimmed.replace(/\/v1$/i, "");
}

function normalizeLoadedApiSettingsModelId(value: unknown, defaultModel: (typeof API_SETTINGS_DEFAULT_MODELS)[ApiSettingsTab][number]) {
  const modelId = typeof value === "string" ? value.trim() : "";
  if (!modelId || modelId === defaultModel.displayName) return defaultModel.defaultModelId;

  return modelId;
}

function normalizeLegacyApiSettingsModels(value: unknown, tab: ApiSettingsTab): ApiSettingsModel[] {
  const storedModels = isPlainObject(value) && Array.isArray(value[tab]) ? value[tab] : [];
  return apiSettingsModelDefaults[tab].map((defaultModel, index) => {
    const storedById = storedModels.find((item) => isPlainObject(item) && item.id === defaultModel.id);
    const storedModel = isPlainObject(storedById) ? storedById : isPlainObject(storedModels[index]) ? storedModels[index] : null;
    const baseModel = createApiSettingsModel(tab, defaultModel);
    if (!storedModel) return baseModel;
    return {
      ...baseModel,
      enabled: readBooleanField(storedModel, "enabled", true),
      modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
      apiKey: readStringField(storedModel, "apiKey", ""),
      baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
    };
  });
}

function readPositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function safeWorkflowImageFileName(fileName: string | undefined, mimeType?: string) {
  const normalizedMime = mimeType?.split(";")[0]?.trim().toLowerCase();
  const extension =
    normalizedMime === "image/jpeg" || normalizedMime === "image/jpg"
      ? "jpg"
      : normalizedMime === "image/webp"
        ? "webp"
        : normalizedMime === "image/gif"
          ? "gif"
          : normalizedMime === "image/svg+xml"
            ? "svg"
            : normalizedMime === "image/avif"
              ? "avif"
              : "png";
  const baseName = (fileName || "image")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100);
  const safeBaseName = baseName || "image";
  if (/\.(avif|gif|jpe?g|png|svg|webp)$/i.test(safeBaseName)) return safeBaseName;
  return `${safeBaseName}.${extension}`;
}

async function uploadWorkflowStableImageSource(blob: Blob, fileName: string): Promise<StableWorkflowImageUploadResult> {
  const mimeType = blob.type || "image/png";
  const uploadBlob = blob.type ? blob : blob.slice(0, blob.size, mimeType);
  const formData = new FormData();
  formData.set("file", uploadBlob, safeWorkflowImageFileName(fileName, mimeType));

  const response = await fetch("/api/workflow/stable-image-source", {
    method: "POST",
    body: formData,
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const imageUrl = readPayloadString(payload?.imageUrl);
  if (!response.ok || !imageUrl) {
    throw new Error(readPayloadString(payload?.error) ?? "image-stable-upload-failed");
  }

  return {
    imageUrl,
    width: readPositiveNumber(payload?.width),
    height: readPositiveNumber(payload?.height),
    mimeType: readPayloadString(payload?.mimeType),
    sizeBytes: readPositiveNumber(payload?.sizeBytes),
    mediaRef: readPayloadString(payload?.mediaRef),
    thumbnailUrl: readPayloadString(payload?.thumbnailUrl),
    thumbnailRef: readPayloadString(payload?.thumbnailRef),
    previewUrl: readPayloadString(payload?.previewUrl),
  };
}

function buildWorkflowImageArtifact(node: WorkflowCanvasNode, image: UploadedWorkflowImage): WorkflowArtifact {
  const artifactId = image.sourceImageArtifactId || `artifact-${node.id}-image-current`;
  const metadata: Record<string, unknown> = {
    storage: image.mediaRef ? "asset-media" : "url",
  };
  if (image.mediaRef) metadata.mediaRef = image.mediaRef;
  if (image.thumbnailUrl) metadata.thumbnailUrl = image.thumbnailUrl;
  if (image.thumbnailRef) metadata.thumbnailRef = image.thumbnailRef;
  if (image.previewUrl) metadata.previewUrl = image.previewUrl;
  if (image.mimeType) metadata.mimeType = image.mimeType;
  if (image.sizeBytes) metadata.sizeBytes = image.sizeBytes;

  return {
    id: artifactId,
    kind: "image",
    label: image.sourceImageName || node.data.title,
    createdAt: new Date().toISOString(),
    sourceNodeId: node.id,
    sourceOutputId: "image",
    url: image.sourceImageUrl,
    mimeType: image.mimeType,
    width: image.sourceImageWidth,
    height: image.sourceImageHeight,
    metadata,
  };
}

function normalizeLocalApiSettingsState(value: unknown): ApiSettingsState {
  const fallback = createDefaultApiSettingsState();
  if (!isPlainObject(value)) return fallback;

  const selectedModelIdsSource = isPlainObject(value.selectedModelIds) ? value.selectedModelIds : {};
  const models = {
    chat: normalizeLegacyApiSettingsModels(value.models, "chat"),
    image: normalizeLegacyApiSettingsModels(value.models, "image"),
    video: normalizeLegacyApiSettingsModels(value.models, "video"),
  };
  const selectedModelIds = {
    chat: readStringField(selectedModelIdsSource, "chat", fallback.selectedModelIds.chat),
    image: readStringField(selectedModelIdsSource, "image", fallback.selectedModelIds.image),
    video: readStringField(selectedModelIdsSource, "video", fallback.selectedModelIds.video),
  };

  return {
    selectedModelIds: {
      chat: models.chat.some((model) => model.id === selectedModelIds.chat) ? selectedModelIds.chat : fallback.selectedModelIds.chat,
      image: models.image.some((model) => model.id === selectedModelIds.image) ? selectedModelIds.image : fallback.selectedModelIds.image,
      video: models.video.some((model) => model.id === selectedModelIds.video) ? selectedModelIds.video : fallback.selectedModelIds.video,
    },
    globalBaseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(value, "globalBaseUrl", "")),
    globalApiKey: readStringField(value, "globalApiKey", ""),
    models,
  };
}

function readServerApiSettingsModel(modelsSource: Record<string, unknown>, tab: ApiSettingsTab, modelId: string) {
  const tabModels = isPlainObject(modelsSource[tab]) ? modelsSource[tab] : {};
  const storedModel = tabModels[modelId];
  return isPlainObject(storedModel) ? storedModel : {};
}

function apiSettingsStateFromServerSettings(value: unknown): ApiSettingsState {
  const fallback = createDefaultApiSettingsState();
  if (!isPlainObject(value)) return fallback;

  const global = isPlainObject(value.global) ? value.global : {};
  const selectedModelIdsSource = isPlainObject(value.selectedModelIds) ? value.selectedModelIds : {};
  const modelsSource = isPlainObject(value.models) ? value.models : {};
  const models = {
    chat: apiSettingsModelDefaults.chat.map((defaultModel) => {
      const storedModel = readServerApiSettingsModel(modelsSource, "chat", defaultModel.id);
      return {
        ...createApiSettingsModel("chat", defaultModel),
        enabled: readBooleanField(storedModel, "enabled", true),
        modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
        baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
        apiKey: readStringField(storedModel, "apiKey", ""),
      };
    }),
    image: apiSettingsModelDefaults.image.map((defaultModel) => {
      const storedModel = readServerApiSettingsModel(modelsSource, "image", defaultModel.id);
      return {
        ...createApiSettingsModel("image", defaultModel),
        enabled: readBooleanField(storedModel, "enabled", true),
        modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
        baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
        apiKey: readStringField(storedModel, "apiKey", ""),
      };
    }),
    video: apiSettingsModelDefaults.video.map((defaultModel) => {
      const storedModel = readServerApiSettingsModel(modelsSource, "video", defaultModel.id);
      return {
        ...createApiSettingsModel("video", defaultModel),
        enabled: readBooleanField(storedModel, "enabled", true),
        modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
        baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
        apiKey: readStringField(storedModel, "apiKey", ""),
      };
    }),
  };
  const selectedModelIds = {
    chat: readStringField(selectedModelIdsSource, "chat", fallback.selectedModelIds.chat),
    image: readStringField(selectedModelIdsSource, "image", fallback.selectedModelIds.image),
    video: readStringField(selectedModelIdsSource, "video", fallback.selectedModelIds.video),
  };

  return {
    selectedModelIds: {
      chat: models.chat.some((model) => model.id === selectedModelIds.chat) ? selectedModelIds.chat : fallback.selectedModelIds.chat,
      image: models.image.some((model) => model.id === selectedModelIds.image) ? selectedModelIds.image : fallback.selectedModelIds.image,
      video: models.video.some((model) => model.id === selectedModelIds.video) ? selectedModelIds.video : fallback.selectedModelIds.video,
    },
    globalBaseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(global, "baseUrl", "")),
    globalApiKey: readStringField(global, "apiKey", ""),
    models,
  };
}

function apiSettingsStateToServerSettings(settings: ApiSettingsState) {
  const models = {
    chat: Object.fromEntries(
      settings.models.chat.map((model) => [
        model.id,
        {
          enabled: model.enabled,
          modelId: model.modelId.trim(),
          baseUrl: normalizeApiSettingsBaseUrlForClient(model.baseUrl),
          apiKey: model.apiKey.trim(),
        },
      ])
    ),
    image: Object.fromEntries(
      settings.models.image.map((model) => [
        model.id,
        {
          enabled: model.enabled,
          modelId: model.modelId.trim(),
          baseUrl: normalizeApiSettingsBaseUrlForClient(model.baseUrl),
          apiKey: model.apiKey.trim(),
        },
      ])
    ),
    video: Object.fromEntries(
      settings.models.video.map((model) => [
        model.id,
        {
          enabled: model.enabled,
          modelId: model.modelId.trim(),
          baseUrl: normalizeApiSettingsBaseUrlForClient(model.baseUrl),
          apiKey: model.apiKey.trim(),
        },
      ])
    ),
  };

  return {
    version: 1,
    global: {
      baseUrl: normalizeApiSettingsBaseUrlForClient(settings.globalBaseUrl),
      apiKey: settings.globalApiKey.trim(),
    },
    selectedModelIds: settings.selectedModelIds,
    models,
    updatedAt: "",
  };
}

function hasMeaningfulServerApiSettings(value: unknown) {
  if (!isPlainObject(value)) return false;

  const global = isPlainObject(value.global) ? value.global : {};
  if (readStringField(global, "baseUrl", "") || readStringField(global, "apiKey", "")) return true;

  const selectedModelIds = isPlainObject(value.selectedModelIds) ? value.selectedModelIds : {};
  if (
    readStringField(selectedModelIds, "chat", "") ||
    readStringField(selectedModelIds, "image", "") ||
    readStringField(selectedModelIds, "video", "")
  ) {
    return true;
  }

  const models = isPlainObject(value.models) ? value.models : {};
  for (const tab of apiSettingsTabs) {
    const tabModelsCandidate = models[tab.id];
    const tabModels: Record<string, unknown> = isPlainObject(tabModelsCandidate) ? tabModelsCandidate : {};
    for (const storedModel of Object.values(tabModels)) {
      if (!isPlainObject(storedModel)) continue;
      if (
        readStringField(storedModel, "modelId", "") ||
        readStringField(storedModel, "baseUrl", "") ||
        readStringField(storedModel, "apiKey", "")
      ) {
        return true;
      }
    }
  }

  return false;
}

function hasMeaningfulApiSettingsState(settings: ApiSettingsState) {
  if (settings.globalBaseUrl.trim() || settings.globalApiKey.trim()) return true;

  for (const tab of apiSettingsTabs) {
    const defaultSelectedModelId = createDefaultApiSettingsState().selectedModelIds[tab.id];
    if (settings.selectedModelIds[tab.id] && settings.selectedModelIds[tab.id] !== defaultSelectedModelId) return true;

    for (const model of settings.models[tab.id]) {
      const defaultModel = getDefaultApiSettingsModel(tab.id, model.id);
      const defaultModelId = defaultModel?.defaultModelId ?? "";
      if (model.baseUrl.trim() || model.apiKey.trim()) return true;
      if (model.modelId.trim() && model.modelId.trim() !== defaultModelId && model.modelId.trim() !== defaultModel?.displayName) return true;
    }
  }

  return false;
}

function readLocalApiSettingsDraft() {
  if (typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(API_SETTINGS_STORAGE_KEY);
    return raw ? normalizeLocalApiSettingsState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeLocalApiSettingsDraft(settings: ApiSettingsState) {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.setItem(API_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Local draft writes are best-effort and must not block the settings UI.
  }
}

function removeLocalApiSettingsDraft() {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.removeItem(API_SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore storage failures; the server-side settings file is the source of truth.
  }
}

function ApiSettingsModal({
  settings,
  onSettingsChange,
  notice,
  saveState,
  testStates,
  onSave,
  onTestConnection,
  onResetTestState,
  onClose,
}: {
  settings: ApiSettingsState;
  onSettingsChange: Dispatch<SetStateAction<ApiSettingsState>>;
  notice: ApiSettingsNotice;
  saveState: ApiSettingsSaveState;
  testStates: Record<string, ApiSettingsTestState>;
  onSave: () => void;
  onTestConnection: (tab: ApiSettingsTab, modelId: string) => void;
  onResetTestState: (tab?: ApiSettingsTab, modelId?: string) => void;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ApiSettingsTab>("chat");
  const [expandedModels, setExpandedModels] = useState<Record<string, boolean>>({
    [getApiSettingsModelKey("chat", apiSettingsModelDefaults.chat[0]?.id ?? "")]: true,
    [getApiSettingsModelKey("image", apiSettingsModelDefaults.image[0]?.id ?? "")]: true,
  });
  const [globalApiKeyVisible, setGlobalApiKeyVisible] = useState(false);
  const [modelApiKeyVisible, setModelApiKeyVisible] = useState<Record<string, boolean>>({});
  const models = settings.models[activeTab];

  const updateModel = useCallback(
    (tab: ApiSettingsTab, modelId: string, changes: Partial<Pick<ApiSettingsModel, "modelId" | "apiKey" | "baseUrl">>) => {
      onResetTestState(tab, modelId);
      onSettingsChange((current) => ({
        ...current,
        models: {
          ...current.models,
          [tab]: current.models[tab].map((model) => (model.id === modelId ? { ...model, ...changes } : model)),
        },
      }));
    },
    [onResetTestState, onSettingsChange]
  );

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-black/40 px-4 pt-[54px] backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="mf-api-settings-dialog flex h-[min(650px,calc(100vh-78px))] w-[min(760px,calc(100vw-32px))] flex-col overflow-hidden rounded-xl border text-[var(--mf-text)] shadow-[0_28px_90px_rgba(0,0,0,0.56)]"
        style={{ borderColor: "var(--mf-panel-border)" }}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="模型接口配置"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-5" style={{ borderColor: "var(--mf-panel-border)" }}>
          <div className="text-[15px] font-semibold">模型接口配置</div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
            aria-label="关闭 API 设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex h-12 shrink-0 items-end gap-2 border-b px-5" style={{ borderColor: "var(--mf-panel-border)" }}>
          {apiSettingsTabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={[
                  "flex h-9 items-center gap-2 rounded-t-lg px-3 text-[13px] transition",
                  active
                    ? "border-b-2 border-[#5aa7ff] bg-white/[0.06] text-[#71b7ff]"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100",
                ].join(" ")}
              >
                <span>{tab.label}</span>
                <span className={active ? "rounded bg-[#245594] px-1.5 py-0.5 text-[10px] text-[#d7ecff]" : "rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-500"}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {notice ? (
            <div
              className={[
                "mb-3 rounded-lg border px-3 py-2 text-[12px]",
                notice.tone === "error"
                  ? "border-red-400/30 bg-red-500/10 text-red-200"
                  : notice.tone === "warning"
                    ? "border-amber-300/30 bg-amber-500/10 text-amber-100"
                    : notice.tone === "success"
                      ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-100"
                      : "border-sky-300/30 bg-sky-500/10 text-sky-100",
              ].join(" ")}
            >
              {notice.text}
            </div>
          ) : null}
          <div className="grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.04em] text-zinc-500">GLOBAL BASE URL（全局 API 地址）</span>
              <div className="mf-api-settings-input flex h-10 items-center rounded-lg border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                <input
                  value={settings.globalBaseUrl}
                  onChange={(event) => {
                    onResetTestState();
                    onSettingsChange((current) => ({ ...current, globalBaseUrl: event.target.value }));
                  }}
                  placeholder="请输入 API 地址"
                  className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[var(--mf-text)] outline-none"
                  aria-label="全局 API 地址"
                />
              </div>
            </label>
            <label className="grid gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.04em] text-zinc-500">GLOBAL API KEY（可选，全局默认 KEY）</span>
              <div className="mf-api-settings-input flex h-10 items-center gap-2 rounded-lg border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                <input
                  type={globalApiKeyVisible ? "text" : "password"}
                  value={settings.globalApiKey}
                  onChange={(event) => {
                    onResetTestState();
                    onSettingsChange((current) => ({ ...current, globalApiKey: event.target.value }));
                  }}
                  placeholder="请输入 API Key"
                  className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[var(--mf-text)] outline-none"
                  aria-label="全局 API Key"
                />
                <button
                  type="button"
                  onClick={() => setGlobalApiKeyVisible((visible) => !visible)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
                  aria-label={globalApiKeyVisible ? "隐藏全局 API Key" : "显示全局 API Key"}
                >
                  {globalApiKeyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>
          </div>

          <div className="mt-4 grid gap-3">
            {models.map((model) => {
              const modelKey = getApiSettingsModelKey(activeTab, model.id);
              const selected = settings.selectedModelIds[activeTab] === model.id;
              const expanded = expandedModels[modelKey] ?? false;
              const apiKeyVisible = modelApiKeyVisible[modelKey] ?? false;
              const testState = testStates[modelKey] ?? { status: "idle" };
              const usesIndependentChannel = Boolean(model.baseUrl.trim() || model.apiKey.trim());
              return (
                <div
                  key={model.id}
                  className={[
                    "mf-api-settings-card rounded-xl border p-4 text-left transition",
                    selected ? "border-[#52ffd5]/45 shadow-[0_0_0_1px_rgba(82,255,213,0.18)]" : "border-white/10",
                  ].join(" ")}
                >
                  <div className="flex w-full items-center gap-2 text-left">
                    <button
                      type="button"
                      onClick={() => onSettingsChange((current) => ({ ...current, selectedModelIds: { ...current.selectedModelIds, [activeTab]: model.id } }))}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left"
                      aria-pressed={selected}
                      aria-label={`选择 ${model.displayName}`}
                    >
                      <span className={selected ? "h-2.5 w-2.5 rounded-full bg-[#38f27b] shadow-[0_0_14px_rgba(56,242,123,0.65)]" : "h-2.5 w-2.5 rounded-full bg-zinc-600"} />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--mf-text)]">{model.displayName}</span>
                      <span className="rounded bg-[#173570] px-2 py-1 text-[10px] text-[#9ec5ff]">{model.typeLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSettingsChange((current) => ({ ...current, selectedModelIds: { ...current.selectedModelIds, [activeTab]: model.id } }));
                        setExpandedModels((current) => ({ ...current, [modelKey]: !(current[modelKey] ?? false) }));
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
                      aria-expanded={expanded}
                      aria-label={`${model.displayName} 展开`}
                    >
                      <ChevronDown className={["h-4 w-4 shrink-0 transition", expanded ? "rotate-0" : "-rotate-90"].join(" ")} />
                    </button>
                  </div>

                  {expanded ? (
                    <div className="mt-3 grid gap-2">
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span className="text-right text-[10px] uppercase text-zinc-500">MODEL ID</span>
                        <div className="mf-api-settings-input flex h-8 items-center rounded-md border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                          <input
                            value={model.modelId}
                            onChange={(event) => updateModel(activeTab, model.id, { modelId: event.target.value })}
                            placeholder="Model ID"
                            className="min-w-0 flex-1 bg-transparent text-[12px] font-medium text-[var(--mf-text)] outline-none"
                            aria-label={`${model.displayName} Model ID`}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span className="text-right text-[10px] uppercase text-zinc-500">API KEY</span>
                        <div className="mf-api-settings-input flex h-8 items-center gap-2 rounded-md border px-2" style={{ borderColor: "var(--mf-panel-border)" }}>
                          <input
                            type={apiKeyVisible ? "text" : "password"}
                            value={model.apiKey}
                            onChange={(event) => updateModel(activeTab, model.id, { apiKey: event.target.value })}
                            placeholder="请输入 API Key"
                            className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--mf-text)] outline-none"
                            aria-label={`${model.displayName} API Key`}
                          />
                          <button
                            type="button"
                            onClick={() => setModelApiKeyVisible((current) => ({ ...current, [modelKey]: !(current[modelKey] ?? false) }))}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
                            aria-label={apiKeyVisible ? `隐藏 ${model.displayName} API Key` : `显示 ${model.displayName} API Key`}
                          >
                            {apiKeyVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span className="text-right text-[10px] uppercase text-zinc-500">BASE URL</span>
                        <div className="mf-api-settings-input flex h-8 items-center rounded-md border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                          <input
                            value={model.baseUrl}
                            onChange={(event) => updateModel(activeTab, model.id, { baseUrl: event.target.value })}
                            placeholder="请输入 API 地址"
                            className="min-w-0 flex-1 bg-transparent text-[12px] font-medium text-[var(--mf-text)] outline-none"
                            aria-label={`${model.displayName} API 地址`}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span />
                        <span className={usesIndependentChannel ? "text-[11px] text-[#80e6cf]" : "text-[11px] text-zinc-500"}>
                          {usesIndependentChannel ? "使用独立通道，未填写项继承全局配置" : "继承全局 API 地址 / Key"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-end border-t pt-2" style={{ borderColor: "var(--mf-panel-border)" }}>
                        <button
                          type="button"
                          onClick={() => onTestConnection(activeTab, model.id)}
                          disabled={testState.status === "testing"}
                          className={[
                            "flex items-center gap-1 text-[12px] transition disabled:cursor-wait",
                            testState.status === "success"
                              ? "text-emerald-300 hover:text-emerald-200"
                              : testState.status === "failure"
                                ? "text-red-300 hover:text-red-200"
                                : "text-zinc-500 hover:text-zinc-300",
                          ].join(" ")}
                          title={testState.message}
                          aria-label={`测试 ${model.displayName} 连接`}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>
                            {testState.status === "testing"
                              ? "测试中"
                              : testState.status === "success"
                                ? "连接成功"
                                : testState.status === "failure"
                                  ? "连接失败"
                                  : "测试连接"}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
            {models.length === 0 ? (
              <div className="flex min-h-[220px] items-center justify-center rounded-xl border border-dashed border-white/12 bg-white/[0.025] text-sm text-zinc-500">
                Video 模型配置暂未添加
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-t px-5" style={{ borderColor: "var(--mf-panel-border)" }}>
          <div className="min-w-0 text-[12px] text-zinc-500">
            {saveState === "saving"
              ? "正在保存到本地配置文件"
              : saveState === "saved"
                ? "已保存到本地配置文件"
                : saveState === "error"
                  ? "保存失败，已保留为临时草稿"
                  : "配置会保存到 .minflow-data/settings/api-settings.json"}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={saveState === "saving"}
              className="h-10 rounded-lg bg-[#2f6fed] px-5 text-[13px] font-medium text-white transition hover:bg-[#367cff] disabled:cursor-wait disabled:bg-[#2f6fed]/60"
            >
              {saveState === "saving" ? "保存中" : "保存"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg bg-white/10 px-6 text-[13px] font-medium text-[var(--mf-text)] transition hover:bg-white/14"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TopBar({
  workflowName,
  lastSavedAt,
  onNameChange,
  onToggleAssistant,
  onOpenProjects,
  onCreateProject,
  onDeleteProject,
  canDeleteProject,
}: TopBarProps) {
  const [logoMenuOpen, setLogoMenuOpen] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [apiSettings, setApiSettings] = useState<ApiSettingsState>(() => createDefaultApiSettingsState());
  const [apiSettingsNotice, setApiSettingsNotice] = useState<ApiSettingsNotice>(null);
  const [apiSettingsSaveState, setApiSettingsSaveState] = useState<ApiSettingsSaveState>("idle");
  const [apiSettingsTestStates, setApiSettingsTestStates] = useState<Record<string, ApiSettingsTestState>>({});

  const saveApiSettingsToServer = useCallback(async (settingsSnapshot: ApiSettingsState, options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setApiSettingsSaveState("saving");
      setApiSettingsNotice({ tone: "info", text: "正在保存 API 设置。" });
    }

    try {
      const response = await fetch("/api/api-settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({ settings: apiSettingsStateToServerSettings(settingsSnapshot) }),
      });
      const payload = (await response.json().catch(() => ({}))) as { settings?: unknown; error?: unknown };

      if (!response.ok || !payload.settings) {
        throw new Error(typeof payload.error === "string" ? payload.error : "Failed to save API settings.");
      }

      const savedState = apiSettingsStateFromServerSettings(payload.settings);
      setApiSettings(savedState);
      setApiSettingsSaveState("saved");
      removeLocalApiSettingsDraft();
      if (!options?.silent) {
        setApiSettingsNotice({ tone: "success", text: "API 设置已保存到本地配置文件。" });
      }
      return true;
    } catch {
      writeLocalApiSettingsDraft(settingsSnapshot);
      setApiSettingsSaveState("error");
      if (!options?.silent) {
        setApiSettingsNotice({ tone: "error", text: "本地配置保存失败，当前改动已保留为临时草稿。" });
      }
      return false;
    }
  }, []);

  useEffect(() => {
    if (!logoMenuOpen) return;

    const closeMenu = () => setLogoMenuOpen(false);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, [logoMenuOpen]);

  useEffect(() => {
    if (!apiSettingsOpen) return;

    let cancelled = false;

    const loadSettings = async () => {
      setApiSettingsNotice({ tone: "info", text: "正在读取本地 API 设置。" });
      setApiSettingsSaveState("idle");
      setApiSettingsTestStates({});

      try {
        const response = await fetch("/api/api-settings", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as { settings?: unknown; diagnostic?: { code?: unknown } };

        if (!response.ok || !payload.settings) {
          throw new Error("Failed to load API settings.");
        }

        const serverSettings = payload.settings;
        const localDraft = readLocalApiSettingsDraft();
        const shouldMigrateLocalDraft =
          !hasMeaningfulServerApiSettings(serverSettings) &&
          localDraft &&
          hasMeaningfulApiSettingsState(localDraft);

        if (shouldMigrateLocalDraft) {
          if (cancelled) return;
          setApiSettings(localDraft);
          setApiSettingsNotice({ tone: "info", text: "检测到旧版浏览器 API 设置，正在迁移到本地配置文件。" });
          const migrated = await saveApiSettingsToServer(localDraft, { silent: true });
          if (cancelled) return;
          setApiSettingsNotice(
            migrated
              ? { tone: "success", text: "旧版 API 设置已迁移到本地配置文件。" }
              : { tone: "warning", text: "旧版 API 设置迁移失败，当前为临时草稿，保存后会写入本地配置文件。" }
          );
          return;
        }

        if (cancelled) return;
        setApiSettings(apiSettingsStateFromServerSettings(serverSettings));
        setApiSettingsNotice(
          payload.diagnostic?.code === "invalid_json"
            ? { tone: "warning", text: "本地 API 配置文件损坏，已使用安全空配置。" }
            : null
        );
      } catch {
        const localDraft = readLocalApiSettingsDraft();
        if (cancelled) return;
        setApiSettings(localDraft ?? createDefaultApiSettingsState());
        setApiSettingsSaveState("error");
        setApiSettingsNotice({ tone: "warning", text: "本地配置读取失败，当前为临时草稿，保存后会写入本地配置文件。" });
      }
    };

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, [apiSettingsOpen, saveApiSettingsToServer]);

  const resetApiSettingsTestState = useCallback((tab?: ApiSettingsTab, modelId?: string) => {
    if (!tab || !modelId) {
      setApiSettingsTestStates({});
      return;
    }

    const modelKey = getApiSettingsModelKey(tab, modelId);
    setApiSettingsTestStates((current) => {
      if (!current[modelKey]) return current;
      const next = { ...current };
      delete next[modelKey];
      return next;
    });
  }, []);

  const testApiSettingsConnection = useCallback(
    async (tab: ApiSettingsTab, modelId: string) => {
      const modelKey = getApiSettingsModelKey(tab, modelId);
      setApiSettingsTestStates((current) => ({ ...current, [modelKey]: { status: "testing" } }));

      const saved = await saveApiSettingsToServer(apiSettings, { silent: true });
      if (!saved) {
        setApiSettingsTestStates((current) => ({
          ...current,
          [modelKey]: { status: "failure", message: "保存配置失败，未执行连接测试。" },
        }));
        return;
      }

      try {
        const response = await fetch("/api/api-settings/test", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({ tab, modelConfigId: modelId }),
        });
        const payload = (await response.json().catch(() => ({}))) as { ok?: unknown; message?: unknown };
        const ok = response.ok && payload.ok === true;
        setApiSettingsTestStates((current) => ({
          ...current,
          [modelKey]: {
            status: ok ? "success" : "failure",
            message: typeof payload.message === "string" ? payload.message : ok ? "连接成功。" : "连接失败。",
          },
        }));
      } catch {
        setApiSettingsTestStates((current) => ({
          ...current,
          [modelKey]: { status: "failure", message: "连接测试请求失败。" },
        }));
      }
    },
    [apiSettings, saveApiSettingsToServer]
  );

  const updateApiSettingsDraft: Dispatch<SetStateAction<ApiSettingsState>> = useCallback((update) => {
    setApiSettings((current) => (typeof update === "function" ? update(current) : update));
    setApiSettingsSaveState("idle");
  }, []);

  return (
    <>
      <header className="mf-topbar absolute left-0 right-0 top-0 z-30 flex h-10 items-center justify-between px-4 text-zinc-200">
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
                className="absolute left-0 top-8 z-50 w-36 overflow-hidden rounded-lg border border-white/10 bg-[#2f2f2f]/98 py-1 text-[11px] font-bold text-white shadow-[0_18px_64px_rgba(0,0,0,0.58)] backdrop-blur-xl"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenProjects();
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-white/8"
                >
                  全部项目
                </button>
                <div className="my-1 h-px bg-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateProject();
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-white/8"
                >
                  创建新项目
                </button>
                <button
                  type="button"
                  disabled={!canDeleteProject}
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onDeleteProject();
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-500 disabled:hover:bg-transparent"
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
          <button
            type="button"
            onClick={() => setApiSettingsOpen(true)}
            className="flex h-[26px] items-center gap-1 rounded-md bg-[#202126] px-2.5 text-[11px] text-zinc-200 hover:bg-white/10"
            title="API 设置"
            aria-label="API 设置"
          >
            <Settings2 className="h-3 w-3" />
            <span>API 设置</span>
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
      {apiSettingsOpen ? (
        <ApiSettingsModal
          settings={apiSettings}
          onSettingsChange={updateApiSettingsDraft}
          notice={apiSettingsNotice}
          saveState={apiSettingsSaveState}
          testStates={apiSettingsTestStates}
          onSave={() => {
            void saveApiSettingsToServer(apiSettings);
          }}
          onTestConnection={testApiSettingsConnection}
          onResetTestState={resetApiSettingsTestState}
          onClose={() => setApiSettingsOpen(false)}
        />
      ) : null}
    </>
  );
}

type CanvasControlsProps = {
  edgeFlowEnabled: boolean;
  minimapVisible: boolean;
  theme: WorkflowTheme;
  canUndo: boolean;
  canRedo: boolean;
  undoShortcutLabel: string;
  redoShortcutLabel: string;
  onToggleEdgeFlow: () => void;
  onToggleMinimap: () => void;
  onToggleTheme: () => void;
  onUndo: () => void;
  onRedo: () => void;
};

function CanvasControls({
  edgeFlowEnabled,
  minimapVisible,
  theme,
  canUndo,
  canRedo,
  undoShortcutLabel,
  redoShortcutLabel,
  onToggleEdgeFlow,
  onToggleMinimap,
  onToggleTheme,
  onUndo,
  onRedo,
}: CanvasControlsProps) {
  const reactFlow = useReactFlow();
  const viewport = useViewport();
  const zoom = zoomToControlValue(viewport.zoom);

  return (
    <div className="absolute bottom-3 left-16 z-30 flex items-center gap-1.5">
      <div className="mf-toolbar flex h-[26px] items-center gap-1.5 rounded-full border border-white/10 bg-[#1d1d20]/90 px-2 text-zinc-400 shadow-lg backdrop-blur">
        <button type="button" onClick={() => reactFlow.fitView({ padding: 0.24 })} className="rounded-full p-0.5 hover:bg-white/10 hover:text-white" title="适配视图">
          <Map className="h-3 w-3" />
        </button>
        <button type="button" className="rounded-full p-0.5 hover:bg-white/10 hover:text-white" title="网格">
          <Grid3X3 className="h-3 w-3" />
        </button>
        <button type="button" onClick={() => reactFlow.zoomTo(1)} className="rounded-full p-0.5 hover:bg-white/10 hover:text-white" title="重置缩放">
          <Scan className="h-3 w-3" />
        </button>
        <input
          aria-label="缩放"
          type="range"
          min={CANVAS_ZOOM_CONTROL_MIN}
          max={CANVAS_ZOOM_CONTROL_MAX}
          value={zoom}
          onChange={(event) => {
            const next = Number(event.target.value);
            reactFlow.zoomTo(next / CANVAS_ZOOM_CONTROL_BASE);
          }}
          className="h-1 w-[52px] accent-[#1effc9]"
        />
      </div>
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        title={`撤销 (${undoShortcutLabel})`}
        aria-label="撤销"
      >
        <Undo2 className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        title={`重做 (${redoShortcutLabel})`}
        aria-label="重做"
      >
        <Redo2 className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onToggleEdgeFlow}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white"
        data-active={edgeFlowEnabled}
        title={edgeFlowEnabled ? "关闭连线流光" : "开启连线流光"}
        aria-pressed={edgeFlowEnabled}
      >
        <WandSparkles className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onToggleMinimap}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white"
        data-active={minimapVisible}
        title={minimapVisible ? "隐藏缩略图" : "显示缩略图"}
        aria-pressed={minimapVisible}
      >
        {minimapVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
      </button>
      <button
        type="button"
        onClick={onToggleTheme}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white"
        title={theme === "dark" ? "切换亮色主题" : "切换暗色主题"}
        aria-label={theme === "dark" ? "切换亮色主题" : "切换暗色主题"}
      >
        {theme === "dark" ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
      </button>
    </div>
  );
}

function CanvasSnapGuides({ guides, zoom }: { guides: NodeSnapGuide[]; zoom: number }) {
  if (guides.length === 0) return null;

  const lineSize = Math.max(1 / Math.max(zoom, 0.25), 0.6);

  return (
    <ViewportPortal>
      <div className="pointer-events-none absolute left-0 top-0 z-[1000]">
        {guides.map((guide, index) => {
          const isVertical = guide.orientation === "vertical";
          const length = Math.max(1, guide.end - guide.start);
          const dashColor = "rgba(126, 255, 214, 0.72)";
          const dashPattern = isVertical
            ? `repeating-linear-gradient(to bottom, ${dashColor} 0, ${dashColor} 12px, transparent 12px, transparent 22px)`
            : `repeating-linear-gradient(to right, ${dashColor} 0, ${dashColor} 12px, transparent 12px, transparent 22px)`;

          return (
            <div
              key={`${guide.orientation}-${guide.position}-${index}`}
              data-testid="node-snap-guide"
              data-orientation={guide.orientation}
              className="absolute shadow-[0_0_8px_rgba(126,255,214,0.32)]"
              style={{
                transform: isVertical
                  ? `translate(${guide.position}px, ${guide.start}px)`
                  : `translate(${guide.start}px, ${guide.position}px)`,
                width: isVertical ? lineSize : length,
                height: isVertical ? length : lineSize,
                backgroundImage: dashPattern,
              }}
            />
          );
        })}
      </div>
    </ViewportPortal>
  );
}

const layoutModeOptions: Array<{ mode: CanvasLayoutMode; label: string }> = [
  { mode: "grid", label: "宫格布局" },
  { mode: "horizontal", label: "水平布局" },
  { mode: "vertical", label: "垂直布局" },
];

function CanvasLayoutMenuButton({ onLayout, size = "default" }: { onLayout: (mode: CanvasLayoutMode) => void; size?: "default" | "large" }) {
  const [open, setOpen] = useState(false);
  const isLarge = size === "large";

  return (
    <div className="relative">
      <button
        type="button"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        className={`${isLarge ? "h-10 px-4 text-sm" : "h-8 px-3"} flex items-center gap-2 rounded-full text-zinc-200 transition hover:bg-white/10 hover:text-white`}
      >
        <Grid3X3 className={isLarge ? "h-[18px] w-[18px]" : "h-4 w-4"} />
        <span>布局</span>
        <ChevronDown className={`${isLarge ? "h-4 w-4" : "h-3.5 w-3.5"} text-zinc-500`} />
      </button>
      {open ? (
        <div className="absolute left-0 top-[calc(100%+8px)] z-50 w-36 overflow-hidden rounded-xl border border-white/10 bg-[#242426]/98 p-1.5 text-xs text-zinc-200 shadow-[0_18px_48px_rgba(0,0,0,0.45)] backdrop-blur-xl">
          {layoutModeOptions.map((option) => (
            <button
              key={option.mode}
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
                onLayout(option.mode);
              }}
              className="block w-full rounded-lg px-3 py-2.5 text-left transition hover:bg-white/10 hover:text-white"
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CanvasFloatingToolbar({
  bounds,
  children,
  size = "default",
}: {
  bounds: Pick<CanvasGroupBounds, "centerX" | "top">;
  children: ReactNode;
  size?: "default" | "large";
}) {
  const viewport = useViewport();
  const counterScale = Math.min(
    CANVAS_FLOATING_TOOLBAR_MAX_COUNTER_SCALE,
    Math.max(1, CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM / Math.max(viewport.zoom, 0.001))
  );

  return (
    <div
      className={[
        "nodrag nopan pointer-events-auto absolute z-[1200] flex w-max items-center border border-white/12 bg-[#202123]/96 font-semibold text-zinc-100 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-xl",
        size === "large" ? "gap-2 rounded-[22px] px-4 py-2.5 text-sm" : "gap-1 rounded-[18px] px-3 py-2 text-[13px]",
      ].join(" ")}
      style={{
        transform: `translate(${bounds.centerX}px, ${bounds.top - CANVAS_GROUP_TOOLBAR_OFFSET}px) translate(-50%, -100%) scale(${counterScale})`,
        transformOrigin: "center bottom",
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}

function CanvasMultiSelectToolbar({
  bounds,
  onCreateAsset,
  onCreateGroup,
  onBatchDownload,
  onLayout,
}: {
  bounds: CanvasGroupBounds;
  onCreateAsset: () => void;
  onCreateGroup: () => void;
  onBatchDownload: () => void;
  onLayout: (mode: CanvasLayoutMode) => void;
}) {
  return (
    <CanvasFloatingToolbar bounds={bounds}>
      <button type="button" onClick={onCreateAsset} className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <FileText className="h-4 w-4" />
        <span>创建资产</span>
      </button>
      <button type="button" onClick={onCreateGroup} className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <Layers3 className="h-4 w-4" />
        <span>打组</span>
      </button>
      <div className="mx-1 h-7 w-px bg-white/10" />
      <button type="button" onClick={onBatchDownload} className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <Download className="h-4 w-4" />
        <span>批量下载</span>
      </button>
      <div className="mx-1 h-7 w-px bg-white/10" />
      <CanvasLayoutMenuButton onLayout={onLayout} />
    </CanvasFloatingToolbar>
  );
}

function CanvasGroupFrame({
  group,
  bounds,
  selected,
  onSelect,
  onMovePointerDown,
}: {
  group: WorkflowCanvasGroup;
  bounds: CanvasGroupBounds;
  selected: boolean;
  onSelect: () => void;
  onMovePointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  const dragHandleClassName = "nodrag nopan nokey pointer-events-auto absolute cursor-move";
  const viewport = useViewport();
  const labelCounterScale = Math.min(
    CANVAS_FLOATING_TOOLBAR_MAX_COUNTER_SCALE,
    Math.max(1, CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM / Math.max(viewport.zoom, 0.001))
  );

  return (
    <div
      className={[
        "pointer-events-none absolute z-[400] rounded-2xl border bg-[rgba(128,128,128,0.22)] shadow-[0_0_34px_rgba(45,255,206,0.08)]",
        selected ? "border-[#6fffe0]/55" : "border-[#58f6d3]/24",
      ].join(" ")}
      style={{
        transform: `translate(${bounds.left}px, ${bounds.top}px)`,
        width: bounds.width,
        height: bounds.height,
      }}
    >
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} left-0 right-0 top-0 h-5 rounded-t-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} bottom-0 left-0 right-0 h-5 rounded-b-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} bottom-0 left-0 top-0 w-5 rounded-l-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} bottom-0 right-0 top-0 w-5 rounded-r-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <button
        type="button"
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        className="nodrag nopan nokey pointer-events-auto absolute left-1/2 top-0 max-w-[260px] -translate-x-1/2 -translate-y-1/2 cursor-move truncate rounded-full border border-white/12 bg-[#202123]/94 px-4 py-1.5 text-sm font-semibold text-zinc-200 shadow-[0_10px_30px_rgba(0,0,0,0.32)] backdrop-blur-xl transition hover:border-[#6fffe0]/45 hover:text-white"
        style={{
          transform: `translate(-50%, -50%) scale(${labelCounterScale})`,
          transformOrigin: "center center",
        }}
        title={group.name}
      >
        {group.name}
      </button>
    </div>
  );
}

function CanvasGroupToolbar({
  group,
  bounds,
  onLayout,
  onRunGroup,
  onRename,
  onUngroup,
}: {
  group: WorkflowCanvasGroup;
  bounds: CanvasGroupBounds;
  onLayout: (mode: CanvasLayoutMode) => void;
  onRunGroup: () => void;
  onRename: (name: string) => void;
  onUngroup: () => void;
}) {
  const [draftName, setDraftName] = useState(group.name);

  const commitName = useCallback(() => {
    onRename(draftName);
  }, [draftName, onRename]);

  return (
    <CanvasFloatingToolbar bounds={bounds} size="large">
      <span className="mx-1 h-5 w-5 rounded-full border border-white/25 bg-white/10 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]" />
      <div className="mx-1 h-8 w-px bg-white/10" />
      <CanvasLayoutMenuButton onLayout={onLayout} size="large" />
      <div className="mx-1 h-8 w-px bg-white/10" />
      <button type="button" onClick={onRunGroup} className="flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm text-[#67ffd8] transition hover:bg-[#67ffd8]/10 hover:text-[#a7ffe9]">
        <Play className="h-[18px] w-[18px]" />
        <span>整组执行</span>
      </button>
      <div className="mx-1 h-8 w-px bg-white/10" />
      <input
        value={draftName}
        onChange={(event) => setDraftName(event.target.value)}
        onBlur={commitName}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
        onPointerDown={(event) => event.stopPropagation()}
        className="h-10 w-52 rounded-full border border-transparent bg-white/[0.03] px-4 text-center text-sm font-semibold text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/10 focus:border-[#6fffe0]/50 focus:bg-black/20"
        aria-label="组名"
      />
      <div className="mx-1 h-8 w-px bg-white/10" />
      <button type="button" onClick={onUngroup} className="flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <Ungroup className="h-[18px] w-[18px]" />
        <span>解组</span>
      </button>
    </CanvasFloatingToolbar>
  );
}

const canvasAssetGroupOptions: Array<{ key: CanvasAssetGroup | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "person", label: "人物" },
  { key: "scene", label: "场景" },
  { key: "object", label: "物品" },
  { key: "style", label: "风格" },
  { key: "other", label: "其他" },
];

type AddCanvasAssetsDialogStats = {
  selectedCount: number;
  imageCount: number;
  addableCount: number;
  skippedNonImage: number;
  skippedUnstable: number;
  duplicateCount: number;
};

type AddCanvasAssetsDialogCandidate = {
  node: WorkflowCanvasNode;
  source: CanvasAssetSource;
};

type AddCanvasAssetsDialogState = {
  candidates: AddCanvasAssetsDialogCandidate[];
  selectedCount: number;
  imageCount: number;
  skippedNonImage: number;
  skippedUnstable: number;
};

function AddCanvasAssetsDialog({
  group,
  stats,
  saving,
  onGroupChange,
  onClose,
  onConfirm,
}: {
  group: CanvasAssetGroup | "all";
  stats: AddCanvasAssetsDialogStats;
  saving: boolean;
  onGroupChange: (group: CanvasAssetGroup | "all") => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const canAdd = group !== "all" && stats.addableCount > 0 && !saving;

  return (
    <div className="absolute inset-0 z-[1800] flex items-center justify-center bg-black/48 p-5 backdrop-blur-sm" onPointerDown={onClose}>
      <section
        className="mf-modal-panel w-[560px] max-w-full overflow-hidden rounded-2xl border border-white/12 bg-[#191a1c]/97 text-zinc-100 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <h3 className="text-base font-semibold">添加到现有资产</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 transition hover:bg-white/8 hover:text-white" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="px-6 py-5">
          <div className="flex flex-wrap gap-2">
            {canvasAssetGroupOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => onGroupChange(option.key)}
                className={[
                  "rounded-full border px-4 py-2 text-sm font-medium transition",
                  group === option.key
                    ? "border-[#00d7aa]/35 bg-[#00d7aa]/18 text-[#35e9c5]"
                    : "border-white/10 bg-black/10 text-zinc-400 hover:border-white/18 hover:text-white",
                ].join(" ")}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-zinc-500">已选节点</p>
                <p className="mt-1 text-lg font-semibold text-white">{stats.selectedCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">可添加图片</p>
                <p className="mt-1 text-lg font-semibold text-[#67ffd8]">{stats.addableCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">图片节点</p>
                <p className="mt-1 text-sm text-zinc-200">{stats.imageCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">已跳过</p>
                <p className="mt-1 text-sm text-zinc-200">{stats.skippedNonImage + stats.skippedUnstable + stats.duplicateCount}</p>
              </div>
            </div>

            <div className="mt-5 space-y-2 text-xs text-zinc-500">
              {group === "all" ? <p className="text-amber-200/80">“全部”只用于查看候选，请选择人物、场景、物品、风格或其他后再添加。</p> : null}
              {stats.skippedNonImage > 0 ? <p>已跳过 {stats.skippedNonImage} 个非图片节点。</p> : null}
              {stats.skippedUnstable > 0 ? <p>部分图片缺少可保存的图片来源，已跳过 {stats.skippedUnstable} 个。</p> : null}
              {stats.duplicateCount > 0 ? <p>已存在的资产已跳过 {stats.duplicateCount} 个。</p> : null}
              {stats.imageCount === 0 ? <p>当前选区没有可添加的图片节点。</p> : null}
            </div>
          </div>
        </div>

        <footer className="flex justify-end gap-3 border-t border-white/10 px-6 py-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-white/12 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/8 hover:text-white">
            取消
          </button>
          <button
            type="button"
            disabled={!canAdd}
            onClick={onConfirm}
            className="rounded-xl bg-white px-5 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300"
          >
            {saving ? "添加中..." : "添加"}
          </button>
        </footer>
      </section>
    </div>
  );
}

function EmptyState({ onAddNode }: { onAddNode: (kind: WorkflowNodeKind) => void }) {
  return (
    <div className="pointer-events-auto absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-8 text-zinc-500">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onAddNode("image")}
          className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-white/16"
        >
          双击屏幕
        </button>
        <span className="text-sm">画布自由生成</span>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              type="button"
              key={action.label}
              onClick={() => onAddNode(action.kind)}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#202126]/90 px-4 py-2 text-sm text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <Icon className="h-4 w-4" />
              {action.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type PromptPanelAnchorProps = {
  selectedNode: WorkflowCanvasNode;
  onUpdateParams: (params: Partial<WorkflowNodeParams>) => void;
  onRunCheck: () => void;
  onPickImage: () => void;
  onRemoveReference: (sourceNodeId: string) => void;
  onUpdatePromptHeight: (height: number) => void;
};

function getPromptPanelScale(zoom: number) {
  return Math.min(1.24, Math.max(0.46, zoom * 1.1));
}

function findApiSettingsDefaultModel(tab: ApiSettingsTab, model: string) {
  const normalized = model.trim().toLowerCase();
  if (!normalized) return undefined;

  return API_SETTINGS_DEFAULT_MODELS[tab].find((item) => {
    return (
      item.id.toLowerCase() === normalized ||
      item.defaultModelId.toLowerCase() === normalized ||
      item.displayName.toLowerCase() === normalized
    );
  });
}

function getReasoningModelId(model: string) {
  const trimmed = model.trim();
  const defaultModel = findApiSettingsDefaultModel("chat", trimmed);
  if (defaultModel) return defaultModel.defaultModelId;

  return /^gpt[-_.a-z0-9]+$/i.test(trimmed) ? trimmed : "gpt-5.5";
}

function getReasoningModelConfigId(model: string) {
  return findApiSettingsDefaultModel("chat", model)?.id;
}

function getImageModelId(model: string) {
  const trimmed = model.trim();
  const defaultModel = findApiSettingsDefaultModel("image", trimmed);
  if (defaultModel) return defaultModel.defaultModelId;

  const normalized = trimmed.toLowerCase();
  if (normalized === "gpt image 2") return "gpt-image-2";
  if (normalized === "gpt-image-2") return "gpt-image-2";
  if (normalized === "nano banana pro") return "nano banana pro";
  if (normalized === "nano banana 2") return "nano banana 2";

  return /^gpt[-_.a-z0-9]+$/i.test(trimmed) ? trimmed : "gpt-image-2";
}

function getImageModelConfigId(model: string) {
  return findApiSettingsDefaultModel("image", getImageModelId(model))?.id ?? findApiSettingsDefaultModel("image", model)?.id;
}

function getImageRatioForRequest(params: WorkflowImageParams) {
  return params.aspectRatio.includes(":") ? params.aspectRatio : "1:1";
}

function getImageCountForRequest(multiplier: string) {
  const count = Number.parseInt(multiplier, 10);
  if (!Number.isFinite(count)) return 1;

  return Math.min(Math.max(count, 1), 8);
}

function normalizeRedrawImageMultiplier(multiplier: string | undefined): RedrawImageMultiplier {
  return multiplier === "2x" || multiplier === "4x" || multiplier === "8x" ? multiplier : "1x";
}

function buildCancelledGenerationError() {
  const error = new Error("IMAGE_GENERATION_CANCELLED");
  error.name = "AbortError";
  return error;
}

function isCancelledGenerationError(error: unknown) {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && (error.name === "AbortError" || error.message === "IMAGE_GENERATION_CANCELLED"))
  );
}

function normalizeWorkflowRunErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;

  if (/^aborted$/i.test(message.trim()) || /socket hang up|ECONNRESET|UND_ERR_ABORTED/i.test(message)) {
    return `${fallback}：模型服务连接中断，上游可能已经开始处理但没有返回结果。请稍后查看 API 后台，或重新生成。`;
  }

  if (/fetch failed|failed to fetch|networkerror/i.test(message)) {
    return `${fallback}：无法连接模型服务，请检查 API 地址、网络或模型服务状态。`;
  }

  return message;
}

function getImageNodeRestingStatus(node: WorkflowCanvasNode): WorkflowCanvasNode["data"]["status"] {
  if (node.data.kind !== "image") return node.data.status;

  const params = node.data.params as WorkflowImageParams;
  if (params.sourceImageUrl) return "success";
  if (String(params.prompt ?? "").trim() || (node.data.references?.length ?? 0) > 0) return "ready";
  return "idle";
}

const REDRAW_RESULT_NODE_GAP = 96;
const REDRAW_RESULT_NODE_FALLBACK_WIDTH = 360;

function getRedrawResultNodePosition(sourceNode: WorkflowCanvasNode, sourceParams: WorkflowImageParams) {
  const displayWidth = typeof sourceParams.displayImageWidth === "number" ? sourceParams.displayImageWidth : 0;
  const sourceFrameWidth = displayWidth > 0 ? displayWidth : REDRAW_RESULT_NODE_FALLBACK_WIDTH;

  return {
    x: sourceNode.position.x + Math.min(Math.max(Math.round(sourceFrameWidth), 180), 760) + REDRAW_RESULT_NODE_GAP,
    y: sourceNode.position.y,
  };
}

function getOutpaintAspectRatioLabel(targetFrameRect: ExpandRect, aspectRatioPreset: ExpandAspectPreset, fallback: string) {
  if (aspectRatioPreset !== "custom" && aspectRatioPreset !== "original") return aspectRatioPreset;
  if (targetFrameRect.width <= 0 || targetFrameRect.height <= 0) return fallback;

  const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));
  const roundedWidth = Math.max(1, Math.round(targetFrameRect.width));
  const roundedHeight = Math.max(1, Math.round(targetFrameRect.height));
  const divisor = gcd(roundedWidth, roundedHeight);
  return `${Math.round(roundedWidth / divisor)}:${Math.round(roundedHeight / divisor)}`;
}

function getCropAspectRatioLabel(cropPixelRect: CropPixelRect, aspectRatioPreset: CropAspectPreset, fallback: string) {
  if (aspectRatioPreset !== "custom" && aspectRatioPreset !== "original") return aspectRatioPreset;
  if (cropPixelRect.width <= 0 || cropPixelRect.height <= 0) return fallback;

  const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));
  const roundedWidth = Math.max(1, Math.round(cropPixelRect.width));
  const roundedHeight = Math.max(1, Math.round(cropPixelRect.height));
  const divisor = gcd(roundedWidth, roundedHeight);
  return `${Math.round(roundedWidth / divisor)}:${Math.round(roundedHeight / divisor)}`;
}

function getSafeMetadataImageUrl(url: string | undefined) {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return undefined;
  return url;
}

function clearInterruptedImageGeneration(node: WorkflowCanvasNode, message: string): WorkflowCanvasNode {
  if (
    node.data.kind !== "image" ||
    (node.data.status !== "running" && !node.data.runningStartedAt && !node.data.canCancelGeneration)
  ) {
    return node;
  }

  return {
    ...node,
    data: {
      ...node.data,
      status: getImageNodeRestingStatus(node),
      runningStartedAt: undefined,
      canCancelGeneration: false,
      error: {
        message,
        code: "image_generation_interrupted",
        at: new Date().toISOString(),
      },
    },
  };
}

function getNodeVisualRect(nodeElement: HTMLElement, selectedNode: WorkflowCanvasNode) {
  const baseRect = nodeElement.getBoundingClientRect();
  let left = baseRect.left;
  let top = baseRect.top;
  let right = baseRect.right;
  let bottom = baseRect.bottom;

  if (selectedNode.data.kind === "text") {
    const textArea = nodeElement.querySelector("textarea");
    if (textArea instanceof HTMLElement) {
      const textRect = textArea.getBoundingClientRect();
      left = Math.min(left, textRect.left);
      top = Math.min(top, textRect.top);
      right = Math.max(right, textRect.right);
      bottom = Math.max(bottom, textRect.bottom);
    }
  }

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function PromptPanelAnchor({ selectedNode, onUpdateParams, onRunCheck, onPickImage, onRemoveReference, onUpdatePromptHeight }: PromptPanelAnchorProps) {
  const viewport = useViewport();
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number; scale: number } | null>(null);

  const updateAnchor = useCallback(() => {
    const nodeElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${selectedNode.id}"]`);
    if (!nodeElement) {
      setAnchor(null);
      return;
    }

    const rect = getNodeVisualRect(nodeElement, selectedNode);
    const scale = getPromptPanelScale(viewport.zoom);
    const width = Math.min(700, Math.max(320, (window.innerWidth - 96) / scale));
    const visualWidth = width * scale;
    const centeredLeft = rect.left + rect.width / 2;
    const left = Math.min(Math.max(centeredLeft - visualWidth / 2, 16), Math.max(16, window.innerWidth - visualWidth - 16));
    const gap = Math.max(8, 18 * scale);
    const top = rect.bottom + gap;

    setAnchor({ left, top, width, scale });
  }, [selectedNode, viewport.zoom]);

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(updateAnchor);
    return () => window.cancelAnimationFrame(frame);
  }, [selectedNode.position.x, selectedNode.position.y, selectedNode.selected, updateAnchor, viewport.x, viewport.y, viewport.zoom]);

  useLayoutEffect(() => {
    const nodeElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${selectedNode.id}"]`);
    if (!nodeElement) return;

    let frame = 0;
    const scheduleUpdate = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(updateAnchor);
    };
    const observer = new ResizeObserver(scheduleUpdate);

    observer.observe(nodeElement);
    const textArea = nodeElement.querySelector("textarea");
    if (textArea instanceof HTMLElement) {
      observer.observe(textArea);
    }
    scheduleUpdate();

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [selectedNode.id, updateAnchor]);

  useEffect(() => {
    window.addEventListener("resize", updateAnchor);
    return () => window.removeEventListener("resize", updateAnchor);
  }, [updateAnchor]);

  if (!anchor) return null;

  return (
    <div
      className="absolute z-30"
      style={{
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
        transform: `scale(${anchor.scale})`,
        transformOrigin: "top left",
      }}
    >
      <BottomPromptBar
        selectedNode={selectedNode}
        onUpdateParams={onUpdateParams}
        onRunCheck={onRunCheck}
        onPickImage={onPickImage}
        onRemoveReference={onRemoveReference}
        onUpdatePromptHeight={onUpdatePromptHeight}
        resizeScale={anchor.scale}
      />
    </div>
  );
}

function ImageNodeContextMenu({
  position,
  highlighted,
  onToggleHighlight,
  onSendToCanvas,
  onAddAsset,
}: {
  position: { x: number; y: number };
  highlighted: boolean;
  onToggleHighlight: () => void;
  onSendToCanvas: () => void;
  onAddAsset: () => void;
}) {
  return (
    <div
      className="mf-image-context-menu absolute z-[70] w-56 rounded-xl border px-2 py-2 text-sm font-semibold shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl"
      style={{ left: position.x, top: position.y }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="mf-image-context-menu-title px-3 pb-2 pt-1 text-xs font-medium">操作</div>
      <button
        type="button"
        className="mf-image-context-menu-item flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition"
        onClick={onToggleHighlight}
      >
        <WandSparkles className="h-4 w-4 shrink-0" />
        <span>{highlighted ? "取消高亮" : "高亮显示"}</span>
      </button>
      <button
        type="button"
        className="mf-image-context-menu-item flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition"
        onClick={onSendToCanvas}
      >
        <Send className="h-4 w-4 shrink-0" />
        <span>发送画布</span>
      </button>
      <button
        type="button"
        className="mf-image-context-menu-item flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition"
        onClick={onAddAsset}
      >
        <FileText className="h-4 w-4 shrink-0" />
        <span>加入资产</span>
      </button>
    </div>
  );
}

function WorkflowCanvasInner({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const reactFlow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const viewport = useViewport();
  const activeCanvasId = projectId ?? DEFAULT_CANVAS_ID;
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowCanvasNode>(initialNodes);
  const [edges, setEdges] = useEdgesState<WorkflowCanvasEdge>(initialEdges);
  const [canvasGroups, setCanvasGroups] = useState<WorkflowCanvasGroup[]>([]);
  const [canvasAssetRefs, setCanvasAssetRefs] = useState<WorkflowCanvasAssetRef[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectionDragActive, setSelectionDragActive] = useState(false);
  const [activeRedrawNodeId, setActiveRedrawNodeId] = useState<string | null>(null);
  const [activeExpandNodeId, setActiveExpandNodeId] = useState<string | null>(null);
  const [activeCropNodeId, setActiveCropNodeId] = useState<string | null>(null);
  const [assetCreationDialog, setAssetCreationDialog] = useState<AddCanvasAssetsDialogState | null>(null);
  const [assetCreationGroup, setAssetCreationGroup] = useState<CanvasAssetGroup | "all">("other");
  const [assetCreationSaving, setAssetCreationSaving] = useState(false);
  const [canvasHistory, setCanvasHistory] = useState(createCanvasHistoryState);
  const [snapGuides, setSnapGuides] = useState<NodeSnapGuide[]>([]);
  const [activeModal, setActiveModal] = useState<WorkflowModal>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [edgeFlowEnabled, setEdgeFlowEnabled] = useState(false);
  const [minimapVisible, setMinimapVisible] = useState(true);
  const [canvasSettingsRestored, setCanvasSettingsRestored] = useState(false);
  const [theme, setTheme] = useState<WorkflowTheme>("dark");
  const [themeRestored, setThemeRestored] = useState(false);
  const [historyShortcutLabels, setHistoryShortcutLabels] = useState({
    undo: "Ctrl+Z",
    redo: "Ctrl+Shift+Z",
  });
  const [agentImageReferenceNodeIds, setAgentImageReferenceNodeIds] = useState<string[]>([]);
  const [agentImageReferencesPinned, setAgentImageReferencesPinned] = useState(false);
  const [assetItems, setAssetItems] = useState<Asset[]>([]);
  const [assetCategory, setAssetCategory] = useState<AssetCategory>("all");
  const [assetQuery, setAssetQuery] = useState("");
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetLoadingMore, setAssetLoadingMore] = useState(false);
  const [assetHasMore, setAssetHasMore] = useState(false);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyCounts, setHistoryCounts] = useState<HistoryCounts>({ image: 0, video: 0, audio: 0 });
  const [historyMediaType, setHistoryMediaType] = useState<HistoryMediaType>("image");
  const [historyZoom, setHistoryZoom] = useState(() => {
    if (typeof localStorage === "undefined") return 150;
    const storedZoom = Number(localStorage.getItem("minai.workflow.history.zoom"));
    return [75, 100, 125, 150, 175, 200].includes(storedZoom) ? storedZoom : 150;
  });
  const [historySort, setHistorySort] = useState<"desc" | "asc">("desc");
  const [historyBatchMode, setHistoryBatchMode] = useState(false);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [addMenuPosition, setAddMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [referenceMenu, setReferenceMenu] = useState<{ position: { x: number; y: number }; sourceNodeId: string } | null>(null);
  const [imageContextMenu, setImageContextMenu] = useState<ImageContextMenuState | null>(null);
  const [nodeImagePreview, setNodeImagePreview] = useState<NodeImagePreviewState | null>(null);
  const [workflowName, setWorkflowName] = useState("Untitled");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canvasRootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const workflowIdRef = useRef("local-workflow");
  const restoredRef = useRef(false);
  const lastPersistedWorkflowDocumentSignatureRef = useRef<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const connectionStartRef = useRef<OnConnectStartParams | null>(null);
  const successfulConnectionPairRef = useRef<string | null>(null);
  const pendingCodexReferenceNodeIdsRef = useRef<string[]>([]);
  const codexGenerationBeforeSnapshotByPlaceholderRef = useRef(new globalThis.Map<string, CanvasSnapshot>());
  const nodesRef = useRef<WorkflowCanvasNode[]>(initialNodes);
  const edgesRef = useRef<WorkflowCanvasEdge[]>(initialEdges);
  const canvasGroupsRef = useRef<WorkflowCanvasGroup[]>([]);
  const canvasAssetRefsRef = useRef<WorkflowCanvasAssetRef[]>([]);
  const selectionRef = useRef<CanvasSelectionSnapshot>({
    selectedNodeId: null,
    selectedNodeIds: [],
    selectedEdgeIds: [],
  });
  const nodeDragSnapshotRef = useRef<CanvasSnapshot | null>(null);
  const nodeSnapDragRef = useRef<NodeSnapDragContext | null>(null);
  const selectionDragRef = useRef<SelectionDragContext | null>(null);
  const skipSelectionChangeAfterDragRef = useRef(false);
  const skipSelectionChangeAfterDragTimerRef = useRef<number | null>(null);
  const groupDragRef = useRef<GroupDragContext | null>(null);
  const lastCanvasPointerRef = useRef<{ x: number; y: number } | null>(null);
  const pasteSerialRef = useRef(0);
  const skipNextPaneClickRef = useRef(false);
  const pendingImageTargetRef = useRef<string | null>(null);
  const altDragDuplicateRef = useRef<AltDragDuplicateSnapshot | null>(null);
  const assetObjectUrlsRef = useRef<Set<string>>(new Set());
  const edgeReferenceValidationSignatureRef = useRef<string | null>(null);
  const workflowStorageQuotaNoticeShownRef = useRef(false);
  const projectFileSaveNoticeShownRef = useRef(false);
  const imageGenerationControllersRef = useRef<globalThis.Map<string, AbortController>>(new globalThis.Map());
  const assetListCacheRef = useRef<globalThis.Map<string, AssetListCacheEntry>>(new globalThis.Map());
  const historyListCacheRef = useRef<globalThis.Map<string, HistoryListCacheEntry>>(new globalThis.Map());
  const activeAssetListKeyRef = useRef("");
  const activeHistoryListKeyRef = useRef("");

  useEffect(() => {
    const handleCanvasZoomWheel = (event: WheelEvent) => {
      const root = canvasRootRef.current;
      if (!root) return;
      if (!event.ctrlKey && !event.metaKey) return;
      if (!(event.target instanceof Node) || !root.contains(event.target)) return;

      event.preventDefault();
      event.stopPropagation();

      const currentViewport = reactFlow.getViewport();
      const zoomFactor = Math.min(1.2, Math.max(0.82, Math.exp(-event.deltaY * 0.0015)));
      const nextZoom = clampCanvasZoom(currentViewport.zoom * zoomFactor);
      if (Math.abs(nextZoom - currentViewport.zoom) < 0.001) return;

      const wrapper = root.querySelector<HTMLElement>(".react-flow") ?? root;
      const rect = wrapper.getBoundingClientRect();
      const pointer = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      const flowPosition = reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      reactFlow.setViewport(
        {
          x: pointer.x - flowPosition.x * nextZoom,
          y: pointer.y - flowPosition.y * nextZoom,
          zoom: nextZoom,
        },
        { duration: 0 }
      );
    };

    document.addEventListener("wheel", handleCanvasZoomWheel, { passive: false, capture: true });
    return () => document.removeEventListener("wheel", handleCanvasZoomWheel, { capture: true });
  }, [reactFlow]);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      setEdgeFlowEnabled(localStorage.getItem("minflow.workflow.edgeFlowEnabled") === "true");
      setMinimapVisible(localStorage.getItem("minflow.workflow.minimapVisible") !== "false");
      setCanvasSettingsRestored(true);
    }, 0);

    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      const storedTheme = localStorage.getItem("minflow.theme");
      setTheme(storedTheme === "light" ? "light" : "dark");
      setThemeRestored(true);
    }, 0);

    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    if (!canvasSettingsRestored) return;
    localStorage.setItem("minflow.workflow.edgeFlowEnabled", String(edgeFlowEnabled));
  }, [canvasSettingsRestored, edgeFlowEnabled]);

  useEffect(() => {
    if (!canvasSettingsRestored) return;
    localStorage.setItem("minflow.workflow.minimapVisible", String(minimapVisible));
  }, [canvasSettingsRestored, minimapVisible]);

  useEffect(() => {
    if (!themeRestored) return;
    localStorage.setItem("minflow.theme", theme);
  }, [theme, themeRestored]);

  useEffect(() => {
    if (!imageContextMenu) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest(".mf-image-context-menu")) return;
      setImageContextMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImageContextMenu(null);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [imageContextMenu]);

  useEffect(() => {
    if (!/Mac|iPhone|iPad|iPod/i.test(navigator.platform)) return;

    const shortcutTimer = window.setTimeout(() => {
      setHistoryShortcutLabels({
        undo: "⌘Z",
        redo: "⇧⌘Z",
      });
    }, 0);

    return () => window.clearTimeout(shortcutTimer);
  }, []);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  useEffect(() => {
    canvasGroupsRef.current = canvasGroups;
  }, [canvasGroups]);

  useEffect(() => {
    canvasAssetRefsRef.current = canvasAssetRefs;
  }, [canvasAssetRefs]);

  useEffect(() => {
    selectionRef.current = {
      selectedNodeId,
      selectedNodeIds,
      selectedEdgeIds,
    };
  }, [selectedEdgeIds, selectedNodeId, selectedNodeIds]);

  const createCanvasSnapshotRef = useRef(
    (
      snapshotNodes: WorkflowCanvasNode[],
      snapshotEdges: WorkflowCanvasEdge[],
      selection: CanvasSelectionSnapshot,
      snapshotGroups?: WorkflowCanvasGroup[],
      snapshotAssetRefs?: WorkflowCanvasAssetRef[]
    ) =>
      createCanvasSnapshot(
        snapshotNodes,
        snapshotEdges,
        selection,
        snapshotGroups ?? canvasGroupsRef.current,
        snapshotAssetRefs ?? canvasAssetRefsRef.current
      )
  );

  const getCurrentCanvasSnapshot = useCallback(
    () =>
      createCanvasSnapshotRef.current(
        nodesRef.current,
        edgesRef.current,
        selectionRef.current,
        canvasGroupsRef.current,
        canvasAssetRefsRef.current
      ),
    []
  );

  const applyCanvasSnapshot = useCallback(
    (snapshot: CanvasSnapshot) => {
      const nextSnapshot = cloneCanvasSnapshot(snapshot);
      const nextGroups = getCanvasGroupsForNodes(nextSnapshot.canvasGroups, nextSnapshot.nodes);
      const nextAssetRefs = getCanvasAssetRefsForNodes(nextSnapshot.canvasAssetRefs, nextSnapshot.nodes);
      nodesRef.current = nextSnapshot.nodes;
      edgesRef.current = nextSnapshot.edges;
      canvasGroupsRef.current = nextGroups;
      canvasAssetRefsRef.current = nextAssetRefs;
      selectionRef.current = nextSnapshot.selection;
      setNodes(nextSnapshot.nodes);
      setEdges(nextSnapshot.edges);
      setCanvasGroups(nextGroups);
      setCanvasAssetRefs(nextAssetRefs);
      setSelectedGroupId((current) => (current && nextGroups.some((group) => group.id === current) ? current : null));
      setSelectedNodeId(nextSnapshot.selection.selectedNodeId);
      setSelectedNodeIds(nextSnapshot.selection.selectedNodeIds);
      setSelectedEdgeIds(nextSnapshot.selection.selectedEdgeIds);
    },
    [setEdges, setNodes]
  );

  const commitCanvasHistory = useCallback((label: string, before: CanvasSnapshot, after: CanvasSnapshot) => {
    setCanvasHistory((current) => commitCanvasHistoryAction(current, label, before, after));
  }, []);

  const applyCanvasStateChange = useCallback(
    (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => {
      const previousSnapshot = before ?? getCurrentCanvasSnapshot();
      applyCanvasSnapshot(after);
      commitCanvasHistory(label, previousSnapshot, after);
    },
    [applyCanvasSnapshot, commitCanvasHistory, getCurrentCanvasSnapshot]
  );

  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );
  const rawImageContextMenuNode = imageContextMenu ? nodes.find((node) => node.id === imageContextMenu.nodeId) : null;
  const imageContextMenuNode = rawImageContextMenuNode?.data.kind === "image" ? rawImageContextMenuNode : null;
  const validAgentImageReferenceNodeIds = useMemo(() => {
    const imageNodeIds = new Set(nodes.filter((node) => node.data.kind === "image").map((node) => node.id));
    return agentImageReferenceNodeIds.filter((nodeId) => imageNodeIds.has(nodeId));
  }, [agentImageReferenceNodeIds, nodes]);
  const agentImageReferences = useMemo<AgentComposerImageReference[]>(() => {
    const nodesById = new globalThis.Map(nodes.map((node) => [node.id, node]));
    return validAgentImageReferenceNodeIds.flatMap((nodeId) => {
      const node = nodesById.get(nodeId);
      if (!node || node.data.kind !== "image") return [];
      const usableImage = resolveAgentUsableImage(node);
      return [
        {
          nodeId: node.id,
          title: node.data.title || "Image",
          imageUrl: usableImage?.imageUrl,
          artifactId:
            usableImage?.artifactId ||
            ((node.data.params ?? {}) as Partial<WorkflowImageParams>).sourceImageArtifactId ||
            (node.data.artifacts ?? []).find((artifact) => artifact.kind === "image")?.id ||
            (node.data.outputs ?? []).find((output) => output.kind === "image" && output.artifactIds.length > 0)?.artifactIds[0],
        },
      ];
    });
  }, [nodes, validAgentImageReferenceNodeIds]);
  const agentContextSelectedNodeIds = useMemo(() => {
    if (validAgentImageReferenceNodeIds.length === 0) return selectedNodeIds;
    return Array.from(new Set([...selectedNodeIds, ...validAgentImageReferenceNodeIds]));
  }, [selectedNodeIds, validAgentImageReferenceNodeIds]);
  const agentContextFocusedNodeId = useMemo(
    () => selectedNodeId ?? validAgentImageReferenceNodeIds[0] ?? null,
    [selectedNodeId, validAgentImageReferenceNodeIds]
  );

  const prepareAgentImageReferenceAttachments = useCallback(
    async (attachments: AgentMessageAttachment[]) => {
      if (!attachments.some((attachment) => attachment.type === "image")) return attachments;

      const currentNodes = nodesRef.current;
      let nextNodes = currentNodes;
      const preparedAttachments: AgentMessageAttachment[] = [];
      const diagnosticTraceId = createCodexDiagnosticTraceId("codex_ref");

      for (const attachment of attachments) {
        if (attachment.type !== "image") {
          preparedAttachments.push(attachment);
          continue;
        }

        const referenceNodeId = attachment.nodeId || attachment.id;
        const sourceNode = nextNodes.find((node) => node.id === referenceNodeId);
        if (!sourceNode || sourceNode.data.kind !== "image") {
          preparedAttachments.push({
            ...attachment,
            referenceStatus: "unreadable",
            referenceError: "Referenced image node was not found.",
          });
          logCodexDiagnostic(diagnosticTraceId, "canvas.references.image_prepare", {
            nodeId: referenceNodeId,
            result: "unreadable",
            reason: "node-not-found",
            hadInitialUrl: Boolean(attachment.imageUrl),
            initialUrlKind: getCodexReferenceImageUrlKind(attachment.imageUrl),
          });
          continue;
        }

        let stableSource: Awaited<ReturnType<typeof ensureWorkflowImageStableSourceUrl>> | null = null;
        let stableSourceError = "";
        try {
          stableSource = await ensureWorkflowImageStableSourceUrl(sourceNode);
          if (stableSource.changed) {
            const resolvedStableSource = stableSource;
            nextNodes = nextNodes.map((node) =>
              node.id === sourceNode.id ? applyWorkflowImageStableSourceToNode(node, resolvedStableSource) : node
            );
          }
        } catch (error) {
          stableSourceError = error instanceof Error ? error.message : "Failed to prepare stable image source.";
          stableSource = null;
        }

        const latestNode = nextNodes.find((node) => node.id === sourceNode.id) ?? sourceNode;
        const usableImage = resolveAgentUsableImage(latestNode);
        const latestParams = latestNode.data.params as WorkflowImageParams;
        const imageUrl = stableSource?.imageUrl || usableImage?.imageUrl || attachment.imageUrl;
        const artifactId =
          stableSource?.sourceImageArtifactId ||
          usableImage?.artifactId ||
          attachment.artifactId ||
          latestParams.sourceImageArtifactId;
        const hasReadableFallbackAsset = await hasReadableWorkflowImageAsset(artifactId);
        const hasReadableReference = Boolean(imageUrl || hasReadableFallbackAsset);
        preparedAttachments.push({
          ...attachment,
          nodeId: sourceNode.id,
          imageUrl,
          artifactId,
          referenceStatus: hasReadableReference ? "ready" : "unreadable",
          ...(hasReadableReference
            ? {}
            : { referenceError: stableSourceError || "Referenced image does not have a readable source." }),
        });
        logCodexDiagnostic(diagnosticTraceId, "canvas.references.image_prepare", {
          nodeId: sourceNode.id,
          result: hasReadableReference ? "ready" : "unreadable",
          stableSuccess: Boolean(stableSource?.imageUrl),
          stableChanged: stableSource?.changed ?? false,
          stableError: stableSourceError || null,
          hadInitialUrl: Boolean(attachment.imageUrl),
          initialUrlKind: getCodexReferenceImageUrlKind(attachment.imageUrl),
          finalUrlKind: getCodexReferenceImageUrlKind(imageUrl),
          hasArtifactId: Boolean(artifactId),
          hasReadableFallbackAsset,
        });
      }

      if (nextNodes !== currentNodes) {
        nodesRef.current = nextNodes;
        setNodes(nextNodes);
      }

      return preparedAttachments;
    },
    [setNodes]
  );

  const createDocument = useCallback((): WorkflowDocument => {
    const snapshot = reactFlow.toObject();
    return buildWorkflowDocument({
      id: projectId ?? workflowIdRef.current,
      name: workflowName.trim() || "Untitled",
      nodes,
      edges,
      canvasGroups,
      canvasAssetRefs,
      viewport: snapshot.viewport,
      history: canvasHistory,
    });
  }, [canvasAssetRefs, canvasGroups, canvasHistory, edges, nodes, projectId, reactFlow, workflowName]);

  const showNotice = useCallback((message: string) => {
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }

    setNotice(message);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  }, []);

  const startImageRedraw = useCallback(
    (nodeId: string) => {
      const node = nodes.find((currentNode) => currentNode.id === nodeId);
      if (!node || node.data.kind !== "image") return;

      const imageParams = node.data.params as WorkflowImageParams;
      if (!imageParams.sourceImageUrl) {
        showNotice("这个图片节点还没有可重绘的图片。");
        return;
      }

      setSelectedNodeId(node.id);
      setSelectedNodeIds([node.id]);
      setSelectedEdgeIds([]);
      setSelectedGroupId(null);
      setActiveRedrawNodeId(node.id);
      setActiveExpandNodeId(null);
      setActiveCropNodeId(null);
      setImageContextMenu(null);
      setActiveModal(null);
    },
    [nodes, showNotice]
  );

  const startImageExpand = useCallback(
    (nodeId: string) => {
      const node = nodes.find((currentNode) => currentNode.id === nodeId);
      if (!node || node.data.kind !== "image") return;

      const imageParams = node.data.params as WorkflowImageParams;
      if (!imageParams.sourceImageUrl) {
        showNotice("这个图片节点还没有可扩图的图片。");
        return;
      }

      setSelectedNodeId(node.id);
      setSelectedNodeIds([node.id]);
      setSelectedEdgeIds([]);
      setSelectedGroupId(null);
      setActiveRedrawNodeId(null);
      setActiveExpandNodeId(node.id);
      setActiveCropNodeId(null);
      setImageContextMenu(null);
      setActiveModal(null);
    },
    [nodes, showNotice]
  );

  const startImageCrop = useCallback(
    (nodeId: string) => {
      const node = nodes.find((currentNode) => currentNode.id === nodeId);
      if (!node || node.data.kind !== "image") return;

      const imageParams = node.data.params as WorkflowImageParams;
      if (!imageParams.sourceImageUrl) {
        showNotice("这个图片节点还没有可裁剪的图片。");
        return;
      }

      setSelectedNodeId(node.id);
      setSelectedNodeIds([node.id]);
      setSelectedEdgeIds([]);
      setSelectedGroupId(null);
      setActiveRedrawNodeId(null);
      setActiveExpandNodeId(null);
      setActiveCropNodeId(node.id);
      setImageContextMenu(null);
      setActiveModal(null);
    },
    [nodes, showNotice]
  );

  const redrawContextValue = useMemo(
    () => ({
      activeNodeId: activeRedrawNodeId ?? activeExpandNodeId ?? activeCropNodeId,
      activeMode: activeRedrawNodeId ? "redraw" as const : activeExpandNodeId ? "expand" as const : activeCropNodeId ? "crop" as const : null,
      startRedraw: startImageRedraw,
      startExpand: startImageExpand,
      startCrop: startImageCrop,
    }),
    [activeCropNodeId, activeExpandNodeId, activeRedrawNodeId, startImageCrop, startImageExpand, startImageRedraw]
  );

  useEffect(() => {
    if (!activeRedrawNodeId) return;

    const activeNode = nodes.find((node) => node.id === activeRedrawNodeId);
    const selectedDifferentNode = selectedNodeIds.length > 0 && !selectedNodeIds.includes(activeRedrawNodeId);
    const shouldExitRedraw =
      !activeNode ||
      activeNode.data.kind !== "image" ||
      activeNode.data.status === "running" ||
      selectedDifferentNode ||
      selectedEdgeIds.length > 0;
    if (!shouldExitRedraw) return;

    const timer = window.setTimeout(() => {
      setActiveRedrawNodeId((current) => (current === activeRedrawNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeRedrawNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  useEffect(() => {
    if (!activeExpandNodeId) return;

    const activeNode = nodes.find((node) => node.id === activeExpandNodeId);
    const selectedDifferentNode = selectedNodeIds.length > 0 && !selectedNodeIds.includes(activeExpandNodeId);
    const shouldExitExpand =
      !activeNode ||
      activeNode.data.kind !== "image" ||
      activeNode.data.status === "running" ||
      selectedDifferentNode ||
      selectedEdgeIds.length > 0;
    if (!shouldExitExpand) return;

    const timer = window.setTimeout(() => {
      setActiveExpandNodeId((current) => (current === activeExpandNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeExpandNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  useEffect(() => {
    if (!activeCropNodeId) return;

    const activeNode = nodes.find((node) => node.id === activeCropNodeId);
    const selectedDifferentNode = selectedNodeIds.length > 0 && !selectedNodeIds.includes(activeCropNodeId);
    const shouldExitCrop =
      !activeNode ||
      activeNode.data.kind !== "image" ||
      activeNode.data.status === "running" ||
      selectedDifferentNode ||
      selectedEdgeIds.length > 0;
    if (!shouldExitCrop) return;

    const timer = window.setTimeout(() => {
      setActiveCropNodeId((current) => (current === activeCropNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeCropNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  const selectedNodesBounds = useMemo(
    () => (selectedNodeIds.length >= 2 && !selectedGroupId ? getSelectedNodesBounds(nodes, selectedNodeIds) : null),
    [nodes, selectedGroupId, selectedNodeIds]
  );
  const groupViews = useMemo(
    () =>
      canvasGroups.flatMap((group) => {
        const bounds = getGroupBounds(group, nodes);
        return bounds ? [{ group, bounds }] : [];
      }),
    [canvasGroups, nodes]
  );
  const selectedGroup = useMemo(
    () => canvasGroups.find((group) => group.id === selectedGroupId) ?? null,
    [canvasGroups, selectedGroupId]
  );
  const selectedGroupBounds = useMemo(
    () => (selectedGroup ? getGroupBounds(selectedGroup, nodes) : null),
    [nodes, selectedGroup]
  );

  const getBlankCanvasGroupIdAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const flowPoint = reactFlow.screenToFlowPosition({ x: clientX, y: clientY });
      const currentNodes = nodesRef.current;

      for (const group of [...canvasGroupsRef.current].reverse()) {
        const bounds = getGroupBounds(group, currentNodes);
        if (!bounds) continue;
        const insideGroup =
          flowPoint.x >= bounds.left &&
          flowPoint.x <= bounds.right &&
          flowPoint.y >= bounds.top &&
          flowPoint.y <= bounds.bottom;
        if (!insideGroup) continue;

        const groupNodeIds = new Set(group.nodeIds);
        const insideNode = currentNodes.some((node) => {
          if (!groupNodeIds.has(node.id)) return false;
          const item = getWorkflowNodeLayoutItem(node);
          return (
            flowPoint.x >= item.x &&
            flowPoint.x <= item.x + item.width &&
            flowPoint.y >= item.y &&
            flowPoint.y <= item.y + item.height
          );
        });
        if (!insideNode) return group.id;
      }

      return null;
    },
    [reactFlow]
  );

  const startCanvasGroupDrag = useCallback(
    (groupId: string, pointerId: number, clientX: number, clientY: number) => {
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;

      const nodeIds = group.nodeIds.filter((nodeId) => before.nodes.some((node) => node.id === nodeId));
      if (nodeIds.length === 0) return;

      setSelectedGroupId(groupId);
      skipNextPaneClickRef.current = true;
      setAddMenuPosition(null);
      setReferenceMenu(null);
      setImageContextMenu(null);

      const dragContext: GroupDragContext = {
        pointerId,
        groupId,
        start: { x: clientX, y: clientY },
        beforeSnapshot: before,
        nodeIds,
        moved: false,
      };
      groupDragRef.current = dragContext;

      const nodeIdSet = new Set(nodeIds);
      const zoom = Math.max(0.001, viewport.zoom);

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const drag = groupDragRef.current;
        if (!drag || drag.pointerId !== moveEvent.pointerId || drag.groupId !== groupId) return;

        moveEvent.preventDefault();
        moveEvent.stopPropagation();

        const screenDelta = {
          x: moveEvent.clientX - drag.start.x,
          y: moveEvent.clientY - drag.start.y,
        };
        const flowDelta = {
          x: screenDelta.x / zoom,
          y: screenDelta.y / zoom,
        };
        drag.moved = drag.moved || Math.hypot(screenDelta.x, screenDelta.y) > 2;

        const nextNodes = drag.beforeSnapshot.nodes.map((node) =>
          nodeIdSet.has(node.id)
            ? {
                ...node,
                position: {
                  x: node.position.x + flowDelta.x,
                  y: node.position.y + flowDelta.y,
                },
              }
            : node
        );
        nodesRef.current = nextNodes;
        setNodes(nextNodes);
      };

      const stopGroupDrag = (stopEvent: PointerEvent) => {
        const drag = groupDragRef.current;
        if (!drag || drag.pointerId !== stopEvent.pointerId || drag.groupId !== groupId) return;

        stopEvent.preventDefault();
        stopEvent.stopPropagation();
        groupDragRef.current = null;
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", stopGroupDrag);
        window.removeEventListener("pointercancel", stopGroupDrag);

        if (!drag.moved) {
          nodesRef.current = drag.beforeSnapshot.nodes;
          setNodes(drag.beforeSnapshot.nodes);
          return;
        }
        commitCanvasHistory("移动分组", drag.beforeSnapshot, getCurrentCanvasSnapshot());
      };

      window.addEventListener("pointermove", handlePointerMove, { passive: false });
      window.addEventListener("pointerup", stopGroupDrag);
      window.addEventListener("pointercancel", stopGroupDrag);
    },
    [commitCanvasHistory, getCurrentCanvasSnapshot, setNodes, viewport.zoom]
  );

  const createGroupFromSelection = useCallback(() => {
    const before = getCurrentCanvasSnapshot();
    const nodeIds = before.selection.selectedNodeIds.filter((nodeId) => before.nodes.some((node) => node.id === nodeId));
    if (nodeIds.length < 2) {
      showNotice("请先选中至少 2 个节点再打组。");
      return;
    }

    const existingGroup = nodeIds.map((nodeId) => findWorkflowCanvasGroupForNode(before.canvasGroups, nodeId)).find(Boolean);
    if (existingGroup) {
      showNotice("选区里有节点已经在组内，请先解组后再重新打组。");
      return;
    }

    const group = createCanvasGroup({
      id: createCanvasGroupId(),
      name: `组 ${before.canvasGroups.length + 1}`,
      nodeIds,
    });
    if (!group) return;

    applyCanvasStateChange(
      "打组",
      createCanvasSnapshotRef.current(before.nodes, before.edges, before.selection, [...before.canvasGroups, group]),
      before
    );
    setSelectedGroupId(group.id);
    showNotice("已创建分组。");
  }, [applyCanvasStateChange, getCurrentCanvasSnapshot, showNotice]);

  const renameCanvasGroup = useCallback(
    (groupId: string, name: string) => {
      const trimmedName = name.trim() || "未命名组";
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group || group.name === trimmedName) return;

      const now = new Date().toISOString();
      const nextGroups = before.canvasGroups.map((currentGroup) =>
        currentGroup.id === groupId
          ? {
              ...currentGroup,
              name: trimmedName,
              updatedAt: now,
            }
          : currentGroup
      );

      applyCanvasStateChange(
        "重命名分组",
        createCanvasSnapshotRef.current(before.nodes, before.edges, before.selection, nextGroups),
        before
      );
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot]
  );

  const ungroupCanvasGroup = useCallback(
    (groupId: string) => {
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;

      const nextGroups = before.canvasGroups.filter((currentGroup) => currentGroup.id !== groupId);
      applyCanvasStateChange(
        "解组",
        createCanvasSnapshotRef.current(
          before.nodes,
          before.edges,
          {
            selectedNodeId: group.nodeIds[0] ?? null,
            selectedNodeIds: group.nodeIds,
            selectedEdgeIds: [],
          },
          nextGroups
        ),
        before
      );
      setSelectedGroupId(null);
      showNotice("已解组，组内节点已保留。");
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, showNotice]
  );

  const layoutCanvasNodeIds = useCallback(
    (nodeIds: string[], mode: CanvasLayoutMode, label: string) => {
      const before = getCurrentCanvasSnapshot();
      const targetIds = new Set(nodeIds);
      const targetNodes = before.nodes.filter((node) => targetIds.has(node.id));
      if (targetNodes.length < 2) {
        showNotice("至少需要 2 个节点才能布局。");
        return;
      }

      const layoutItemsById = new globalThis.Map(
        layoutCanvasItems(targetNodes.map(getWorkflowNodeLayoutItem), mode, CANVAS_LAYOUT_GAP).map((item) => [item.id, item])
      );
      const nextNodes = before.nodes.map((node) => {
        const layoutItem = layoutItemsById.get(node.id);
        return layoutItem ? { ...node, position: { x: layoutItem.x, y: layoutItem.y } } : node;
      });

      applyCanvasStateChange(
        label,
        createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection, before.canvasGroups),
        before
      );
      showNotice("布局已更新。");
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, showNotice]
  );

  const layoutSelectedNodes = useCallback(
    (mode: CanvasLayoutMode) => {
      layoutCanvasNodeIds(selectedNodeIds, mode, "选区布局");
    },
    [layoutCanvasNodeIds, selectedNodeIds]
  );

  const layoutGroupNodes = useCallback(
    (groupId: string, mode: CanvasLayoutMode) => {
      const group = canvasGroupsRef.current.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;
      layoutCanvasNodeIds(group.nodeIds, mode, "组内布局");
    },
    [layoutCanvasNodeIds]
  );

  const toggleImageNodeHighlight = useCallback(
    (nodeId: string) => {
      const before = getCurrentCanvasSnapshot();
      const targetNode = before.nodes.find((node) => node.id === nodeId);
      if (!targetNode || targetNode.data.kind !== "image") return;

      const nextHighlighted = !targetNode.data.highlighted;
      const nextNodes = before.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                highlighted: nextHighlighted ? true : undefined,
              },
            }
          : node
      );

      applyCanvasStateChange(
        nextHighlighted ? "高亮图片节点" : "取消图片节点高亮",
        createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection),
        before
      );
      setImageContextMenu(null);
      showNotice(nextHighlighted ? "已高亮显示图片节点。" : "已取消图片节点高亮。");
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, showNotice]
  );

  const handleCanvasContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.target instanceof HTMLElement && event.target.closest(".mf-image-context-menu")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (isEditableEventTarget(event.target)) return;

      event.preventDefault();
      event.stopPropagation();
      setAddMenuPosition(null);
      setReferenceMenu(null);

      const nodeId = getNodeIdFromEventTarget(event.target);
      const node = nodeId ? nodesRef.current.find((currentNode) => currentNode.id === nodeId) : null;
      if (!node || node.data.kind !== "image") {
        setImageContextMenu(null);
        return;
      }

      setImageContextMenu({
        nodeId: node.id,
        position: getFloatingMenuPosition({ x: event.clientX, y: event.clientY }, { width: 224, height: 140 }),
      });
    },
    []
  );

  const applyCanvasHistoryResult = useCallback(
    (kind: "undo" | "redo") => {
      const result = kind === "undo" ? undoCanvasHistory(canvasHistory) : redoCanvasHistory(canvasHistory);
      if (!result.snapshot) return;
      setCanvasHistory(result.state);
      applyCanvasSnapshot(result.snapshot);
      showNotice(kind === "undo" ? `已撤销：${result.action?.label}` : `已重做：${result.action?.label}`);
    },
    [applyCanvasSnapshot, canvasHistory, showNotice]
  );

  const undoCanvasAction = useCallback(() => {
    applyCanvasHistoryResult("undo");
  }, [applyCanvasHistoryResult]);

  const redoCanvasAction = useCallback(() => {
    applyCanvasHistoryResult("redo");
  }, [applyCanvasHistoryResult]);

  useEffect(() => {
    const handleCancelImageGeneration = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;

      const controller = imageGenerationControllersRef.current.get(detail.nodeId);
      if (controller && !controller.signal.aborted) {
        controller.abort();
        return;
      }

      imageGenerationControllersRef.current.delete(detail.nodeId);
      setNodes((current) =>
        current.map((node) =>
          node.id === detail.nodeId
            ? clearInterruptedImageGeneration(node, "上次图片生成已中断，请重新生成。")
            : node
        )
      );
      showNotice("已停止这个节点的生成中状态，请重新生成。");
    };

    window.addEventListener(IMAGE_GENERATION_CANCEL_EVENT, handleCancelImageGeneration as EventListener);
    return () => {
      window.removeEventListener(IMAGE_GENERATION_CANCEL_EVENT, handleCancelImageGeneration as EventListener);
    };
  }, [setNodes, showNotice]);

  useEffect(() => {
    const handleNodeResizeHistory = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string; beforeParams?: Partial<WorkflowImageParams & WorkflowTextParams> }>).detail;
      if (!detail?.nodeId || !detail.beforeParams) return;

      window.setTimeout(() => {
        const after = getCurrentCanvasSnapshot();
        if (!after.nodes.some((node) => node.id === detail.nodeId)) return;

        const beforeNodes = after.nodes.map((node) => {
          if (node.id !== detail.nodeId) return node;
          return {
            ...node,
            data: {
              ...node.data,
              params: {
                ...node.data.params,
                ...detail.beforeParams,
              },
            },
          };
        });

        commitCanvasHistory(
          "调整节点大小",
          createCanvasSnapshotRef.current(beforeNodes, after.edges, after.selection),
          after
        );
      }, 0);
    };

    window.addEventListener(NODE_RESIZE_HISTORY_EVENT, handleNodeResizeHistory as EventListener);
    return () => window.removeEventListener(NODE_RESIZE_HISTORY_EVENT, handleNodeResizeHistory as EventListener);
  }, [commitCanvasHistory, getCurrentCanvasSnapshot]);

  useEffect(() => {
    const imageGenerationControllers = imageGenerationControllersRef.current;

    return () => {
      imageGenerationControllers.forEach((controller) => controller.abort());
      imageGenerationControllers.clear();
    };
  }, []);

  const refreshAssets = useCallback(async (options: { force?: boolean; append?: boolean } = {}) => {
    const cacheKey = JSON.stringify({ scope: "personal", category: assetCategory, q: assetQuery });
    activeAssetListKeyRef.current = cacheKey;
    let cached = assetListCacheRef.current.get(cacheKey);
    const isAppend = Boolean(options.append);
    const isFresh = cached && Date.now() - cached.lastFetchedAt < ASSET_HISTORY_LIST_CACHE_TTL_MS;

    if (!isAppend && cached) {
      setAssetItems(cached.items);
      setAssetHasMore(cached.hasMore);
      setAssetError(null);
      setAssetLoading(false);
      if (!options.force && isFresh) return;
    }

    if (cached?.isFetching && cached.inFlightPromise) {
      return cached.inFlightPromise;
    }

    if (isAppend && (!cached?.hasMore || !cached.nextCursor)) {
      return;
    }

    if (!cached) {
      cached = {
        items: [],
        lastFetchedAt: 0,
        isFetching: false,
        hasMore: false,
        nextCursor: null,
      };
      assetListCacheRef.current.set(cacheKey, cached);
    }

    const cursor = isAppend ? cached.nextCursor : null;
    if (isAppend) {
      setAssetLoadingMore(true);
    } else if (cached.items.length === 0) {
      setAssetLoading(true);
    }
    setAssetError(null);

    const request = (async () => {
      try {
        const result = await assetService.listAssets({
          scope: "personal",
          category: assetCategory,
          q: assetQuery,
          limit: ASSET_HISTORY_PAGE_LIMIT,
          cursor,
        });
        const previousItems = assetListCacheRef.current.get(cacheKey)?.items ?? [];
        const nextEntry: AssetListCacheEntry = {
          items: isAppend ? [...previousItems, ...result.items] : result.items,
          lastFetchedAt: Date.now(),
          isFetching: false,
          hasMore: Boolean(result.hasMore),
          nextCursor: result.nextCursor ?? null,
          error: null,
        };
        assetListCacheRef.current.set(cacheKey, nextEntry);
        if (activeAssetListKeyRef.current === cacheKey) {
          setAssetItems(nextEntry.items);
          setAssetHasMore(nextEntry.hasMore);
          setAssetError(null);
        }
      } catch {
        const failedEntry = assetListCacheRef.current.get(cacheKey);
        if (failedEntry) {
          failedEntry.isFetching = false;
          failedEntry.inFlightPromise = undefined;
          failedEntry.error = "资产加载失败，请稍后重试。";
        }
        if (activeAssetListKeyRef.current === cacheKey) {
          setAssetError("资产加载失败，请稍后重试。");
        }
      } finally {
        const currentEntry = assetListCacheRef.current.get(cacheKey);
        if (currentEntry) {
          currentEntry.isFetching = false;
          currentEntry.inFlightPromise = undefined;
        }
        if (activeAssetListKeyRef.current === cacheKey) {
          setAssetLoading(false);
          setAssetLoadingMore(false);
        }
      }
    })();

    cached.isFetching = true;
    cached.inFlightPromise = request;
    assetListCacheRef.current.set(cacheKey, cached);
    return request;
  }, [assetCategory, assetQuery]);

  const refreshHistory = useCallback(async (options: { force?: boolean; append?: boolean } = {}) => {
    const cacheKey = JSON.stringify({ canvasId: activeCanvasId, mediaType: historyMediaType, sort: historySort });
    activeHistoryListKeyRef.current = cacheKey;
    let cached = historyListCacheRef.current.get(cacheKey);
    const isAppend = Boolean(options.append);
    const isFresh = cached && Date.now() - cached.lastFetchedAt < ASSET_HISTORY_LIST_CACHE_TTL_MS;

    if (!isAppend && cached) {
      setHistoryItems(cached.items);
      setHistoryCounts(cached.counts);
      setHistoryHasMore(cached.hasMore);
      setHistoryError(null);
      setHistoryLoading(false);
      if (!options.force && isFresh) return;
    }

    if (cached?.isFetching && cached.inFlightPromise) {
      return cached.inFlightPromise;
    }

    if (isAppend && (!cached?.hasMore || !cached.nextCursor)) {
      return;
    }

    if (!cached) {
      cached = {
        items: [],
        counts: { image: 0, video: 0, audio: 0 },
        lastFetchedAt: 0,
        isFetching: false,
        hasMore: false,
        nextCursor: null,
      };
      historyListCacheRef.current.set(cacheKey, cached);
    }

    const cursor = isAppend ? cached.nextCursor : null;
    if (isAppend) {
      setHistoryLoadingMore(true);
    } else if (cached.items.length === 0) {
      setHistoryLoading(true);
    }
    setHistoryError(null);

    const request = (async () => {
      try {
        const result = await historyService.listHistory({
          canvasId: activeCanvasId,
          mediaType: historyMediaType,
          sort: historySort,
          limit: ASSET_HISTORY_PAGE_LIMIT,
          cursor,
        });
        const previousItems = historyListCacheRef.current.get(cacheKey)?.items ?? [];
        const nextEntry: HistoryListCacheEntry = {
          items: isAppend ? [...previousItems, ...result.items] : result.items,
          counts: result.counts,
          lastFetchedAt: Date.now(),
          isFetching: false,
          hasMore: Boolean(result.hasMore),
          nextCursor: result.nextCursor ?? null,
          error: null,
        };
        historyListCacheRef.current.set(cacheKey, nextEntry);
        if (activeHistoryListKeyRef.current === cacheKey) {
          setHistoryItems(nextEntry.items);
          setHistoryCounts(nextEntry.counts);
          setHistoryHasMore(nextEntry.hasMore);
          setHistoryError(null);
        }
      } catch {
        const failedEntry = historyListCacheRef.current.get(cacheKey);
        if (failedEntry) {
          failedEntry.isFetching = false;
          failedEntry.inFlightPromise = undefined;
          failedEntry.error = "历史加载失败，请稍后重试。";
        }
        if (activeHistoryListKeyRef.current === cacheKey) {
          setHistoryError("历史加载失败，请稍后重试。");
        }
      } finally {
        const currentEntry = historyListCacheRef.current.get(cacheKey);
        if (currentEntry) {
          currentEntry.isFetching = false;
          currentEntry.inFlightPromise = undefined;
        }
        if (activeHistoryListKeyRef.current === cacheKey) {
          setHistoryLoading(false);
          setHistoryLoadingMore(false);
        }
      }
    })();

    cached.isFetching = true;
    cached.inFlightPromise = request;
    historyListCacheRef.current.set(cacheKey, cached);
    return request;
  }, [activeCanvasId, historyMediaType, historySort]);

  const openCanvasAssetCreationDialog = useCallback(async (targetNodeIds?: string[]) => {
    const snapshot = getCurrentCanvasSnapshot();
    const selectedNodes = getCanvasAssetCandidateNodes(snapshot.nodes, targetNodeIds ?? snapshot.selection.selectedNodeIds);

    if (selectedNodes.length === 0) {
      showNotice(selectedGroupId ? "请先选中组内图片节点后再创建资产" : "当前选区没有可添加的图片节点");
      return;
    }

    const imageNodes = selectedNodes.filter(isImageAssetCandidate);
    const skippedNonImage = selectedNodes.length - imageNodes.length;
    if (imageNodes.length === 0) {
      showNotice("当前选区没有可添加的图片节点");
      return;
    }

    let historyItemsForMatch: HistoryItem[] = [];
    const nodesNeedingHistory = imageNodes.filter((node) => !extractCanvasAssetSourceFromNode(node));
    if (nodesNeedingHistory.length > 0) {
      try {
        const historyResult = await historyService.listHistory({
          canvasId: activeCanvasId,
          mediaType: "image",
          sort: "desc",
          limit: ASSET_HISTORY_PAGE_LIMIT,
        });
        historyItemsForMatch = historyResult.items;
      } catch (error) {
        console.warn("[workflow-canvas] failed to inspect image history for canvas asset creation", error);
      }
    }

    const candidates: AddCanvasAssetsDialogCandidate[] = [];
    let skippedUnstable = 0;
    for (const node of imageNodes) {
      const source = extractCanvasAssetSourceFromNode(node) ?? extractCanvasAssetSourceFromHistory(node, historyItemsForMatch);
      if (!source) {
        skippedUnstable += 1;
        continue;
      }
      candidates.push({ node, source });
    }

    if (skippedNonImage > 0 || skippedUnstable > 0) {
      const parts = [
        skippedNonImage > 0 ? `已跳过 ${skippedNonImage} 个非图片节点` : "",
        skippedUnstable > 0 ? `部分图片缺少可保存的图片来源，已跳过 ${skippedUnstable} 个` : "",
      ].filter(Boolean);
      showNotice(parts.join(" / "));
    }

    setAssetCreationGroup("other");
    setAssetCreationDialog({
      candidates,
      selectedCount: selectedNodes.length,
      imageCount: imageNodes.length,
      skippedNonImage,
      skippedUnstable,
    });
  }, [activeCanvasId, getCurrentCanvasSnapshot, selectedGroupId, showNotice]);

  const closeCanvasAssetCreationDialog = useCallback(() => {
    if (assetCreationSaving) return;
    setAssetCreationDialog(null);
  }, [assetCreationSaving]);

  const confirmCanvasAssetCreation = useCallback(async () => {
    if (!assetCreationDialog) return;
    if (assetCreationGroup === "all") {
      showNotice("请选择具体资产分组后再添加");
      return;
    }

    const before = getCurrentCanvasSnapshot();
    const liveNodesById = new globalThis.Map(before.nodes.map((node) => [node.id, node]));
    const activeAssetIds = await assetService
      .listAssets({ scope: "personal", limit: 1000 })
      .then((result) => new Set(result.items.map((asset) => asset.id)))
      .catch(() => null);
    const baseCanvasAssetRefs = activeAssetIds
      ? before.canvasAssetRefs.filter((ref) => activeAssetIds.has(ref.assetId))
      : before.canvasAssetRefs;
    const createdAssets: Array<{ assetId: string; sourceNodeId: string }> = [];
    let duplicateCount = 0;
    let failedCount = 0;

    setAssetCreationSaving(true);
    try {
      for (const candidate of assetCreationDialog.candidates) {
        if (detectDuplicateCanvasAssetRefs(baseCanvasAssetRefs, candidate.node.id, assetCreationGroup)) {
          duplicateCount += 1;
          continue;
        }

        const liveNode = liveNodesById.get(candidate.node.id);
        if (!liveNode || !isImageAssetCandidate(liveNode)) {
          failedCount += 1;
          continue;
        }

        try {
          const writableSource = await resolveCanvasAssetSourceForWrite(liveNode, candidate.source);
          const payload = buildSavedFromCanvasAssetPayload(liveNode, assetCreationGroup, projectId ?? null, activeCanvasId, writableSource);
          const asset = await assetService.createAsset(payload);
          createdAssets.push({ assetId: asset.id, sourceNodeId: liveNode.id });
        } catch (error) {
          failedCount += 1;
          console.warn("[workflow-canvas] failed to create saved canvas asset", error);
        }
      }

      const result = addCanvasAssetRefs(baseCanvasAssetRefs, createdAssets, assetCreationGroup);
      const addedCount = result.addedCount;
      const totalDuplicateCount = duplicateCount + result.duplicateCount;

      if (addedCount > 0) {
        applyCanvasStateChange(
          "创建资产",
          createCanvasSnapshotRef.current(before.nodes, before.edges, before.selection, before.canvasGroups, result.refs),
          before
        );
        assetListCacheRef.current.clear();
        if (activeModal === "assets") {
          void refreshAssets({ force: true });
        }
      }

      const noticeParts = [
        addedCount > 0 ? `已添加 ${addedCount} 个资产` : "",
        totalDuplicateCount > 0 ? `已跳过 ${totalDuplicateCount} 个已存在资产` : "",
        failedCount > 0 ? `有 ${failedCount} 个资产添加失败` : "",
      ].filter(Boolean);
      showNotice(noticeParts.join(" / ") || "已存在的资产已跳过");
      setAssetCreationDialog(null);
    } finally {
      setAssetCreationSaving(false);
    }
  }, [
    activeCanvasId,
    activeModal,
    applyCanvasStateChange,
    assetCreationDialog,
    assetCreationGroup,
    getCurrentCanvasSnapshot,
    projectId,
    refreshAssets,
    showNotice,
  ]);

  const trackAssetObjectUrl = useCallback((url: string) => {
    if (url.startsWith("blob:")) {
      assetObjectUrlsRef.current.add(url);
    }

    return url;
  }, []);

  const stabilizeWorkflowImageNodeSource = useCallback(
    async (node: WorkflowCanvasNode) => {
      const stableSource = await ensureWorkflowImageStableSourceUrl(node);
      if (!stableSource.changed) return stableSource;

      const nextNodes = nodesRef.current.map((currentNode) =>
        currentNode.id === node.id ? applyWorkflowImageStableSourceToNode(currentNode, stableSource) : currentNode
      );
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
      return stableSource;
    },
    [setNodes]
  );

  const sendImageNodeToCanvas = useCallback(
    async (nodeId: string) => {
      setImageContextMenu(null);

      const sourceNode = nodesRef.current.find((currentNode) => currentNode.id === nodeId);
      if (!sourceNode || sourceNode.data.kind !== "image") return;

      let stableSource: Awaited<ReturnType<typeof ensureWorkflowImageStableSourceUrl>>;
      try {
        stableSource = await stabilizeWorkflowImageNodeSource(sourceNode);
      } catch (error) {
        showNotice(normalizeWorkflowRunErrorMessage(error, "这个图片节点还没有可发送到画布的图片。"));
        return;
      }

      const before = getCurrentCanvasSnapshot();
      const currentSourceNode = before.nodes.find((currentNode) => currentNode.id === nodeId);
      if (!currentSourceNode || currentSourceNode.data.kind !== "image") return;

      const currentSourceParams = currentSourceNode.data.params as WorkflowImageParams;
      const currentSourceArtifact = currentSourceParams.sourceImageArtifactId
        ? (currentSourceNode.data.artifacts ?? []).find(
            (artifact) => artifact.id === currentSourceParams.sourceImageArtifactId && artifact.kind === "image"
          )
        : undefined;
      const nextImageUrl =
        stableSource.imageUrl || currentSourceParams.sourceImageUrl || (typeof currentSourceArtifact?.url === "string" ? currentSourceArtifact.url : "");
      const nextImageWidth = stableSource.sourceImageWidth || currentSourceParams.sourceImageWidth || currentSourceArtifact?.width;
      const nextImageHeight = stableSource.sourceImageHeight || currentSourceParams.sourceImageHeight || currentSourceArtifact?.height;
      if (!nextImageUrl) {
        showNotice("这个图片节点还没有可发送到画布的图片。");
        return;
      }
      trackAssetObjectUrl(nextImageUrl);

      const node = createWorkflowNode(
        "image",
        getRedrawResultNodePosition(currentSourceNode, currentSourceParams),
        before.nodes.length
      );
      const artifactId = currentSourceParams.sourceImageArtifactId || stableSource.sourceImageArtifactId || `artifact-${node.id}-image-current`;
      const artifactLabel =
        currentSourceParams.sourceImageName || stableSource.sourceImageName || currentSourceArtifact?.label || currentSourceNode.data.title || "Image";
      const artifactMetadata: Record<string, unknown> = {
        ...(currentSourceArtifact?.metadata ?? {}),
      };
      if (currentSourceParams.sourceImageArtifactId) artifactMetadata.storage = "indexeddb";
      if (currentSourceParams.sourceKind) artifactMetadata.sourceKind = currentSourceParams.sourceKind;
      if (currentSourceParams.sourceId) artifactMetadata.sourceId = currentSourceParams.sourceId;
      if (currentSourceParams.sourcePrompt) artifactMetadata.sourcePrompt = currentSourceParams.sourcePrompt;
      if (currentSourceParams.sourceModelName) artifactMetadata.sourceModelName = currentSourceParams.sourceModelName;

      const artifact: WorkflowArtifact = {
        ...(currentSourceArtifact ?? {}),
        id: artifactId,
        kind: "image",
        label: artifactLabel,
        createdAt: currentSourceArtifact?.createdAt || new Date().toISOString(),
        sourceNodeId: node.id,
        sourceOutputId: "image",
        url: nextImageUrl,
        width: nextImageWidth,
        height: nextImageHeight,
        metadata: Object.keys(artifactMetadata).length > 0 ? artifactMetadata : undefined,
      };
      const nextParams: WorkflowImageParams = {
        ...(node.data.params as WorkflowImageParams),
        ...currentSourceParams,
        sourceImageUrl: nextImageUrl,
        sourceImageName: artifactLabel,
        sourceImageArtifactId: currentSourceParams.sourceImageArtifactId || stableSource.sourceImageArtifactId,
        sourceImageWidth: artifact.width,
        sourceImageHeight: artifact.height,
      };
      const nextNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: {
          ...node.data,
          status: "success",
          params: nextParams,
          artifacts: [artifact],
          outputs: updateNodeOutputArtifacts(node.data.outputs, "image", [artifact.id]),
        },
      };

      applyCanvasStateChange(
        "发送图片到画布",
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
      showNotice("已发送到画布。");
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, showNotice, stabilizeWorkflowImageNodeSource, trackAssetObjectUrl]
  );

  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      if (skipSelectionChangeAfterDragTimerRef.current !== null) {
        window.clearTimeout(skipSelectionChangeAfterDragTimerRef.current);
        skipSelectionChangeAfterDragTimerRef.current = null;
      }
      assetObjectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      assetObjectUrlsRef.current.clear();
    },
    []
  );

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
    [showNotice, trackAssetObjectUrl]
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
    [applyCanvasStateChange, getCurrentCanvasSnapshot, showNotice]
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
    [showNotice]
  );

  useEffect(() => {
    const handleNodeImageDownload = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string; artifactId?: string }>).detail;
      if (!detail?.nodeId) return;
      void downloadWorkflowNodeImage(detail.nodeId, detail.artifactId);
    };

    const handleNodeImagePreview = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      void openWorkflowNodeImagePreview(detail.nodeId);
    };

    const handleNodeImageSetPrimary = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string; artifactId?: string }>).detail;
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

  useEffect(() => {
    if (activeModal !== "assets") return;
    void refreshAssets();
  }, [activeModal, refreshAssets]);

  useEffect(() => {
    if (activeModal !== "history") return;
    void refreshHistory();
  }, [activeModal, refreshHistory]);

  const persistProjectDocumentToServer = useCallback(
    (
      targetProjectId: string,
      document: ReturnType<typeof createDocument>,
      manual: boolean,
      documentSignature = getWorkflowDocumentPersistenceSignature(document),
      serverDocument?: WorkflowDocument
    ) => {
      void saveProjectDocumentToServer(targetProjectId, document, undefined, { serverDocument }).then(
        () => {
          lastPersistedWorkflowDocumentSignatureRef.current = documentSignature;
          projectFileSaveNoticeShownRef.current = false;
        },
        (error) => {
          console.warn("[workflow-canvas] failed to save project file", error);
          if (manual || !projectFileSaveNoticeShownRef.current) {
            showNotice("项目文件保存失败，已保留浏览器备份。");
          }
          projectFileSaveNoticeShownRef.current = true;
        }
      );
    },
    [showNotice]
  );

  const saveWorkflow = useCallback(
    (manual = false) => {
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
    [createDocument, persistProjectDocumentToServer, projectId, showNotice]
  );

  useEffect(() => {
    let cancelled = false;
    restoredRef.current = false;
    lastPersistedWorkflowDocumentSignatureRef.current = null;
    const timer = window.setTimeout(() => {
      void (async () => {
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
          if (document && !cancelled) {
            const persistedDocumentSignature = getWorkflowDocumentPersistenceSignature(document);
            if (documentLoadedFromServer || !projectId) {
              lastPersistedWorkflowDocumentSignatureRef.current = persistedDocumentSignature;
            }
            const hydratedNodes = await hydrateWorkflowNodeAssets(document.nodes, trackAssetObjectUrl);
            if (cancelled) return;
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
            requestAnimationFrame(() => reactFlow.setViewport(document.viewport, { duration: 0 }));
          } else if (projectId && !cancelled) {
            const project = readCanvasProjectMeta(projectId);
            workflowIdRef.current = projectId;
            setWorkflowName(project?.name ?? "未命名项目");
            applyCanvasSnapshot(
              createCanvasSnapshotRef.current([], [], {
                selectedNodeId: null,
                selectedNodeIds: [],
                selectedEdgeIds: [],
              }, [], [])
            );
            setCanvasHistory(createCanvasHistoryState());
          }
        } finally {
          if (!cancelled) {
            restoredRef.current = true;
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
    persistProjectDocumentToServer,
    projectId,
    reactFlow,
    setWorkflowName,
    showNotice,
    trackAssetObjectUrl,
  ]);

  useEffect(() => {
    if (!restoredRef.current) return;
    const timer = window.setTimeout(() => saveWorkflow(false), 420);
    return () => window.clearTimeout(timer);
  }, [canvasAssetRefs, canvasGroups, canvasHistory, edges, nodes, saveWorkflow, workflowName]);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;

    const report = validateEdgeReferenceConsistency(nodes, edges);
    const signature = JSON.stringify({
      issueCount: report.issueCount,
      missingReferenceCount: report.missingReferenceCount,
      danglingReferenceCount: report.danglingReferenceCount,
      referenceWithoutEdgeCount: report.referenceWithoutEdgeCount,
      inputsMissingReferenceCount: report.inputsMissingReferenceCount,
      inputsWithoutReferenceCount: report.inputsWithoutReferenceCount,
      danglingInputSourceCount: report.danglingInputSourceCount,
      samples: report.samples,
    });

    if (edgeReferenceValidationSignatureRef.current === signature) return;
    edgeReferenceValidationSignatureRef.current = signature;

    if (report.issueCount > 0) {
      console.warn("[workflow-canvas:edge-reference-consistency]", report);
    }
  }, [edges, nodes]);

  const addNodeAtScreenPoint = useCallback(
    (kind: AddNodeMenuAction, screenPoint?: { x: number; y: number }, referenceSourceId?: string) => {
      const point = screenPoint ?? {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 190),
      };
      const position = reactFlow.screenToFlowPosition({ x: point.x, y: point.y });
      const before = getCurrentCanvasSnapshot();
      const currentNodes = before.nodes;
      let nextEdges = before.edges;
      const baseNode =
        kind === "detail-page-stitch"
          ? createLongImageStitchCanvasNode(position, currentNodes.length)
          : createWorkflowNode(kind, position, currentNodes.length);
      const sourceNode = referenceSourceId ? currentNodes.find((node) => node.id === referenceSourceId) : null;
      const sourceReference = sourceNode ? createWorkflowNodeReference(sourceNode) : null;
      const nodeWithReference = sourceReference ? upsertWorkflowNodeReference(baseNode, sourceReference) : baseNode;
      const nextNode: WorkflowCanvasNode = { ...nodeWithReference, selected: true };
      let nextNodes: WorkflowCanvasNode[] = [...currentNodes.map((node) => ({ ...node, selected: false })), nextNode];

      if (referenceSourceId) {
        const nextEdge: WorkflowCanvasEdge = {
          id: `edge-${referenceSourceId}-${nextNode.id}-${Date.now()}`,
          source: referenceSourceId,
          sourceHandle: "right",
          target: nextNode.id,
          targetHandle: "left",
          type: "workflow",
          animated: false,
        };
        nextEdges = addEdge(nextEdge, nextEdges);
        nextNodes = ensureReferenceForEdge(nextNodes, nextEdge);
      }

      applyCanvasStateChange(
        "新增节点",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: nextNode.id,
          selectedNodeIds: [nextNode.id],
          selectedEdgeIds: [],
        }),
        before
      );

      setAddMenuPosition(null);
      setReferenceMenu(null);
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, reactFlow]
  );

  const applyImageToNode = useCallback(
    (nodeId: string, image: UploadedWorkflowImage) => {
      const before = getCurrentCanvasSnapshot();
      const nextNodes = before.nodes.map((node): WorkflowCanvasNode => {
          if (node.id === nodeId && node.data.kind === "image") {
            const artifact = buildWorkflowImageArtifact(node, image);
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
                      imageArtifactId: image.sourceImageArtifactId,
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
    [applyCanvasStateChange, getCurrentCanvasSnapshot]
  );

  const addImageNodeFromUpload = useCallback(
    (image: UploadedWorkflowImage, screenPoint: { x: number; y: number }) => {
      const position = reactFlow.screenToFlowPosition(screenPoint);
      const before = getCurrentCanvasSnapshot();
      const node = createWorkflowNode("image", position, before.nodes.length);
      const artifact = buildWorkflowImageArtifact(node, image);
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
    [applyCanvasStateChange, getCurrentCanvasSnapshot, reactFlow]
  );

  const addImageNodesFromPaste = useCallback(
    (images: PreparedPastedWorkflowImage[], screenPoint: { x: number; y: number }) => {
      const readyImages = images.filter((image) => image.sourceImageUrl && image.status !== "error");
      if (readyImages.length === 0) return;

      const before = getCurrentCanvasSnapshot();
      const basePosition = reactFlow.screenToFlowPosition(screenPoint);
      const createdNodes: WorkflowCanvasNode[] = readyImages.map((image, index) => {
        const node = createWorkflowNode("image", {
          x: basePosition.x + (index % 4) * 36,
          y: basePosition.y + Math.floor(index / 4) * 36,
        }, before.nodes.length + index);
        const artifact = buildWorkflowImageArtifact(node, image);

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
              sourceImageArtifactId: image.sourceImageArtifactId,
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
    [applyCanvasStateChange, getCurrentCanvasSnapshot, reactFlow]
  );

  const prepareClipboardImageSource = useCallback(
    async (source: ClipboardImageSource): Promise<PreparedPastedWorkflowImage> => {
      if (source.kind === "file") {
        return readImageFile(source.file);
      }

      return readImageUrlForCanvas(source.url, source.fileName);
    },
    []
  );

  const getPasteScreenPoint = useCallback(() => {
    return lastCanvasPointerRef.current ?? {
      x: window.innerWidth / 2,
      y: Math.max(160, window.innerHeight / 2 - 80),
    };
  }, []);

  const insertClipboardImagesIntoCanvas = useCallback(
    async (sources: ClipboardImageSource[], screenPoint: { x: number; y: number }) => {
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

  const insertMediaNodeToCanvas = useCallback(
    (payload: MediaInsertPayload, screenPoint?: { x: number; y: number }) => {
      if (payload.mediaType !== "image") {
        showNotice("当前画布第一版先支持图片素材插入，视频和音频节点后续接入。");
        return false;
      }

      const point = screenPoint ?? {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 80),
      };
      const position = reactFlow.screenToFlowPosition(point);
      trackAssetObjectUrl(payload.url);
      const before = getCurrentCanvasSnapshot();
      const node = createWorkflowNode("image", position, before.nodes.length);
      const nextNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: {
          ...node.data,
          status: "ready",
          sourceType: payload.sourceType,
          sourceId: payload.sourceId,
          thumbnailUrl: payload.thumbnailUrl,
          params: {
            ...(node.data.params as WorkflowImageParams),
            sourceKind: payload.sourceType,
            sourceId: payload.sourceId,
            sourceLabel: payload.sourceLabel ?? payload.name,
            sourcePrompt: payload.sourcePrompt,
            sourceModelName: payload.sourceModelName,
            sourceImageUrl: payload.url,
            sourceImageName: payload.name,
            sourceImageWidth: payload.width,
            sourceImageHeight: payload.height,
          },
        },
      };

      applyCanvasStateChange(
        "插入素材节点",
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
      window.requestAnimationFrame(() => {
        reactFlow.setCenter(position.x + 180, position.y + 120, {
          zoom: Math.min(Math.max(reactFlow.getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      return true;
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, reactFlow, showNotice, trackAssetObjectUrl]
  );

  const createCodexGeneratingImagePlaceholder = useCallback(
    (event: CodexSidecarGenerationStartedEvent) => {
      const before = getCurrentCanvasSnapshot();
      const existingNode = findCodexPlaceholderNode(before, event.placeholderId);
      if (existingNode) return { nodeId: existingNode.id };

      const point = {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 80),
      };
      const fallbackPosition = reactFlow.screenToFlowPosition(point);
      const sourceNodeId = pendingCodexReferenceNodeIdsRef.current.find((nodeId) => {
        const candidate = before.nodes.find((currentNode) => currentNode.id === nodeId);
        return candidate?.data.kind === "image";
      });
      const sourceNode = sourceNodeId ? before.nodes.find((currentNode) => currentNode.id === sourceNodeId) : undefined;
      const position = getCodexResultNodePosition(sourceNode, fallbackPosition, before.nodes);
      const node = createWorkflowNode("image", position, before.nodes.length);
      const startedAt = new Date().toISOString();
      const runningHistoryEntry: WorkflowNodeRunHistoryEntry = {
        id: `codex-${event.placeholderId}`,
        status: "running",
        startedAt,
        inputArtifactIds: [],
        outputArtifactIds: [],
        message: "Codex 图片生成中",
      };
      const runningNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: {
          ...node.data,
          title: "Codex Image",
          eyebrow: "Codex CLI",
          status: "running",
          runningStartedAt: startedAt,
          canCancelGeneration: false,
          params: {
            ...(node.data.params as WorkflowImageParams),
            sourceKind: "generated",
            sourceId: event.placeholderId,
            sourceLabel: "Codex Image",
            sourcePrompt: "",
            sourceModelName: "Codex CLI",
            sourceImageName: "Codex Image",
            sourceImageWidth: event.w,
            sourceImageHeight: event.h,
          },
          history: [runningHistoryEntry],
          sourceNodeId: sourceNode?.id,
          codexPlaceholderId: event.placeholderId,
          error: undefined,
        },
      };
      const edge: WorkflowCanvasEdge | null = sourceNode
        ? {
            id: `edge-${sourceNode.id}-${runningNode.id}-${Date.now()}`,
            source: sourceNode.id,
            sourceHandle: "right",
            target: runningNode.id,
            targetHandle: "left",
            type: "workflow",
            animated: false,
          }
        : null;
      const nextEdges = edge ? addEdge(edge, before.edges) : before.edges;
      const nextNodes = edge
        ? ensureReferenceForEdge(
            [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), runningNode],
            edge
          )
        : [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), runningNode];

      codexGenerationBeforeSnapshotByPlaceholderRef.current.set(event.placeholderId, before);
      applyCanvasSnapshot(
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: runningNode.id,
          selectedNodeIds: [runningNode.id],
          selectedEdgeIds: [],
        })
      );
      setAddMenuPosition(null);
      setReferenceMenu(null);
      window.requestAnimationFrame(() => {
        reactFlow.setCenter(position.x + 180, position.y + 120, {
          zoom: Math.min(Math.max(reactFlow.getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      return { nodeId: runningNode.id };
    },
    [applyCanvasSnapshot, getCurrentCanvasSnapshot, reactFlow]
  );

  const insertCodexGeneratedImageToCanvas = useCallback(
    async (event: CodexSidecarGeneratedImageEvent) => {
      if (!isFinalCodexCanvasImageEvent(event)) return undefined;

      const importStartedAt = codexDiagnosticNow();
      logCodexDiagnostic(event.diagnosticTraceId, "canvas.codex_image.import_start", {
        source: event.source,
        hasSavedPath: Boolean(event.savedPath),
        hasResult: Boolean(event.result),
        placeholderId: event.placeholderId,
      });
      const targetProjectId = projectId ?? workflowIdRef.current ?? DEFAULT_CANVAS_ID;
      const loadedImage = await loadCodexGeneratedImage(targetProjectId, event);
      const dimensions: { width?: number; height?: number } = await readImageDimensions(loadedImage.dataUrl).catch(() => ({}));
      let displayUrl = loadedImage.dataUrl;
      let artifactId: string | undefined;
      let stableImage: StableWorkflowImageUploadResult | null = null;

      try {
        const generatedBlob = await fetch(loadedImage.dataUrl).then((response) => response.blob());
        stableImage = await uploadWorkflowStableImageSource(generatedBlob, loadedImage.fileName);
        displayUrl = stableImage.imageUrl;
      } catch {
        try {
          const asset = await storeWorkflowImageUrl(loadedImage.dataUrl, loadedImage.fileName, dimensions, "generated");
          displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(asset));
          artifactId = asset.id;
        } catch {
          displayUrl = loadedImage.dataUrl;
        }
      }

      const before = getCurrentCanvasSnapshot();
      const placeholderNode = findCodexPlaceholderNode(before, event.placeholderId);
      const point = {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 80),
      };
      const fallbackPosition = reactFlow.screenToFlowPosition(point);
      const pendingSourceNodeId = pendingCodexReferenceNodeIdsRef.current.find((nodeId) => {
        const candidate = before.nodes.find((currentNode) => currentNode.id === nodeId);
        return candidate?.data.kind === "image";
      });
      const sourceNodeId =
        (typeof placeholderNode?.data.sourceNodeId === "string" ? placeholderNode.data.sourceNodeId : undefined) ?? pendingSourceNodeId;
      const sourceNode = sourceNodeId ? before.nodes.find((currentNode) => currentNode.id === sourceNodeId) : undefined;
      const position = placeholderNode?.position ?? getCodexResultNodePosition(sourceNode, fallbackPosition, before.nodes);
      const node = placeholderNode ?? createWorkflowNode("image", position, before.nodes.length);
      const now = new Date().toISOString();
      const imageArtifactId = artifactId || `artifact-${node.id}-image-current`;
      const caption = event.caption?.trim() || "";
      const codexRunId = event.placeholderId ? `codex-${event.placeholderId}` : `codex-${node.id}`;
      const imageWidth = getStableWorkflowImageDimension(stableImage, dimensions, "width");
      const imageHeight = getStableWorkflowImageDimension(stableImage, dimensions, "height");
      const artifact: WorkflowArtifact = {
        id: imageArtifactId,
        kind: "image",
        label: loadedImage.fileName,
        createdAt: now,
        sourceNodeId: node.id,
        sourceOutputId: "image",
        url: displayUrl,
        width: imageWidth,
        height: imageHeight,
        metadata: {
          storage: stableImage?.mediaRef ? "asset-media" : artifactId ? "indexeddb" : "data-url",
          ...(stableImage?.mediaRef ? { mediaRef: stableImage.mediaRef } : {}),
          ...(stableImage?.thumbnailUrl ? { thumbnailUrl: stableImage.thumbnailUrl } : {}),
          ...(stableImage?.thumbnailRef ? { thumbnailRef: stableImage.thumbnailRef } : {}),
          ...(stableImage?.previewUrl ? { previewUrl: stableImage.previewUrl } : {}),
          ...(stableImage?.mimeType ? { mimeType: stableImage.mimeType } : {}),
          ...(stableImage?.sizeBytes ? { sizeBytes: stableImage.sizeBytes } : {}),
          sourceKind: "generated",
          sourcePrompt: caption || undefined,
          sourceModelName: "Codex CLI",
          codexPlaceholderId: event.placeholderId ?? undefined,
          codexSourceNodeId: sourceNode?.id,
        },
      };
      const nextNode: WorkflowCanvasNode = {
        ...node,
        position,
        selected: true,
        data: {
          ...node.data,
          title: "Codex Image",
          eyebrow: "Codex CLI",
          status: "success",
          runningStartedAt: undefined,
          canCancelGeneration: false,
          thumbnailUrl: stableImage?.thumbnailUrl ?? node.data.thumbnailUrl,
          params: {
            ...(node.data.params as WorkflowImageParams),
            sourceKind: "generated",
            sourceId: event.placeholderId ?? imageArtifactId,
            sourceLabel: loadedImage.fileName,
            sourcePrompt: caption,
            sourceModelName: "Codex CLI",
            sourceImageUrl: displayUrl,
            sourceImageName: loadedImage.fileName,
            sourceImageArtifactId: artifactId ?? imageArtifactId,
            sourceImageWidth: imageWidth,
            sourceImageHeight: imageHeight,
            displayImageWidth: undefined,
            displayImageHeight: undefined,
          },
          artifacts: upsertNodeArtifact(node.data.artifacts ?? [], artifact),
          history: upsertNodeHistoryEntry(node.data.history ?? [], {
            id: codexRunId,
            status: "success",
            startedAt:
              typeof node.data.runningStartedAt === "string" && node.data.runningStartedAt
                ? node.data.runningStartedAt
                : now,
            completedAt: now,
            inputArtifactIds: [],
            outputArtifactIds: [artifact.id],
            message: "Codex 图片生成完成",
          }),
          outputs: updateNodeOutputArtifacts(node.data.outputs, "image", [artifact.id]),
          sourceNodeId: sourceNode?.id,
          codexPlaceholderId: event.placeholderId ?? undefined,
          error: undefined,
        },
      };
      const edgeAlreadyExists = sourceNode ? before.edges.some((edge) => edge.source === sourceNode.id && edge.target === nextNode.id) : false;
      const edge: WorkflowCanvasEdge | null = sourceNode && !edgeAlreadyExists
        ? {
            id: `edge-${sourceNode.id}-${nextNode.id}-${Date.now()}`,
            source: sourceNode.id,
            sourceHandle: "right",
            target: nextNode.id,
            targetHandle: "left",
            type: "workflow",
            animated: false,
          }
        : null;
      const nextEdges = edge ? addEdge(edge, before.edges) : before.edges;
      const hasExistingNode = before.nodes.some((currentNode) => currentNode.id === nextNode.id);
      const rawNextNodes = hasExistingNode
        ? before.nodes.map((currentNode): WorkflowCanvasNode => (currentNode.id === nextNode.id ? nextNode : { ...currentNode, selected: false }))
        : [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), nextNode];
      const nextNodes = edge ? ensureReferenceForEdge(rawNextNodes, edge) : rawNextNodes;
      void historyService
        .createHistoryItem({
          canvasId: activeCanvasId,
          mediaType: "image",
          status: "success",
          source: sourceNode ? "image_to_image" : "text_to_image",
          title: loadedImage.fileName || "Codex Image",
          url: loadedImage.dataUrl,
          thumbnailUrl: loadedImage.dataUrl,
          previewUrl: loadedImage.dataUrl,
          nodeId: nextNode.id,
          runId: codexRunId,
          assetId: artifactId ?? null,
          prompt: caption || undefined,
          modelName: "Codex CLI",
          params: {
            source: "codex-sidecar",
            sourceNodeId: sourceNode?.id,
            resultNodeId: nextNode.id,
            outputArtifactId: artifact.id,
            codexPlaceholderId: event.placeholderId ?? undefined,
            storage: stableImage?.mediaRef ? "asset-media" : artifactId ? "indexeddb" : "data-url",
          },
          width: imageWidth,
          height: imageHeight,
        })
        .catch(() => undefined)
        .finally(() => {
          historyListCacheRef.current.clear();
          if (activeModal === "history") void refreshHistory({ force: true });
        });
      const historyBefore =
        event.placeholderId ? codexGenerationBeforeSnapshotByPlaceholderRef.current.get(event.placeholderId) ?? before : before;
      if (event.placeholderId) codexGenerationBeforeSnapshotByPlaceholderRef.current.delete(event.placeholderId);

      applyCanvasStateChange(
        "Codex 生成图片",
        createCanvasSnapshotRef.current(
          nextNodes,
          nextEdges,
          {
            selectedNodeId: nextNode.id,
            selectedNodeIds: [nextNode.id],
            selectedEdgeIds: [],
          }
        ),
        historyBefore
      );
      setAddMenuPosition(null);
      setReferenceMenu(null);
      window.requestAnimationFrame(() => {
        reactFlow.setCenter(position.x + 180, position.y + 120, {
          zoom: Math.min(Math.max(reactFlow.getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      showNotice("Codex 生成图片已放到画布。");
      logCodexDiagnosticDuration(event.diagnosticTraceId, "canvas.codex_image.canvas_ready", importStartedAt, {
        nodeId: nextNode.id,
        storage: stableImage?.mediaRef ? "asset-media" : artifactId ? "indexeddb" : "data-url",
        width: imageWidth,
        height: imageHeight,
      });
      return {
        imageUrl: displayUrl,
        imageName: loadedImage.fileName,
        nodeId: nextNode.id,
        artifactId: artifactId ?? imageArtifactId,
      };
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      getCurrentCanvasSnapshot,
      projectId,
      reactFlow,
      refreshHistory,
      showNotice,
      trackAssetObjectUrl,
    ]
  );

  const runCodexApiImageGeneration = useCallback(
    async (request: CodexApiImageGenerationRequest) => {
      const prompt = request.prompt.trim();
      if (!prompt) throw new Error("Codex API 出图缺少提示词。");
      const runId = request.runId || `codex-api-${request.placeholderId}`;
      const runStartedAt = Date.now();
      logCodexDiagnostic(request.diagnosticTraceId, "canvas.api_image.start", {
        runId,
        placeholderId: request.placeholderId,
        promptLength: prompt.length,
        attachmentCount: request.attachments?.length ?? 0,
        imageAttachmentCount: request.attachments?.filter((attachment) => attachment.type === "image").length ?? 0,
      });

      try {
        const settings = request.imageGenerationSettings ?? {};
        const modelName = typeof settings.model === "string" && settings.model.trim() ? settings.model.trim() : "gpt-image-2";
        const aspectRatio = typeof settings.aspectRatio === "string" && settings.aspectRatio.includes(":") ? settings.aspectRatio : "1:1";
        const resolution = settings.resolution ?? "1k";
        const quality = settings.quality ?? "medium";
        const count = getImageCountForRequest(settings.multiplier ?? "1x");
        const imageAttachments = (request.attachments ?? []).filter((attachment) => attachment.type === "image");
        const selectedAttachments =
          request.referenceImageIndexes && request.referenceImageIndexes.length > 0
            ? request.referenceImageIndexes.flatMap((index) => imageAttachments[index - 1] ?? [])
            : imageAttachments;
        const referenceImageUrls = selectedAttachments
          .map((attachment) => (typeof attachment.imageUrl === "string" ? attachment.imageUrl.trim() : ""))
          .filter((url): url is string => Boolean(url));
        const modelImageUrls = await Promise.all(referenceImageUrls.map((url) => resolveModelImageUrl(url)));
        const requestPreparedAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.prepared", runStartedAt, {
          runId,
          mode: modelImageUrls.length > 0 ? "image_to_image" : "text_to_image",
          referenceImages: modelImageUrls.length,
          count,
          ratio: aspectRatio,
          resolution,
          model: getImageModelId(modelName),
        });
        console.info("[codex-api-image] request prepared", {
          runId,
          mode: modelImageUrls.length > 0 ? "image_to_image" : "text_to_image",
          count,
          ratio: aspectRatio,
          resolution,
          model: getImageModelId(modelName),
          prepareMs: requestPreparedAt - runStartedAt,
        });

        const response = await fetch("/api/ai/image", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: request.signal,
          body: JSON.stringify({
            prompt,
            ratio: aspectRatio,
            resolution,
            quality,
            count,
            imageUrls: modelImageUrls,
            model: getImageModelId(modelName),
            modelConfigId: getImageModelConfigId(modelName),
          }),
        });
        const apiRespondedAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.api_responded", requestPreparedAt, {
          runId,
          ok: response.ok,
          status: response.status,
        });
        const payload = (await response.json().catch(() => ({}))) as { images?: Array<{ url?: unknown; metadata?: unknown }>; error?: unknown };
        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "API 出图失败。");
        }

        const generatedImageUrls = Array.from(
          new Set(
            payload.images
              ?.map((image) => image.url)
              .filter((url): url is string => typeof url === "string" && url.trim().length > 0)
              .map((url) => url.trim()) ?? []
          )
        );
        if (generatedImageUrls.length === 0) throw new Error("API 出图没有返回可用图片。");

        const generatedAt = Date.now();
        const generatedResults = await Promise.all(
          generatedImageUrls.map(async (url, index) => {
            const imageName = generatedImageUrls.length > 1 ? `codex-api-${generatedAt}-${index + 1}.png` : `codex-api-${generatedAt}.png`;
            const dimensions: { width?: number; height?: number } = await readImageDimensions(url).catch(() => ({}));
            let displayUrl = url;
            let artifactId: string | undefined;
            let stableImage: StableWorkflowImageUploadResult | null = null;

          try {
            const generatedBlob = await fetch(url, { signal: request.signal }).then((blobResponse) => blobResponse.blob());
            stableImage = await uploadWorkflowStableImageSource(generatedBlob, imageName);
            displayUrl = stableImage.imageUrl;
          } catch {
            try {
              const asset = await storeWorkflowImageUrl(url, imageName, dimensions, "generated");
              displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(asset));
              artifactId = asset.id;
            } catch {
              displayUrl = url;
            }
          }

          const imageWidth = getStableWorkflowImageDimension(stableImage, dimensions, "width");
          const imageHeight = getStableWorkflowImageDimension(stableImage, dimensions, "height");
          const imageArtifactId = artifactId || `artifact-${request.placeholderId}-api-image-${index + 1}`;
          const artifact: WorkflowArtifact = {
            id: imageArtifactId,
            kind: "image",
            label: imageName,
            createdAt: new Date().toISOString(),
            sourceNodeId: request.placeholderId,
            sourceOutputId: "image",
            url: displayUrl,
            width: imageWidth,
            height: imageHeight,
            metadata: {
              storage: stableImage?.mediaRef ? "asset-media" : artifactId ? "indexeddb" : "url",
              ...(stableImage?.mediaRef ? { mediaRef: stableImage.mediaRef } : {}),
              ...(stableImage?.thumbnailUrl ? { thumbnailUrl: stableImage.thumbnailUrl } : {}),
              ...(stableImage?.thumbnailRef ? { thumbnailRef: stableImage.thumbnailRef } : {}),
              ...(stableImage?.previewUrl ? { previewUrl: stableImage.previewUrl } : {}),
              ...(stableImage?.mimeType ? { mimeType: stableImage.mimeType } : {}),
              ...(stableImage?.sizeBytes ? { sizeBytes: stableImage.sizeBytes } : {}),
              sourceKind: "generated",
              sourcePrompt: prompt,
              sourceModelName: modelName,
              codexPlaceholderId: request.placeholderId,
              apiImageMode: true,
              batchIndex: index + 1,
              batchCount: generatedImageUrls.length,
            },
          };

            return {
              sourceUrl: url,
              displayUrl,
              imageName,
              imageArtifactId,
              dimensions: { width: imageWidth, height: imageHeight },
              artifact,
              stableImage,
            };
          })
        );
        const assetsReadyAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.assets_ready", apiRespondedAt, {
          runId,
          images: generatedResults.length,
        });

      const firstGeneratedResult = generatedResults[0];
      if (!firstGeneratedResult) throw new Error("API 出图没有返回可用图片。");

      const before = getCurrentCanvasSnapshot();
      const placeholderNode = findCodexPlaceholderNode(before, request.placeholderId);
      if (!placeholderNode || placeholderNode.data.kind !== "image") {
        throw new Error("API 出图占位节点已不存在。");
      }

      const now = new Date().toISOString();
      const outputArtifactIds = generatedResults.map((result) => result.artifact.id);
      const nextNode: WorkflowCanvasNode = {
        ...placeholderNode,
        selected: true,
        data: {
          ...placeholderNode.data,
          title: "Codex Image",
          eyebrow: "API Image",
          status: "success",
          runningStartedAt: undefined,
          canCancelGeneration: false,
          thumbnailUrl: firstGeneratedResult.stableImage?.thumbnailUrl ?? placeholderNode.data.thumbnailUrl,
          params: {
            ...(placeholderNode.data.params as WorkflowImageParams),
            sourceKind: "generated",
            sourceId: request.placeholderId,
            sourceLabel: firstGeneratedResult.imageName,
            sourcePrompt: prompt,
            sourceModelName: modelName,
            sourceImageUrl: firstGeneratedResult.displayUrl,
            sourceImageName: firstGeneratedResult.imageName,
            sourceImageArtifactId: firstGeneratedResult.imageArtifactId,
            sourceImageWidth: firstGeneratedResult.dimensions.width,
            sourceImageHeight: firstGeneratedResult.dimensions.height,
            model: modelName,
            aspectRatio,
            quality,
            resolution,
            multiplier: settings.multiplier ?? "1x",
            displayImageWidth: undefined,
            displayImageHeight: undefined,
          },
          artifacts: generatedResults.reduce(
            (artifacts, result) => upsertNodeArtifact(artifacts, result.artifact),
            placeholderNode.data.artifacts ?? []
          ),
          history: upsertNodeHistoryEntry(placeholderNode.data.history ?? [], {
            id: runId,
            status: "success",
            startedAt:
              typeof placeholderNode.data.runningStartedAt === "string" && placeholderNode.data.runningStartedAt
                ? placeholderNode.data.runningStartedAt
                : now,
            completedAt: now,
            inputArtifactIds: [],
            outputArtifactIds,
            message: generatedResults.length > 1 ? `API 出图完成，共 ${generatedResults.length} 张` : "API 出图完成",
          }),
          outputs: updateNodeOutputArtifacts(placeholderNode.data.outputs, "image", outputArtifactIds),
          codexPlaceholderId: request.placeholderId,
          error: undefined,
        },
      };
      const nextNodes = before.nodes.map((currentNode): WorkflowCanvasNode =>
        currentNode.id === nextNode.id ? nextNode : { ...currentNode, selected: false }
      );
      const historyBefore = codexGenerationBeforeSnapshotByPlaceholderRef.current.get(request.placeholderId) ?? before;
      codexGenerationBeforeSnapshotByPlaceholderRef.current.delete(request.placeholderId);

      applyCanvasStateChange(
        "Codex API 出图",
        createCanvasSnapshotRef.current(nextNodes, before.edges, {
          selectedNodeId: nextNode.id,
          selectedNodeIds: [nextNode.id],
          selectedEdgeIds: [],
        }),
        historyBefore
      );

      await Promise.all(
        generatedResults.map((result, index) =>
          historyService.createHistoryItem({
            canvasId: activeCanvasId,
            mediaType: "image",
            status: "success",
            source: modelImageUrls.length > 0 ? "image_to_image" : "text_to_image",
            title: generatedResults.length > 1 ? `${result.imageName} ${index + 1}` : result.imageName,
            url: result.sourceUrl,
            thumbnailUrl: result.sourceUrl,
            previewUrl: result.sourceUrl,
            nodeId: nextNode.id,
            runId,
            assetId: result.imageArtifactId ?? null,
            prompt,
            modelName,
            params: {
              source: "codex-api-image",
              resultNodeId: nextNode.id,
              outputArtifactId: result.artifact.id,
              codexPlaceholderId: request.placeholderId,
              aspectRatio,
              quality,
              resolution,
              multiplier: settings.multiplier ?? "1x",
              modelConfigId: getImageModelConfigId(modelName),
            },
            width: result.dimensions.width,
            height: result.dimensions.height,
          })
        )
      ).catch(() => undefined);
      historyListCacheRef.current.clear();
      if (activeModal === "history") void refreshHistory({ force: true });
      const canvasReadyAt = Date.now();
      logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.canvas_ready", runStartedAt, {
        runId,
        images: generatedResults.length,
        apiElapsedMs: apiRespondedAt - requestPreparedAt,
        assetElapsedMs: assetsReadyAt - apiRespondedAt,
        canvasElapsedMs: canvasReadyAt - assetsReadyAt,
      });

      setAddMenuPosition(null);
      setReferenceMenu(null);
      window.requestAnimationFrame(() => {
        reactFlow.setCenter(nextNode.position.x + 180, nextNode.position.y + 120, {
          zoom: Math.min(Math.max(reactFlow.getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      showNotice("Codex API 出图已放到画布。");
      console.info("[codex-api-image] timing", {
        runId,
        apiMs: apiRespondedAt - requestPreparedAt,
        assetMs: assetsReadyAt - apiRespondedAt,
        canvasMs: canvasReadyAt - assetsReadyAt,
        totalMs: canvasReadyAt - runStartedAt,
        returnedCount: generatedResults.length,
      });
      return {
        imageUrl: firstGeneratedResult.displayUrl,
        imageName: firstGeneratedResult.imageName,
        nodeId: nextNode.id,
        artifactId: firstGeneratedResult.imageArtifactId,
      };
      } catch (error) {
        const cancelled = request.signal?.aborted || isCancelledGenerationError(error);
        const message = cancelled ? "API 出图已取消。" : normalizeWorkflowRunErrorMessage(error, "API 出图失败。");
        const completedAt = new Date().toISOString();
        console.info("[codex-api-image] failed", {
          runId,
          status: cancelled ? "cancelled" : "failed",
          totalMs: Date.now() - runStartedAt,
        });
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.failed", runStartedAt, {
          runId,
          status: cancelled ? "cancelled" : "failed",
          error: message,
        });
        setNodes((current) =>
          current.map((currentNode) => {
            if (currentNode.data.kind !== "image" || getCodexPlaceholderIdFromNode(currentNode) !== request.placeholderId) return currentNode;
            return {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: cancelled ? getImageNodeRestingStatus(currentNode) : "error",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                  id: runId,
                  status: cancelled ? "cancelled" : "error",
                  startedAt:
                    typeof currentNode.data.runningStartedAt === "string" && currentNode.data.runningStartedAt
                      ? currentNode.data.runningStartedAt
                      : completedAt,
                  completedAt,
                  inputArtifactIds: [],
                  outputArtifactIds: [],
                  message,
                }),
                error: cancelled
                  ? undefined
                  : {
                      message,
                      code: "codex_api_image_failed",
                      at: completedAt,
                    },
              },
            };
          })
        );
        if (!cancelled) showNotice(message);
        throw error;
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      getCurrentCanvasSnapshot,
      reactFlow,
      refreshHistory,
      setNodes,
      showNotice,
      trackAssetObjectUrl,
    ]
  );

  const loadImageFile = useCallback(
    async (file: File, screenPoint: { x: number; y: number }, targetNodeId?: string | null) => {
      if (!isImageFile(file)) {
        showNotice("请选择图片文件。");
        return;
      }

      try {
        const image = await readImageFile(file);
        const targetNode = targetNodeId ? nodes.find((node) => node.id === targetNodeId) : null;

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
    [addImageNodeFromUpload, applyImageToNode, nodes, showNotice]
  );

  const openSelectedImagePicker = useCallback(() => {
    if (!selectedNode || selectedNode.data.kind !== "image") return;
    pendingImageTargetRef.current = selectedNode.id;
    imageInputRef.current?.click();
  }, [selectedNode]);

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

  const onCanvasDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasImageFileTransfer(event.dataTransfer) && !hasAssetDragTransfer(event.dataTransfer)) return;

    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }, []);

  const onCanvasDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      const assetPayload = readAssetDragPayload(event.dataTransfer);
      if (assetPayload) {
        event.preventDefault();
        event.stopPropagation();
        const inserted = insertMediaNodeToCanvas(
          {
            sourceType: "asset",
            sourceId: assetPayload.assetId,
            mediaType: assetPayload.mediaType === "image" || assetPayload.mediaType === "video" || assetPayload.mediaType === "audio" ? assetPayload.mediaType : "image",
            url: assetPayload.url,
            thumbnailUrl: assetPayload.thumbnailUrl,
            name: assetPayload.name,
            width: assetPayload.width,
            height: assetPayload.height,
          },
          { x: event.clientX, y: event.clientY }
        );
        if (inserted) {
          void assetService.recordUse(assetPayload.assetId, activeCanvasId, "drag_to_canvas").then(() => {
            assetListCacheRef.current.clear();
            return refreshAssets({ force: true });
          });
          showNotice("资产已添加到画布，并已自动选中。");
        }
        return;
      }

      const file = getFirstImageFile(event.dataTransfer.files);
      if (!file) return;

      event.preventDefault();
      event.stopPropagation();
      void loadImageFile(file, { x: event.clientX, y: event.clientY }, getNodeIdFromEventTarget(event.target));
    },
    [activeCanvasId, insertMediaNodeToCanvas, loadImageFile, refreshAssets, showNotice]
  );

  const onCanvasPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLElement)) return;
    if (!event.target.closest(".react-flow")) return;
    if (isEditableEventTarget(event.target)) return;

    lastCanvasPointerRef.current = {
      x: event.clientX,
      y: event.clientY,
    };
  }, []);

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
    [activeModal, getPasteScreenPoint, insertClipboardImagesIntoCanvas, showNotice]
  );

  useEffect(() => {
    window.addEventListener("paste", handleCanvasPaste);
    return () => window.removeEventListener("paste", handleCanvasPaste);
  }, [handleCanvasPaste]);

  const useAssetOnCanvas = useCallback(
    (asset: Asset) => {
      if (asset.mediaType !== "image" && asset.mediaType !== "video" && asset.mediaType !== "audio") {
        showNotice("这个资产类型暂时不能直接放入画布。");
        return;
      }

      const inserted = insertMediaNodeToCanvas({
        sourceType: "asset",
        sourceId: asset.id,
        mediaType: asset.mediaType,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        name: asset.name,
        width: asset.width,
        height: asset.height,
        sourceLabel: asset.name,
        sourcePrompt: typeof asset.metadata?.prompt === "string" ? asset.metadata.prompt : undefined,
        sourceModelName: typeof asset.metadata?.modelName === "string" ? asset.metadata.modelName : undefined,
      });
      if (!inserted) return;
      void assetService.recordUse(asset.id, activeCanvasId, "click_use").then(() => {
        assetListCacheRef.current.clear();
        return refreshAssets({ force: true });
      });
      setActiveModal(null);
      showNotice("资产已添加到画布，并已自动选中。");
    },
    [activeCanvasId, insertMediaNodeToCanvas, refreshAssets, showNotice]
  );

  const deleteAsset = useCallback(
    (asset: Asset) => {
      void assetService.deleteAsset(asset.id).then(() => {
        assetListCacheRef.current.clear();
        setCanvasAssetRefs((current) => {
          const nextRefs = current.filter((ref) => ref.assetId !== asset.id);
          canvasAssetRefsRef.current = nextRefs;
          return nextRefs;
        });
        void refreshAssets({ force: true });
        showNotice("资产已删除。");
      });
    },
    [refreshAssets, showNotice]
  );

  const uploadAsset = useCallback(
    async (file: File) => {
      try {
        await assetService.uploadAsset(file, assetCategory);
        assetListCacheRef.current.clear();
        await refreshAssets({ force: true });
        showNotice("素材已上传到我的资产。");
      } catch {
        showNotice("上传失败，请换一个文件再试。");
      }
    },
    [assetCategory, refreshAssets, showNotice]
  );

  const startAssetDrag = useCallback((asset: Asset, event: DragEvent<HTMLElement>) => {
    const payload: AssetDragPayload = {
      type: "asset",
      assetId: asset.id,
      mediaType: asset.mediaType,
      url: asset.url,
      thumbnailUrl: asset.thumbnailUrl,
      name: asset.name,
      width: asset.width,
      height: asset.height,
    };
    event.dataTransfer.setData(ASSET_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "copy";
  }, []);

  const useHistoryItemOnCanvas = useCallback(
    (item: HistoryItem) => {
      if (!item.url) {
        showNotice("这条历史还没有可用结果。");
        return;
      }

      const inserted = insertMediaNodeToCanvas({
        sourceType: "history",
        sourceId: item.id,
        mediaType: item.mediaType,
        url: item.url,
        thumbnailUrl: item.thumbnailUrl,
        name: item.title,
        width: item.width,
        height: item.height,
        sourceLabel: item.title,
        sourcePrompt: item.prompt,
        sourceModelName: item.modelName,
      });
      if (!inserted) return;
      void historyService.recordUse(item.id, activeCanvasId);
      showNotice("历史结果已添加到画布，并已自动选中。");
    },
    [activeCanvasId, insertMediaNodeToCanvas, showNotice]
  );

  const deleteHistoryItem = useCallback(
    (item: HistoryItem) => {
      void historyService.deleteHistoryItem(item.id).then(() => {
        historyListCacheRef.current.clear();
        void refreshHistory({ force: true });
        setSelectedHistoryIds((current) => current.filter((id) => id !== item.id));
        showNotice("历史记录已删除。");
      });
    },
    [refreshHistory, showNotice]
  );

  const saveHistoryItemToAsset = useCallback(
    async (item: HistoryItem) => {
      await historyService.saveToAsset(item.id);
      historyListCacheRef.current.clear();
      assetListCacheRef.current.clear();
      await refreshHistory({ force: true });
      await refreshAssets({ force: true });
      showNotice("历史结果已保存到我的资产。");
    },
    [refreshAssets, refreshHistory, showNotice]
  );

  const batchDeleteHistory = useCallback(() => {
    if (selectedHistoryIds.length === 0) return;
    void historyService.batchDelete(selectedHistoryIds).then(() => {
      setSelectedHistoryIds([]);
      setHistoryBatchMode(false);
      historyListCacheRef.current.clear();
      void refreshHistory({ force: true });
      showNotice("已批量删除历史记录。");
    });
  }, [refreshHistory, selectedHistoryIds, showNotice]);

  const selectAllVisibleHistory = useCallback(() => {
    setSelectedHistoryIds(historyItems.map((item) => item.id));
  }, [historyItems]);

  const invertVisibleHistorySelection = useCallback(() => {
    setSelectedHistoryIds((current) => {
      const selected = new Set(current);
      return historyItems.flatMap((item) => (selected.has(item.id) ? [] : [item.id]));
    });
  }, [historyItems]);

  const batchDownloadHistory = useCallback(() => {
    const selected = new Set(selectedHistoryIds);
    const downloadableItems = historyItems.filter((item) => selected.has(item.id) && item.status === "success" && item.url);
    if (downloadableItems.length === 0) {
      showNotice("选中的历史里没有可下载结果。");
      return;
    }

    downloadableItems.forEach((item, index) => {
      window.setTimeout(() => {
        const link = document.createElement("a");
        link.href = item.url ?? "";
        link.download = item.title;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }, index * 120);
    });
    showNotice(`已开始下载 ${downloadableItems.length} 个历史结果。`);
  }, [historyItems, selectedHistoryIds, showNotice]);

  const batchSaveHistoryToAssets = useCallback(async () => {
    if (selectedHistoryIds.length === 0) return;
    const selected = new Set(selectedHistoryIds);
    const saveableIds = historyItems.filter((item) => selected.has(item.id) && item.status === "success" && item.url).map((item) => item.id);
    if (saveableIds.length === 0) {
      showNotice("选中的历史里没有可保存结果。");
      return;
    }

    const assets = await historyService.batchSaveToAssets(saveableIds);
    historyListCacheRef.current.clear();
    assetListCacheRef.current.clear();
    await refreshHistory({ force: true });
    await refreshAssets({ force: true });
    setSelectedHistoryIds([]);
    showNotice(`已保存 ${assets.length} 个历史结果到资产库。`);
  }, [historyItems, refreshAssets, refreshHistory, selectedHistoryIds, showNotice]);

  const setHistoryZoomLevel = useCallback((zoom: number) => {
    setHistoryZoom(zoom);
    localStorage.setItem("minai.workflow.history.zoom", String(zoom));
  }, []);

  const connectExistingNodes = useCallback(
    (sourceNodeId: string, targetNodeId: string) => {
      const before = getCurrentCanvasSnapshot();
      if (sourceNodeId === targetNodeId) return false;
      if (!before.nodes.some((node) => node.id === sourceNodeId) || !before.nodes.some((node) => node.id === targetNodeId)) return false;

      const nextEdge: WorkflowCanvasEdge = {
        id: `edge-${sourceNodeId}-${targetNodeId}-${Date.now()}`,
        source: sourceNodeId,
        sourceHandle: "right",
        target: targetNodeId,
        targetHandle: "left",
        type: "workflow",
        animated: false,
      };
      const nextEdges = addEdge(nextEdge, before.edges);
      const nextNodes = ensureReferenceForEdge(before.nodes, nextEdge);

      applyCanvasStateChange(
        "新增连线",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, before.selection),
        before
      );

      return true;
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot]
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<WorkflowCanvasEdge>[]) => {
      const selectionDrag = selectionDragRef.current;
      const onlySelectionChanges = changes.every((change) => change.type === "select");
      if (selectionDrag?.active && onlySelectionChanges) return;

      const before = getCurrentCanvasSnapshot();
      const nextEdges = applyEdgeChanges(changes, before.edges);
      const removedEdges = before.edges.filter(
        (edge) => !nextEdges.some((nextEdge) => nextEdge.id === edge.id)
      );
      const hasStructuralChange = changes.some((change) => change.type !== "select");

      if (!hasStructuralChange) {
        edgesRef.current = nextEdges;
        setEdges(nextEdges);
        return;
      }

      let nextNodes = before.nodes;
      for (const removedEdge of removedEdges) {
        nextNodes = removeReferenceForEdge(nextNodes, removedEdge, nextEdges);
      }

      applyCanvasStateChange(
        removedEdges.length > 0 ? "删除连线" : "修改连线",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds.filter((edgeId) => nextEdges.some((edge) => edge.id === edgeId)),
        }),
        before
      );
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, setEdges]
  );

  const deleteEdgeById = useCallback(
    (edgeId: string) => {
      const before = getCurrentCanvasSnapshot();
      const edgeToDelete = before.edges.find((edge) => edge.id === edgeId);
      if (!edgeToDelete) return;

      const nextEdges = before.edges.filter((edge) => edge.id !== edgeId);
      const nextNodes = removeReferenceForEdge(before.nodes, edgeToDelete, nextEdges);
      applyCanvasStateChange(
        "删除连线",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds.filter((id) => id !== edgeId),
        }),
        before
      );
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot]
  );

  const removeSelectedNodeReference = useCallback(
    (sourceNodeId: string) => {
      if (!selectedNodeId) return;

      const before = getCurrentCanvasSnapshot();
      const targetNode = before.nodes.find((node) => node.id === selectedNodeId);
      if (!targetNode) return;

      const references = targetNode.data.references ?? [];
      if (!references.some((reference) => reference.sourceNodeId === sourceNodeId)) return;

      const nextEdges = before.edges.filter((edge) => !(edge.source === sourceNodeId && edge.target === targetNode.id));
      const nextEdgeIds = new Set(nextEdges.map((edge) => edge.id));
      const nextNodes = before.nodes.map((node) => {
        if (node.id !== targetNode.id) return node;

        const nextReferences = (node.data.references ?? []).filter((reference) => reference.sourceNodeId !== sourceNodeId);
        return syncTextModeWithReferences(node, nextReferences);
      });

      applyCanvasStateChange(
        "移除上游引用",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds.filter((id) => nextEdgeIds.has(id)),
        }),
        before
      );
      showNotice("已移除上游引用。");
    },
    [applyCanvasStateChange, getCurrentCanvasSnapshot, selectedNodeId, showNotice]
  );

  const onEdgeDoubleClick = useCallback(
    (event: ReactMouseEvent, edge: WorkflowCanvasEdge) => {
      event.preventDefault();
      event.stopPropagation();
      deleteEdgeById(edge.id);
      showNotice("已断开连线。");
    },
    [deleteEdgeById, showNotice]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      connectionStartRef.current = null;
      setReferenceMenu(null);
      if (connection.source && connection.target) {
        successfulConnectionPairRef.current = `${connection.source}->${connection.target}`;
        connectExistingNodes(connection.source, connection.target);
      }
    },
    [connectExistingNodes]
  );

  const onConnectStart = useCallback((_event: MouseEvent | TouchEvent, params: OnConnectStartParams) => {
    connectionStartRef.current = params;
    successfulConnectionPairRef.current = null;
    setAddMenuPosition(null);
    setReferenceMenu(null);
  }, []);

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      const sourceNodeId = connectionStartRef.current?.nodeId ?? connectionState.fromNode?.id ?? null;
      connectionStartRef.current = null;

      if (!sourceNodeId) return;

      const point = getClientPoint(event);
      if (!point) return;

      const targetNodeId = connectionState.toNode?.id ?? getNodeIdAtClientPoint(point);
      if (targetNodeId && targetNodeId !== sourceNodeId) {
        skipNextPaneClickRef.current = true;
        const connectionPair = `${sourceNodeId}->${targetNodeId}`;
        if (successfulConnectionPairRef.current !== connectionPair && connectExistingNodes(sourceNodeId, targetNodeId)) {
          showNotice("已接入上游引用。");
        }
        successfulConnectionPairRef.current = null;
        return;
      }

      successfulConnectionPairRef.current = null;
      skipNextPaneClickRef.current = true;
      setReferenceMenu({ position: point, sourceNodeId });
    },
    [connectExistingNodes, showNotice]
  );

  const applyCanvasSelectionState = useCallback(
    (nodeIds: string[], edgeIds: string[]) => {
      const selectedNodeIdSet = new Set(nodeIds);
      const selectedEdgeIdSet = new Set(edgeIds);
      const nextSelection = {
        selectedNodeId: nodeIds[0] ?? null,
        selectedNodeIds: nodeIds,
        selectedEdgeIds: edgeIds,
      };

      selectionRef.current = nextSelection;
      setSelectedNodeIds(nodeIds);
      setSelectedEdgeIds(edgeIds);
      setSelectedNodeId(nodeIds[0] ?? null);
      setSelectedGroupId(null);

      setNodes((current) => {
        let changed = false;
        const nextNodes = current.map((node) => {
          const selected = selectedNodeIdSet.has(node.id);
          if (node.selected === selected) return node;
          changed = true;
          return { ...node, selected };
        });

        if (changed) nodesRef.current = nextNodes;
        return changed ? nextNodes : current;
      });

      setEdges((current) => {
        let changed = false;
        const nextEdges = current.map((edge) => {
          const selected = selectedEdgeIdSet.has(edge.id);
          if (edge.selected === selected) return edge;
          changed = true;
          return { ...edge, selected };
        });

        if (changed) edgesRef.current = nextEdges;
        return changed ? nextEdges : current;
      });
    },
    [setEdges, setNodes]
  );

  const focusImageNodeOnCanvas = useCallback(
    (node: WorkflowCanvasNode) => {
      if (node.data.kind !== "image") return;
      const center = getWorkflowNodeCenter(node);
      window.requestAnimationFrame(() => {
        reactFlow.setCenter(center.x, center.y, {
          zoom: CANVAS_IMAGE_FOCUS_ZOOM,
          duration: CANVAS_IMAGE_FOCUS_DURATION_MS,
        });
      });
    },
    [reactFlow]
  );

  const focusAgentImageAttachmentOnCanvas = useCallback(
    (attachment: AgentMessageAttachment) => {
      if (attachment.type !== "image") return;
      const imageUrl = attachment.imageUrl?.trim();
      const artifactId = attachment.artifactId?.trim();
      const nodeId = attachment.nodeId?.trim() || attachment.id?.trim();
      const placeholderId = attachment.placeholderId?.trim();
      const targetNode = nodesRef.current.find((node) => {
        if (node.data.kind !== "image") return false;
        if (nodeId && node.id === nodeId) return true;
        if (placeholderId && getCodexPlaceholderIdFromNode(node) === placeholderId) return true;
        const params = node.data.params as WorkflowImageParams;
        if (artifactId) {
          if (params.sourceImageArtifactId === artifactId) return true;
          if ((node.data.artifacts ?? []).some((artifact) => artifact.id === artifactId)) return true;
          if ((node.data.outputs ?? []).some((output) => output.artifactIds.includes(artifactId))) return true;
        }
        if (imageUrl) {
          if (params.sourceImageUrl === imageUrl || node.data.thumbnailUrl === imageUrl) return true;
          if ((node.data.artifacts ?? []).some((artifact) => artifact.url === imageUrl)) return true;
        }
        return false;
      });

      if (!targetNode) {
        showNotice("画布中找不到这张图片节点，可能已经被删除。");
        return;
      }

      applyCanvasSelectionState([targetNode.id], []);
      focusImageNodeOnCanvas(targetNode);
    },
    [applyCanvasSelectionState, focusImageNodeOnCanvas, showNotice]
  );

  const getPreciseSelectionDragSnapshot = useCallback((): SelectionDragSnapshot | null => {
    const selectionDrag = selectionDragRef.current;
    if (!selectionDrag) return null;

    const selectionRect = getSelectionDragRect(selectionDrag);
    if (!selectionRect) return null;

    const nodeScreenRects = selectionDrag.nodeScreenRects ?? getNodeScreenRects(nodesRef.current);
    selectionDrag.nodeScreenRects = nodeScreenRects;

    const nodeIds = getNodeIdsInsideScreenRect(nodeScreenRects, selectionRect);
    if (areStringArraysEqual(selectionDrag.lastNodeIds, nodeIds) && selectionDrag.lastEdgeIds) {
      return {
        nodeIds: selectionDrag.lastNodeIds ?? nodeIds,
        edgeIds: selectionDrag.lastEdgeIds,
        changed: false,
      };
    }

    const selectedNodeIdSet = new Set(nodeIds);
    const edgeIds = getEdgeIdsConnectedToSelectedNodes(edgesRef.current, selectedNodeIdSet);
    const changed = !areStringArraysEqual(selectionDrag.lastNodeIds, nodeIds) || !areStringArraysEqual(selectionDrag.lastEdgeIds, edgeIds);
    selectionDrag.lastNodeIds = nodeIds;
    selectionDrag.lastEdgeIds = edgeIds;

    return {
      nodeIds,
      edgeIds,
      changed,
    };
  }, []);

  const handleSelectionPointerDownCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button === 0 && event.isPrimary && !event.ctrlKey) {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(".nodrag, .nopan, .nokey, .react-flow__node")) {
        const groupId = getBlankCanvasGroupIdAtClientPoint(event.clientX, event.clientY);
        if (groupId) {
          event.preventDefault();
          event.stopPropagation();
          startCanvasGroupDrag(groupId, event.pointerId, event.clientX, event.clientY);
          return;
        }
      }
    }

    if (event.button !== 0 || !event.ctrlKey || !event.isPrimary) return;
    if (event.target instanceof Element && event.target.closest(".nokey")) return;

    const point = { x: event.clientX, y: event.clientY };
    selectionDragRef.current = {
      pointerId: event.pointerId,
      start: point,
      current: point,
      active: false,
    };
  }, [getBlankCanvasGroupIdAtClientPoint, startCanvasGroupDrag]);

  const handleSelectionPointerMoveCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const selectionDrag = selectionDragRef.current;
    if (!selectionDrag || selectionDrag.pointerId !== event.pointerId) return;

    selectionDrag.current = { x: event.clientX, y: event.clientY };
    if (!selectionDrag.active) {
      const nextActive = Math.hypot(selectionDrag.current.x - selectionDrag.start.x, selectionDrag.current.y - selectionDrag.start.y) > 1;
      selectionDrag.active = nextActive;
      if (nextActive) {
        setSelectionDragActive(true);
      }
    }
  }, []);

  const handleSelectionPointerUpCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointerId = event.pointerId;
    window.setTimeout(() => {
      if (selectionDragRef.current?.pointerId === pointerId) {
        selectionDragRef.current = null;
        setSelectionDragActive(false);
      }
    }, 0);
  }, []);

  const handleSelectionPointerCancelCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (selectionDragRef.current?.pointerId === event.pointerId) {
      selectionDragRef.current = null;
      setSelectionDragActive(false);
    }
  }, []);

  const onSelectionEnd = useCallback(() => {
    const preciseSelection = getPreciseSelectionDragSnapshot();
    if (preciseSelection) {
      if (skipSelectionChangeAfterDragTimerRef.current !== null) {
        window.clearTimeout(skipSelectionChangeAfterDragTimerRef.current);
      }
      skipSelectionChangeAfterDragRef.current = true;
      skipSelectionChangeAfterDragTimerRef.current = window.setTimeout(() => {
        skipSelectionChangeAfterDragRef.current = false;
        skipSelectionChangeAfterDragTimerRef.current = null;
      }, 120);
      applyCanvasSelectionState(preciseSelection.nodeIds, preciseSelection.edgeIds);
    }
    selectionDragRef.current = null;
    setSelectionDragActive(false);
  }, [applyCanvasSelectionState, getPreciseSelectionDragSnapshot]);

  const onWorkflowNodesChange = useCallback(
    (changes: NodeChange<WorkflowCanvasNode>[]) => {
      const selectionDrag = selectionDragRef.current;
      const onlySelectionChanges = changes.every((change) => change.type === "select");
      if (selectionDrag?.active && onlySelectionChanges) return;

      const activeImageEditNodeId = activeRedrawNodeId ?? activeExpandNodeId ?? activeCropNodeId;
      const shouldPreserveActiveSelection =
        Boolean(activeImageEditNodeId) &&
        !changes.some((change) => change.type === "select" && change.selected && change.id !== activeImageEditNodeId);
      const nextChanges =
        shouldPreserveActiveSelection && activeImageEditNodeId
          ? changes.map((change) =>
              change.type === "select" && change.id === activeImageEditNodeId && !change.selected
                ? { ...change, selected: true }
                : change
            )
          : changes;

      onNodesChange(nextChanges);
    },
    [activeCropNodeId, activeExpandNodeId, activeRedrawNodeId, onNodesChange]
  );

  const onSelectionChange = useCallback(({ nodes: selectedNodes, edges: selectedEdges }: OnSelectionChangeParams<WorkflowCanvasNode, WorkflowCanvasEdge>) => {
    const preciseSelection = getPreciseSelectionDragSnapshot();
    if (preciseSelection) {
      return;
    }

    if (skipSelectionChangeAfterDragRef.current) {
      skipSelectionChangeAfterDragRef.current = false;
      if (skipSelectionChangeAfterDragTimerRef.current !== null) {
        window.clearTimeout(skipSelectionChangeAfterDragTimerRef.current);
        skipSelectionChangeAfterDragTimerRef.current = null;
      }
      return;
    }

    const nodeIds = selectedNodes.map((node) => node.id);
    const edgeIds = selectedEdges.map((edge) => edge.id);
    const activeImageEditNodeId = activeRedrawNodeId ?? activeExpandNodeId ?? activeCropNodeId;
    if (activeImageEditNodeId && nodeIds.length === 0 && edgeIds.length === 0) {
      selectionRef.current = {
        selectedNodeId: activeImageEditNodeId,
        selectedNodeIds: [activeImageEditNodeId],
        selectedEdgeIds: [],
      };
      setSelectedNodeIds([activeImageEditNodeId]);
      setSelectedEdgeIds([]);
      setSelectedNodeId(activeImageEditNodeId);
      setSelectedGroupId(null);
      return;
    }

    selectionRef.current = {
      selectedNodeId: nodeIds[0] ?? null,
      selectedNodeIds: nodeIds,
      selectedEdgeIds: edgeIds,
    };
    setSelectedNodeIds(nodeIds);
    setSelectedEdgeIds(edgeIds);
    setSelectedNodeId(nodeIds[0] ?? null);
    setSelectedGroupId(null);
  }, [activeCropNodeId, activeExpandNodeId, activeRedrawNodeId, getPreciseSelectionDragSnapshot]);

  const onNodeClick = useCallback<NodeMouseHandler<WorkflowCanvasNode>>((event, node) => {
    setSelectedGroupId(null);
    if (node.data.kind !== "image") return;

    setAssistantOpen(true);
    setAgentImageReferenceNodeIds((current) => {
      if (event.ctrlKey || event.metaKey) {
        return current.includes(node.id) ? current : [...current, node.id];
      }
      return current.length === 1 && current[0] === node.id ? current : [node.id];
    });
    setAgentImageReferencesPinned(false);
  }, []);

  const onNodeDragStart = useCallback<OnNodeDrag<WorkflowCanvasNode>>(
    (event, node) => {
      const isPrimaryPointerDrag = "button" in event ? event.button === 0 : true;
      if (!event.altKey || !isPrimaryPointerDrag) {
        altDragDuplicateRef.current = null;
        const beforeSnapshot = getCurrentCanvasSnapshot();
        nodeDragSnapshotRef.current = beforeSnapshot;
        const draggedNodeIds = beforeSnapshot.selection.selectedNodeIds.includes(node.id)
          ? beforeSnapshot.selection.selectedNodeIds
          : [node.id];

        if (draggedNodeIds.length === 1) {
          nodeSnapDragRef.current = {
            activeNodeId: node.id,
            targetBounds: createNodeSnapTargets(
              beforeSnapshot.nodes.map(getWorkflowNodeSnapInput),
              new Set(draggedNodeIds)
            ),
          };
        } else {
          nodeSnapDragRef.current = null;
          setSnapGuides([]);
        }
        return;
      }

      nodeDragSnapshotRef.current = null;
      nodeSnapDragRef.current = null;
      setSnapGuides([]);
      const beforeSnapshot = getCurrentCanvasSnapshot();
      const nodeIds = selectedNodeIds.includes(node.id) ? selectedNodeIds : [node.id];
      const selectedIds = new Set(nodeIds);
      const snapshotNodes = beforeSnapshot.nodes.filter((currentNode) => selectedIds.has(currentNode.id));

      if (snapshotNodes.length === 0) {
        altDragDuplicateRef.current = null;
        return;
      }

      const timestamp = Date.now();
      const idMap = new globalThis.Map(snapshotNodes.map((snapshotNode, index) => [snapshotNode.id, `${snapshotNode.data.kind}-${timestamp}-${index}`]));
      const duplicatedNodeIds = snapshotNodes.map((snapshotNode) => idMap.get(snapshotNode.id)).filter((id): id is string => Boolean(id));
      const snapshotEdges = beforeSnapshot.edges
        .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target))
        .map((edge) => ({ ...edge, selected: false }));
      const duplicatedEdges: WorkflowCanvasEdge[] = snapshotEdges.map((edge, index) => ({
        ...edge,
        id: `edge-${idMap.get(edge.source)}-${idMap.get(edge.target)}-${timestamp}-${index}`,
        source: idMap.get(edge.source) ?? edge.source,
        target: idMap.get(edge.target) ?? edge.target,
        selected: false,
      }));
      const duplicatedNodes = syncNodeReferencesWithEdges(
        buildCopiedWorkflowNodes({
          sourceNodes: snapshotNodes,
          idMap,
        }),
        duplicatedEdges
      );
      const originalPositions = new globalThis.Map(snapshotNodes.map((snapshotNode) => [snapshotNode.id, snapshotNode.position]));
      const sourceNodeByDuplicatedId = new globalThis.Map<string, WorkflowCanvasNode>();
      for (const snapshotNode of snapshotNodes) {
        const duplicatedId = idMap.get(snapshotNode.id);
        if (duplicatedId) sourceNodeByDuplicatedId.set(duplicatedId, snapshotNode);
      }

      altDragDuplicateRef.current = {
        activeNodeId: node.id,
        beforeSnapshot,
        nodes: snapshotNodes.map((currentNode) => ({
          ...currentNode,
          position: { ...currentNode.position },
          selected: false,
          data: {
            ...currentNode.data,
            params: { ...currentNode.data.params },
            references: cloneWorkflowReferences(currentNode.data.references ?? []),
            suggestions: currentNode.data.suggestions.map((suggestion) => ({ ...suggestion })),
          },
        })),
        edges: snapshotEdges,
        idMap,
        originalPositions,
        sourceNodeByDuplicatedId,
        duplicatedNodeIdSet: new Set(duplicatedNodeIds),
        duplicatedNodeIds,
        duplicatedEdgeIds: duplicatedEdges.map((edge) => edge.id),
        lastDelta: { x: 0, y: 0 },
      };

      setNodes((current) => [
        ...current.map((currentNode) => (selectedIds.has(currentNode.id) ? { ...currentNode, selected: false, position: { ...currentNode.position } } : currentNode)),
        ...duplicatedNodes,
      ]);
      setEdges((current) => [...current.map((edge) => ({ ...edge, selected: false })), ...duplicatedEdges]);
      setSelectedNodeId(duplicatedNodeIds[0] ?? null);
      setSelectedNodeIds(duplicatedNodeIds);
      setSelectedEdgeIds([]);
      setAddMenuPosition(null);
      setReferenceMenu(null);
    },
    [getCurrentCanvasSnapshot, selectedNodeIds, setEdges, setNodes, setSelectedEdgeIds, setSelectedNodeId, setSelectedNodeIds]
  );

  const onNodeDrag = useCallback<OnNodeDrag<WorkflowCanvasNode>>(
    (event, node) => {
      const snapshot = altDragDuplicateRef.current;
      if (!snapshot) {
        const snapContext = nodeSnapDragRef.current;
        if (!snapContext || snapContext.activeNodeId !== node.id || event.altKey) {
          if (snapContext) {
            snapContext.lastSnappedPosition = undefined;
            if (snapContext.lastGuideSignature) {
              snapContext.lastGuideSignature = "";
              setSnapGuides([]);
            }
          }
          return;
        }

        const currentNode = nodesRef.current.find((current) => current.id === node.id) ?? node;
        const snapResult = calculateNodeSnap(
          getWorkflowNodeSnapInput({
            ...currentNode,
            position: node.position,
          }),
          snapContext.targetBounds,
          viewport.zoom
        );
        snapContext.lastSnappedPosition = snapResult.guides.length > 0 ? snapResult.position : undefined;
        const guideSignature = getNodeSnapGuideSignature(snapResult.guides);
        if (guideSignature !== snapContext.lastGuideSignature) {
          snapContext.lastGuideSignature = guideSignature;
          setSnapGuides(snapResult.guides);
        }

        if (Math.abs(snapResult.offset.x) < 0.01 && Math.abs(snapResult.offset.y) < 0.01) return;

        setNodes((current) => {
          const nextNodes = current.map((currentNode) =>
            currentNode.id === node.id
              ? {
                  ...currentNode,
                  position: snapResult.position,
                }
              : currentNode
          );
          nodesRef.current = nextNodes;
          return nextNodes;
        });
        return;
      }

      const activeStartNode = snapshot.nodes.find((snapshotNode) => snapshotNode.id === snapshot.activeNodeId);
      if (!activeStartNode) return;

      const delta = {
        x: node.position.x - activeStartNode.position.x,
        y: node.position.y - activeStartNode.position.y,
      };
      snapshot.lastDelta = delta;

      setNodes((current) =>
        current.map((currentNode) => {
          const originalPosition = snapshot.originalPositions.get(currentNode.id);
          if (originalPosition) {
            return { ...currentNode, selected: false, position: { ...originalPosition } };
          }

          if (snapshot.duplicatedNodeIdSet.has(currentNode.id)) {
            const sourceNode = snapshot.sourceNodeByDuplicatedId.get(currentNode.id);
            return sourceNode
              ? {
                  ...currentNode,
                  selected: true,
                  position: {
                    x: sourceNode.position.x + delta.x,
                    y: sourceNode.position.y + delta.y,
                  },
                }
              : currentNode;
          }

          return currentNode;
        })
      );
    },
    [setNodes, viewport.zoom]
  );

  const onNodeDragStop = useCallback<OnNodeDrag<WorkflowCanvasNode>>(
    (_event, node) => {
      const snapshot = altDragDuplicateRef.current;
      altDragDuplicateRef.current = null;
      const snapContext = nodeSnapDragRef.current;
      nodeSnapDragRef.current = null;
      setSnapGuides([]);
      if (!snapshot) {
        const before = nodeDragSnapshotRef.current;
        nodeDragSnapshotRef.current = null;
        if (!before) return;

        if (snapContext?.activeNodeId === node.id && snapContext.lastSnappedPosition) {
          const snappedPosition = snapContext.lastSnappedPosition;
          const nextNodes = nodesRef.current.map((currentNode) =>
            currentNode.id === node.id
              ? {
                  ...currentNode,
                  position: snappedPosition,
                }
              : currentNode
          );
          nodesRef.current = nextNodes;
          setNodes(nextNodes);
        }

        window.setTimeout(() => {
          commitCanvasHistory("移动节点", before, getCurrentCanvasSnapshot());
        }, 0);
        return;
      }

      const activeStartNode = snapshot.nodes.find((snapshotNode) => snapshotNode.id === snapshot.activeNodeId);
      if (!activeStartNode) return;

      const delta = {
        x: snapshot.lastDelta.x || node.position.x - activeStartNode.position.x,
        y: snapshot.lastDelta.y || node.position.y - activeStartNode.position.y,
      };
      if (Math.abs(delta.x) < 3 && Math.abs(delta.y) < 3) {
        applyCanvasSnapshot(snapshot.beforeSnapshot);
        return;
      }

      const timestamp = Date.now();
      const duplicatedNodeIds = snapshot.duplicatedNodeIds;

      const duplicatedEdges: WorkflowCanvasEdge[] = snapshot.edges.map((edge, index) => ({
        ...edge,
        id: snapshot.duplicatedEdgeIds[index] ?? `edge-${snapshot.idMap.get(edge.source)}-${snapshot.idMap.get(edge.target)}-${timestamp}-${index}`,
        source: snapshot.idMap.get(edge.source) ?? edge.source,
        target: snapshot.idMap.get(edge.target) ?? edge.target,
        selected: false,
      }));
      const duplicatedNodes = syncNodeReferencesWithEdges(
        buildCopiedWorkflowNodes({
          sourceNodes: snapshot.nodes,
          idMap: snapshot.idMap,
          positionDelta: delta,
        }),
        duplicatedEdges
      );

      applyCanvasStateChange(
        snapshot.nodes.length > 1 ? "复制多个节点" : "复制节点",
        createCanvasSnapshotRef.current(
          [
            ...snapshot.beforeSnapshot.nodes.map((currentNode) => ({
              ...currentNode,
              selected: false,
            })),
            ...duplicatedNodes,
          ],
          [
            ...snapshot.beforeSnapshot.edges.map((edge) => ({ ...edge, selected: false })),
            ...duplicatedEdges,
          ],
          {
            selectedNodeId: duplicatedNodeIds[0] ?? null,
            selectedNodeIds: duplicatedNodeIds,
            selectedEdgeIds: [],
          }
        ),
        snapshot.beforeSnapshot
      );
      setAddMenuPosition(null);
      setReferenceMenu(null);
      showNotice(snapshot.nodes.length > 1 ? `已复制 ${snapshot.nodes.length} 个节点。` : "节点已复制。");
    },
    [applyCanvasSnapshot, applyCanvasStateChange, commitCanvasHistory, getCurrentCanvasSnapshot, setNodes, showNotice]
  );

  const updateSelectedNodeParams = useCallback(
    (params: Partial<WorkflowNodeParams>) => {
      if (!selectedNodeId) return;

      const before = getCurrentCanvasSnapshot();
      const nextNodes = before.nodes.map((node): WorkflowCanvasNode =>
        node.id === selectedNodeId
          ? {
              ...node,
              data: {
                ...node.data,
                status: "ready",
                params: {
                  ...node.data.params,
                  ...params,
                },
              },
            }
          : node
      );
      const after = createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection);

      if (shouldTrackNodeParamsHistory(params)) {
        applyCanvasStateChange("修改节点配置", after, before);
        return;
      }

      applyCanvasSnapshot(after);
    },
    [applyCanvasSnapshot, applyCanvasStateChange, getCurrentCanvasSnapshot, selectedNodeId]
  );

  const updateSelectedImagePromptBoxHeight = useCallback(
    (height: number) => {
      if (!selectedNodeId) return;

      const nextHeight = clampImagePromptBoxHeight(height);
      const before = getCurrentCanvasSnapshot();
      let changed = false;
      const nextNodes = before.nodes.map((node): WorkflowCanvasNode => {
        if (node.id !== selectedNodeId || node.data.kind !== "image") return node;

        const imageParams = node.data.params as WorkflowImageParams;
        if (Math.abs((imageParams.promptBoxHeight ?? IMAGE_PROMPT_BOX_MIN_HEIGHT) - nextHeight) < 1) {
          return node;
        }

        changed = true;
        return {
          ...node,
          data: {
            ...node.data,
            params: {
              ...imageParams,
              promptBoxHeight: nextHeight,
            },
          },
        };
      });

      if (!changed) return;
      applyCanvasSnapshot(createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection));
    },
    [applyCanvasSnapshot, getCurrentCanvasSnapshot, selectedNodeId]
  );

  const runVisualReverse = useCallback(
    async (node: WorkflowCanvasNode, options?: { nodes?: WorkflowCanvasNode[]; edges?: WorkflowCanvasEdge[] }) => {
      if (node.data.kind !== "text") return;

      const contextNodes = options?.nodes ?? nodes;
      const contextEdges = options?.edges ?? edges;
      const nodesById = new globalThis.Map(contextNodes.map((currentNode) => [currentNode.id, currentNode]));
      const runTargetNode = nodesById.get(node.id) ?? node;
      if (runTargetNode.data.kind !== "text") return;

      const textParams = runTargetNode.data.params as WorkflowTextParams;
      const rawPrompt = textParams.prompt.trim();
      const originalPrompt = rawPrompt === DEFAULT_VISUAL_REVERSE_PROMPT ? "" : rawPrompt;
      const instruction = originalPrompt || DEFAULT_VISUAL_REVERSE_PROMPT;
      const runId = `run-${runTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const imageReferenceBySourceId = new globalThis.Map<string, WorkflowNodeReference>();

      for (const reference of runTargetNode.data.references ?? []) {
        const sourceNode = nodesById.get(reference.sourceNodeId);
        if (reference.sourceNodeKind !== "image" && sourceNode?.data.kind !== "image") continue;
        imageReferenceBySourceId.set(reference.sourceNodeId, reference);
      }

      for (const edge of contextEdges) {
        if (edge.target !== runTargetNode.id) continue;
        const sourceNode = nodesById.get(edge.source);
        if (sourceNode?.data.kind !== "image" || imageReferenceBySourceId.has(sourceNode.id)) continue;
        imageReferenceBySourceId.set(sourceNode.id, {
          id: `edge-ref-${sourceNode.id}-${runTargetNode.id}`,
          sourceNodeId: sourceNode.id,
          sourceNodeKind: "image",
          title: sourceNode.data.title,
          label: sourceNode.data.eyebrow || sourceNode.data.title,
          createdAt: new Date().toISOString(),
        });
      }

      const resolvedImageUrls: string[] = [];
      const inputArtifactIds: string[] = [];
      for (const reference of imageReferenceBySourceId.values()) {
        const sourceNode = nodesById.get(reference.sourceNodeId);
        const usableImage = sourceNode ? resolveAgentUsableImage(sourceNode) : undefined;
        const imageUrl = usableImage?.imageUrl || (isAgentUsableImageUrl(reference.imageUrl) ? reference.imageUrl : undefined);
        const artifactId = usableImage?.artifactId || reference.imageArtifactId;

        if (imageUrl && !resolvedImageUrls.includes(imageUrl)) {
          resolvedImageUrls.push(imageUrl);
        }
        if (artifactId && !inputArtifactIds.includes(artifactId)) {
          inputArtifactIds.push(artifactId);
        }
      }

      if (resolvedImageUrls.length === 0) {
        const message = "视觉反推需要先接入带图片的上游节点。";
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "warning",
                  },
                }
              : currentNode
          )
        );
        showNotice(message);
        throw new Error(message);
      }

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === runTargetNode.id && currentNode.data.kind === "text"
            ? {
                ...currentNode,
                data: {
                  ...currentNode.data,
                  status: "running",
                  runningStartedAt: startedAt,
                  params: {
                    ...(currentNode.data.params as WorkflowTextParams),
                    prompt: "",
                    mode: "reverse-prompt",
                  },
                  history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                    id: runId,
                    status: "running",
                    startedAt,
                    inputArtifactIds,
                    outputArtifactIds: [],
                    message: "视觉反推中",
                  }),
                  error: undefined,
                },
              }
            : currentNode
        )
      );
      showNotice("视觉反推中，正在调用推理模型。");

      try {
        const modelImageUrls = await Promise.all(resolvedImageUrls.map((url) => resolveModelImageUrl(url)));
        const response = await fetch("/api/ai/reason", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            prompt: instruction,
            imageUrls: modelImageUrls,
            model: getReasoningModelId(textParams.model),
            modelConfigId: getReasoningModelConfigId(textParams.model),
            agentToolCall: true,
            mock: process.env.NEXT_PUBLIC_MINFLOW_WORKFLOW_AGENT_MOCK_AI === "true",
          }),
        });
        const payload = (await response.json()) as {
          content?: unknown;
          text?: unknown;
          error?: unknown;
          errorMessage?: unknown;
        };
        if (typeof payload.errorMessage === "string") {
          payload.error = `[run_visual_reverse] ${payload.errorMessage}`;
        }
        if (typeof payload.text === "string" && typeof payload.content !== "string") {
          payload.content = payload.text;
        }

        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "视觉反推失败");
        }

        const content = typeof payload.content === "string" ? payload.content.trim() : "";
        if (!content) {
          throw new Error("视觉反推没有返回可用内容。");
        }

        const completedAt = new Date().toISOString();
        const textArtifact: WorkflowArtifact = {
          id: `artifact-${runTargetNode.id}-text-current`,
          kind: "text",
          label: runTargetNode.data.title,
          createdAt: completedAt,
          sourceNodeId: runTargetNode.id,
          sourceOutputId: "text",
        };

        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "text"
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "success",
                    params: {
                      ...(currentNode.data.params as WorkflowTextParams),
                      prompt: content,
                      mode: "reverse-prompt",
                    },
                    artifacts: upsertNodeArtifact(currentNode.data.artifacts ?? [], textArtifact),
                    history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                      id: runId,
                      status: "success",
                      startedAt,
                      completedAt,
                      inputArtifactIds,
                      outputArtifactIds: [textArtifact.id],
                      message: "视觉反推完成",
                    }),
                    outputs: updateNodeOutputArtifacts(currentNode.data.outputs, "text", [textArtifact.id]),
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                    error: undefined,
                  },
                }
              : currentNode
          )
        );
        showNotice("视觉反推完成。");
        return {
          nodeId: runTargetNode.id,
          status: "success" as const,
          prompt: content,
          artifactIds: [textArtifact.id],
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "视觉反推失败，请稍后再试。");
        const completedAt = new Date().toISOString();
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "text"
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "error",
                    params: {
                      ...(currentNode.data.params as WorkflowTextParams),
                      prompt: originalPrompt,
                      mode: "reverse-prompt",
                    },
                    history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                      id: runId,
                      status: "error",
                      startedAt,
                      completedAt,
                      inputArtifactIds,
                      outputArtifactIds: [],
                      message,
                    }),
                    error: {
                      message,
                      code: "visual_reverse_failed",
                      at: completedAt,
                    },
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                  },
                }
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [edges, nodes, setNodes, showNotice]
  );

  const commitGeneratedImageResult = useCallback(
    async (input: {
      node: WorkflowCanvasNode;
      runId: string;
      startedAt: string;
      inputArtifactIds: string[];
      imageUrl: string;
      imageName: string;
      sourcePrompt: string;
      sourceModelName: string;
      historyMessage: string;
    }) => {
      const generatedImageDimensions: { width?: number; height?: number } = await readImageDimensions(input.imageUrl).catch(() => ({}));
      let generatedDisplayUrl = input.imageUrl;
      let generatedImageArtifactId: string | undefined;

      try {
        const generatedAsset = await storeWorkflowImageUrl(input.imageUrl, input.imageName, generatedImageDimensions, "generated");
        generatedDisplayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));
        generatedImageArtifactId = generatedAsset.id;
      } catch {
        generatedDisplayUrl = input.imageUrl;
      }

      const completedAt = new Date().toISOString();
      const generatedArtifactId = generatedImageArtifactId || `artifact-${input.node.id}-image-current`;
      const generatedArtifact: WorkflowArtifact = {
        id: generatedArtifactId,
        kind: "image",
        label: input.imageName,
        createdAt: completedAt,
        sourceNodeId: input.node.id,
        sourceOutputId: "image",
        url: generatedDisplayUrl,
        width: generatedImageDimensions.width,
        height: generatedImageDimensions.height,
        metadata: {
          ...(generatedImageArtifactId ? { storage: "indexeddb" } : {}),
          sourceKind: "generated",
          sourcePrompt: input.sourcePrompt,
          sourceModelName: input.sourceModelName,
        },
      };

      setNodes((current) =>
        current.map((currentNode) => {
          if (currentNode.id === input.node.id && currentNode.data.kind === "image") {
            return {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: "success",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                params: {
                  ...(currentNode.data.params as WorkflowImageParams),
                  sourceImageUrl: generatedDisplayUrl,
                  sourceImageName: input.imageName,
                  sourceImageArtifactId: generatedImageArtifactId,
                  sourceImageWidth: generatedImageDimensions.width,
                  sourceImageHeight: generatedImageDimensions.height,
                  displayImageWidth: undefined,
                  displayImageHeight: undefined,
                },
                artifacts: upsertNodeArtifact(currentNode.data.artifacts ?? [], generatedArtifact),
                history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                  id: input.runId,
                  status: "success",
                  startedAt: input.startedAt,
                  completedAt,
                  inputArtifactIds: input.inputArtifactIds,
                  outputArtifactIds: [generatedArtifact.id],
                  message: input.historyMessage,
                }),
                outputs: updateNodeOutputArtifacts(currentNode.data.outputs, "image", [generatedArtifact.id]),
                error: undefined,
              },
            };
          }

          const currentReferences = currentNode.data.references ?? [];
          let hasUpdatedReference = false;
          const nextReferences = currentReferences.map((reference) => {
            if (reference.sourceNodeId !== input.node.id) return reference;
            hasUpdatedReference = true;

            return {
              ...reference,
              label: input.imageName,
              imageUrl: generatedDisplayUrl,
              imageName: input.imageName,
              imageArtifactId: generatedImageArtifactId,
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
        })
      );

      return {
        artifactId: generatedArtifact.id,
        displayUrl: generatedDisplayUrl,
        width: generatedImageDimensions.width,
        height: generatedImageDimensions.height,
      };
    },
    [setNodes, trackAssetObjectUrl]
  );

  const runDetailPageScreenGeneration = useCallback(
    async (node: WorkflowCanvasNode, options?: { nodes?: WorkflowCanvasNode[] }): Promise<AgentToolExecutionResult | void> => {
      const contextNodes = options?.nodes ?? nodes;
      const runTargetNode = contextNodes.find((currentNode) => currentNode.id === node.id) ?? node;
      const detailConfig = readDetailPageScreenConfig(runTargetNode);
      if (!detailConfig || runTargetNode.data.kind !== "image") return;

      const imageParams = runTargetNode.data.params as WorkflowImageParams;
      const runId = `run-${runTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const nodeById = new globalThis.Map(contextNodes.map((currentNode) => [currentNode.id, currentNode]));
      const productImageUrls = detailConfig.productNodeIds
        .map((nodeId) => getImageUrlFromCanvasNode(nodeById.get(nodeId)))
        .filter((url): url is string => Boolean(url));
      const referenceImages = Array.from(new Set([...productImageUrls, ...detailConfig.productImageUrls]));
      const posterImageUrl =
        detailConfig.screenIndex > 1 && detailConfig.posterNodeId
          ? getImageUrlFromCanvasNode(nodeById.get(detailConfig.posterNodeId))
          : "";
      if (posterImageUrl) referenceImages.push(posterImageUrl);
      const inputArtifactIds = detailConfig.productNodeIds;

      if (referenceImages.length === 0) {
        const message = "通用一键详情页需要先引用至少一张产品白底图。";
        showNotice(message);
        throw new Error(message);
      }

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
            ? {
                ...currentNode,
                data: {
                  ...currentNode.data,
                  status: "running",
                  runningStartedAt: startedAt,
                  canCancelGeneration: false,
                  history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                    id: runId,
                    status: "running",
                    startedAt,
                    inputArtifactIds,
                    outputArtifactIds: [],
                    message: "详情页单屏生成中",
                  }),
                  error: undefined,
                },
              }
            : currentNode
        )
      );
      showNotice(`正在生成详情页第 ${detailConfig.screenIndex} 屏。`);

      try {
        const modelImageUrls = await Promise.all(referenceImages.map((url) => resolveModelImageUrl(url)));
        const screenCopy = [
          detailConfig.screenGoal,
          detailConfig.sellingPoints ? `商品卖点：${detailConfig.sellingPoints}` : "",
          detailConfig.designStyle ? `设计风格：${detailConfig.designStyle}` : "",
          detailConfig.analysisSummary ? `图片分析：${detailConfig.analysisSummary}` : "",
        ].filter(Boolean).join("\n");
        const response = await fetch("/api/generate-screen", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            screenIndex: detailConfig.screenIndex,
            productName: "当前商品",
            referenceImages: modelImageUrls,
            aspectRatio: detailConfig.aspectRatio,
            resolution: detailConfig.resolution.toUpperCase(),
            imageCount: detailConfig.imageCount,
            language: "中文",
            productDesc: detailConfig.sellingPoints,
            designReq: detailConfig.designStyle,
            screenTitle: detailConfig.screenTitle,
            screenCopy,
          }),
        });
        const payload = (await response.json()) as { success?: unknown; dataUrl?: unknown; url?: unknown; error?: unknown };
        if (!response.ok || payload.success === false) {
          throw new Error(typeof payload.error === "string" ? payload.error : "详情页单屏生成失败");
        }

        const generatedImageUrl =
          typeof payload.dataUrl === "string" && payload.dataUrl.trim()
            ? payload.dataUrl.trim()
            : typeof payload.url === "string" && payload.url.trim()
              ? payload.url.trim()
              : "";
        if (!generatedImageUrl) {
          throw new Error("详情页单屏生成没有返回图片。");
        }

        const imageName = `detail-screen-${detailConfig.screenIndex}-${Date.now()}.png`;
        const result = await commitGeneratedImageResult({
          node: runTargetNode,
          runId,
          startedAt,
          inputArtifactIds,
          imageUrl: generatedImageUrl,
          imageName,
          sourcePrompt: screenCopy || imageParams.prompt,
          sourceModelName: imageParams.model,
          historyMessage: "详情页单屏生成完成",
        });
        showNotice(`详情页第 ${detailConfig.screenIndex} 屏生成完成。`);

        return {
          nodeId: runTargetNode.id,
          status: "success",
          prompt: screenCopy || imageParams.prompt,
          artifactIds: [result.artifactId],
          generatedImageUrl: result.displayUrl,
          generatedCount: 1,
          historyId: runId,
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "详情页单屏生成失败");
        const completedAt = new Date().toISOString();
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "error",
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                    history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                      id: runId,
                      status: "error",
                      startedAt,
                      completedAt,
                      inputArtifactIds,
                      outputArtifactIds: [],
                      message,
                    }),
                    error: {
                      message,
                      code: "detail_screen_generation_failed",
                      at: completedAt,
                    },
                  },
                }
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [commitGeneratedImageResult, nodes, setNodes, showNotice]
  );

  const runLongImageStitch = useCallback(
    async (
      node: WorkflowCanvasNode,
      options?: { nodes?: WorkflowCanvasNode[]; edges?: WorkflowCanvasEdge[] }
    ): Promise<AgentToolExecutionResult | void> => {
      if (!isDetailPageStitchNode(node) || node.data.kind !== "image") return;

      const contextNodes = options?.nodes ?? nodes;
      const contextEdges = options?.edges ?? edges;
      const runTargetNode = contextNodes.find((currentNode) => currentNode.id === node.id) ?? node;
      const runId = `run-${runTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const nodeById = new globalThis.Map(contextNodes.map((currentNode) => [currentNode.id, currentNode]));
      const upstreamEdges = contextEdges
        .map((edge, index) => ({ edge, index }))
        .filter(({ edge }) => edge.target === runTargetNode.id)
        .sort((left, right) => {
          const leftNode = nodeById.get(left.edge.source);
          const rightNode = nodeById.get(right.edge.source);
          const topDelta = (leftNode?.position.y ?? 0) - (rightNode?.position.y ?? 0);
          if (Math.abs(topDelta) > 1) return topDelta;

          const leftDelta = (leftNode?.position.x ?? 0) - (rightNode?.position.x ?? 0);
          if (Math.abs(leftDelta) > 1) return leftDelta;

          return left.index - right.index;
        })
        .map(({ edge }) => edge);
      const upstreamImageUrls = upstreamEdges
        .map((edge) => getImageUrlFromCanvasNode(nodeById.get(edge.source)))
        .filter((url): url is string => Boolean(url));
      const inputArtifactIds = upstreamEdges.map((edge) => edge.source);

      if (upstreamImageUrls.length === 0) {
        const message = "没有找到可拼接的上游详情页图片。请先生成上游图片节点。";
        showNotice(message);
        throw new Error(message);
      }

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
            ? {
                ...currentNode,
                data: {
                  ...currentNode.data,
                  status: "running",
                  runningStartedAt: startedAt,
                  canCancelGeneration: false,
                  history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                    id: runId,
                    status: "running",
                    startedAt,
                    inputArtifactIds,
                    outputArtifactIds: [],
                    message: "详情页长图拼接中",
                  }),
                  error: undefined,
                },
              }
            : currentNode
        )
      );
      showNotice("正在拼接详情页长图。");

      try {
        const modelImageUrls = await Promise.all(upstreamImageUrls.map((url) => resolveModelImageUrl(url)));
        const response = await fetch("/api/workflow/long-image-stitch", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            imageUrls: modelImageUrls,
          }),
        });
        const payload = (await response.json()) as { ok?: unknown; url?: unknown; error?: unknown };
        if (!response.ok || payload.ok === false) {
          throw new Error(typeof payload.error === "string" ? payload.error : "详情页长图拼接失败");
        }

        const stitchedImageUrl = typeof payload.url === "string" && payload.url.trim() ? payload.url.trim() : "";
        if (!stitchedImageUrl) {
          throw new Error("详情页长图拼接没有返回图片。");
        }

        const result = await commitGeneratedImageResult({
          node: runTargetNode,
          runId,
          startedAt,
          inputArtifactIds,
          imageUrl: stitchedImageUrl,
          imageName: `detail-long-page-${Date.now()}.jpg`,
          sourcePrompt: "详情页长图拼接",
          sourceModelName: "local-stitch",
          historyMessage: "详情页长图拼接完成",
        });
        showNotice("详情页长图拼接完成。");

        return {
          nodeId: runTargetNode.id,
          status: "success",
          artifactIds: [result.artifactId],
          generatedImageUrl: result.displayUrl,
          generatedCount: 1,
          historyId: runId,
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "详情页长图拼接失败");
        const completedAt = new Date().toISOString();
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "error",
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                    history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                      id: runId,
                      status: "error",
                      startedAt,
                      completedAt,
                      inputArtifactIds,
                      outputArtifactIds: [],
                      message,
                    }),
                    error: {
                      message,
                      code: "detail_long_image_stitch_failed",
                      at: completedAt,
                    },
                  },
                }
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [commitGeneratedImageResult, edges, nodes, setNodes, showNotice]
  );

  const runImageRedraw = useCallback(
    async (input: {
      nodeId: string;
      prompt: string;
      maskDataUrl: string;
      maskWidth: number;
      maskHeight: number;
      multiplier?: string;
      processMode?: RedrawProcessMode;
    }) => {
      let generationBeforeSnapshot = getCurrentCanvasSnapshot();
      let generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可重绘的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(generationTargetNode);
      generationBeforeSnapshot = getCurrentCanvasSnapshot();
      generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可重绘的图片节点。");
      }

      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可重绘的原图。");
      }

      if (
        imageParams.sourceImageWidth &&
        imageParams.sourceImageHeight &&
        (imageParams.sourceImageWidth !== input.maskWidth || imageParams.sourceImageHeight !== input.maskHeight)
      ) {
        throw new Error("重绘遮罩尺寸和原图不一致，请重新进入重绘后再试。");
      }

      const runId = `run-${generationTargetNode.id}-redraw-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const prompt = input.prompt.trim() || "根据周围内容自然修复/补全选中区域";
      const redrawProcessMode: RedrawProcessMode = input.processMode === "manual" ? "manual" : "auto";
      const lockUnmaskedPixels = redrawProcessMode === "auto";
      const redrawMultiplier = normalizeRedrawImageMultiplier(input.multiplier ?? imageParams.multiplier);
      const inputArtifactIds = [imageParams.sourceImageArtifactId || generationTargetNode.id].filter((id): id is string => Boolean(id));
      const resultBaseNode = createWorkflowNode(
        "image",
        getRedrawResultNodePosition(generationTargetNode, imageParams),
        generationBeforeSnapshot.nodes.length
      );
      const historyParams = {
        editMode: "redraw",
        redrawProcessMode,
        ...(lockUnmaskedPixels ? { composeMode: "pixel_locked", lockUnmaskedPixels: true } : { lockUnmaskedPixels: false }),
        hasMask: true,
        sourceNodeId: generationTargetNode.id,
        resultNodeId: resultBaseNode.id,
        sourceImageUrl,
        sourceImageArtifactId: imageParams.sourceImageArtifactId,
        maskWidth: input.maskWidth,
        maskHeight: input.maskHeight,
        aspectRatio: imageParams.aspectRatio,
        quality: imageParams.quality,
        resolution: imageParams.resolution,
        multiplier: redrawMultiplier,
      };
      let primaryHistoryId: string | null = null;
      let historyStartedAt = startedAt;
      const runningHistoryEntry: WorkflowNodeRunHistoryEntry = {
        id: runId,
        status: "running",
        startedAt,
        inputArtifactIds,
        outputArtifactIds: [],
        message: "局部重绘中",
      };
      const runningResultParams: WorkflowImageParams = {
        ...(resultBaseNode.data.params as WorkflowImageParams),
        prompt,
        model: imageParams.model,
        aspectRatio: imageParams.aspectRatio,
        quality: imageParams.quality,
        resolution: imageParams.resolution,
        multiplier: redrawMultiplier,
        price: imageParams.price,
      };
      const runningResultNode: WorkflowCanvasNode = {
        ...resultBaseNode,
        selected: true,
        data: {
          ...resultBaseNode.data,
          status: "running",
          runningStartedAt: startedAt,
          canCancelGeneration: false,
          params: runningResultParams,
          history: [runningHistoryEntry],
          error: undefined,
        },
      };
      const redrawEdge: WorkflowCanvasEdge = {
        id: `edge-${generationTargetNode.id}-${resultBaseNode.id}-${Date.now()}`,
        source: generationTargetNode.id,
        sourceHandle: "right",
        target: resultBaseNode.id,
        targetHandle: "left",
        type: "workflow",
        animated: false,
      };
      const optimisticNodes = ensureReferenceForEdge(
        [...generationBeforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), runningResultNode],
        redrawEdge
      );
      const optimisticEdges = addEdge(redrawEdge, generationBeforeSnapshot.edges);
      nodesRef.current = optimisticNodes;
      edgesRef.current = optimisticEdges;
      setNodes(optimisticNodes);
      setEdges(optimisticEdges);
      showNotice("局部重绘中，已从原图接出新的图片节点。");

      try {
        const runningHistory = await historyService.createHistoryItem({
          canvasId: activeCanvasId,
          mediaType: "image",
          status: "running",
          source: "image_to_image",
          title: `${generationTargetNode.data.title} 局部重绘中`,
          nodeId: resultBaseNode.id,
          runId,
          prompt,
          modelName: imageParams.model,
          params: historyParams,
        });
        primaryHistoryId = runningHistory.id;
        historyStartedAt = runningHistory.createdAt;
        historyListCacheRef.current.clear();
        if (activeModal === "history") void refreshHistory({ force: true });
      } catch {
        primaryHistoryId = null;
      }

      try {
        const [modelImageUrl, pixelLockSourceImageUrl] = await Promise.all([
          resolveModelImageUrl(sourceImageUrl, { preserveDimensions: true }),
          lockUnmaskedPixels ? resolvePixelLockSourceImageUrl(sourceImageUrl) : Promise.resolve(undefined),
        ]);
        const response = await fetch("/api/ai/image", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            editMode: "inpaint",
            prompt,
            ratio: getImageRatioForRequest(imageParams),
            resolution: imageParams.resolution,
            quality: imageParams.quality,
            count: getImageCountForRequest(redrawMultiplier),
            imageUrls: [modelImageUrl],
            maskDataUrl: input.maskDataUrl,
            redrawProcessMode,
            lockUnmaskedPixels,
            pixelLockSourceImageUrl,
            model: getImageModelId(imageParams.model),
            modelConfigId: getImageModelConfigId(imageParams.model),
          }),
        });
        const payload = (await response.json()) as {
          images?: Array<{ url?: unknown; metadata?: unknown }>;
          error?: unknown;
        };
        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "局部重绘失败");
        }

        const seenGeneratedUrls = new Set<string>();
        const generatedImages =
          payload.images?.flatMap((image) => {
            const url = typeof image.url === "string" ? image.url.trim() : "";
            if (!url || seenGeneratedUrls.has(url)) return [];
            seenGeneratedUrls.add(url);
            return [
              {
                url,
                metadata:
                  image.metadata && typeof image.metadata === "object"
                    ? (image.metadata as Record<string, unknown>)
                    : undefined,
              },
            ];
          }) ?? [];
        const generatedImageUrl = generatedImages[0]?.url;
        if (!generatedImageUrl) {
          throw new Error("图片重绘接口没有返回可用图片。");
        }

        const generatedAt = Date.now();
        const generatedResults = await Promise.all(
          generatedImages.map(async (generatedImage, index) => {
            const { url } = generatedImage;
            const imageName =
              generatedImages.length > 1 ? `redraw-${generatedAt}-${index + 1}.png` : `redraw-${generatedAt}.png`;
            const dimensions: { width?: number; height?: number } = await readImageDimensions(url).catch(() => ({}));
            let displayUrl = url;
            let imageArtifactId: string | undefined;

            try {
              const generatedAsset = await storeWorkflowImageUrl(url, imageName, dimensions, "generated");
              displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));
              imageArtifactId = generatedAsset.id;
            } catch {
              displayUrl = url;
            }

            const artifact: WorkflowArtifact = {
              id: imageArtifactId || `artifact-${resultBaseNode.id}-redraw-${generatedAt}-${index + 1}`,
              kind: "image",
              label: imageName,
              createdAt: new Date().toISOString(),
              sourceNodeId: resultBaseNode.id,
              sourceOutputId: "image",
              url: displayUrl,
              width: dimensions.width,
              height: dimensions.height,
              metadata: {
                ...(imageArtifactId ? { storage: "indexeddb" } : {}),
                ...(generatedImage.metadata ?? {}),
                sourceKind: "generated",
                editMode: "redraw",
                redrawProcessMode,
                lockUnmaskedPixels,
                ...(lockUnmaskedPixels ? { composeMode: "pixel_locked" } : {}),
                hasMask: true,
                sourceNodeId: generationTargetNode.id,
                resultNodeId: resultBaseNode.id,
                sourceImageUrl,
                sourceImageArtifactId: imageParams.sourceImageArtifactId,
                userPrompt: prompt,
                sourcePrompt: prompt,
                sourceModelName: imageParams.model,
                quality: imageParams.quality,
                resolution: imageParams.resolution,
                batchIndex: index + 1,
                batchCount: generatedImages.length,
              },
            };

            return {
              sourceUrl: url,
              displayUrl,
              imageName,
              imageArtifactId,
              dimensions,
              artifact,
            };
          })
        );

        const completedAt = new Date().toISOString();
        const firstGeneratedResult = generatedResults[0];
        if (!firstGeneratedResult) {
          throw new Error("图片重绘接口没有返回可用图片。");
        }

        await Promise.all(
          generatedResults.map(async (result, index) => {
            const resultHistoryParams = {
              ...historyParams,
              ...(result.artifact.metadata ?? {}),
            };
            const historyPatch = {
              status: "success" as const,
              title: generatedResults.length > 1 ? `${generationTargetNode.data.title} 重绘结果 ${index + 1}` : result.imageName,
              nodeId: resultBaseNode.id,
              url: result.sourceUrl,
              thumbnailUrl: result.sourceUrl,
              previewUrl: result.sourceUrl,
              assetId: result.imageArtifactId ?? null,
              width: result.dimensions.width,
              height: result.dimensions.height,
              params: resultHistoryParams,
            };

            if (index === 0 && primaryHistoryId) {
              return historyService.updateHistoryItem(primaryHistoryId, historyPatch);
            }

            return historyService.createHistoryItem({
              canvasId: activeCanvasId,
              mediaType: "image",
              status: "success",
              source: "image_to_image",
              title: generatedResults.length > 1 ? `${generationTargetNode.data.title} 重绘结果 ${index + 1}` : result.imageName,
              url: result.sourceUrl,
              thumbnailUrl: result.sourceUrl,
              previewUrl: result.sourceUrl,
              nodeId: resultBaseNode.id,
              runId,
              assetId: result.imageArtifactId ?? null,
              prompt,
              modelName: imageParams.model,
              params: resultHistoryParams,
              width: result.dimensions.width,
              height: result.dimensions.height,
            });
          })
        );
        historyListCacheRef.current.clear();
        if (activeModal === "history") void refreshHistory({ force: true });

        const currentSnapshot = getCurrentCanvasSnapshot();
        const artifactIds = generatedResults.map((result) => result.artifact.id);
        const currentSourceNode = currentSnapshot.nodes.find((currentNode) => currentNode.id === generationTargetNode.id);
        if (!currentSourceNode || currentSourceNode.data.kind !== "image") {
          throw new Error("源图片节点已不存在，无法接出重绘结果。");
        }
        const currentResultNode = currentSnapshot.nodes.find((currentNode) => currentNode.id === resultBaseNode.id);
        if (!currentResultNode || currentResultNode.data.kind !== "image") {
          throw new Error("重绘结果节点已不存在，无法写入生成结果。");
        }

        const resultHistoryEntry: WorkflowNodeRunHistoryEntry = {
          id: runId,
          status: "success",
          startedAt: historyStartedAt,
          completedAt,
          inputArtifactIds,
          outputArtifactIds: artifactIds,
          message: generatedResults.length > 1 ? `局部重绘完成，共 ${generatedResults.length} 张` : "局部重绘完成",
        };
        const resultParams: WorkflowImageParams = {
          ...(resultBaseNode.data.params as WorkflowImageParams),
          prompt,
          model: imageParams.model,
          sourceKind: "generated",
          sourcePrompt: prompt,
          sourceModelName: imageParams.model,
          sourceImageUrl: firstGeneratedResult.displayUrl,
          sourceImageName: firstGeneratedResult.imageName,
          sourceImageArtifactId: firstGeneratedResult.imageArtifactId,
          sourceImageWidth: firstGeneratedResult.dimensions.width,
          sourceImageHeight: firstGeneratedResult.dimensions.height,
          aspectRatio: imageParams.aspectRatio,
          quality: imageParams.quality,
          resolution: imageParams.resolution,
          multiplier: redrawMultiplier,
          price: imageParams.price,
          displayImageWidth: undefined,
          displayImageHeight: undefined,
        };
        const nextEdges = currentSnapshot.edges.some((edge) => edge.id === redrawEdge.id)
          ? currentSnapshot.edges
          : addEdge(redrawEdge, currentSnapshot.edges);
        const nextNodes = ensureReferenceForEdge(
          currentSnapshot.nodes.map((currentNode): WorkflowCanvasNode => {
            if (currentNode.id !== resultBaseNode.id || currentNode.data.kind !== "image") {
              return { ...currentNode, selected: false };
            }

            return {
              ...currentNode,
              selected: true,
              data: {
                ...currentNode.data,
                status: "success",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                params: resultParams,
                artifacts: generatedResults.reduce(
                  (artifacts, result) => upsertNodeArtifact(artifacts, result.artifact),
                  currentNode.data.artifacts ?? []
                ),
                history: upsertNodeHistoryEntry(currentNode.data.history ?? [], resultHistoryEntry),
                outputs: updateNodeOutputArtifacts(currentNode.data.outputs, "image", artifactIds),
                error: undefined,
              },
            };
          }),
          redrawEdge
        );

        const historyAfterSnapshot = createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: resultBaseNode.id,
          selectedNodeIds: [resultBaseNode.id],
          selectedEdgeIds: [],
        });

        applyCanvasStateChange(
          generatedResults.length > 1 ? `局部重绘接出 ${generatedResults.length} 张图片` : "局部重绘接出图片",
          historyAfterSnapshot,
          generationBeforeSnapshot
        );
        showNotice(
          generatedResults.length > 1
            ? `局部重绘完成，已从原图接出 ${generatedResults.length} 张结果。`
            : "局部重绘完成，已从原图接出新图片节点。"
        );
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "局部重绘失败");
        const completedAt = new Date().toISOString();
        if (primaryHistoryId) {
          void historyService
            .updateHistoryItem(primaryHistoryId, {
              status: "failed",
              title: `${generationTargetNode.data.title} 局部重绘失败`,
              nodeId: resultBaseNode.id,
              params: historyParams,
            })
            .finally(() => {
              historyListCacheRef.current.clear();
              if (activeModal === "history") void refreshHistory({ force: true });
            });
        }

        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === resultBaseNode.id && currentNode.data.kind === "image"
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "error",
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                    history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                      id: runId,
                      status: "error",
                      startedAt,
                      completedAt,
                      inputArtifactIds,
                      outputArtifactIds: [],
                      message,
                    }),
                    error: {
                      message,
                      code: "image_redraw_failed",
                      at: completedAt,
                    },
                  },
                }
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      getCurrentCanvasSnapshot,
      refreshHistory,
      setEdges,
      setNodes,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  const runImageCrop = useCallback(
    async (input: {
      nodeId: string;
      sourceFrameSize: CropSize;
      sourceNaturalSize: CropSize;
      cropFrameRect: CropRect;
      cropPixelRect: CropPixelRect;
      aspectRatioPreset: CropAspectPreset;
    }) => {
      let generationBeforeSnapshot = getCurrentCanvasSnapshot();
      let generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可裁剪的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(generationTargetNode);
      generationBeforeSnapshot = getCurrentCanvasSnapshot();
      generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可裁剪的图片节点。");
      }

      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可裁剪的原图。");
      }

      const cropPixelRect = {
        x: Math.max(0, Math.round(input.cropPixelRect.x)),
        y: Math.max(0, Math.round(input.cropPixelRect.y)),
        width: Math.max(1, Math.round(input.cropPixelRect.width)),
        height: Math.max(1, Math.round(input.cropPixelRect.height)),
      };
      const sourceNaturalWidth = Math.round(input.sourceNaturalSize?.width || imageParams.sourceImageWidth || 0);
      const sourceNaturalHeight = Math.round(input.sourceNaturalSize?.height || imageParams.sourceImageHeight || 0);
      if (sourceNaturalWidth <= 0 || sourceNaturalHeight <= 0) {
        throw new Error("无法读取原图尺寸，请重新生成或保存为画布资产后再裁剪。");
      }
      if (cropPixelRect.x >= sourceNaturalWidth || cropPixelRect.y >= sourceNaturalHeight) {
        throw new Error("裁剪区域超出原图范围，请重新选择裁剪框。");
      }

      cropPixelRect.width = Math.min(cropPixelRect.width, sourceNaturalWidth - cropPixelRect.x);
      cropPixelRect.height = Math.min(cropPixelRect.height, sourceNaturalHeight - cropPixelRect.y);
      if (cropPixelRect.width <= 0 || cropPixelRect.height <= 0) {
        throw new Error("裁剪区域太小，请重新选择裁剪框。");
      }

      const generatedAt = Date.now();
      const runId = `run-${generationTargetNode.id}-crop-${generatedAt}`;
      const startedAt = new Date().toISOString();
      const imageName = `crop-${generatedAt}.png`;
      const prompt = "本地裁剪";
      const aspectRatio = getCropAspectRatioLabel(cropPixelRect, input.aspectRatioPreset, imageParams.aspectRatio);
      const inputArtifactIds = [imageParams.sourceImageArtifactId || generationTargetNode.id].filter((id): id is string => Boolean(id));
      const displayWidth = Math.min(720, Math.max(140, Math.round(input.cropFrameRect.width || Math.min(cropPixelRect.width, 360))));
      const displayHeight = Math.max(1, Math.round((displayWidth * cropPixelRect.height) / cropPixelRect.width));

      try {
        const cropBlob = await exportImageCropToBlob({
          imageUrl: sourceImageUrl,
          cropPixelRect,
          outputMimeType: "image/png",
        });
        const cropAsset = await storeWorkflowImageBlob(
          cropBlob,
          imageName,
          { width: cropPixelRect.width, height: cropPixelRect.height },
          "generated"
        );
        const displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(cropAsset));
        const resultNode = createWorkflowNode("image", getRedrawResultNodePosition(generationTargetNode, imageParams), generationBeforeSnapshot.nodes.length);
        const completedAt = new Date().toISOString();
        const artifact: WorkflowArtifact = {
          id: cropAsset.id,
          kind: "image",
          label: imageName,
          createdAt: completedAt,
          sourceNodeId: resultNode.id,
          sourceOutputId: "image",
          url: displayUrl,
          width: cropPixelRect.width,
          height: cropPixelRect.height,
          metadata: {
            storage: "indexeddb",
            sourceKind: "generated",
            editMode: "crop",
            sourceNodeId: generationTargetNode.id,
            resultNodeId: resultNode.id,
            sourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
            sourceImageArtifactId: imageParams.sourceImageArtifactId,
            sourceFrameSize: input.sourceFrameSize,
            sourceNaturalSize: { width: sourceNaturalWidth, height: sourceNaturalHeight },
            cropFrameRect: input.cropFrameRect,
            cropPixelRect,
            aspectRatioPreset: input.aspectRatioPreset,
            targetAspectRatio: aspectRatio,
          },
        };
        const historyEntry: WorkflowNodeRunHistoryEntry = {
          id: runId,
          status: "success",
          startedAt,
          completedAt,
          inputArtifactIds,
          outputArtifactIds: [artifact.id],
          message: "裁剪完成",
        };
        const resultParams: WorkflowImageParams = {
          ...(resultNode.data.params as WorkflowImageParams),
          prompt,
          model: "local-crop",
          sourceKind: "generated",
          sourcePrompt: prompt,
          sourceModelName: "local-crop",
          sourceImageUrl: displayUrl,
          sourceImageName: imageName,
          sourceImageArtifactId: cropAsset.id,
          sourceImageWidth: cropPixelRect.width,
          sourceImageHeight: cropPixelRect.height,
          aspectRatio,
          quality: imageParams.quality,
          resolution: imageParams.resolution,
          multiplier: "1x",
          price: imageParams.price,
          displayImageWidth: displayWidth,
          displayImageHeight: displayHeight,
        };
        const cropNode: WorkflowCanvasNode = {
          ...resultNode,
          selected: true,
          data: {
            ...resultNode.data,
            title: "裁剪",
            eyebrow: "图片",
            status: "success",
            runningStartedAt: undefined,
            canCancelGeneration: false,
            params: resultParams,
            artifacts: [artifact],
            history: [historyEntry],
            outputs: updateNodeOutputArtifacts(resultNode.data.outputs, "image", [artifact.id]),
            error: undefined,
            visualOperation: "crop",
            sourceNodeId: generationTargetNode.id,
            sourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
            cropPixelRect,
          },
        };
        const cropEdge: WorkflowCanvasEdge = {
          id: `edge-${generationTargetNode.id}-${resultNode.id}-crop-${generatedAt}`,
          source: generationTargetNode.id,
          sourceHandle: "right",
          target: resultNode.id,
          targetHandle: "left",
          type: "workflow",
          animated: false,
        };
        const nextEdges = addEdge(cropEdge, generationBeforeSnapshot.edges);
        const nextNodes = ensureReferenceForEdge(
          [
            ...generationBeforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })),
            cropNode,
          ],
          cropEdge
        );
        const historyAfterSnapshot = createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: cropNode.id,
          selectedNodeIds: [cropNode.id],
          selectedEdgeIds: [],
        });

        applyCanvasStateChange("裁剪图片", historyAfterSnapshot, generationBeforeSnapshot);
        showNotice("裁剪完成，已从原图接出新图片节点。");

        void historyService
          .createHistoryItem({
            canvasId: activeCanvasId,
            mediaType: "image",
            status: "success",
            source: "image_to_image",
            title: imageName,
            url: displayUrl,
            thumbnailUrl: displayUrl,
            previewUrl: displayUrl,
            nodeId: resultNode.id,
            runId,
            assetId: cropAsset.id,
            prompt,
            modelName: "local-crop",
            params: {
              editMode: "crop",
              sourceNodeId: generationTargetNode.id,
              resultNodeId: resultNode.id,
              sourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
              sourceImageArtifactId: imageParams.sourceImageArtifactId,
              sourceFrameSize: input.sourceFrameSize,
              sourceNaturalSize: { width: sourceNaturalWidth, height: sourceNaturalHeight },
              cropFrameRect: input.cropFrameRect,
              cropPixelRect,
              aspectRatioPreset: input.aspectRatioPreset,
              targetAspectRatio: aspectRatio,
            },
            width: cropPixelRect.width,
            height: cropPixelRect.height,
          })
          .catch((error) => {
            console.warn("[workflow-canvas] failed to create crop history item", {
              nodeId: resultNode.id,
              runId,
              error: error instanceof Error ? error.message : String(error),
            });
            showNotice("裁剪已完成，但历史库写入失败。");
          })
          .finally(() => {
            historyListCacheRef.current.clear();
            if (activeModal === "history") void refreshHistory({ force: true });
          });
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "裁剪失败");
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      getCurrentCanvasSnapshot,
      refreshHistory,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  const runImageExpand = useCallback(
    async (input: {
      nodeId: string;
      prompt: string;
      sourceFrameSize: ExpandSize;
      sourceNaturalSize?: ExpandSize;
      targetFrameRect: ExpandRect;
      marginsCanvas: ExpandMargins;
      aspectRatioPreset: ExpandAspectPreset;
      model: string;
      resolution: WorkflowImageParams["resolution"];
      count: number;
    }) => {
      let generationBeforeSnapshot = getCurrentCanvasSnapshot();
      let generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可扩图的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(generationTargetNode);
      generationBeforeSnapshot = getCurrentCanvasSnapshot();
      generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可扩图的图片节点。");
      }

      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可扩图的原图。");
      }

      const sourceNaturalWidth = Math.round(input.sourceNaturalSize?.width || imageParams.sourceImageWidth || 0);
      const sourceNaturalHeight = Math.round(input.sourceNaturalSize?.height || imageParams.sourceImageHeight || 0);
      if (sourceNaturalWidth <= 0 || sourceNaturalHeight <= 0) {
        throw new Error("无法读取原图尺寸，请重新生成或保存为画布资产后再扩图。");
      }

      const expandTotal =
        input.marginsCanvas.left + input.marginsCanvas.top + input.marginsCanvas.right + input.marginsCanvas.bottom;
      if (expandTotal <= 0) {
        throw new Error("请先向外扩展画布范围后再生成。");
      }

      const count = Math.min(Math.max(Math.floor(input.count || 1), 1), 4);
      const runId = `run-${generationTargetNode.id}-outpaint-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const prompt = input.prompt.trim();
      const displayPrompt = prompt || "根据原图自然扩展画面";
      const aspectRatio = getOutpaintAspectRatioLabel(input.targetFrameRect, input.aspectRatioPreset, imageParams.aspectRatio);
      const inputArtifactIds = [imageParams.sourceImageArtifactId || generationTargetNode.id].filter((id): id is string => Boolean(id));
      const historyParams = {
        editMode: "outpaint",
        sourceNodeId: generationTargetNode.id,
        sourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
        sourceImageArtifactId: imageParams.sourceImageArtifactId,
        sourceFrameSize: input.sourceFrameSize,
        targetFrameRect: input.targetFrameRect,
        expandMargins: input.marginsCanvas,
        targetAspectRatio: aspectRatio,
        aspectRatioPreset: input.aspectRatioPreset,
        model: input.model,
        resolution: input.resolution,
        count,
        prompt: displayPrompt,
      };

      showNotice("扩图生成中，正在创建统一目标画布和合并 mask。");

      try {
        const response = await fetch("/api/ai/outpaint", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sourceNodeId: generationTargetNode.id,
            sourceImageUrl,
            sourceNaturalWidth,
            sourceNaturalHeight,
            sourceCanvasRect: { x: 0, y: 0, width: input.sourceFrameSize.width, height: input.sourceFrameSize.height },
            targetCanvasRect: input.targetFrameRect,
            marginsCanvas: input.marginsCanvas,
            aspectRatioPreset: input.aspectRatioPreset,
            prompt,
            model: input.model,
            resolution: input.resolution,
            count,
            dryRun: false,
          }),
        });
        const payload = (await response.json()) as OutpaintResponsePayload;
        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "扩图生成失败，请稍后重试。");
        }

        const generatedImages =
          payload.images?.flatMap((image) => {
            const imageUrl = typeof image.imageUrl === "string" ? image.imageUrl.trim() : "";
            if (!imageUrl) return [];
            return [
              {
                imageUrl,
                width: typeof image.width === "number" ? image.width : undefined,
                height: typeof image.height === "number" ? image.height : undefined,
                sourceRectInOutput:
                  image.sourceRectInOutput && typeof image.sourceRectInOutput === "object"
                    ? (image.sourceRectInOutput as Record<string, unknown>)
                    : undefined,
                metadata:
                  image.metadata && typeof image.metadata === "object"
                    ? (image.metadata as Record<string, unknown>)
                    : undefined,
              },
            ];
          }) ?? [];

        if (generatedImages.length === 0) {
          throw new Error("扩图接口没有返回可用图片。");
        }

        const generatedAt = Date.now();
        let historyFailureNoticeShown = false;
        const generatedResults = await Promise.all(
          generatedImages.map(async (generatedImage, index) => {
            const resultNode = createWorkflowNode(
              "image",
              {
                x: generationTargetNode.position.x + input.targetFrameRect.x + index * (input.targetFrameRect.width + REDRAW_RESULT_NODE_GAP),
                y: generationTargetNode.position.y + input.targetFrameRect.y,
              },
              generationBeforeSnapshot.nodes.length + index
            );
            const imageName = generatedImages.length > 1 ? `outpaint-${generatedAt}-${index + 1}.png` : `outpaint-${generatedAt}.png`;
            const dimensions = {
              width: generatedImage.width,
              height: generatedImage.height,
            };
            const fallbackDimensions: { width?: number; height?: number } =
              dimensions.width && dimensions.height ? dimensions : await readImageDimensions(generatedImage.imageUrl).catch(() => ({}));
            let displayUrl = generatedImage.imageUrl;
            let imageArtifactId: string | undefined;

            try {
              const generatedAsset = await storeWorkflowImageUrl(generatedImage.imageUrl, imageName, fallbackDimensions, "generated");
              displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));
              imageArtifactId = generatedAsset.id;
            } catch {
              displayUrl = generatedImage.imageUrl;
            }

            const completedAt = new Date().toISOString();
            const artifact: WorkflowArtifact = {
              id: imageArtifactId || `artifact-${resultNode.id}-outpaint-${generatedAt}-${index + 1}`,
              kind: "image",
              label: imageName,
              createdAt: completedAt,
              sourceNodeId: resultNode.id,
              sourceOutputId: "image",
              url: displayUrl,
              width: fallbackDimensions.width,
              height: fallbackDimensions.height,
              metadata: {
                ...(imageArtifactId ? { storage: "indexeddb" } : {}),
                ...(generatedImage.metadata ?? {}),
                sourceKind: "generated",
                editMode: "outpaint",
                sourceNodeId: generationTargetNode.id,
                resultNodeId: resultNode.id,
                sourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
                sourceImageArtifactId: imageParams.sourceImageArtifactId,
                sourceFrameSize: input.sourceFrameSize,
                targetFrameRect: input.targetFrameRect,
                expandMargins: input.marginsCanvas,
                targetAspectRatio: aspectRatio,
                aspectRatioPreset: input.aspectRatioPreset,
                userPrompt: displayPrompt,
                sourcePrompt: displayPrompt,
                sourceModelName: input.model,
                resolution: input.resolution,
                count,
                batchIndex: index + 1,
                batchCount: generatedImages.length,
              },
            };
            const historyEntry: WorkflowNodeRunHistoryEntry = {
              id: `${runId}-${index + 1}`,
              status: "success",
              startedAt,
              completedAt,
              inputArtifactIds,
              outputArtifactIds: [artifact.id],
              message: "扩图完成",
            };
            const resultParams: WorkflowImageParams = {
              ...(resultNode.data.params as WorkflowImageParams),
              prompt: displayPrompt,
              model: input.model,
              sourceKind: "generated",
              sourcePrompt: displayPrompt,
              sourceModelName: input.model,
              sourceImageUrl: displayUrl,
              sourceImageName: imageName,
              sourceImageArtifactId: imageArtifactId,
              sourceImageWidth: fallbackDimensions.width,
              sourceImageHeight: fallbackDimensions.height,
              aspectRatio,
              quality: imageParams.quality,
              resolution: input.resolution,
              multiplier: `${count}x`,
              price: imageParams.price,
              displayImageWidth: input.targetFrameRect.width,
              displayImageHeight: input.targetFrameRect.height,
            };
            const node: WorkflowCanvasNode = {
              ...resultNode,
              selected: index === 0,
              data: {
                ...resultNode.data,
                status: "success",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                params: resultParams,
                artifacts: [artifact],
                history: [historyEntry],
                outputs: updateNodeOutputArtifacts(resultNode.data.outputs, "image", [artifact.id]),
                error: undefined,
                visualOperation: "outpaint",
                sourceNodeId: generationTargetNode.id,
                sourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
                sourceRectInOutput: generatedImage.sourceRectInOutput,
                expandMargins: input.marginsCanvas,
                marginsPixels: generatedImage.metadata?.marginsPixels,
              },
            };
            const edge: WorkflowCanvasEdge = {
              id: `edge-${generationTargetNode.id}-${resultNode.id}-${Date.now()}-${index + 1}`,
              source: generationTargetNode.id,
              sourceHandle: "right",
              target: resultNode.id,
              targetHandle: "left",
              type: "workflow",
              animated: false,
            };

            void historyService
              .createHistoryItem({
                canvasId: activeCanvasId,
                mediaType: "image",
                status: "success",
                source: "image_to_image",
                title: generatedImages.length > 1 ? `${generationTargetNode.data.title} 扩图结果 ${index + 1}` : imageName,
                url: generatedImage.imageUrl,
                thumbnailUrl: generatedImage.imageUrl,
                previewUrl: generatedImage.imageUrl,
                nodeId: resultNode.id,
                runId,
                assetId: imageArtifactId ?? null,
                prompt: displayPrompt,
                modelName: input.model,
                params: {
                  ...historyParams,
                  ...(artifact.metadata ?? {}),
                  resultNodeId: resultNode.id,
                },
                width: fallbackDimensions.width,
                height: fallbackDimensions.height,
              })
              .catch((error) => {
                console.warn("[workflow-canvas] failed to create outpaint history item", {
                  nodeId: resultNode.id,
                  runId,
                  batchIndex: index + 1,
                  error: error instanceof Error ? error.message : String(error),
                });
                if (!historyFailureNoticeShown) {
                  historyFailureNoticeShown = true;
                  showNotice("扩图已完成，但历史库写入失败。");
                }
              })
              .finally(() => {
                historyListCacheRef.current.clear();
                if (activeModal === "history") void refreshHistory({ force: true });
              });

            return { node, edge, artifact };
          })
        );

        const nextEdges = generatedResults.reduce((edges, result) => addEdge(result.edge, edges), generationBeforeSnapshot.edges);
        const nextNodes = generatedResults.reduce(
          (nodes, result) => ensureReferenceForEdge(nodes, result.edge),
          [
            ...generationBeforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })),
            ...generatedResults.map((result) => result.node),
          ]
        );
        const selectedResultNodeId = generatedResults[0]?.node.id ?? null;
        const historyAfterSnapshot = createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: selectedResultNodeId,
          selectedNodeIds: selectedResultNodeId ? [selectedResultNodeId] : [],
          selectedEdgeIds: [],
        });

        applyCanvasStateChange(
          generatedResults.length > 1 ? `扩图接出 ${generatedResults.length} 张图片` : "扩图接出图片",
          historyAfterSnapshot,
          generationBeforeSnapshot
        );
        showNotice(
          generatedResults.length > 1
            ? `扩图完成，已从原图接出 ${generatedResults.length} 张结果。`
            : "扩图完成，已从原图接出新图片节点。"
        );
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "扩图生成失败，请稍后重试。");
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      getCurrentCanvasSnapshot,
      refreshHistory,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );
  const runImageGeneration = useCallback(
    async (node: WorkflowCanvasNode, options?: { nodes?: WorkflowCanvasNode[] }) => {
      if (node.data.kind !== "image") return;

      if (isDetailPageScreenNode(node)) {
        return runDetailPageScreenGeneration(node, options);
      }

      if (isDetailPageStitchNode(node)) {
        return runLongImageStitch(node, { nodes: options?.nodes, edges });
      }

      const contextNodes = options?.nodes ?? nodes;
      const usedOptionsNodes = Boolean(options?.nodes);
      const stateTargetNode = nodes.find((currentNode) => currentNode.id === node.id) ?? null;
      const optionsTargetNode = options?.nodes?.find((currentNode) => currentNode.id === node.id) ?? null;
      const generationTargetNode = contextNodes.find((currentNode) => currentNode.id === node.id) ?? node;
      const generationContext = collectGenerationContext({
        targetNodeId: generationTargetNode.id,
        nodes: contextNodes,
        edges,
        maxReferenceDepth: 1,
      });
      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const prompt = generationContext.finalPrompt;
      const resolvedImageUrls = generationContext.imageUrls;
      const inputArtifactIds = generationContext.inputArtifactIds;
      const runId = `run-${generationTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      if (!prompt) {
        const diag = generationContext.diagnostics;
        const refTextCount = diag.referencedTextPromptCount;
        const refImageCount = diag.referencedImageCount;
        const directRefCount = diag.directReferenceCount;

        let detail = "";
        if (directRefCount === 0) {
          detail = "没有检测到任何上游引用。请确保已从上游节点连线到当前节点。";
        } else if (refTextCount === 0 && refImageCount > 0) {
          detail = "上游有图片节点引用，但没有文本提示词。请在当前节点填写描述，或接入带内容的文本节点。";
        } else {
          detail = `检测到 ${refTextCount} 条文本引用、${refImageCount} 条图片引用，但合并后的提示词为空。请检查上游节点内容。`;
        }

        console.warn("[workflow-canvas] empty prompt diagnostic", {
          directRefCount,
          refTextCount,
          refImageCount,
          skippedRefCount: diag.skippedReferenceCount,
          warnings: diag.warnings,
          finalPromptSections: diag.finalPromptSectionCount,
          hasRefInstruction: diag.hasReferenceInstruction,
        });

        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === generationTargetNode.id
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: "warning",
                  },
                }
              : currentNode
          )
        );
        const message = `Image 节点需要先填写生成描述，或接入带内容的文本节点。${detail ? `\n${detail}` : ""}`;
        showNotice(message);
        throw new Error(message);
      }

      const generationBeforeSnapshot = getCurrentCanvasSnapshot();
      const abortController = new AbortController();
      const throwIfGenerationCancelled = () => {
        if (abortController.signal.aborted) {
          throw buildCancelledGenerationError();
        }
      };
      imageGenerationControllersRef.current.set(generationTargetNode.id, abortController);

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === generationTargetNode.id && currentNode.data.kind === "image"
            ? {
                ...currentNode,
                data: {
                  ...currentNode.data,
                  status: "running",
                  runningStartedAt: startedAt,
                  canCancelGeneration: true,
                  history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                    id: runId,
                    status: "running",
                    startedAt,
                    inputArtifactIds,
                    outputArtifactIds: [],
                    message: "图片生成中",
                  }),
                  error: undefined,
                },
              }
            : currentNode
        )
      );
      showNotice("图片生成中，正在调用出图模型。");
      const historySource = resolvedImageUrls.length ? "image_to_image" : "text_to_image";
      const historyParams = {
        aspectRatio: imageParams.aspectRatio,
        quality: imageParams.quality,
        resolution: imageParams.resolution,
        multiplier: imageParams.multiplier,
        referenceCount: resolvedImageUrls.length,
      };
      let primaryHistoryId: string | null = null;
      let historyStartedAt = startedAt;

      try {
        const runningHistory = await historyService.createHistoryItem({
          canvasId: activeCanvasId,
          mediaType: "image",
          status: "running",
          source: historySource,
          title: `${generationTargetNode.data.title} 生成中`,
          nodeId: generationTargetNode.id,
          runId,
          prompt,
          modelName: imageParams.model,
          params: historyParams,
        });
        primaryHistoryId = runningHistory.id;
        historyStartedAt = runningHistory.createdAt;
        historyListCacheRef.current.clear();
        if (activeModal === "history") void refreshHistory({ force: true });
      } catch {
        primaryHistoryId = null;
      }

      try {
        const modelImageUrls = await Promise.all(resolvedImageUrls.map((url) => resolveModelImageUrl(url)));
        const stateReferenceSourceIds = new Set((stateTargetNode?.data.references ?? []).map((reference) => reference.sourceNodeId));
        const optionsReferenceSourceIds = (optionsTargetNode?.data.references ?? []).map((reference) => reference.sourceNodeId) ?? [];
        const referencesResolvedFromOptionsNodes =
          usedOptionsNodes &&
          optionsTargetNode !== null &&
          (stateTargetNode === null ||
            optionsReferenceSourceIds.length !== stateReferenceSourceIds.size ||
            optionsReferenceSourceIds.some((referenceNodeId) => !stateReferenceSourceIds.has(referenceNodeId)));
        logWorkflowImageGenerationDiagnostics({
          nodeId: generationTargetNode.id,
          toolCallTargetNodeId: node.id,
          promptLength: prompt.length,
          diagnostics: generationContext.diagnostics,
          imageUrls: resolvedImageUrls,
          finalImageUrls: modelImageUrls,
          usedOptionsNodes,
          optionsNodesCount: options?.nodes?.length ?? 0,
          stateNodesCount: nodes.length,
          targetNodeExistsInOptionsNodes: Boolean(optionsTargetNode),
          targetNodeExistsInStateNodes: Boolean(stateTargetNode),
          referencesResolvedFromOptionsNodes,
        });
        if (process.env.NODE_ENV === "development") {
          console.info("[image-debug] /api/ai/image request", {
            targetNodeId: generationTargetNode.id,
            model: getImageModelId(imageParams.model),
            ratio: getImageRatioForRequest(imageParams),
            resolution: imageParams.resolution,
            quality: imageParams.quality,
            count: getImageCountForRequest(imageParams.multiplier),
            promptLength: prompt.length,
            promptPreview: prompt.slice(0, 300),
            imageUrlsLength: modelImageUrls.length,
            imageUrlsSummary: modelImageUrls.map(summarizeImageUrl),
          });
        }
        console.info("[workflow-canvas] Generating image", {
          model: getImageModelId(imageParams.model),
          ratio: getImageRatioForRequest(imageParams),
          resolution: imageParams.resolution,
          quality: imageParams.quality,
          count: getImageCountForRequest(imageParams.multiplier),
          promptLength: prompt.length,
          imageUrlsCount: modelImageUrls.length,
          imageUrlTypes: modelImageUrls.map((u) => u.startsWith("data:") ? "data_url" : u.startsWith("blob:") ? "blob_url" : "http_url"),
          diagnosticRefCount: generationContext.diagnostics.directReferenceCount,
          diagnosticImageCount: generationContext.diagnostics.referencedImageCount,
          diagnosticWarnings: generationContext.diagnostics.warnings,
        });
        const response = await fetch("/api/ai/image", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: abortController.signal,
          body: JSON.stringify({
            prompt,
            ratio: getImageRatioForRequest(imageParams),
            resolution: imageParams.resolution,
            quality: imageParams.quality,
            count: getImageCountForRequest(imageParams.multiplier),
            imageUrls: modelImageUrls,
            model: getImageModelId(imageParams.model),
            modelConfigId: getImageModelConfigId(imageParams.model),
          }),
        });
        const payload = (await response.json()) as { images?: Array<{ url?: unknown }>; error?: unknown };
        throwIfGenerationCancelled();

        console.info("[workflow-canvas] API response", {
          ok: response.ok,
          imagesCount: payload.images?.length ?? 0,
          hasFirstImage: Boolean(payload.images?.[0]?.url),
          error: payload.error,
        });

        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "图片生成失败");
        }

        const generatedImageUrls = Array.from(
          new Set(
            payload.images
              ?.map((image) => image.url)
              .filter((url): url is string => typeof url === "string" && url.trim().length > 0)
              .map((url) => url.trim()) ?? []
          )
        );
        const generatedImageUrl = generatedImageUrls[0];

        if (!generatedImageUrl) {
          throw new Error("图片生成接口没有返回可用图片。");
        }

        const generatedAt = Date.now();
        const generatedResults = await Promise.all(
          generatedImageUrls.map(async (url, index) => {
            const imageName =
              generatedImageUrls.length > 1 ? `generated-${generatedAt}-${index + 1}.png` : `generated-${generatedAt}.png`;
            const dimensions: { width?: number; height?: number } = await readImageDimensions(url).catch(() => ({}));
            let displayUrl = url;
            let imageArtifactId: string | undefined;

            try {
              const generatedAsset = await storeWorkflowImageUrl(url, imageName, dimensions, "generated");
              displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));
              imageArtifactId = generatedAsset.id;
            } catch {
              displayUrl = url;
            }

            const artifact: WorkflowArtifact = {
              id: imageArtifactId || `artifact-${generationTargetNode.id}-image-${generatedAt}-${index + 1}`,
              kind: "image",
              label: imageName,
              createdAt: new Date().toISOString(),
              sourceNodeId: generationTargetNode.id,
              sourceOutputId: "image",
              url: displayUrl,
              width: dimensions.width,
              height: dimensions.height,
              metadata: {
                ...(imageArtifactId ? { storage: "indexeddb" } : {}),
                sourceKind: "generated",
                sourcePrompt: prompt,
                sourceModelName: imageParams.model,
                batchIndex: index + 1,
                batchCount: generatedImageUrls.length,
              },
            };

            return {
              sourceUrl: url,
              displayUrl,
              imageName,
              imageArtifactId,
              dimensions,
              artifact,
            };
          })
        );
        throwIfGenerationCancelled();

        const completedAt = new Date().toISOString();
        const firstGeneratedResult = generatedResults[0];

        if (!firstGeneratedResult) {
          throw new Error("图片生成接口没有返回可用图片。");
        }

        await Promise.all(
          generatedResults.map(async (result, index) => {
            const historyPatch = {
              status: "success" as const,
              title: generatedResults.length > 1 ? `${generationTargetNode.data.title} 结果 ${index + 1}` : result.imageName,
              url: result.sourceUrl,
              thumbnailUrl: result.sourceUrl,
              previewUrl: result.sourceUrl,
              assetId: result.imageArtifactId ?? null,
              width: result.dimensions.width,
              height: result.dimensions.height,
            };

            if (index === 0 && primaryHistoryId) {
              return historyService.updateHistoryItem(primaryHistoryId, historyPatch);
            }

            return historyService.createHistoryItem({
              canvasId: activeCanvasId,
              mediaType: "image",
              status: "success",
              source: historySource,
              title: generatedResults.length > 1 ? `${generationTargetNode.data.title} 结果 ${index + 1}` : result.imageName,
              url: result.sourceUrl,
              thumbnailUrl: result.sourceUrl,
              previewUrl: result.sourceUrl,
              nodeId: generationTargetNode.id,
              runId,
              assetId: result.imageArtifactId ?? null,
              prompt,
              modelName: imageParams.model,
              params: historyParams,
              width: result.dimensions.width,
              height: result.dimensions.height,
            });
          })
        );
        historyListCacheRef.current.clear();
        if (activeModal === "history") void refreshHistory({ force: true });

        const currentSnapshot = getCurrentCanvasSnapshot();
        const currentTargetNode = currentSnapshot.nodes.find((currentNode) => currentNode.id === generationTargetNode.id);
        const originalTargetNode = generationBeforeSnapshot.nodes.find((currentNode) => currentNode.id === generationTargetNode.id);

        if (!currentTargetNode || currentTargetNode.data.kind !== "image") {
          return {
            nodeId: generationTargetNode.id,
            status: "success" as const,
            prompt,
            artifactIds: generatedResults.map((result) => result.artifact.id),
            generatedImageUrl: firstGeneratedResult.displayUrl,
            generatedCount: generatedResults.length,
            historyId: primaryHistoryId,
          };
        }

        const artifactIds = generatedResults.map((result) => result.artifact.id);
        const generatedNodeIds = [generationTargetNode.id];
        const nextNodes = [
          ...currentSnapshot.nodes.map((currentNode): WorkflowCanvasNode => {
            if (currentNode.id === generationTargetNode.id && currentNode.data.kind === "image") {
              const nextParams: WorkflowImageParams = {
                ...(currentNode.data.params as WorkflowImageParams),
                sourceKind: "generated",
                sourcePrompt: prompt,
                sourceModelName: imageParams.model,
                sourceImageUrl: firstGeneratedResult.displayUrl,
                sourceImageName: firstGeneratedResult.imageName,
                sourceImageArtifactId: firstGeneratedResult.imageArtifactId,
                sourceImageWidth: firstGeneratedResult.dimensions.width,
                sourceImageHeight: firstGeneratedResult.dimensions.height,
                displayImageWidth: undefined,
                displayImageHeight: undefined,
              };

              return {
                ...currentNode,
                selected: true,
                data: {
                  ...currentNode.data,
                  status: "success",
                  runningStartedAt: undefined,
                  canCancelGeneration: false,
                  params: nextParams,
                  artifacts: generatedResults.reduce(
                    (artifacts, result) => upsertNodeArtifact(artifacts, result.artifact),
                    currentNode.data.artifacts ?? []
                  ),
                  history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                    id: runId,
                    status: "success",
                    startedAt: historyStartedAt,
                    completedAt,
                    inputArtifactIds,
                    outputArtifactIds: artifactIds,
                    message: generatedResults.length > 1 ? `图片生成完成，共 ${generatedResults.length} 张` : "图片生成完成",
                  }),
                  outputs: updateNodeOutputArtifacts(currentNode.data.outputs, "image", artifactIds),
                  error: undefined,
                },
              };
            }

            const currentReferences = currentNode.data.references ?? [];
            let hasUpdatedReference = false;
            const nextReferences = currentReferences.map((reference) => {
              if (reference.sourceNodeId !== generationTargetNode.id) return reference;
              hasUpdatedReference = true;

              return {
                ...reference,
                label: firstGeneratedResult.imageName,
                imageUrl: firstGeneratedResult.displayUrl,
                imageName: firstGeneratedResult.imageName,
                imageArtifactId: firstGeneratedResult.imageArtifactId,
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
          }),
        ];
        const historyBeforeNodes = currentSnapshot.nodes.map((currentNode) => {
          if (currentNode.id !== generationTargetNode.id || !originalTargetNode) {
            return { ...currentNode, selected: false };
          }

          return {
            ...originalTargetNode,
            position: currentNode.position,
            selected: false,
          };
        });
        const historyBeforeSnapshot = createCanvasSnapshotRef.current(historyBeforeNodes, currentSnapshot.edges, generationBeforeSnapshot.selection);
        const historyAfterSnapshot = createCanvasSnapshotRef.current(nextNodes, currentSnapshot.edges, {
          selectedNodeId: generationTargetNode.id,
          selectedNodeIds: generatedNodeIds,
          selectedEdgeIds: [],
        });

        applyCanvasStateChange(
          generatedResults.length > 1 ? `生成 ${generatedResults.length} 张图片` : "生成图片",
          historyAfterSnapshot,
          historyBeforeSnapshot
        );
        showNotice(
          generatedResults.length > 1
            ? `图片生成完成，已收纳为 ${generatedResults.length} 张结果。`
            : "图片生成完成，结果已回填到 Image 节点并写入历史。"
        );
        return {
          nodeId: generationTargetNode.id,
          status: "success" as const,
          prompt,
          artifactIds,
          generatedImageUrl: firstGeneratedResult.displayUrl,
          generatedCount: generatedResults.length,
          generatedNodeIds,
          historyId: primaryHistoryId,
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "图片生成失败");
        const completedAt = new Date().toISOString();
        const cancelled = isCancelledGenerationError(error);
        const finalMessageSafe = cancelled ? "已取消图片生成。" : message;
        if (primaryHistoryId) {
          void historyService
            .updateHistoryItem(primaryHistoryId, {
              status: cancelled ? "cancelled" : "failed",
              title: `${generationTargetNode.data.title} 生成失败`,
              errorCode: cancelled ? "image_generation_cancelled" : "image_generation_failed",
              errorMessage: finalMessageSafe,
            })
            .then(() => {
              historyListCacheRef.current.clear();
              if (activeModal === "history") void refreshHistory({ force: true });
            });
        }
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === generationTargetNode.id && currentNode.data.kind === "image"
              ? {
                  ...currentNode,
                  data: {
                    ...currentNode.data,
                    status: cancelled ? getImageNodeRestingStatus(currentNode) : "error",
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                    history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                      id: runId,
                      status: cancelled ? "cancelled" : "error",
                      startedAt: historyStartedAt,
                      completedAt,
                      inputArtifactIds,
                      outputArtifactIds: [],
                      message: finalMessageSafe,
                    }),
                    error: cancelled
                      ? undefined
                      : {
                          message: finalMessageSafe,
                          code: "image_generation_failed",
                          at: completedAt,
                        },
                  },
                }
              : currentNode
          )
        );
        showNotice(finalMessageSafe);
        if (!cancelled) {
          throw error instanceof Error ? error : new Error(finalMessageSafe);
        }
      } finally {
        if (imageGenerationControllersRef.current.get(generationTargetNode.id) === abortController) {
          imageGenerationControllersRef.current.delete(generationTargetNode.id);
        }
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      edges,
      getCurrentCanvasSnapshot,
      nodes,
      refreshHistory,
      runDetailPageScreenGeneration,
      runLongImageStitch,
      setNodes,
      showNotice,
      trackAssetObjectUrl,
    ]
  );

  useEffect(() => {
    const handleNodeImageRedrawExit = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      setActiveRedrawNodeId((current) => (current === detail.nodeId ? null : current));
    };

    const handleNodeImageRedrawSubmit = (event: Event) => {
      const detail = (event as CustomEvent<RedrawSubmitEventDetail>).detail;
      if (!detail?.nodeId || !detail.maskDataUrl) {
        detail?.onComplete?.({ ok: false, error: "缺少局部重绘遮罩。" });
        return;
      }

      void runImageRedraw({
        nodeId: detail.nodeId,
        prompt: typeof detail.prompt === "string" ? detail.prompt : "",
        maskDataUrl: detail.maskDataUrl,
        maskWidth: Number(detail.maskWidth) || 0,
        maskHeight: Number(detail.maskHeight) || 0,
        multiplier: detail.multiplier,
        processMode: detail.processMode,
      }).then(
        () => {
          setActiveRedrawNodeId((current) => (current === detail.nodeId ? null : current));
          detail.onComplete?.({ ok: true });
        },
        (error) => {
          detail.onComplete?.({ ok: false, error: error instanceof Error ? error.message : "局部重绘失败" });
        }
      );
    };

    window.addEventListener(NODE_IMAGE_REDRAW_EXIT_EVENT, handleNodeImageRedrawExit as EventListener);
    window.addEventListener(NODE_IMAGE_REDRAW_SUBMIT_EVENT, handleNodeImageRedrawSubmit as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_REDRAW_EXIT_EVENT, handleNodeImageRedrawExit as EventListener);
      window.removeEventListener(NODE_IMAGE_REDRAW_SUBMIT_EVENT, handleNodeImageRedrawSubmit as EventListener);
    };
  }, [runImageRedraw]);

  useEffect(() => {
    const handleNodeImageExpandExit = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      setActiveExpandNodeId((current) => (current === detail.nodeId ? null : current));
    };

    const handleNodeImageExpandSubmit = (event: Event) => {
      const detail = (event as CustomEvent<ExpandSubmitEventDetail>).detail;
      if (!detail?.nodeId || !detail.sourceFrameSize || !detail.targetFrameRect || !detail.marginsCanvas) {
        detail?.onComplete?.({ ok: false, error: "缺少扩图范围。" });
        return;
      }

      void runImageExpand({
        nodeId: detail.nodeId,
        prompt: typeof detail.prompt === "string" ? detail.prompt : "",
        sourceFrameSize: detail.sourceFrameSize,
        sourceNaturalSize: detail.sourceNaturalSize,
        targetFrameRect: detail.targetFrameRect,
        marginsCanvas: detail.marginsCanvas,
        aspectRatioPreset: detail.aspectRatioPreset ?? "custom",
        model: typeof detail.model === "string" && detail.model.trim() ? detail.model.trim() : "gpt-image-2",
        resolution:
          detail.resolution === "1k" || detail.resolution === "2k" || detail.resolution === "4k"
            ? detail.resolution
            : "2k",
        count: Number(detail.count) || 1,
      }).then(
        () => {
          setActiveExpandNodeId((current) => (current === detail.nodeId ? null : current));
          detail.onComplete?.({ ok: true });
        },
        (error) => {
          detail.onComplete?.({ ok: false, error: error instanceof Error ? error.message : "扩图失败" });
        }
      );
    };

    window.addEventListener(NODE_IMAGE_EXPAND_EXIT_EVENT, handleNodeImageExpandExit as EventListener);
    window.addEventListener(NODE_IMAGE_EXPAND_SUBMIT_EVENT, handleNodeImageExpandSubmit as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_EXPAND_EXIT_EVENT, handleNodeImageExpandExit as EventListener);
      window.removeEventListener(NODE_IMAGE_EXPAND_SUBMIT_EVENT, handleNodeImageExpandSubmit as EventListener);
    };
  }, [runImageExpand]);

  useEffect(() => {
    const handleNodeImageCropExit = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      setActiveCropNodeId((current) => (current === detail.nodeId ? null : current));
    };

    const handleNodeImageCropSubmit = (event: Event) => {
      const detail = (event as CustomEvent<CropSubmitEventDetail>).detail;
      if (!detail?.nodeId || !detail.sourceFrameSize || !detail.sourceNaturalSize || !detail.cropFrameRect || !detail.cropPixelRect) {
        detail?.onComplete?.({ ok: false, error: "缺少裁剪范围。" });
        return;
      }

      void runImageCrop({
        nodeId: detail.nodeId,
        sourceFrameSize: detail.sourceFrameSize,
        sourceNaturalSize: detail.sourceNaturalSize,
        cropFrameRect: detail.cropFrameRect,
        cropPixelRect: detail.cropPixelRect,
        aspectRatioPreset: detail.aspectRatioPreset ?? "custom",
      }).then(
        () => {
          setActiveCropNodeId((current) => (current === detail.nodeId ? null : current));
          detail.onComplete?.({ ok: true });
        },
        (error) => {
          detail.onComplete?.({ ok: false, error: error instanceof Error ? error.message : "裁剪失败" });
        }
      );
    };

    window.addEventListener(NODE_IMAGE_CROP_EXIT_EVENT, handleNodeImageCropExit as EventListener);
    window.addEventListener(NODE_IMAGE_CROP_SUBMIT_EVENT, handleNodeImageCropSubmit as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_CROP_EXIT_EVENT, handleNodeImageCropExit as EventListener);
      window.removeEventListener(NODE_IMAGE_CROP_SUBMIT_EVENT, handleNodeImageCropSubmit as EventListener);
    };
  }, [runImageCrop]);

  const runWorkflowCheck = useCallback(() => {
    const selectedNodeSnapshot = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) : null;
    const shouldRunImageGeneration = selectedNodeSnapshot?.data.kind === "image";
    const shouldRunVisualReverse =
      selectedNodeSnapshot?.data.kind === "text" &&
      (selectedNodeSnapshot.data.references ?? []).some((reference) => reference.sourceNodeKind === "image");

    if (selectedNodeSnapshot && shouldRunImageGeneration) {
      void runImageGeneration(selectedNodeSnapshot).catch((error) => {
        console.warn("[workflow-canvas] image generation failed", error);
      });
      return;
    }

    if (selectedNodeSnapshot && shouldRunVisualReverse) {
      void runVisualReverse(selectedNodeSnapshot).catch((error) => {
        console.warn("[workflow-canvas] visual reverse failed", error);
      });
      return;
    }

    const issues = validateWorkflow(nodes, edges);
    const issueNodeIds = new Set(issues.map((issue) => issue.nodeId).filter(Boolean));

    setNodes((current) =>
      current.map((node) => ({
        ...node,
        data: {
          ...node.data,
          status: issueNodeIds.has(node.id) ? "warning" : "ready",
        },
      }))
    );

    if (issues.length === 0) {
      showNotice("运行前检查通过，后续可以接真实生成接口。");
      return;
    }

    showNotice(issues[0].message);
  }, [edges, nodes, runImageGeneration, runVisualReverse, selectedNodeId, setNodes, showNotice]);

  const selectedImageNodeForWorkflow = useMemo(() => {
    const preferredIds = [selectedNodeId, ...selectedNodeIds].filter((id): id is string => Boolean(id));
    return preferredIds
      .map((id) => nodes.find((node) => node.id === id))
      .find((node): node is WorkflowCanvasNode => Boolean(node && node.data.kind === "image")) ?? null;
  }, [nodes, selectedNodeId, selectedNodeIds]);

  const insertOneClickDetailPageWorkflow = useCallback(() => {
    const before = getCurrentCanvasSnapshot();
    const productNode = selectedImageNodeForWorkflow;
    const basePosition = productNode
      ? { x: productNode.position.x, y: productNode.position.y - 180 }
      : reactFlow.screenToFlowPosition({
          x: Math.max(180, window.innerWidth * 0.14),
          y: Math.max(220, window.innerHeight * 0.34),
        });
    const template = createOneClickDetailPageWorkflowTemplate({
      basePosition,
      existingNodeCount: before.nodes.length,
      productNode,
    });
    const createdNodeIdSet = new Set(template.createdNodeIds);
    const nextEdges = [...before.edges.map((edge) => ({ ...edge, selected: false })), ...template.edges];
    const nextNodes = syncNodeReferencesWithEdges(
      [
        ...before.nodes.map((node) => ({ ...node, selected: false })),
        ...template.nodes.map((node) => ({ ...node, selected: true })),
      ],
      nextEdges
    ).map((node) => ({ ...node, selected: createdNodeIdSet.has(node.id) }));

    applyCanvasStateChange(
      "插入一键详情页工作流",
      createCanvasSnapshotRef.current(nextNodes, nextEdges, {
        selectedNodeId: template.createdNodeIds[0] ?? template.productNodeId,
        selectedNodeIds: template.createdNodeIds,
        selectedEdgeIds: [],
      }),
      before
    );
    setWorkflowName((currentName) => {
      const trimmedName = currentName.trim();
      return trimmedName && trimmedName !== "Untitled" ? currentName : template.name;
    });
    setActiveModal(null);
    showNotice(productNode ? "已基于选中的产品图插入一键详情页工作流。" : "已插入一键详情页工作流，请先把产品白底图放到占位节点。");
  }, [
    applyCanvasStateChange,
    getCurrentCanvasSnapshot,
    reactFlow,
    selectedImageNodeForWorkflow,
    setWorkflowName,
    showNotice,
  ]);

  const agent = useWorkflowAgent({
    projectId,
    workflowName,
    nodes,
    edges,
    selectedNodeIds: agentContextSelectedNodeIds,
    selectedEdgeIds,
    focusedNodeId: agentContextFocusedNodeId,
    viewport,
    setNodes,
    setEdges,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setFocusedNodeId: setSelectedNodeId,
    restoreViewport: (nextViewport) => reactFlow.setViewport(nextViewport, { duration: 0 }),
    runImageGeneration,
    runVisualReverse,
    runLongImageStitch,
    resolveModelImageUrl,
    addNotice: showNotice,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const historyIntent = getCanvasHistoryKeyboardIntent(event);
      if (historyIntent) {
        event.preventDefault();
        if (historyIntent === "undo") {
          undoCanvasAction();
        } else {
          redoCanvasAction();
        }
        return;
      }

      const isImageFocusShortcut =
        event.key.toLowerCase() === "z" && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isImageFocusShortcut) {
        if (isEditableEventTarget(event.target)) return;
        const selection = selectionRef.current;
        const preferredNodeIds = Array.from(
          new Set([selection.selectedNodeId, ...selection.selectedNodeIds].filter((nodeId): nodeId is string => Boolean(nodeId)))
        );
        const targetNode = preferredNodeIds
          .map((nodeId) => nodesRef.current.find((node) => node.id === nodeId))
          .find((node): node is WorkflowCanvasNode => Boolean(node && node.data.kind === "image"));

        if (!targetNode) return;
        event.preventDefault();
        setAddMenuPosition(null);
        setReferenceMenu(null);
        setImageContextMenu(null);
        focusImageNodeOnCanvas(targetNode);
        return;
      }

      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (isEditableEventTarget(event.target)) return;
      if (selectedNodeIds.length === 0 && selectedEdgeIds.length === 0) return;

      event.preventDefault();
      const before = getCurrentCanvasSnapshot();
      const nodeIds = new Set(before.selection.selectedNodeIds);
      const edgeIds = new Set(before.selection.selectedEdgeIds);
      const remainingEdges = before.edges.filter(
        (edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)
      );
      const removedEdges = before.edges.filter((edge) => !remainingEdges.some((remainingEdge) => remainingEdge.id === edge.id));

      const nextNodes = removedEdges
        .reduce((nodesAfterEdgeRemoval, removedEdge) => removeReferenceForEdge(nodesAfterEdgeRemoval, removedEdge, remainingEdges), before.nodes)
        .filter((node) => !nodeIds.has(node.id))
        .map((node) => {
          const references = node.data.references ?? [];
          const nextReferences = references.filter((reference) => !nodeIds.has(reference.sourceNodeId));
          return nextReferences.length === references.length ? node : syncTextModeWithReferences(node, nextReferences);
        });
      const nextGroups = getCanvasGroupsForNodes(before.canvasGroups, nextNodes);
      const nextAssetRefs = getCanvasAssetRefsForNodes(before.canvasAssetRefs, nextNodes);

      applyCanvasStateChange(
        nodeIds.size > 0 ? "删除节点" : "删除连线",
        createCanvasSnapshotRef.current(nextNodes, remainingEdges, {
          selectedNodeId: null,
          selectedNodeIds: [],
          selectedEdgeIds: [],
        }, nextGroups, nextAssetRefs),
        before
      );
      setReferenceMenu(null);
      setAddMenuPosition(null);
      setSelectedGroupId(null);
      showNotice(nodeIds.size > 0 ? "已删除节点，并同步断开相关引用。" : "已删除选中连线，并同步断开引用。");
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    applyCanvasStateChange,
    focusImageNodeOnCanvas,
    getCurrentCanvasSnapshot,
    redoCanvasAction,
    selectedEdgeIds.length,
    selectedNodeIds.length,
    showNotice,
    undoCanvasAction,
  ]);

  const openProjectHome = useCallback(() => {
    saveWorkflow(false);
    router.push("/canvas/projects");
  }, [router, saveWorkflow]);

  const createNewProjectFromCanvas = useCallback(() => {
    saveWorkflow(false);
    const project = createCanvasProject("未命名项目");
    const document = readProjectDocument(project.id);
    if (document) {
      persistProjectDocumentToServer(project.id, document, false);
    }
    router.push(`/canvas/project/${encodeURIComponent(project.id)}`);
  }, [persistProjectDocumentToServer, router, saveWorkflow]);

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
        router.push("/canvas/projects");
      })
      .catch(() => undefined);
  }, [projectId, router, showNotice, workflowName]);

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
        reactFlow.setViewport(document.viewport, { duration: 0 });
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
      persistProjectDocumentToServer,
      projectId,
      reactFlow,
      setWorkflowName,
      showNotice,
      trackAssetObjectUrl,
    ]
  );

  const minimapNodeColor = useCallback(
    (node: WorkflowCanvasNode) =>
      theme === "light"
        ? node.data.kind === "image"
          ? "#cbd5e1"
          : "#e2e8f0"
        : node.data.kind === "image"
          ? "#45464d"
          : "#34353b",
    [theme]
  );
  const gridDotColor = theme === "light" ? "rgba(71, 85, 105, 0.24)" : "rgba(148, 163, 184, 0.28)";
  const defaultViewport = useMemo(() => ({ x: 0, y: 0, zoom: 1 }), []);
  const styledEdges = useMemo(() => {
    const activeNodeIds = new Set(selectedNodeIds);
    const activeEdgeIds = new Set(selectedEdgeIds);

    return edges.map((edge) => {
      const isActive = activeEdgeIds.has(edge.id) || activeNodeIds.has(edge.source) || activeNodeIds.has(edge.target);

      return {
        ...edge,
        type: "workflow",
        animated: false,
        className: isActive ? "workflow-edge workflow-edge-active" : "workflow-edge",
        data: {
          ...(edge.data ?? {}),
          active: isActive,
          flowEnabled: edgeFlowEnabled,
        },
        zIndex: isActive ? 12 : 1,
      };
    });
  }, [edgeFlowEnabled, edges, selectedEdgeIds, selectedNodeIds]);
  const assetCreationStats = useMemo<AddCanvasAssetsDialogStats | null>(() => {
    if (!assetCreationDialog) return null;
    const duplicateCount =
      assetCreationGroup === "all"
        ? 0
        : assetCreationDialog.candidates.filter((candidate) =>
            detectDuplicateCanvasAssetRefs(canvasAssetRefs, candidate.node.id, assetCreationGroup)
          ).length;
    const addableCount = assetCreationGroup === "all" ? 0 : Math.max(0, assetCreationDialog.candidates.length - duplicateCount);

    return {
      selectedCount: assetCreationDialog.selectedCount,
      imageCount: assetCreationDialog.imageCount,
      addableCount,
      skippedNonImage: assetCreationDialog.skippedNonImage,
      skippedUnstable: assetCreationDialog.skippedUnstable,
      duplicateCount,
    };
  }, [assetCreationDialog, assetCreationGroup, canvasAssetRefs]);

  return (
    <WorkflowRedrawProvider value={redrawContextValue}>
    <div
      ref={canvasRootRef}
      data-testid="workflow-canvas-root"
      data-theme={theme}
      data-multi-node-selected={selectedNodeIds.length > 1 ? "true" : undefined}
      data-selection-drag-active={selectionDragActive ? "true" : undefined}
      className="mf-theme-root mf-workflow-canvas fixed inset-0 z-[100] overflow-hidden bg-black text-white"
      onDragOver={onCanvasDragOver}
      onDrop={onCanvasDrop}
      onPointerMove={onCanvasPointerMove}
      onPointerDownCapture={handleSelectionPointerDownCapture}
      onPointerMoveCapture={handleSelectionPointerMoveCapture}
      onPointerUpCapture={handleSelectionPointerUpCapture}
      onPointerCancelCapture={handleSelectionPointerCancelCapture}
      onContextMenuCapture={handleCanvasContextMenu}
    >
      <ReactFlow
        nodes={nodes}
        edges={styledEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onWorkflowNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectStart={onConnectStart}
        onConnectEnd={onConnectEnd}
        onSelectionChange={onSelectionChange}
        onSelectionEnd={onSelectionEnd}
        onNodeClick={onNodeClick}
        onEdgeDoubleClick={onEdgeDoubleClick}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onDragOver={onCanvasDragOver}
        onDrop={onCanvasDrop}
        onPaneClick={(event) => {
          if (skipNextPaneClickRef.current) {
            skipNextPaneClickRef.current = false;
            return;
          }

          const activeImageEditNodeId = activeRedrawNodeId ?? activeExpandNodeId ?? activeCropNodeId;
          if (activeImageEditNodeId) {
            applyCanvasSelectionState([activeImageEditNodeId], []);
            setSelectedGroupId(null);
            setAddMenuPosition(null);
            setReferenceMenu(null);
            setImageContextMenu(null);
            setActiveModal(null);
            return;
          }

          setSelectedGroupId(null);
          if (event.detail === 2) {
            if (!agentImageReferencesPinned) setAgentImageReferenceNodeIds([]);
            setActiveRedrawNodeId(null);
            setAddMenuPosition({ x: event.clientX, y: event.clientY });
            setReferenceMenu(null);
            setImageContextMenu(null);
            return;
          }
          if (!agentImageReferencesPinned) setAgentImageReferenceNodeIds([]);
          setActiveRedrawNodeId(null);
          setAddMenuPosition(null);
          setReferenceMenu(null);
          setImageContextMenu(null);
          setActiveModal(null);
        }}
        defaultViewport={defaultViewport}
        fitViewOptions={{ padding: 0.25 }}
        minZoom={CANVAS_MIN_ZOOM}
        maxZoom={CANVAS_MAX_ZOOM}
        onlyRenderVisibleElements
        zoomOnDoubleClick={false}
        panOnScroll
        selectionKeyCode="Control"
        selectionMode={SelectionMode.Partial}
        proOptions={{ hideAttribution: true }}
        className="workflow-canvas"
      >
        <ViewportPortal>
          <div className="pointer-events-none absolute left-0 top-0 z-[390]">
            {groupViews.map(({ group, bounds }) => (
              <CanvasGroupFrame
                key={group.id}
                group={group}
                bounds={bounds}
                selected={selectedGroupId === group.id}
                onSelect={() => {
                  setSelectedGroupId(group.id);
                  setAddMenuPosition(null);
                  setReferenceMenu(null);
                  setImageContextMenu(null);
                }}
                onMovePointerDown={(event) => {
                  if (event.button !== 0 || !event.isPrimary) return;
                  event.preventDefault();
                  event.stopPropagation();
                  startCanvasGroupDrag(group.id, event.pointerId, event.clientX, event.clientY);
                }}
              />
            ))}
            {!selectionDragActive && selectedGroup && selectedGroupBounds ? (
              <CanvasGroupToolbar
                key={`${selectedGroup.id}-${selectedGroup.name}`}
                group={selectedGroup}
                bounds={selectedGroupBounds}
                onLayout={(mode) => layoutGroupNodes(selectedGroup.id, mode)}
                onRunGroup={() => showNotice("整组执行入口已预留，本阶段不会执行 AI 逻辑。")}
                onRename={(name) => renameCanvasGroup(selectedGroup.id, name)}
                onUngroup={() => ungroupCanvasGroup(selectedGroup.id)}
              />
            ) : null}
            {!selectionDragActive && selectedNodesBounds ? (
              <CanvasMultiSelectToolbar
                bounds={selectedNodesBounds}
                onCreateAsset={() => void openCanvasAssetCreationDialog()}
                onCreateGroup={createGroupFromSelection}
                onBatchDownload={() => showNotice("批量下载入口已预留，本阶段不会写入文件。")}
                onLayout={layoutSelectedNodes}
              />
            ) : null}
          </div>
        </ViewportPortal>
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.35} color={gridDotColor} />
        <CanvasSnapGuides guides={snapGuides} zoom={viewport.zoom} />
        {minimapVisible ? (
          <MiniMap
            pannable
            zoomable
            nodeColor={minimapNodeColor}
            maskColor={theme === "light" ? "rgba(248,250,252,0.5)" : "rgba(0,0,0,0.35)"}
            className="mf-panel mf-canvas-minimap !bottom-[42px] !left-5 !h-[80px] !w-[142px] !overflow-hidden !rounded-md !border !border-white/15 !bg-[#17181b]/88"
          />
        ) : null}
      </ReactFlow>

      {imageContextMenu && imageContextMenuNode ? (
        <ImageNodeContextMenu
          position={imageContextMenu.position}
          highlighted={Boolean(imageContextMenuNode.data.highlighted)}
          onToggleHighlight={() => toggleImageNodeHighlight(imageContextMenuNode.id)}
          onSendToCanvas={() => void sendImageNodeToCanvas(imageContextMenuNode.id)}
          onAddAsset={() => {
            const nodeId = imageContextMenuNode.id;
            setImageContextMenu(null);
            void openCanvasAssetCreationDialog([nodeId]);
          }}
        />
      ) : null}
      {assetCreationDialog && assetCreationStats ? (
        <AddCanvasAssetsDialog
          group={assetCreationGroup}
          stats={assetCreationStats}
          saving={assetCreationSaving}
          onGroupChange={setAssetCreationGroup}
          onClose={closeCanvasAssetCreationDialog}
          onConfirm={() => void confirmCanvasAssetCreation()}
        />
      ) : null}

      <div className="mf-canvas-glow pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_97%_93%,rgba(42,255,190,0.16),transparent_9%),radial-gradient(circle_at_44%_66%,rgba(34,211,180,0.06),transparent_18%)]" />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importWorkflow(file);
        }}
      />
      <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={onImageInputChange} />
      <TopBar
        workflowName={workflowName}
        lastSavedAt={lastSavedAt}
        onNameChange={setWorkflowName}
        onToggleAssistant={() => setAssistantOpen((open) => !open)}
        onOpenProjects={openProjectHome}
        onCreateProject={createNewProjectFromCanvas}
        onDeleteProject={deleteCurrentProject}
        canDeleteProject={Boolean(projectId)}
      />
      <LeftDock
        activeModal={activeModal}
        onAddClick={() => {
          setReferenceMenu(null);
          setAddMenuPosition({ x: 78, y: Math.max(140, window.innerHeight / 2 - 250) });
        }}
        onOpenModal={(modal) => {
          setAddMenuPosition(null);
          setReferenceMenu(null);
          setActiveModal((current) => (current === modal ? null : modal));
        }}
      />
      <CanvasControls
        edgeFlowEnabled={edgeFlowEnabled}
        minimapVisible={minimapVisible}
        theme={theme}
        canUndo={canvasHistory.undoStack.length > 0}
        canRedo={canvasHistory.redoStack.length > 0}
        undoShortcutLabel={historyShortcutLabels.undo}
        redoShortcutLabel={historyShortcutLabels.redo}
        onToggleEdgeFlow={() => setEdgeFlowEnabled((enabled) => !enabled)}
        onToggleMinimap={() => setMinimapVisible((visible) => !visible)}
        onToggleTheme={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
        onUndo={undoCanvasAction}
        onRedo={redoCanvasAction}
      />
      {nodes.length === 0 ? <EmptyState onAddNode={(kind) => addNodeAtScreenPoint(kind)} /> : null}
      {addMenuPosition ? (
        <AddNodeMenu position={addMenuPosition} onAddNode={(kind) => addNodeAtScreenPoint(kind, addMenuPosition)} />
      ) : null}
      {referenceMenu ? (
        <AddNodeMenu
          position={referenceMenu.position}
          variant="reference"
          onAddNode={(kind) => addNodeAtScreenPoint(kind, referenceMenu.position, referenceMenu.sourceNodeId)}
        />
      ) : null}
      {!selectionDragActive && selectedNode && selectedNode.id !== activeRedrawNodeId && selectedNode.id !== activeExpandNodeId && selectedNode.id !== activeCropNodeId ? (
        <PromptPanelAnchor
          selectedNode={selectedNode}
          onUpdateParams={updateSelectedNodeParams}
          onRunCheck={runWorkflowCheck}
          onPickImage={openSelectedImagePicker}
          onRemoveReference={removeSelectedNodeReference}
          onUpdatePromptHeight={updateSelectedImagePromptBoxHeight}
        />
      ) : null}
      {notice ? (
        <div className="absolute left-1/2 top-20 z-50 -translate-x-1/2 rounded-full border border-white/10 bg-[#202123]/95 px-5 py-2 text-sm text-zinc-100 shadow-[0_18px_50px_rgba(0,0,0,0.45)] backdrop-blur">
          {notice}
        </div>
      ) : null}
      {nodeImagePreview ? (
        <WorkflowImageLightbox
          testId="workflow-node-image-preview"
          imageUrl={nodeImagePreview.imageUrl}
          title={nodeImagePreview.title}
          width={nodeImagePreview.width}
          height={nodeImagePreview.height}
          onClose={() => setNodeImagePreview(null)}
        />
      ) : null}
      <WorkflowModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        assetState={{
          items: assetItems,
          category: assetCategory,
          query: assetQuery,
          isLoading: assetLoading,
          isLoadingMore: assetLoadingMore,
          hasMore: assetHasMore,
          error: assetError,
        }}
        assetActions={{
          onCategoryChange: setAssetCategory,
          onQueryChange: setAssetQuery,
          onUse: useAssetOnCanvas,
          onDelete: deleteAsset,
          onUpload: uploadAsset,
          onDragStart: startAssetDrag,
          onLoadMore: () => {
            void refreshAssets({ append: true });
          },
        }}
        historyState={{
          items: historyItems,
          counts: historyCounts,
          activeMediaType: historyMediaType,
          zoom: historyZoom,
          sort: historySort,
          batchMode: historyBatchMode,
          selectedIds: selectedHistoryIds,
          isLoading: historyLoading,
          isLoadingMore: historyLoadingMore,
          hasMore: historyHasMore,
          error: historyError,
        }}
        historyActions={{
          onMediaTypeChange: (mediaType) => {
            setHistoryMediaType(mediaType);
            setSelectedHistoryIds([]);
          },
          onZoomChange: setHistoryZoomLevel,
          onSortChange: setHistorySort,
          onToggleBatchMode: () => {
            setHistoryBatchMode((current) => {
              if (current) setSelectedHistoryIds([]);
              return !current;
            });
          },
          onSelectAll: selectAllVisibleHistory,
          onInvertSelected: invertVisibleHistorySelection,
          onToggleSelected: (id) => {
            setSelectedHistoryIds((current) => (current.includes(id) ? current.filter((itemId) => itemId !== id) : [...current, id]));
          },
          onClearSelected: () => setSelectedHistoryIds([]),
          onUse: useHistoryItemOnCanvas,
          onDelete: deleteHistoryItem,
          onBatchDelete: batchDeleteHistory,
          onBatchDownload: batchDownloadHistory,
          onSaveToAsset: saveHistoryItemToAsset,
          onBatchSaveToAssets: batchSaveHistoryToAssets,
          onLoadMore: () => {
            void refreshHistory({ append: true });
          },
        }}
        workflowActions={{
          hasSelectedImage: Boolean(selectedImageNodeForWorkflow),
          onInsertOneClickDetailPage: insertOneClickDetailPageWorkflow,
        }}
      />
      <AssistantPanel
        open={assistantOpen}
        onToggle={() => setAssistantOpen((open) => !open)}
        projectId={projectId}
        agent={agent}
        imageReferences={agentImageReferences}
        onCodexSubmitImageReferences={(nodeIds) => {
          pendingCodexReferenceNodeIdsRef.current = nodeIds;
        }}
        onCodexImageGenerationStarted={createCodexGeneratingImagePlaceholder}
        onCodexImageGenerated={insertCodexGeneratedImageToCanvas}
        onCodexApiImageRequest={runCodexApiImageGeneration}
        onImageAttachmentClick={focusAgentImageAttachmentOnCanvas}
        onEditWithImageReferences={() => setAgentImageReferencesPinned(true)}
        onClearImageReferences={() => {
          setAgentImageReferenceNodeIds([]);
          setAgentImageReferencesPinned(false);
        }}
        onRemoveImageReference={(nodeId) => {
          setAgentImageReferenceNodeIds((current) => current.filter((item) => item !== nodeId));
          setAgentImageReferencesPinned(false);
        }}
        onPrepareImageReferenceAttachments={prepareAgentImageReferenceAttachments}
      />
    </div>
    </WorkflowRedrawProvider>
  );
}

export default function WorkflowCanvas({ projectId }: { projectId?: string } = {}) {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasInner projectId={projectId} />
    </ReactFlowProvider>
  );
}
