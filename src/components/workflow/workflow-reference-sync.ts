import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowExecutableNodeKind,
  WorkflowImageParams,
  WorkflowNodeInput,
  WorkflowNodeReference,
  WorkflowAgentParams,
  WorkflowTextParams,
} from "./workflow-types";

const AGENT_SYSTEM_INPUT_ID = "system-prompt";
const AGENT_USER_INPUT_ID = "user-request";
const AGENT_MEDIA_INPUT_ID = "reference-media";

function isExecutableWorkflowNodeKind(kind: WorkflowCanvasNode["data"]["kind"]): kind is WorkflowExecutableNodeKind {
  return kind === "text" || kind === "image" || kind === "agent";
}

export function canCreateWorkflowNodeReference(sourceNode: WorkflowCanvasNode, targetNode: WorkflowCanvasNode, targetHandle?: string | null) {
  if (targetNode.data.kind === "agent") {
    const inputId = getReferenceInputId(targetNode, targetHandle);
    const imageInput = inputId === AGENT_MEDIA_INPUT_ID;
    if (imageInput !== (sourceNode.data.kind === "image")) return false;
  }

  return (
    isExecutableWorkflowNodeKind(sourceNode.data.kind) &&
    (isExecutableWorkflowNodeKind(targetNode.data.kind) || targetNode.data.kind === "control-map")
  );
}

function sanitizeReferenceImageUrl(imageUrl: string | undefined) {
  if (typeof imageUrl !== "string") return undefined;
  const normalized = imageUrl.trim();
  if (!normalized || normalized.startsWith("data:")) return undefined;
  return normalized;
}

function getNodeReferenceLabel(node: WorkflowCanvasNode) {
  if (node.data.kind === "image") {
    const params = node.data.params as WorkflowImageParams;
    return params.sourceImageName || node.data.title;
  }

  if (node.data.kind === "text") {
    const params = node.data.params as WorkflowTextParams;
    const prompt = String(params.prompt ?? "").trim();
    return prompt ? prompt.slice(0, 36) : node.data.title;
  }

  if (node.data.kind === "agent") {
    const params = node.data.params as WorkflowAgentParams;
    const output = String(params.outputText ?? "").trim();
    return output ? output.slice(0, 36) : node.data.title;
  }

  return node.data.title;
}

function getReferenceSourceNodeIds(references: WorkflowNodeReference[]) {
  const seen = new Set<string>();
  const sourceNodeIds: string[] = [];

  for (const reference of references) {
    const sourceNodeId = typeof reference.sourceNodeId === "string" ? reference.sourceNodeId.trim() : "";
    if (!sourceNodeId || seen.has(sourceNodeId)) continue;
    seen.add(sourceNodeId);
    sourceNodeIds.push(sourceNodeId);
  }

  return sourceNodeIds;
}

