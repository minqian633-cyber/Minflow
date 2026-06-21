"use client";

import BottomPromptBar from "../BottomPromptBar";
import type { WorkflowCanvasNode, WorkflowNodeParams } from "../workflow-types";

type PromptPanelAnchorProps = {
  selectedNode: WorkflowCanvasNode;
  onUpdateParams: (params: Partial<WorkflowNodeParams>) => void;
  onRunCheck: () => void;
  onPickImage: () => void;
  onRemoveReference: (sourceNodeId: string) => void;
  onUpdatePromptHeight: (height: number) => void;
};

export function PromptPanelAnchor({
  selectedNode,
  onUpdateParams,
  onRunCheck,
  onPickImage,
  onRemoveReference,
  onUpdatePromptHeight,
}: PromptPanelAnchorProps) {
  return (
    <div
      className="absolute bottom-6 left-1/2 z-30 w-[min(700px,calc(100vw-96px))] -translate-x-1/2"
      data-testid="workflow-prompt-panel-anchor"
    >
      <BottomPromptBar
        selectedNode={selectedNode}
        onUpdateParams={onUpdateParams}
        onRunCheck={onRunCheck}
        onPickImage={onPickImage}
        onRemoveReference={onRemoveReference}
        onUpdatePromptHeight={onUpdatePromptHeight}
        resizeScale={1}
      />
    </div>
  );
}
