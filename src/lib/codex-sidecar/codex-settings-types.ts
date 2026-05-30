export const CODEX_SIDECAR_CONNECTION_MODES = ["default", "independent"] as const;

export type CodexSidecarConnectionMode = (typeof CODEX_SIDECAR_CONNECTION_MODES)[number];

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
  independent: CodexSidecarIndependentPublicSettings;
  updatedAt: string;
};

export function isCodexSidecarConnectionMode(value: unknown): value is CodexSidecarConnectionMode {
  return value === "default" || value === "independent";
}
