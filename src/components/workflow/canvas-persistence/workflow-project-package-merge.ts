import type { CanvasSnapshot } from "../canvas-history";
import { syncNodeReferencesWithEdges } from "../workflow-reference-sync";
import type {
  WorkflowArtifact,
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowDocument,
  WorkflowImageParams,
  WorkflowNodeInput,
  WorkflowNodeOutput,
  WorkflowNodeParams,
  WorkflowNodeReference,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

type CanvasPoint = {
  x: number;
  y: number;
};

type BuildWorkflowProjectPackageMergeSnapshotInput = {
  before: CanvasSnapshot;
  document: WorkflowDocument;
  insertCenter: CanvasPoint;
};

function clonePlain<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value) as T;
  return JSON.parse(JSON.stringify(value)) as T;
}

function createIdPart() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2);
}

function createImportedNodeId(node: WorkflowCanvasNode, timestamp: number, index: number) {
  return `${node.data.kind}-${timestamp}-${index}-${createIdPart()}`;
}

function createImportedArtifactId(timestamp: number, index: number) {
  return `artifact-${timestamp}-${index}-${createIdPart()}`;
}

function addUniqueId(ids: string[], seen: Set<string>, value?: string | null) {
  const id = typeof value === "string" ? value.trim() : "";
  if (!id || seen.has(id)) return;
  seen.add(id);
  ids.push(id);
}

function collectImportedArtifactIds(document: WorkflowDocument) {
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const node of document.nodes) {
    if (node.data.kind === "image") {
      const params = node.data.params as WorkflowImageParams;
      addUniqueId(ids, seen, params.sourceImageArtifactId);
    }

    for (const artifact of node.data.artifacts ?? []) addUniqueId(ids, seen, artifact.id);
    for (const reference of node.data.references ?? []) addUniqueId(ids, seen, reference.imageArtifactId);
    for (const output of node.data.outputs ?? []) {
      for (const artifactId of output.artifactIds ?? []) addUniqueId(ids, seen, artifactId);
    }
    for (const historyEntry of node.data.history ?? []) {
      for (const artifactId of historyEntry.inputArtifactIds ?? []) addUniqueId(ids, seen, artifactId);
      for (const artifactId of historyEntry.outputArtifactIds ?? []) addUniqueId(ids, seen, artifactId);
    }
  }

  for (const asset of document.assets ?? []) addUniqueId(ids, seen, asset.id);
  return ids;
}

function remapOptionalId(value: string | undefined, idMap: ReadonlyMap<string, string>) {
  if (!value) return undefined;
  return idMap.get(value) ?? value;
}

function remapLocalNodeId(value: string | undefined, nodeIdMap: ReadonlyMap<string, string>) {
  if (!value) return undefined;
  return nodeIdMap.get(value);
}

function remapWorkflowImageParams(params: WorkflowImageParams, artifactIdMap: ReadonlyMap<string, string>): WorkflowImageParams {
  const sourceImageArtifactId = remapOptionalId(params.sourceImageArtifactId, artifactIdMap);
  return {
    ...params,
    sourceImageArtifactId: sourceImageArtifactId ?? "",
  };
}

function remapWorkflowNodeParams(
  node: WorkflowCanvasNode,
  artifactIdMap: ReadonlyMap<string, string>
): WorkflowNodeParams {
  if (node.data.kind === "image") {
    return remapWorkflowImageParams(node.data.params as WorkflowImageParams, artifactIdMap);
  }

  return { ...node.data.params };
}

function remapWorkflowReferences(
  references: WorkflowNodeReference[],
  nodeIdMap: ReadonlyMap<string, string>,
  artifactIdMap: ReadonlyMap<string, string>,
  timestamp: number
) {
  return references.flatMap((reference, index): WorkflowNodeReference[] => {
    const sourceNodeId = nodeIdMap.get(reference.sourceNodeId);
    if (!sourceNodeId) return [];

    return [
      {
        ...reference,
        id: `ref-${sourceNodeId}-${timestamp}-${index}-${createIdPart()}`,
        sourceNodeId,
        imageArtifactId: remapOptionalId(reference.imageArtifactId, artifactIdMap),
      },
    ];
  });
}

