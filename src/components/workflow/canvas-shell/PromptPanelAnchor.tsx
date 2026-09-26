"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useViewport } from "@xyflow/react";
import BottomPromptBar from "../BottomPromptBar";
import type { WorkflowCanvasNode, WorkflowNodeParams } from "../workflow-types";

type PromptPanelAnchorProps = {
  selectedNode: WorkflowCanvasNode;
  onUpdateParams: (params: Partial<WorkflowNodeParams>) => void;
  onRunCheck: () => void;
  onPickImage: () => void;
  onRemoveReference: (sourceNodeId: string) => void;
  onReorderReferences: (fromIndex: number, toIndex: number) => void;
  onUpdatePromptHeight: (height: number) => void;
};

type PromptPanelAnchorState = {
  left: number;
  top: number;
  width: number;
};

const PROMPT_PANEL_VIEWPORT_MARGIN = 16;
const PROMPT_PANEL_NODE_GAP = 14;
const PROMPT_PANEL_MAX_WIDTH = 700;
const PROMPT_PANEL_MIN_WIDTH = 320;

function clamp(value: number, min: number, max: number) {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function getNodeVisualRect(nodeElement: HTMLElement, selectedNode: WorkflowCanvasNode) {
  const baseRect = nodeElement.getBoundingClientRect();
  let left = baseRect.left;
  let top = baseRect.top;
  let right = baseRect.right;
  let bottom = baseRect.bottom;

  if (selectedNode.data.kind === "text") {
    const textBox = nodeElement.querySelector("textarea, [role='textbox']");
    if (textBox instanceof HTMLElement) {
      const textRect = textBox.getBoundingClientRect();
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

export function PromptPanelAnchor({
  selectedNode,
  onUpdateParams,
  onRunCheck,
  onPickImage,
  onRemoveReference,
  onReorderReferences,
  onUpdatePromptHeight,
}: PromptPanelAnchorProps) {
  const viewport = useViewport();
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<PromptPanelAnchorState | null>(null);

  const updateAnchor = useCallback(() => {
    const nodeElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${selectedNode.id}"]`);
    const rootElement = document.querySelector<HTMLElement>('[data-testid="workflow-canvas-root"]');
    if (!nodeElement || !rootElement) {
      setAnchor(null);
      return;
    }

    const rootRect = rootElement.getBoundingClientRect();
    const rect = getNodeVisualRect(nodeElement, selectedNode);
    const width = Math.min(PROMPT_PANEL_MAX_WIDTH, Math.max(PROMPT_PANEL_MIN_WIDTH, window.innerWidth - 96));
    const desiredLeft = rect.left + rect.width / 2 - width / 2;
    const left = clamp(
      desiredLeft,
      PROMPT_PANEL_VIEWPORT_MARGIN,
      window.innerWidth - width - PROMPT_PANEL_VIEWPORT_MARGIN
    );
    const top = Math.max(PROMPT_PANEL_VIEWPORT_MARGIN, rect.bottom + PROMPT_PANEL_NODE_GAP);

    setAnchor({
      left: left - rootRect.left,
      top: top - rootRect.top,
      width,
    });
  }, [selectedNode]);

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
      ref={anchorRef}
      className="absolute z-30"
      data-testid="workflow-prompt-panel-anchor"
      style={{
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
      }}
    >
      <BottomPromptBar
        selectedNode={selectedNode}
        onUpdateParams={onUpdateParams}
        onRunCheck={onRunCheck}
        onPickImage={onPickImage}
        onRemoveReference={onRemoveReference}
        onReorderReferences={onReorderReferences}
        onUpdatePromptHeight={onUpdatePromptHeight}
        resizeScale={1}
      />
    </div>
  );
}
