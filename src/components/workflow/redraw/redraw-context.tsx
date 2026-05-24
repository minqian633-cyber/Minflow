"use client";

import { createContext, useContext } from "react";

export type WorkflowImageEditMode = "redraw" | "expand" | "crop";

type WorkflowRedrawContextValue = {
  activeNodeId: string | null;
  activeMode: WorkflowImageEditMode | null;
  startRedraw: (nodeId: string) => void;
  startExpand: (nodeId: string) => void;
  startCrop: (nodeId: string) => void;
};

const WorkflowRedrawContext = createContext<WorkflowRedrawContextValue>({
  activeNodeId: null,
  activeMode: null,
  startRedraw: () => undefined,
  startExpand: () => undefined,
  startCrop: () => undefined,
});

export const WorkflowRedrawProvider = WorkflowRedrawContext.Provider;

export function useWorkflowRedrawContext() {
  return useContext(WorkflowRedrawContext);
}
