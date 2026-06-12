import type { Asset } from "../asset-history-types";
import type { CanvasSnapshot } from "../canvas-history";
import type { NodeSnapInput } from "../node-snapping";
import { syncNodeReferencesWithEdges } from "../workflow-reference-sync";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
} from "../workflow-types";

export const WORKFLOW_ASSET_METADATA_KIND = "minflow.workflow-asset";
export const WORKFLOW_ASSET_URL = "minflow://workflow";

export const workflowAssetCategories = [
  { key: "all", label: "全部" },
  { key: "hot_sales", label: "热门带货" },
  { key: "viral_case", label: "爆款案例" },
  { key: "seeding_media", label: "种草新媒体" },
  { key: "industry_custom", label: "行业定制" },
  { key: "digital_virtual", label: "数字虚拟" },
  { key: "copywriting", label: "文案策划" },
  { key: "graphic_design", label: "平面设计" },
  { key: "short_video", label: "短视频内容" },
  { key: "ecommerce_detail", label: "电商详情" },
] as const;

export type WorkflowAssetCategory = (typeof workflowAssetCategories)[number]["key"];
export type ConcreteWorkflowAssetCategory = Exclude<WorkflowAssetCategory, "all">;

export type WorkflowAssetSnapshot = {
  version: 1;
  sourceGroupId: string;
  group: WorkflowCanvasGroup;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
};

export type WorkflowAssetMetadata = {
  kind: typeof WORKFLOW_ASSET_METADATA_KIND;
  version: 1;
  category: ConcreteWorkflowAssetCategory;
  categoryLabel: string;
  nodeCount: number;
  edgeCount: number;
  groupCount: number;
  coverUrl?: string;
  workflowSnapshot: WorkflowAssetSnapshot;
};

export type WorkflowAssetPayload = Partial<Asset> & Pick<Asset, "name" | "mediaType" | "url">;

type BuildWorkflowAssetPayloadInput = {
  name: string;
  category: ConcreteWorkflowAssetCategory;
  projectId?: string | null;
  canvasId: string;
  snapshot: CanvasSnapshot;
  groupId: string;
};

type BuildWorkflowAssetInsertSnapshotInput = {
  asset: Asset;
  before: CanvasSnapshot;
  insertCenter: { x: number; y: number };
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function clonePlain<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value) as T;
  return JSON.parse(JSON.stringify(value)) as T;
}

function createWorkflowAssetIdPart() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2);
}

function createWorkflowAssetNodeId(index: number) {
  return `workflow-node-${Date.now()}-${index}-${createWorkflowAssetIdPart()}`;
}

function createWorkflowAssetGroupId() {
  return `canvas-group-${Date.now()}-${createWorkflowAssetIdPart()}`;
}

function isTransientWorkflowAssetUrl(url?: string | null) {
  return Boolean(url?.startsWith("blob:") || url?.startsWith("data:"));
}

function isStableWorkflowAssetCoverUrl(url?: string | null) {
  if (!url || isTransientWorkflowAssetUrl(url)) return false;
  return /^https?:\/\//i.test(url) || url.startsWith("/api/") || url.startsWith("/minflow-assets/");
}

export function isWorkflowAssetCategory(value: unknown): value is WorkflowAssetCategory {
  return typeof value === "string" && workflowAssetCategories.some((category) => category.key === value);
}

export function isConcreteWorkflowAssetCategory(value: unknown): value is ConcreteWorkflowAssetCategory {
  return isWorkflowAssetCategory(value) && value !== "all";
}

export function getWorkflowAssetCategoryLabel(category: WorkflowAssetCategory) {
  return workflowAssetCategories.find((item) => item.key === category)?.label ?? "其他";
}

export function getWorkflowAssetCategoryFromMetadata(metadata: WorkflowAssetMetadata | null): ConcreteWorkflowAssetCategory {
  return metadata?.category ?? "ecommerce_detail";
}

