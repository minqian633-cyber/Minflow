export const NODE_SNAP_THRESHOLD = 6;

export type NodeSnapPosition = {
  x: number;
  y: number;
};

export type NodeSnapSize = {
  width: number;
  height: number;
};

export type NodeSnapInput = {
  id: string;
  position: NodeSnapPosition;
  size: NodeSnapSize;
};

export type NodeSnapBounds = {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
};

export type NodeSnapGuide = {
  orientation: "vertical" | "horizontal";
  position: number;
  start: number;
  end: number;
};

export type NodeSnapResult = {
  position: NodeSnapPosition;
  offset: NodeSnapPosition;
  guides: NodeSnapGuide[];
};

type Axis = "x" | "y";
type LineKind = "start" | "end" | "center";

type AxisLine = {
  nodeId: string;
  value: number;
  kind: LineKind;
  bounds: NodeSnapBounds;
};

type AxisMatch = {
  axis: Axis;
  line: AxisLine;
  distance: number;
  offset: number;
  movingKind: LineKind;
};

export function createNodeSnapBounds(node: NodeSnapInput): NodeSnapBounds {
  const width = Math.max(1, node.size.width);
  const height = Math.max(1, node.size.height);
  const left = node.position.x;
  const top = node.position.y;

  return {
    id: node.id,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    centerX: left + width / 2,
    centerY: top + height / 2,
  };
}

export function createNodeSnapTargets(nodes: NodeSnapInput[], excludedNodeIds: ReadonlySet<string>) {
  return nodes.filter((node) => !excludedNodeIds.has(node.id)).map(createNodeSnapBounds);
}

function getThreshold(zoom: number, baseThreshold: number) {
  if (!Number.isFinite(zoom) || zoom <= 0) return baseThreshold;
  return baseThreshold / zoom;
}

function getTargetLines(bounds: NodeSnapBounds, axis: Axis): AxisLine[] {
  if (axis === "x") {
    return [
      { nodeId: bounds.id, value: bounds.left, kind: "start", bounds },
      { nodeId: bounds.id, value: bounds.right, kind: "end", bounds },
      { nodeId: bounds.id, value: bounds.centerX, kind: "center", bounds },
    ];
  }

  return [
    { nodeId: bounds.id, value: bounds.top, kind: "start", bounds },
    { nodeId: bounds.id, value: bounds.bottom, kind: "end", bounds },
    { nodeId: bounds.id, value: bounds.centerY, kind: "center", bounds },
  ];
}

function getMovingLines(bounds: NodeSnapBounds, axis: Axis): Array<{ value: number; kind: LineKind }> {
  if (axis === "x") {
    return [
      { value: bounds.left, kind: "start" },
      { value: bounds.right, kind: "end" },
      { value: bounds.centerX, kind: "center" },
    ];
  }

  return [
    { value: bounds.top, kind: "start" },
    { value: bounds.bottom, kind: "end" },
    { value: bounds.centerY, kind: "center" },
  ];
}

function canMatchLine(movingKind: LineKind, targetKind: LineKind) {
  if (movingKind === "center" || targetKind === "center") {
    return movingKind === "center" && targetKind === "center";
  }

  return true;
}

function isCenterMatch(match: AxisMatch) {
  return match.movingKind === "center" && match.line.kind === "center";
}

function isBetterMatch(next: AxisMatch, current: AxisMatch | null) {
  if (!current) return true;
  if (next.distance !== current.distance) return next.distance < current.distance;
  if (isCenterMatch(next) !== isCenterMatch(current)) return isCenterMatch(next);
  return next.line.nodeId < current.line.nodeId;
}

function findAxisMatch(
  axis: Axis,
  movingBounds: NodeSnapBounds,
  targetBounds: NodeSnapBounds[],
  threshold: number
): AxisMatch | null {
  let bestMatch: AxisMatch | null = null;
  const movingLines = getMovingLines(movingBounds, axis);

  for (const movingLine of movingLines) {
    for (const targetBound of targetBounds) {
      for (const targetLine of getTargetLines(targetBound, axis)) {
        if (!canMatchLine(movingLine.kind, targetLine.kind)) continue;

        const offset = targetLine.value - movingLine.value;
        const distance = Math.abs(offset);
        if (distance > threshold) continue;

        const match: AxisMatch = {
          axis,
          line: targetLine,
          distance,
          offset,
          movingKind: movingLine.kind,
        };

        if (isBetterMatch(match, bestMatch)) {
          bestMatch = match;
        }
      }
    }
  }

  return bestMatch;
}

function shiftBounds(bounds: NodeSnapBounds, offset: NodeSnapPosition): NodeSnapBounds {
  return {
    ...bounds,
    left: bounds.left + offset.x,
    right: bounds.right + offset.x,
    centerX: bounds.centerX + offset.x,
    top: bounds.top + offset.y,
    bottom: bounds.bottom + offset.y,
    centerY: bounds.centerY + offset.y,
  };
}

function createGuide(match: AxisMatch, movingBounds: NodeSnapBounds, padding = 80): NodeSnapGuide {
  if (match.axis === "x") {
    return {
      orientation: "vertical",
      position: match.line.value,
      start: Math.min(movingBounds.top, match.line.bounds.top) - padding,
      end: Math.max(movingBounds.bottom, match.line.bounds.bottom) + padding,
    };
  }

  return {
    orientation: "horizontal",
    position: match.line.value,
    start: Math.min(movingBounds.left, match.line.bounds.left) - padding,
    end: Math.max(movingBounds.right, match.line.bounds.right) + padding,
  };
}

export function calculateNodeSnap(
  movingNode: NodeSnapInput,
  targetBounds: NodeSnapBounds[],
  zoom: number,
  options: { disabled?: boolean; threshold?: number } = {}
): NodeSnapResult {
  const basePosition = { ...movingNode.position };
  if (options.disabled || targetBounds.length === 0) {
    return {
      position: basePosition,
      offset: { x: 0, y: 0 },
      guides: [],
    };
  }

  const movingBounds = createNodeSnapBounds(movingNode);
  const threshold = getThreshold(zoom, options.threshold ?? NODE_SNAP_THRESHOLD);
  const xMatch = findAxisMatch("x", movingBounds, targetBounds, threshold);
  const yMatch = findAxisMatch("y", movingBounds, targetBounds, threshold);
  const offset = {
    x: xMatch?.offset ?? 0,
    y: yMatch?.offset ?? 0,
  };
  const snappedBounds = shiftBounds(movingBounds, offset);

  return {
    position: {
      x: basePosition.x + offset.x,
      y: basePosition.y + offset.y,
    },
    offset,
    guides: [
      ...(xMatch ? [createGuide(xMatch, snappedBounds)] : []),
      ...(yMatch ? [createGuide(yMatch, snappedBounds)] : []),
    ],
  };
}