function remapWorkflowInputs(inputs: WorkflowNodeInput[], nodeIdMap: ReadonlyMap<string, string>) {
  return inputs.map((input) => ({
    ...input,
    sourceNodeIds: (input.sourceNodeIds ?? []).flatMap((sourceNodeId) => {
      const nextSourceNodeId = nodeIdMap.get(sourceNodeId);
      return nextSourceNodeId ? [nextSourceNodeId] : [];
    }),
  }));
}

function remapWorkflowOutputs(outputs: WorkflowNodeOutput[], artifactIdMap: ReadonlyMap<string, string>) {
  return outputs.map((output) => ({
    ...output,
    artifactIds: (output.artifactIds ?? []).map((artifactId) => artifactIdMap.get(artifactId) ?? artifactId),
  }));
}

function remapWorkflowArtifacts(
  artifacts: WorkflowArtifact[],
  nodeIdMap: ReadonlyMap<string, string>,
  artifactIdMap: ReadonlyMap<string, string>
) {
  return artifacts.map((artifact) => ({
    ...artifact,
    id: artifactIdMap.get(artifact.id) ?? artifact.id,
    sourceNodeId: remapLocalNodeId(artifact.sourceNodeId, nodeIdMap),
  }));
}

function remapWorkflowRunHistory(
  history: WorkflowNodeRunHistoryEntry[],
  artifactIdMap: ReadonlyMap<string, string>,
  timestamp: number
) {
  return history.map((entry, index) => ({
    ...entry,
    id: `run-${timestamp}-${index}-${createIdPart()}`,
    inputArtifactIds: (entry.inputArtifactIds ?? []).map((artifactId) => artifactIdMap.get(artifactId) ?? artifactId),
    outputArtifactIds: (entry.outputArtifactIds ?? []).map((artifactId) => artifactIdMap.get(artifactId) ?? artifactId),
  }));
}

function getNodeDisplaySize(node: WorkflowCanvasNode) {
  return {
    width: node.measured?.width ?? node.width ?? 360,
    height: node.measured?.height ?? node.height ?? 260,
  };
}

function getNodeBounds(nodes: readonly WorkflowCanvasNode[]) {
  if (nodes.length === 0) return null;

  const bounds = nodes.map((node) => {
    const size = getNodeDisplaySize(node);
    return {
      left: node.position.x,
      top: node.position.y,
      right: node.position.x + size.width,
      bottom: node.position.y + size.height,
    };
  });
  const left = Math.min(...bounds.map((item) => item.left));
  const top = Math.min(...bounds.map((item) => item.top));
  const right = Math.max(...bounds.map((item) => item.right));
  const bottom = Math.max(...bounds.map((item) => item.bottom));

  return {
    centerX: left + (right - left) / 2,
    centerY: top + (bottom - top) / 2,
  };
}

function buildImportedNodes(input: {
  document: WorkflowDocument;
  nodeIdMap: ReadonlyMap<string, string>;
  artifactIdMap: ReadonlyMap<string, string>;
  offset: CanvasPoint;
  timestamp: number;
}) {
  return input.document.nodes.map((node) => {
    const nextNode = clonePlain(node);
    const nodeId = input.nodeIdMap.get(node.id) ?? createImportedNodeId(node, input.timestamp, 0);
    delete nextNode.dragging;
    delete nextNode.measured;
    delete (nextNode as WorkflowCanvasNode & { resizing?: boolean }).resizing;

    return {
      ...nextNode,
      id: nodeId,
      selected: true,
      position: {
        x: Math.round(node.position.x + input.offset.x),
        y: Math.round(node.position.y + input.offset.y),
      },
      data: {
        ...nextNode.data,
        params: remapWorkflowNodeParams(nextNode, input.artifactIdMap),
        references: remapWorkflowReferences(
          nextNode.data.references ?? [],
          input.nodeIdMap,
          input.artifactIdMap,
          input.timestamp
        ),
        inputs: remapWorkflowInputs(nextNode.data.inputs ?? [], input.nodeIdMap),
        outputs: remapWorkflowOutputs(nextNode.data.outputs ?? [], input.artifactIdMap),
        artifacts: remapWorkflowArtifacts(nextNode.data.artifacts ?? [], input.nodeIdMap, input.artifactIdMap),
        history: remapWorkflowRunHistory(nextNode.data.history ?? [], input.artifactIdMap, input.timestamp),
      },
    } satisfies WorkflowCanvasNode;
  });
}