export function getWorkflowAssetMetadata(asset: Asset): WorkflowAssetMetadata | null {
  const metadata = asset.metadata;
  if (!isRecord(metadata)) return null;
  if (metadata.kind !== WORKFLOW_ASSET_METADATA_KIND || metadata.version !== 1) return null;
  if (!isConcreteWorkflowAssetCategory(metadata.category)) return null;
  if (!isRecord(metadata.workflowSnapshot)) return null;

  const snapshot = metadata.workflowSnapshot as Partial<WorkflowAssetSnapshot>;
  if (!Array.isArray(snapshot.nodes) || !Array.isArray(snapshot.edges) || !isRecord(snapshot.group)) return null;

  return {
    kind: WORKFLOW_ASSET_METADATA_KIND,
    version: 1,
    category: metadata.category,
    categoryLabel:
      typeof metadata.categoryLabel === "string" && metadata.categoryLabel.trim()
        ? metadata.categoryLabel
        : getWorkflowAssetCategoryLabel(metadata.category),
    nodeCount: typeof metadata.nodeCount === "number" ? metadata.nodeCount : snapshot.nodes.length,
    edgeCount: typeof metadata.edgeCount === "number" ? metadata.edgeCount : snapshot.edges.length,
    groupCount: typeof metadata.groupCount === "number" ? metadata.groupCount : 1,
    coverUrl: typeof metadata.coverUrl === "string" ? metadata.coverUrl : undefined,
    workflowSnapshot: {
      version: 1,
      sourceGroupId: typeof snapshot.sourceGroupId === "string" ? snapshot.sourceGroupId : "",
      group: snapshot.group as WorkflowCanvasGroup,
      nodes: snapshot.nodes as WorkflowCanvasNode[],
      edges: snapshot.edges as WorkflowCanvasEdge[],
      canvasAssetRefs: Array.isArray(snapshot.canvasAssetRefs) ? (snapshot.canvasAssetRefs as WorkflowCanvasAssetRef[]) : [],
    },
  };
}

function sanitizeWorkflowAssetNode(node: WorkflowCanvasNode, groupNodeIds: ReadonlySet<string>): WorkflowCanvasNode {
  const nextNode = clonePlain(node);
  delete nextNode.selected;
  delete nextNode.dragging;
  delete nextNode.measured;
  delete (nextNode as WorkflowCanvasNode & { resizing?: boolean }).resizing;

  let params = nextNode.data.params;
  if (nextNode.data.kind === "image") {
    const imageParams = nextNode.data.params as WorkflowImageParams;
    params = {
      ...imageParams,
      sourceImageUrl: isTransientWorkflowAssetUrl(imageParams.sourceImageUrl) ? "" : imageParams.sourceImageUrl,
    };
  }

  return {
    ...nextNode,
    data: {
      ...nextNode.data,
      references: (nextNode.data.references ?? []).filter((reference) => groupNodeIds.has(reference.sourceNodeId)),
      inputs: (nextNode.data.inputs ?? []).map((input) => ({
        ...input,
        sourceNodeIds: input.sourceNodeIds.filter((sourceNodeId) => groupNodeIds.has(sourceNodeId)),
      })),
      params,
      artifacts: [],
      history: [],
      outputs: (nextNode.data.outputs ?? []).map((output) => ({ ...output, artifactIds: [] })),
      status: "idle",
      error: undefined,
      runningStartedAt: undefined,
      canCancelGeneration: undefined,
    },
  };
}

function findWorkflowAssetCoverUrl(nodes: readonly WorkflowCanvasNode[]) {
  for (const node of nodes) {
    if (node.data.kind !== "image") continue;
    const params = node.data.params as WorkflowImageParams;
    if (isStableWorkflowAssetCoverUrl(params.sourceImageUrl)) return params.sourceImageUrl;
  }

  for (const node of nodes) {
    const artifactUrl = node.data.artifacts?.find((artifact) => artifact.kind === "image" && isStableWorkflowAssetCoverUrl(artifact.url))?.url;
    if (artifactUrl) return artifactUrl;
  }

  return undefined;
}

