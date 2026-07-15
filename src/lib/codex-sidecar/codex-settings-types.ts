export const CODEX_SIDECAR_CONNECTION_MODES = ["default", "independent"] as const;
export const CODEX_SIDECAR_MODELS = [
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
  "gpt-5.5",
  "gpt-5.4",
  "gpt-5.4-mini",
  "gpt-5.3-codex",
  "gpt-5.2",
] as const;
export const CODEX_SIDECAR_REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
export const CODEX_SIDECAR_SERVICE_TIERS = ["standard", "priority"] as const;
export const DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL = "gpt-5.6-sol";
export const DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT = "low";

export type CodexSidecarConnectionMode = (typeof CODEX_SIDECAR_CONNECTION_MODES)[number];
export type CodexSidecarModel = string;
export type CodexSidecarReasoningEffort = (typeof CODEX_SIDECAR_REASONING_EFFORTS)[number];
export type CodexSidecarServiceTier = string;

export type CodexSidecarServiceTierInfo = {
  id: string;
  name: string;
  description?: string;
};

export type CodexSidecarModelInfo = {
  id: string;
  displayName: string;
  defaultReasoningEffort?: CodexSidecarReasoningEffort | null;
  supportedReasoningEfforts: CodexSidecarReasoningEffort[];
  serviceTiers: CodexSidecarServiceTierInfo[];
};

export type CodexSidecarRuntimePublicSettings = {
  model: CodexSidecarModel;
  reasoningEffort: CodexSidecarReasoningEffort;
  serviceTier: CodexSidecarServiceTier;
};

export type CodexSidecarConnectionTestStatus =
  | "untested"
  | "success"
  | "missing_config"
  | "unauthorized"
  | "model_not_found"
  | "timeout"
  | "network_error"
  | "unsupported"
  | "unknown_error";

export type CodexSidecarConnectionTestResult = {
  ok: boolean;
  status: CodexSidecarConnectionTestStatus;
  message: string;
  testedAt?: string;
  fingerprint?: string;
};

export type CodexSidecarIndependentPublicSettings = {
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  test: CodexSidecarConnectionTestResult | null;
};

export type CodexSidecarPublicSettings = {
  mode: CodexSidecarConnectionMode;
  runtime: CodexSidecarRuntimePublicSettings;
  independent: CodexSidecarIndependentPublicSettings;
  updatedAt: string;
};

export function isCodexSidecarConnectionMode(value: unknown): value is CodexSidecarConnectionMode {
  return value === "default" || value === "independent";
}

export function isCodexSidecarModel(value: unknown): value is CodexSidecarModel {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128 && !/[\u0000-\u001f]/.test(value);
}

export function isCodexSidecarReasoningEffort(value: unknown): value is CodexSidecarReasoningEffort {
  return value === "low" || value === "medium" || value === "high" || value === "xhigh" || value === "max" || value === "ultra";
}

export function isCodexSidecarServiceTier(value: unknown): value is CodexSidecarServiceTier {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 64 && !/[\u0000-\u001f]/.test(value);
}
