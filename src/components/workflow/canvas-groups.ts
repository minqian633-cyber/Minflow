import type { WorkflowCanvasGroup } from "./workflow-types";

export type CanvasLayoutMode = "grid" | "horizontal" | "vertical";

export type CanvasLayoutItem = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CanvasGroupBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
};

const DEFAULT_LAYOUT_GAP = 72;

function uniqueStrings(values: readonly string[]) {
  return Array.from(new Set(values.filter((value): value is string => typeof value === "string" && value.trim().length > 0)));
}

function getNowIso() {
  return new Date().toISOString();
}

export function normalizeWorkflowCanvasGroups(value: unknown): WorkflowCanvasGroup[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const candidate = item as Partial<WorkflowCanvasGroup>;
    if (typeof candidate.id !== "string" || !candidate.id.trim()) return [];

    const now = getNowIso();
    const nodeIds = Array.isArray(candidate.nodeIds) ? uniqueStrings(candidate.nodeIds) : [];
    if (nodeIds.length < 2) return [];

    return [
      {
        id: candidate.id,
        name: typeof candidate.name === "string" && candidate.name.trim() ? candidate.name.trim() : "Group",
        nodeIds,
        hidden: candidate.hidden === true ? true : undefined,
        createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : now,
        updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : now,
      },
    ];
  });
}

export function cleanupWorkflowCanvasGroups(
  groups: readonly WorkflowCanvasGroup[],
  existingNodeIds: Iterable<string>,
  now = getNowIso()
): WorkflowCanvasGroup[] {
  const existing = new Set(existingNodeIds);
  const claimedNodeIds = new Set<string>();

  return groups.flatMap((group) => {
    const nodeIds = uniqueStrings(group.nodeIds).filter((nodeId) => existing.has(nodeId) && !claimedNodeIds.has(nodeId));
    if (nodeIds.length < 2) return [];

    nodeIds.forEach((nodeId) => claimedNodeIds.add(nodeId));
    const changed = nodeIds.length !== group.nodeIds.length || nodeIds.some((nodeId, index) => nodeId !== group.nodeIds[index]);

    return [
      {
        ...group,
        nodeIds,
        updatedAt: changed ? now : group.updatedAt,
      },
    ];
  });
}

export function findWorkflowCanvasGroupForNode(groups: readonly WorkflowCanvasGroup[], nodeId: string) {
  return groups.find((group) => group.nodeIds.includes(nodeId)) ?? null;
}

export function getCanvasItemsBounds(items: readonly CanvasLayoutItem[], padding = 0): CanvasGroupBounds | null {
  if (items.length === 0) return null;

  const left = Math.min(...items.map((item) => item.x)) - padding;
  const top = Math.min(...items.map((item) => item.y)) - padding;
  const right = Math.max(...items.map((item) => item.x + item.width)) + padding;
  const bottom = Math.max(...items.map((item) => item.y + item.height)) + padding;
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);

  return {
    left,
    top,
    right,
    bottom,
    width,
    height,
    centerX: left + width / 2,
    centerY: top + height / 2,
  };
}

function sortItemsForLayout(items: readonly CanvasLayoutItem[]) {
  return [...items].sort((left, right) => left.y - right.y || left.x - right.x || left.id.localeCompare(right.id));
}

export function layoutCanvasItems(items: readonly CanvasLayoutItem[], mode: CanvasLayoutMode, gap = DEFAULT_LAYOUT_GAP): CanvasLayoutItem[] {
  if (items.length <= 1) return items.map((item) => ({ ...item }));

  const orderedItems = sortItemsForLayout(items);
  const bounds = getCanvasItemsBounds(orderedItems);
  if (!bounds) return orderedItems;

  if (mode === "horizontal") {
    let nextX = bounds.left;
    return orderedItems.map((item) => {
      const nextItem = { ...item, x: nextX, y: bounds.top };
      nextX += item.width + gap;
      return nextItem;
    });
  }

  if (mode === "vertical") {
    let nextY = bounds.top;
    return orderedItems.map((item) => {
      const nextItem = { ...item, x: bounds.left, y: nextY };
      nextY += item.height + gap;
      return nextItem;
    });
  }

  const columns = Math.max(1, Math.ceil(Math.sqrt(orderedItems.length)));
  const maxWidth = Math.max(...orderedItems.map((item) => item.width));
  const maxHeight = Math.max(...orderedItems.map((item) => item.height));
  const cellWidth = maxWidth + gap;
  const cellHeight = maxHeight + gap;

  return orderedItems.map((item, index) => ({
    ...item,
    x: bounds.left + (index % columns) * cellWidth,
    y: bounds.top + Math.floor(index / columns) * cellHeight,
  }));
}

export function createCanvasGroup(input: {
  id: string;
  name: string;
  nodeIds: readonly string[];
  createdAt?: string;
  updatedAt?: string;
}): WorkflowCanvasGroup | null {
  const nodeIds = uniqueStrings(input.nodeIds);
  if (nodeIds.length < 2) return null;

  const now = getNowIso();
  return {
    id: input.id,
    name: input.name.trim() || "Group",
    nodeIds,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
  };
}
