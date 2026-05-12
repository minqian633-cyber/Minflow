import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeInput,
  WorkflowNodeReference,
  WorkflowTextParams,
} from "./workflow-types";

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

  const prompt = String(node.data.params.prompt ?? "").trim();
  return prompt ? prompt.slice(0, 36) : node.data.title;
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

export function syncNodeInputSourceNodeIdsWithReferences(
  inputs: WorkflowNodeInput[],
  references: WorkflowNodeReference[]
) {
  const sourceNodeIds = getReferenceSourceNodeIds(references);

  return inputs.map((input) =>
    areSourceNodeIdsEqual(input.sourceNodeIds ?? [], sourceNodeIds)
      ? input
      : {
          ...input,
          sourceNodeIds: [...sourceNodeIds],
        }
  );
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

  return {
    ...nodeWithSyncedInputs,
    data: {
      ...nodeWithSyncedInputs.data,
      references,
      params: {
        ...params,
        mode: hasImageReference ? "reverse-prompt" : params.mode === "reverse-prompt" ? "script" : params.mode,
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
    (currentReference) => currentReference.sourceNodeId === reference.sourceNodeId
  )
    ? existingReferences.map((currentReference) =>
        currentReference.sourceNodeId === reference.sourceNodeId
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

export function ensureReferenceForEdge(
  nodes: WorkflowCanvasNode[],
  edge: Pick<WorkflowCanvasEdge, "source" | "target">
) {
  const sourceNode = nodes.find((node) => node.id === edge.source);
  const targetNode = nodes.find((node) => node.id === edge.target);

  if (!sourceNode || !targetNode) return nodes;

  const reference = createWorkflowNodeReference(sourceNode);
  return nodes.map((node) => (node.id === targetNode.id ? upsertWorkflowNodeReference(node, reference) : node));
}

export function remapNodeReferencesForCopiedNodes(
  copiedNodes: WorkflowCanvasNode[],
  oldToNewNodeIdMap: ReadonlyMap<string, string>
) {
  const nodeById = new Map(copiedNodes.map((node) => [node.id, node]));

  return copiedNodes.map((node) => {
    let nextNode = syncTextModeWithReferences(node, []);

    for (const reference of node.data.references ?? []) {
      const remappedSourceNodeId = oldToNewNodeIdMap.get(reference.sourceNodeId) ?? reference.sourceNodeId;
      const remappedSourceNode = nodeById.get(remappedSourceNodeId);

      const nextReference = remappedSourceNode
        ? {
            ...reference,
            ...createWorkflowNodeReference(remappedSourceNode),
            id: reference.id,
            createdAt: reference.createdAt,
          }
        : remappedSourceNodeId === reference.sourceNodeId
          ? { ...reference }
          : {
              ...reference,
              sourceNodeId: remappedSourceNodeId,
            };

      nextNode = upsertWorkflowNodeReference(nextNode, nextReference);
    }

    return nextNode;
  });
}

export function syncNodeReferencesWithEdges(
  nodes: WorkflowCanvasNode[],
  edges: Array<Pick<WorkflowCanvasEdge, "source" | "target">>
) {
  return edges.reduce((currentNodes, edge) => ensureReferenceForEdge(currentNodes, edge), nodes);
}

export function removeReferenceForEdge(
  nodes: WorkflowCanvasNode[],
  edge: Pick<WorkflowCanvasEdge, "id" | "source" | "target">,
  remainingEdges: WorkflowCanvasEdge[]
) {
  const hasSiblingEdge = remainingEdges.some(
    (currentEdge) =>
      currentEdge.id !== edge.id &&
      currentEdge.source === edge.source &&
      currentEdge.target === edge.target
  );

  if (hasSiblingEdge) return nodes;

  return nodes.map((node) => {
    if (node.id !== edge.target) return node;

    const references = node.data.references ?? [];
    const nextReferences = references.filter((reference) => reference.sourceNodeId !== edge.source);
    return nextReferences.length === references.length ? node : syncTextModeWithReferences(node, nextReferences);
  });
}

export function validateEdgeReferenceConsistency(
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[]
) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edgePairs = new Set(edges.map((edge) => `${edge.source}->${edge.target}`));
  const samples: string[] = [];
  let missingReferenceCount = 0;
  let danglingReferenceCount = 0;
  let referenceWithoutEdgeCount = 0;
  let inputsMissingReferenceCount = 0;
  let inputsWithoutReferenceCount = 0;
  let danglingInputSourceCount = 0;

  for (const edge of edges) {
    const targetNode = nodeById.get(edge.target);
    if (!targetNode) continue;

    const hasReference = (targetNode.data.references ?? []).some(
      (reference) => reference.sourceNodeId === edge.source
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

      if (!edgePairs.has(`${reference.sourceNodeId}->${node.id}`)) {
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