function areSourceNodeIdsEqual(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function getReferenceInputId(targetNode: WorkflowCanvasNode, targetHandle?: string | null) {
  if (targetNode.data.kind !== "agent") return undefined;
  return targetHandle === AGENT_SYSTEM_INPUT_ID || targetHandle === AGENT_USER_INPUT_ID || targetHandle === AGENT_MEDIA_INPUT_ID
    ? targetHandle
    : AGENT_USER_INPUT_ID;
}

function getStoredReferenceInputId(targetNode: WorkflowCanvasNode, reference: WorkflowNodeReference) {
  return targetNode.data.kind === "agent" ? reference.targetInputId ?? AGENT_USER_INPUT_ID : reference.targetInputId;
}

function getEdgeReferenceKey(edge: Pick<WorkflowCanvasEdge, "source" | "target" | "targetHandle">, targetNode: WorkflowCanvasNode) {
  return `${edge.source}->${edge.target}->${getReferenceInputId(targetNode, edge.targetHandle) ?? "default"}`;
}

export function syncNodeInputSourceNodeIdsWithReferences(
  inputs: WorkflowNodeInput[],
  references: WorkflowNodeReference[]
) {
  return inputs.map((input) => {
    const inputReferences = references.filter((reference) => {
      if (input.id === AGENT_SYSTEM_INPUT_ID || input.id === AGENT_USER_INPUT_ID || input.id === AGENT_MEDIA_INPUT_ID) {
        return (reference.targetInputId ?? AGENT_USER_INPUT_ID) === input.id;
      }
      return true;
    });
    const sourceNodeIds = getReferenceSourceNodeIds(inputReferences);

    return areSourceNodeIdsEqual(input.sourceNodeIds ?? [], sourceNodeIds)
      ? input
      : {
          ...input,
          sourceNodeIds: [...sourceNodeIds],
        };
  });
}

export function syncNodeInputsSourceNodeIdsWithReferences(node: WorkflowCanvasNode, references: WorkflowNodeReference[]) {
  const existingInputs = Array.isArray(node.data.inputs) ? node.data.inputs : [];
  const nextInputs = syncNodeInputSourceNodeIdsWithReferences(existingInputs, references);

  const inputsChanged = nextInputs.some((input, index) => input !== existingInputs[index]) || nextInputs.length !== existingInputs.length;
  if (!inputsChanged) return node;

  return {
    ...node,
    data: {
      ...node.data,
      inputs: nextInputs,
    },
  };
}

export function createWorkflowNodeReference(sourceNode: WorkflowCanvasNode): WorkflowNodeReference {
  if (!isExecutableWorkflowNodeKind(sourceNode.data.kind)) {
    throw new Error("workflow-reference-source-not-executable");
  }

  const params = sourceNode.data.kind === "image" ? (sourceNode.data.params as WorkflowImageParams) : null;

  return {
    id: `ref-${sourceNode.id}-${Date.now()}`,
    sourceNodeId: sourceNode.id,
    sourceNodeKind: sourceNode.data.kind,
    title: sourceNode.data.title,
    label: getNodeReferenceLabel(sourceNode),
    imageUrl: sanitizeReferenceImageUrl(params?.sourceImageUrl),
    imageName: params?.sourceImageName || undefined,
    imageArtifactId: params?.sourceImageArtifactId || undefined,
    createdAt: new Date().toISOString(),
  };
}

export function syncTextModeWithReferences(node: WorkflowCanvasNode, references: WorkflowNodeReference[]): WorkflowCanvasNode {
  const nodeWithSyncedInputs = syncNodeInputsSourceNodeIdsWithReferences(node, references);

  if (node.data.kind !== "text") {
    return {
      ...nodeWithSyncedInputs,
      data: {
        ...nodeWithSyncedInputs.data,
        references,
      },
    };
  }

  const hasImageReference = references.some((reference) => reference.sourceNodeKind === "image");
  const params = nodeWithSyncedInputs.data.params as WorkflowTextParams;
  const nextMode = params.mode === "reverse-prompt" && !hasImageReference ? "script" : params.mode;

  return {
    ...nodeWithSyncedInputs,
    data: {
      ...nodeWithSyncedInputs.data,
      references,
      params: {
        ...params,
        mode: nextMode,
      },
    },
  };
}

export function upsertWorkflowNodeReference(
  node: WorkflowCanvasNode,
  reference: WorkflowNodeReference
): WorkflowCanvasNode {
  const existingReferences = node.data.references ?? [];
  const nextReferences = existingReferences.some(
    (currentReference) =>
      currentReference.sourceNodeId === reference.sourceNodeId &&
      getStoredReferenceInputId(node, currentReference) === getStoredReferenceInputId(node, reference)
  )
    ? existingReferences.map((currentReference) =>
        currentReference.sourceNodeId === reference.sourceNodeId &&
        getStoredReferenceInputId(node, currentReference) === getStoredReferenceInputId(node, reference)
          ? {
              ...currentReference,
              ...reference,
              id: currentReference.id,
              createdAt: currentReference.createdAt,
            }
          : currentReference
      )
    : [...existingReferences, reference];

  if (nextReferences === existingReferences) return node;
  return syncTextModeWithReferences(node, nextReferences);
}

export function reorderWorkflowNodeReferences(
  references: WorkflowNodeReference[],
  fromIndex: number,
  toIndex: number
): WorkflowNodeReference[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= references.length ||
    toIndex >= references.length
  ) {
    return references;
  }

  const nextReferences = [...references];
  const [movedReference] = nextReferences.splice(fromIndex, 1);
  nextReferences.splice(toIndex, 0, movedReference);
  return nextReferences;
}

export function ensureReferenceForEdge(
  nodes: WorkflowCanvasNode[],
  edge: Pick<WorkflowCanvasEdge, "source" | "target" | "targetHandle">
) {
  const sourceNode = nodes.find((node) => node.id === edge.source);
  const targetNode = nodes.find((node) => node.id === edge.target);

  if (!sourceNode || !targetNode || !canCreateWorkflowNodeReference(sourceNode, targetNode, edge.targetHandle)) return nodes;

  const targetInputId = targetNode.data.kind === "agent"
    ? getReferenceInputId(targetNode, edge.targetHandle)
    : undefined;
  const reference = {
    ...createWorkflowNodeReference(sourceNode),
    ...(targetInputId ? { targetInputId } : {}),
  };
  return nodes.map((node) => (node.id === targetNode.id ? upsertWorkflowNodeReference(node, reference) : node));
}

export function syncNodeReferencesWithEdges(
  nodes: WorkflowCanvasNode[],
  edges: Array<Pick<WorkflowCanvasEdge, "source" | "target" | "targetHandle">>
) {
  return edges.reduce((currentNodes, edge) => ensureReferenceForEdge(currentNodes, edge), nodes);
}

