"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useViewport } from "@xyflow/react";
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

function getPromptPanelScale(zoom: number) {
  return Math.min(1.24, Math.max(0.46, zoom * 1.1));
}

function getNodeVisualRect(nodeElement: HTMLElement, selectedNode: WorkflowCanvasNode) {
  const baseRect = nodeElement.getBoundingClientRect();
  let left = baseRect.left;
  let top = baseRect.top;
  let right = baseRect.right;
  let bottom = baseRect.bottom;

  if (selectedNode.data.kind === "text") {
    const textArea = nodeElement.querySelector("textarea");
    if (textArea instanceof HTMLElement) {
      const textRect = textArea.getBoundingClientRect();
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


export function PromptPanelAnchor({ selectedNode, onUpdateParams, onRunCheck, onPickImage, onRemoveReference, onUpdatePromptHeight }: PromptPanelAnchorProps) {
  const viewport = useViewport();
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number; scale: number } | null>(null);

  const updateAnchor = useCallback(() => {
    const nodeElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${selectedNode.id}"]`);
    if (!nodeElement) {
      setAnchor(null);
      return;
    }

    const rect = getNodeVisualRect(nodeElement, selectedNode);
    const scale = getPromptPanelScale(viewport.zoom);
    const width = Math.min(700, Math.max(320, (window.innerWidth - 96) / scale));
    const visualWidth = width * scale;
    const centeredLeft = rect.left + rect.width / 2;
    const left = Math.min(Math.max(centeredLeft - visualWidth / 2, 16), Math.max(16, window.innerWidth - visualWidth - 16));
    const gap = Math.max(8, 18 * scale);
    const top = rect.bottom + gap;

    setAnchor({ left, top, width, scale });
  }, [selectedNode, viewport.zoom]);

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
    const textArea = nodeElement.querySelector("textarea");
    if (textArea instanceof HTMLElement) {
      observer.observe(textArea);
    }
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
      className="absolute z-30"
      style={{
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
        transform: `scale(${anchor.scale})`,
        transformOrigin: "top left",
      }}
    >
      <BottomPromptBar
        selectedNode={selectedNode}
        onUpdateParams={onUpdateParams}
        onRunCheck={onRunCheck}
        onPickImage={onPickImage}
        onRemoveReference={onRemoveReference}
        onUpdatePromptHeight={onUpdatePromptHeight}
        resizeScale={anchor.scale}
      />
    </div>
  );
}