export function buildWorkflowAssetPayloadFromGroup({
  name,
  category,
  projectId,
  canvasId,
  snapshot,
  groupId,
}: BuildWorkflowAssetPayloadInput): WorkflowAssetPayload | null {
  const group = snapshot.canvasGroups.find((item) => item.id === groupId);
  if (!group) return null;

  const groupNodeIds = new Set(group.nodeIds);
  const rawNodes = snapshot.nodes.filter((node) => groupNodeIds.has(node.id));
  const coverUrl = findWorkflowAssetCoverUrl(rawNodes);
  const nodes = rawNodes.map((node) => sanitizeWorkflowAssetNode(node, groupNodeIds));
  if (nodes.length === 0) return null;

  const liveNodeIds = new Set(nodes.map((node) => node.id));
  const edges = snapshot.edges
    .filter((edge) => liveNodeIds.has(edge.source) && liveNodeIds.has(edge.target))
    .map((edge) => {
      const nextEdge = clonePlain(edge);
      delete nextEdge.selected;
      return nextEdge;
    });
  const canvasAssetRefs = snapshot.canvasAssetRefs.filter((ref) => liveNodeIds.has(ref.sourceNodeId)).map(clonePlain);
  const categoryLabel = getWorkflowAssetCategoryLabel(category);
  const workflowSnapshot: WorkflowAssetSnapshot = {
    version: 1,
    sourceGroupId: group.id,
    group: {
      ...clonePlain(group),
      hidden: undefined,
      nodeIds: nodes.map((node) => node.id),
    },
    nodes,
    edges,
    canvasAssetRefs,
  };
  const metadata: WorkflowAssetMetadata = {
    kind: WORKFLOW_ASSET_METADATA_KIND,
    version: 1,
    category,
    categoryLabel,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    groupCount: 1,
    coverUrl,
    workflowSnapshot,
  };

  return {
    name: name.trim(),
    mediaType: "workflow",
    category: "other",
    scope: "personal",
    source: "saved_from_canvas",
    projectId: projectId ?? null,
    canvasId,
    url: WORKFLOW_ASSET_URL,
    thumbnailUrl: coverUrl,
    previewUrl: coverUrl,
    tags: ["工作流", categoryLabel],
    isFavorite: true,
    metadata,
  };
}

function getWorkflowAssetNodeBounds(
  nodes: readonly WorkflowCanvasNode[],
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput
) {
  if (nodes.length === 0) return null;

  const items = nodes.map((node) => {
    const snapInput = getNodeSnapInput(node);
    return {
      left: node.position.x,
      top: node.position.y,
      right: node.position.x + snapInput.size.width,
      bottom: node.position.y + snapInput.size.height,
    };
  });

  const left = Math.min(...items.map((item) => item.left));
  const top = Math.min(...items.map((item) => item.top));
  const right = Math.max(...items.map((item) => item.right));
  const bottom = Math.max(...items.map((item) => item.bottom));

  return {
    left,
    top,
    centerX: left + (right - left) / 2,
    centerY: top + (bottom - top) / 2,
  };
}

function remapWorkflowNodeData(node: WorkflowCanvasNode, nodeIdMap: ReadonlyMap<string, string>): WorkflowCanvasNode["data"] {
  return {
    ...node.data,
    references: (node.data.references ?? []).flatMap((reference) => {
      const sourceNodeId = nodeIdMap.get(reference.sourceNodeId);
      if (!sourceNodeId) return [];
      return [
        {
          ...reference,
          id: `${reference.id}-${createWorkflowAssetIdPart()}`,
          sourceNodeId,
        },
      ];
    }),
    inputs: (node.data.inputs ?? []).map((input) => ({
      ...input,
      sourceNodeIds: input.sourceNodeIds.flatMap((sourceNodeId) => {
        const nextSourceNodeId = nodeIdMap.get(sourceNodeId);
        return nextSourceNodeId ? [nextSourceNodeId] : [];
      }),
    })),
    status: "idle" as const,
    history: [],
    artifacts: [],
    outputs: (node.data.outputs ?? []).map((output) => ({ ...output, artifactIds: [] })),
    error: undefined,
    runningStartedAt: undefined,
    canCancelGeneration: undefined,
  };
}

