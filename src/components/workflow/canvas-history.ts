import type { WorkflowCanvasAssetRef, WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "./workflow-types";

export type CanvasSelectionSnapshot = {
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
};

export type CanvasSnapshot = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  selection: CanvasSelectionSnapshot;
};

export type CanvasHistoryAction = {
  type: "SNAPSHOT";
  label: string;
  before: CanvasSnapshot;
  after: CanvasSnapshot;
};

export type CanvasHistoryState = {
  undoStack: CanvasHistoryAction[];
  redoStack: CanvasHistoryAction[];
};

export type CanvasHistoryResult = {
  state: CanvasHistoryState;
  snapshot: CanvasSnapshot | null;
  action: CanvasHistoryAction | null;
};

export type CanvasHistoryKeyboardIntent = "undo" | "redo";
export type CommitCanvasHistoryOptions = {
  cloneSnapshots?: boolean;
};

const CANVAS_HISTORY_LIMIT = 80;

function clonePlain<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value) as T;
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeSelection(selection: CanvasSelectionSnapshot): CanvasSelectionSnapshot {
  const selectedNodeIds = Array.from(new Set(selection.selectedNodeIds));
  const selectedEdgeIds = Array.from(new Set(selection.selectedEdgeIds));
  const selectedNodeId = selection.selectedNodeId && selectedNodeIds.includes(selection.selectedNodeId)
    ? selection.selectedNodeId
    : (selectedNodeIds[0] ?? null);

  return {
    selectedNodeId,
    selectedNodeIds,
    selectedEdgeIds,
  };
}

export function cloneCanvasSnapshot(snapshot: CanvasSnapshot): CanvasSnapshot {
  return {
    nodes: clonePlain(snapshot.nodes),
    edges: clonePlain(snapshot.edges),
    canvasGroups: clonePlain(snapshot.canvasGroups ?? []),
    canvasAssetRefs: clonePlain(snapshot.canvasAssetRefs ?? []),
    selection: normalizeSelection(clonePlain(snapshot.selection)),
  };
}

export function createCanvasSnapshot(
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups: WorkflowCanvasGroup[] = [],
  canvasAssetRefs: WorkflowCanvasAssetRef[] = []
): CanvasSnapshot {
  return cloneCanvasSnapshot({
    nodes,
    edges,
    canvasGroups,
    canvasAssetRefs,
    selection,
  });
}

export function createCanvasHistoryState(): CanvasHistoryState {
  return {
    undoStack: [],
    redoStack: [],
  };
}

function getCanvasContentSignature(snapshot: CanvasSnapshot): string {
  return JSON.stringify({
    nodes: snapshot.nodes,
    edges: snapshot.edges,
    canvasGroups: snapshot.canvasGroups ?? [],
    canvasAssetRefs: snapshot.canvasAssetRefs ?? [],
  });
}

function haveCanvasNodesObviousDifference(first: WorkflowCanvasNode, second: WorkflowCanvasNode): boolean {
  return (
    first.id !== second.id ||
    first.type !== second.type ||
    first.selected !== second.selected ||
    first.position.x !== second.position.x ||
    first.position.y !== second.position.y ||
    first.width !== second.width ||
    first.height !== second.height ||
    first.measured?.width !== second.measured?.width ||
    first.measured?.height !== second.measured?.height ||
    first.data.kind !== second.data.kind ||
    first.data.title !== second.data.title ||
    first.data.status !== second.data.status
  );
}

function haveCanvasEdgesObviousDifference(first: WorkflowCanvasEdge, second: WorkflowCanvasEdge): boolean {
  return (
    first.id !== second.id ||
    first.type !== second.type ||
    first.source !== second.source ||
    first.target !== second.target ||
    first.sourceHandle !== second.sourceHandle ||
    first.targetHandle !== second.targetHandle ||
    first.selected !== second.selected
  );
}

function haveCanvasSnapshotsObviousContentDifference(first: CanvasSnapshot, second: CanvasSnapshot): boolean {
  if (
    first.nodes.length !== second.nodes.length ||
    first.edges.length !== second.edges.length ||
    (first.canvasGroups ?? []).length !== (second.canvasGroups ?? []).length ||
    (first.canvasAssetRefs ?? []).length !== (second.canvasAssetRefs ?? []).length
  ) {
    return true;
  }

  for (let index = 0; index < first.nodes.length; index += 1) {
    if (haveCanvasNodesObviousDifference(first.nodes[index], second.nodes[index])) return true;
  }

  for (let index = 0; index < first.edges.length; index += 1) {
    if (haveCanvasEdgesObviousDifference(first.edges[index], second.edges[index])) return true;
  }

  return false;
}

export function areCanvasSnapshotsEqual(first: CanvasSnapshot, second: CanvasSnapshot): boolean {
  if (haveCanvasSnapshotsObviousContentDifference(first, second)) return false;
  return getCanvasContentSignature(first) === getCanvasContentSignature(second);
}

export function commitCanvasHistoryAction(
  state: CanvasHistoryState,
  label: string,
  before: CanvasSnapshot,
  after: CanvasSnapshot,
  options: CommitCanvasHistoryOptions = {}
): CanvasHistoryState {
  if (areCanvasSnapshotsEqual(before, after)) return state;
  const shouldCloneSnapshots = options.cloneSnapshots !== false;

  const nextAction: CanvasHistoryAction = {
    type: "SNAPSHOT",
    label,
    before: shouldCloneSnapshots ? cloneCanvasSnapshot(before) : before,
    after: shouldCloneSnapshots ? cloneCanvasSnapshot(after) : after,
  };

  return {
    undoStack: [...state.undoStack, nextAction].slice(-CANVAS_HISTORY_LIMIT),
    redoStack: [],
  };
}

export function undoCanvasHistory(state: CanvasHistoryState): CanvasHistoryResult {
  const action = state.undoStack.at(-1) ?? null;
  if (!action) {
    return {
      state,
      snapshot: null,
      action: null,
    };
  }

  return {
    state: {
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, action].slice(-CANVAS_HISTORY_LIMIT),
    },
    snapshot: cloneCanvasSnapshot(action.before),
    action,
  };
}

export function redoCanvasHistory(state: CanvasHistoryState): CanvasHistoryResult {
  const action = state.redoStack.at(-1) ?? null;
  if (!action) {
    return {
      state,
      snapshot: null,
      action: null,
    };
  }

  return {
    state: {
      undoStack: [...state.undoStack, action].slice(-CANVAS_HISTORY_LIMIT),
      redoStack: state.redoStack.slice(0, -1),
    },
    snapshot: cloneCanvasSnapshot(action.after),
    action,
  };
}

type EditableLikeTarget = EventTarget & {
  closest?: (selector: string) => unknown;
  isContentEditable?: boolean;
  tagName?: string;
};

export function isCanvasEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;

  const editableTarget = target as EditableLikeTarget;
  if (typeof editableTarget.closest === "function") {
    return Boolean(
      editableTarget.closest(
        "input, textarea, select, [contenteditable='true'], [contenteditable=''], [role='textbox']"
      )
    );
  }

  if (editableTarget.isContentEditable) return true;
  const tagName = editableTarget.tagName?.toLowerCase();
  return tagName === "input" || tagName === "textarea" || tagName === "select";
}

export function getCanvasHistoryKeyboardIntent(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target">): CanvasHistoryKeyboardIntent | null {
  if (isCanvasEditableEventTarget(event.target)) return null;
  if (event.altKey || (!event.ctrlKey && !event.metaKey)) return null;

  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && event.ctrlKey) return "redo";
  return null;
}
