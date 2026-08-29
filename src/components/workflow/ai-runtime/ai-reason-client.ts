type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export type AiReasonRequestInput = {
  task?: string;
  prompt?: string;
  imageUrls?: string[];
  messages?: unknown[];
  model?: string;
  providerId?: string;
  modelConfigId?: string;
  agentToolCall?: boolean;
  mock?: boolean;
  signal?: AbortSignal;
};

export type AiReasonPayload = {
  ok?: unknown;
  text?: unknown;
  content?: unknown;
  source?: unknown;
  error?: unknown;
  errorMessage?: unknown;
};

export type AiReasonClientResult = {
  ok: boolean;
  payload: AiReasonPayload;
};

export function canUseDesktopAiReasonBridge() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriInvoke(): Promise<TauriInvoke> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

function normalizeDesktopResult(payload: AiReasonPayload): AiReasonClientResult {
  return {
    ok: payload.ok !== false,
    payload,
  };
}

async function readWebPayload(response: Response): Promise<AiReasonClientResult> {
  const payload = (await response.json().catch(() => ({}))) as AiReasonPayload;
  return {
    ok: response.ok,
    payload,
  };
}

export async function runAiReasonForWorkflow(input: AiReasonRequestInput): Promise<AiReasonClientResult> {
  const { signal, ...requestInput } = input;

  if (canUseDesktopAiReasonBridge()) {
    const invoke = await getTauriInvoke();
    const payload = await invoke<AiReasonPayload>("run_desktop_ai_reason", { input: requestInput });
    return normalizeDesktopResult(payload);
  }

  const response = await fetch("/api/ai/reason", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestInput),
    signal,
  });

  return readWebPayload(response);
}
