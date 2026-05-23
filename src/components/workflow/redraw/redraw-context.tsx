"use client";

import { createContext, useContext } from "react";

type WorkflowRedrawContextValue = {
  activeNodeId: string | null;
  startRedraw: (nodeId: string) => void;
};

const WorkflowRedrawContext = createContext<WorkflowRedrawContextValue>({
  activeNodeId: null,
  startRedraw: () => undefined,
});

export const WorkflowRedrawProvider = WorkflowRedrawContext.Provider;

export function useWorkflowRedrawContext() {
  return useContext(WorkflowRedrawContext);
}