export function removeReferenceForEdge(
  nodes: WorkflowCanvasNode[],
  edge: Pick<WorkflowCanvasEdge, "id" | "source" | "target" | "targetHandle">,
  remainingEdges: WorkflowCanvasEdge[]
) {
  const hasSiblingEdge = remainingEdges.some(
    (currentEdge) =>
      currentEdge.id !== edge.id &&
      currentEdge.source === edge.source &&
      currentEdge.target === edge.target &&
      (currentEdge.targetHandle ?? "left") === (edge.targetHandle ?? "left")
  );

  if (hasSiblingEdge) return nodes;

  return nodes.map((node) => {
    if (node.id !== edge.target) return node;

    const references = node.data.references ?? [];
    const targetInputId = node.data.kind === "agent"
      ? getReferenceInputId(node, edge.targetHandle)
      : undefined;
    const nextReferences = references.filter((reference) =>
      !(reference.sourceNodeId === edge.source && getStoredReferenceInputId(node, reference) === targetInputId)
    );
    return nextReferences.length === references.length ? node : syncTextModeWithReferences(node, nextReferences);
  });
}

export function validateEdgeReferenceConsistency(
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[]
) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edgeReferenceKeys = new Set(
    edges.map((edge) => {
      const targetNode = nodeById.get(edge.target);
      return targetNode ? getEdgeReferenceKey(edge, targetNode) : `${edge.source}->${edge.target}->default`;
    })
  );
  const samples: string[] = [];
  let missingReferenceCount = 0;
  let danglingReferenceCount = 0;
  let referenceWithoutEdgeCount = 0;
  let inputsMissingReferenceCount = 0;
  let inputsWithoutReferenceCount = 0;
  let danglingInputSourceCount = 0;

  for (const edge of edges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode || !targetNode || !canCreateWorkflowNodeReference(sourceNode, targetNode, edge.targetHandle)) continue;

    const targetInputId = getReferenceInputId(targetNode, edge.targetHandle);
    const hasReference = (targetNode.data.references ?? []).some((reference) =>
      reference.sourceNodeId === edge.source && getStoredReferenceInputId(targetNode, reference) === targetInputId
    );
    if (!hasReference) {
      missingReferenceCount += 1;
      if (samples.length < 5) {
        samples.push(`missing_reference:${edge.source}->${edge.target}`);
      }
    }
  }

  for (const node of nodes) {
    const referenceSourceIds = getReferenceSourceNodeIds(node.data.references ?? []);
    const inputSourceIds = getReferenceSourceNodeIds(
      (node.data.inputs ?? []).flatMap((input) =>
        (input.sourceNodeIds ?? []).map((sourceNodeId) => ({
          id: `input-${node.id}-${sourceNodeId}`,
          sourceNodeId,
          sourceNodeKind: "text" as const,
          title: "",
          label: "",
          createdAt: "",
        }))
      )
    );
    const referenceSourceIdSet = new Set(referenceSourceIds);
    const inputSourceIdSet = new Set(inputSourceIds);

    for (const reference of node.data.references ?? []) {
      if (!nodeById.has(reference.sourceNodeId)) {
        danglingReferenceCount += 1;
        if (samples.length < 5) {
          samples.push(`dangling_reference:${reference.sourceNodeId}->${node.id}`);
        }
        continue;
      }

      if (!edgeReferenceKeys.has(`${reference.sourceNodeId}->${node.id}->${getStoredReferenceInputId(node, reference) ?? "default"}`)) {
        referenceWithoutEdgeCount += 1;
        if (samples.length < 5) {
          samples.push(`reference_without_edge:${reference.sourceNodeId}->${node.id}`);
        }
      }
    }

    for (const sourceNodeId of referenceSourceIds) {
      if (!inputSourceIdSet.has(sourceNodeId)) {
        inputsMissingReferenceCount += 1;
        if (samples.length < 5) {
          samples.push(`input_missing_reference:${sourceNodeId}->${node.id}`);
        }
      }
    }

    for (const sourceNodeId of inputSourceIds) {
      if (!nodeById.has(sourceNodeId)) {
        danglingInputSourceCount += 1;
        if (samples.length < 5) {
          samples.push(`dangling_input:${sourceNodeId}->${node.id}`);
        }
        continue;
      }

      if (!referenceSourceIdSet.has(sourceNodeId)) {
        inputsWithoutReferenceCount += 1;
        if (samples.length < 5) {
          samples.push(`input_without_reference:${sourceNodeId}->${node.id}`);
        }
      }
    }
  }

  return {
    issueCount:
      missingReferenceCount +
      danglingReferenceCount +
      referenceWithoutEdgeCount +
      inputsMissingReferenceCount +
      inputsWithoutReferenceCount +
      danglingInputSourceCount,
    missingReferenceCount,
    danglingReferenceCount,
    referenceWithoutEdgeCount,
    inputsMissingReferenceCount,
    inputsWithoutReferenceCount,
    danglingInputSourceCount,
    samples,
  };
}
