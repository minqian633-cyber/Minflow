import type { CodexSidecarChatFile } from "@/lib/codex-sidecar/codex-chat-store";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

type CodexChatApiPayload = {
  codexChat?: CodexSidecarChatFile;
  error?: string;
};

type DesktopProjectCodexAgentChatPayload = {
  codexChat?: unknown;
  filePath?: string;
};

function canUseDesktopCodexChatStorage() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function encodeProjectId(projectId: string) {
  return encodeURIComponent(projectId);
}

function normalizeCodexChatPayload(value: unknown): CodexChatApiPayload {
  return value && typeof value === "object" ? (value as CodexChatApiPayload) : {};
}

async function fetchCodexChatJson(url: string, init?: RequestInit): Promise<CodexChatApiPayload> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const payload = normalizeCodexChatPayload(await response.json().catch(() => ({})));
  if (!response.ok) {
    throw new Error(payload.error || "Codex chat request failed.");
  }
  return payload;
}

// This facade keeps Codex chat persistence aligned with the Web route while
// replacing the route with Tauri commands in the desktop runtime.
export async function readCodexSidecarChat(projectId: string): Promise<CodexSidecarChatFile> {
  if (canUseDesktopCodexChatStorage()) {
    const { invoke } = await getTauriCore();
    const payload = await invoke<DesktopProjectCodexAgentChatPayload>("read_desktop_project_codex_agent_chat", {
      projectId,
    });
    return (payload.codexChat ?? {}) as CodexSidecarChatFile;
  }

  const payload = await fetchCodexChatJson(`/api/canvas-projects/${encodeProjectId(projectId)}/codex-agent-chat`);
  return (payload.codexChat ?? {}) as CodexSidecarChatFile;
}

export async function writeCodexSidecarChat(
  projectId: string,
  codexChat: CodexSidecarChatFile
): Promise<CodexSidecarChatFile> {
  if (canUseDesktopCodexChatStorage()) {
    const { invoke } = await getTauriCore();
    const payload = await invoke<DesktopProjectCodexAgentChatPayload>("write_desktop_project_codex_agent_chat", {
      input: {
        projectId,
        codexChat,
      },
    });
    return (payload.codexChat ?? codexChat) as CodexSidecarChatFile;
  }

  const payload = await fetchCodexChatJson(`/api/canvas-projects/${encodeProjectId(projectId)}/codex-agent-chat`, {
    method: "PUT",
    body: JSON.stringify({ codexChat }),
  });
  return (payload.codexChat ?? codexChat) as CodexSidecarChatFile;
}