export function buildWorkflowAssetInsertSnapshot({
  asset,
  before,
  insertCenter,
  getNodeSnapInput,
}: BuildWorkflowAssetInsertSnapshotInput): { snapshot: CanvasSnapshot; groupId: string; nodeIds: string[] } | null {
  const metadata = getWorkflowAssetMetadata(asset);
  if (!metadata) return null;

  const savedSnapshot = metadata.workflowSnapshot;
  const sourceBounds = getWorkflowAssetNodeBounds(savedSnapshot.nodes, getNodeSnapInput);
  if (!sourceBounds) return null;

  const offset = {
    x: insertCenter.x - sourceBounds.centerX,
    y: insertCenter.y - sourceBounds.centerY,
  };
  const nodeIdMap = new Map(savedSnapshot.nodes.map((node, index) => [node.id, createWorkflowAssetNodeId(index)]));
  const groupId = createWorkflowAssetGroupId();
  const nodeIds = savedSnapshot.nodes.map((node) => nodeIdMap.get(node.id)).filter((nodeId): nodeId is string => Boolean(nodeId));

  const nextNodes: WorkflowCanvasNode[] = savedSnapshot.nodes.map((node) => {
    const nodeId = nodeIdMap.get(node.id) ?? createWorkflowAssetNodeId(0);
    const nextNode = clonePlain(node);
    delete nextNode.selected;
    delete nextNode.dragging;
    delete nextNode.measured;
    delete (nextNode as WorkflowCanvasNode & { resizing?: boolean }).resizing;
    return {
      ...nextNode,
      id: nodeId,
      selected: false,
      position: {
        x: Math.round(node.position.x + offset.x),
        y: Math.round(node.position.y + offset.y),
      },
      data: remapWorkflowNodeData(node, nodeIdMap),
    };
  });

  const nextEdges = savedSnapshot.edges.flatMap((edge, index): WorkflowCanvasEdge[] => {
    const source = nodeIdMap.get(edge.source);
    const target = nodeIdMap.get(edge.target);
    if (!source || !target) return [];
    const nextEdge = clonePlain(edge);
    delete nextEdge.selected;
    return [
      {
        ...nextEdge,
        id: `edge-${source}-${target}-${Date.now()}-${index}`,
        source,
        target,
        selected: false,
      },
    ];
  });
  const syncedNextNodes = syncNodeReferencesWithEdges(nextNodes, nextEdges);

  const nextGroup: WorkflowCanvasGroup = {
    ...clonePlain(savedSnapshot.group),
    id: groupId,
    name: asset.name || savedSnapshot.group.name || "我的工作流",
    nodeIds,
    hidden: undefined,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const nextAssetRefs = savedSnapshot.canvasAssetRefs.flatMap((ref): WorkflowCanvasAssetRef[] => {
    const sourceNodeId = nodeIdMap.get(ref.sourceNodeId);
    if (!sourceNodeId) return [];
    return [
      {
        ...clonePlain(ref),
        id: `canvas-asset-ref-${sourceNodeId}-${ref.group}-${ref.assetId}`,
        sourceNodeId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
  });

  return {
    groupId,
    nodeIds,
    snapshot: {
      nodes: [...before.nodes.map((node) => ({ ...node, selected: false })), ...syncedNextNodes],
      edges: [...before.edges.map((edge) => ({ ...edge, selected: false })), ...nextEdges],
      canvasGroups: [...before.canvasGroups, nextGroup],
      canvasAssetRefs: [...before.canvasAssetRefs, ...nextAssetRefs],
      selection: {
        selectedNodeId: null,
        selectedNodeIds: [],
        selectedEdgeIds: [],
      },
    },
  };
}
