import type {
  CodexSidecarEventEnvelope,
  CodexSidecarInfo,
  CodexSidecarStatus,
} from "@/lib/codex-sidecar/codex-events";
import type { CodexSidecarModelInfo } from "@/lib/codex-sidecar/codex-settings-types";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

type CodexDetectPayload = {
  info?: CodexSidecarInfo;
  error?: string;
};

export type CodexSidecarSessionSnapshot = {
  projectId: string;
  sessionId: string;
  threadId: string;
  status: CodexSidecarStatus;
} | null;

export type CodexReferenceImagePayload = {
  id?: string;
  label?: string;
  dataUrl?: string;
  imageUrl?: string;
  mediaRef?: string;
};

export type StartCodexSidecarSessionInput = {
  projectId: string;
  sessionId: string;
  threadId?: string | null;
  diagnosticTraceId?: string;
};

export type SendCodexSidecarMessageInput = {
  projectId: string;
  sessionId: string;
  messageId: string;
  text: string;
  referenceImages: CodexReferenceImagePayload[];
  anticipatedImagePlaceholderId?: string | null;
  imageExecutionMode: "codex" | "api";
  imageDeliveryMode: "native" | "final-marker";
  imageReferencesRequired: boolean;
  diagnosticTraceId?: string;
  attachments?: unknown;
};

type CodexModelsPayload = {
  models?: CodexSidecarModelInfo[];
  error?: string;
};

type CodexSessionPayload = {
  session?: NonNullable<CodexSidecarSessionSnapshot>;
  error?: string;
};

type CodexEventsPayload = {
  events?: CodexSidecarEventEnvelope[];
  session?: CodexSidecarSessionSnapshot;
  cursor?: number;
  error?: string;
};

type CodexOkPayload = {
  ok?: boolean;
  error?: string;
};

function canUseDesktopCodexRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

async function fetchJson<T extends { error?: string }>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as T;
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : `Request failed: ${response.status}`);
  }
  return payload;
}

function requireInfo(payload: CodexDetectPayload): CodexSidecarInfo {
  if (!payload.info) throw new Error("Codex detect response is missing info.");
  return payload.info;
}

export async function detectCodexSidecarRuntime(): Promise<CodexSidecarInfo> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    return await invoke<CodexSidecarInfo>("detect_desktop_codex_sidecar");
  }

  return requireInfo(await fetchJson<CodexDetectPayload>("/api/codex-sidecar/detect"));
}

export async function listCodexSidecarModels(projectId: string): Promise<CodexSidecarModelInfo[]> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    const payload = await invoke<CodexModelsPayload>("list_desktop_codex_sidecar_models", { projectId });
    return Array.isArray(payload.models) ? payload.models : [];
  }

  const payload = await fetchJson<CodexModelsPayload>(
    `/api/codex-sidecar/models?projectId=${encodeURIComponent(projectId)}`
  );
  return Array.isArray(payload.models) ? payload.models : [];
}

export async function startCodexSidecarSession(input: StartCodexSidecarSessionInput): Promise<NonNullable<CodexSidecarSessionSnapshot>> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    const payload = await invoke<CodexSessionPayload>("start_desktop_codex_sidecar_session", { input });
    if (!payload.session) throw new Error("Codex session response is missing session.");
    return payload.session;
  }

  const payload = await fetchJson<CodexSessionPayload>("/api/codex-sidecar/session", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!payload.session) throw new Error("Codex session response is missing session.");
  return payload.session;
}

export async function readCodexSidecarEvents(projectId: string, cursor: number): Promise<{
  events: CodexSidecarEventEnvelope[];
  session: CodexSidecarSessionSnapshot;
  cursor: number;
}> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    const payload = await invoke<CodexEventsPayload>("read_desktop_codex_sidecar_events", {
      input: { projectId, cursor },
    });
    return {
      events: Array.isArray(payload.events) ? payload.events : [],
      session: payload.session ?? null,
      cursor: typeof payload.cursor === "number" && Number.isFinite(payload.cursor) ? payload.cursor : cursor,
    };
  }

  const payload = await fetchJson<CodexEventsPayload>(
    `/api/codex-sidecar/events?projectId=${encodeURIComponent(projectId)}&cursor=${cursor}`
  );
  return {
    events: Array.isArray(payload.events) ? payload.events : [],
    session: payload.session ?? null,
    cursor: typeof payload.cursor === "number" && Number.isFinite(payload.cursor) ? payload.cursor : cursor,
  };
}

export async function sendCodexSidecarMessage(input: SendCodexSidecarMessageInput): Promise<void> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    await invoke<CodexOkPayload>("send_desktop_codex_sidecar_message", { input });
    return;
  }

  await fetchJson<CodexOkPayload>("/api/codex-sidecar/send", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function interruptCodexSidecar(projectId: string): Promise<void> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    await invoke<CodexOkPayload>("interrupt_desktop_codex_sidecar", { projectId });
    return;
  }

  await fetchJson<CodexOkPayload>("/api/codex-sidecar/interrupt", {
    method: "POST",
    body: JSON.stringify({ projectId }),
  });
}

export async function stopCodexSidecarSession(projectId: string): Promise<void> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    await invoke<CodexOkPayload>("stop_desktop_codex_sidecar_session", { projectId });
    return;
  }

  await fetchJson<CodexOkPayload>("/api/codex-sidecar/session", {
    method: "DELETE",
    body: JSON.stringify({ projectId }),
  });
}
