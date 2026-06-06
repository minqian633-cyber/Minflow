import {
  BaseEdge,
  getBezierPath,
  type EdgeProps,
  type EdgeTypes,
} from "@xyflow/react";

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

export const workflowCanvasEdgeTypes = {
  workflow: WorkflowConnectionEdge,
} satisfies EdgeTypes;
