export type CodexSidecarStatus =
  | "idle"
  | "checking"
  | "available"
  | "missing"
  | "starting"
  | "ready"
  | "running"
  | "error"
  | "stopped";

export type CodexSidecarInfo = {
  found: boolean;
  path: string | null;
  version: string | null;
  error: string | null;
};

export type CodexSidecarPlanStep = {
  step: string;
  status: string;
};

export type CodexSidecarEvent =
  | { kind: "sessionInit"; threadId: string; model: string }
  | { kind: "referenceImages"; count: number; paths: string[] }
  | { kind: "textDelta"; text: string }
  | { kind: "textStop" }
  | { kind: "thinkingStart" }
  | { kind: "thinkingDelta"; text: string }
  | { kind: "thinkingStop" }
  | { kind: "toolStart"; toolUseId: string; toolName: string; detail?: string | null }
  | { kind: "toolStop"; toolUseId: string; status?: "done" | "error" }
  | { kind: "toolResult"; toolUseId: string; content: string; status?: "done" | "error" }
  | {
      kind: "generationStarted";
      placeholderId: string;
      x: number;
      y: number;
      w: number;
      h: number;
      referenceNodeIds?: string[];
      diagnosticTraceId?: string | null;
    }
  | {
      kind: "imageGenerated";
      savedPath?: string | null;
      result?: string | null;
      caption?: string | null;
      placeholderId?: string | null;
      final?: boolean;
      source?: "final-marker" | "native-image-generation";
      diagnosticTraceId?: string | null;
    }
  | { kind: "permissionRequest"; requestId: number; summary: string }
  | { kind: "turnComplete"; status: string; error?: string | null }
  | { kind: "usage"; inputTokens: number; outputTokens: number }
  | { kind: "planUpdated"; explanation?: string | null; steps: CodexSidecarPlanStep[] }
  | {
      kind: "rateLimits";
      usedPercent: number;
      resetsAt?: number | null;
      secondaryUsedPercent?: number | null;
      secondaryResetsAt?: number | null;
      reached?: string | null;
    }
  | { kind: "status"; state: string }
  | { kind: "error"; message: string }
  | { kind: "sessionComplete"; ok: boolean; message: string }
  | { kind: "log"; level: "info" | "warn" | "error"; message: string };

export type CodexSidecarGeneratedImageEvent = Extract<CodexSidecarEvent, { kind: "imageGenerated" }>;
export type CodexSidecarGenerationStartedEvent = Extract<CodexSidecarEvent, { kind: "generationStarted" }>;

export type CodexSidecarEventEnvelope = {
  id: number;
  projectId: string;
  sessionId: string;
  event: CodexSidecarEvent;
};