function buildImportedEdges(
  edges: WorkflowCanvasEdge[],
  nodeIdMap: ReadonlyMap<string, string>,
  timestamp: number
) {
  return edges.flatMap((edge, index): WorkflowCanvasEdge[] => {
    const source = nodeIdMap.get(edge.source);
    const target = nodeIdMap.get(edge.target);
    if (!source || !target) return [];

    const nextEdge = clonePlain(edge);
    delete nextEdge.selected;

    return [
      {
        ...nextEdge,
        id: `edge-${source}-${target}-${timestamp}-${index}`,
        source,
        target,
        selected: false,
      },
    ];
  });
}

function buildImportedGroups(
  groups: WorkflowCanvasGroup[],
  nodeIdMap: ReadonlyMap<string, string>,
  groupIdMap: ReadonlyMap<string, string>
) {
  const now = new Date().toISOString();
  return groups.flatMap((group): WorkflowCanvasGroup[] => {
    const nodeIds = group.nodeIds.flatMap((nodeId) => {
      const nextNodeId = nodeIdMap.get(nodeId);
      return nextNodeId ? [nextNodeId] : [];
    });
    if (nodeIds.length === 0) return [];

    return [
      {
        ...clonePlain(group),
        id: groupIdMap.get(group.id) ?? `canvas-group-${Date.now()}-${createIdPart()}`,
        nodeIds,
        createdAt: now,
        updatedAt: now,
      },
    ];
  });
}

function buildImportedAssetRefs(
  refs: WorkflowCanvasAssetRef[],
  nodeIdMap: ReadonlyMap<string, string>
) {
  const now = new Date().toISOString();
  return refs.flatMap((ref): WorkflowCanvasAssetRef[] => {
    const sourceNodeId = nodeIdMap.get(ref.sourceNodeId);
    if (!sourceNodeId) return [];

    return [
      {
        ...clonePlain(ref),
        id: `canvas-asset-ref-${sourceNodeId}-${ref.group}-${ref.assetId}-${createIdPart()}`,
        sourceNodeId,
        createdAt: now,
        updatedAt: now,
      },
    ];
  });
}

export function buildWorkflowProjectPackageMergeSnapshot({
  before,
  document,
  insertCenter,
}: BuildWorkflowProjectPackageMergeSnapshotInput): CanvasSnapshot | null {
  const bounds = getNodeBounds(document.nodes);
  if (!bounds) return null;

  const timestamp = Date.now();
  const offset = {
    x: insertCenter.x - bounds.centerX,
    y: insertCenter.y - bounds.centerY,
  };
  const nodeIdMap = new Map(document.nodes.map((node, index) => [node.id, createImportedNodeId(node, timestamp, index)]));
  const artifactIdMap = new Map(
    collectImportedArtifactIds(document).map((artifactId, index) => [artifactId, createImportedArtifactId(timestamp, index)])
  );
  const groupIdMap = new Map(document.canvasGroups.map((group) => [group.id, `canvas-group-${timestamp}-${createIdPart()}`]));
  const importedEdges = buildImportedEdges(document.edges, nodeIdMap, timestamp);
  const importedNodes = syncNodeReferencesWithEdges(
    buildImportedNodes({ document, nodeIdMap, artifactIdMap, offset, timestamp }),
    importedEdges
  );
  const importedNodeIds = importedNodes.map((node) => node.id);

  return {
    nodes: [...before.nodes.map((node) => ({ ...node, selected: false })), ...importedNodes],
    edges: [...before.edges.map((edge) => ({ ...edge, selected: false })), ...importedEdges],
    canvasGroups: [...before.canvasGroups, ...buildImportedGroups(document.canvasGroups, nodeIdMap, groupIdMap)],
    canvasAssetRefs: [...before.canvasAssetRefs, ...buildImportedAssetRefs(document.canvasAssetRefs, nodeIdMap)],
    selection: {
      selectedNodeId: importedNodeIds[0] ?? null,
      selectedNodeIds: importedNodeIds,
      selectedEdgeIds: [],
    },
  };
}
