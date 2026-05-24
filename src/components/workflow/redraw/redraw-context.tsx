"use client";

import { createContext, useContext } from "react";

export type WorkflowImageEditMode = "redraw" | "expand";

type WorkflowRedrawContextValue = {
  activeNodeId: string | null;
  activeMode: WorkflowImageEditMode | null;
  startRedraw: (nodeId: string) => void;
  startExpand: (nodeId: string) => void;
};

const WorkflowRedrawContext = createContext<WorkflowRedrawContextValue>({
  activeNodeId: null,
  activeMode: null,
  startRedraw: () => undefined,
  startExpand: () => undefined,
});

export const WorkflowRedrawProvider = WorkflowRedrawContext.Provider;

export function useWorkflowRedrawContext() {
  return useContext(WorkflowRedrawContext);
}
