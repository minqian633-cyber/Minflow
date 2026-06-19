import type { CodexSidecarInfo } from "@/lib/codex-sidecar/codex-events";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

type CodexDetectPayload = {
  info?: CodexSidecarInfo;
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

// Runtime process operations will be added here in phases. Keeping detect in
// the facade avoids sprinkling Tauri checks through the large Codex hook.
export async function detectCodexSidecarRuntime(): Promise<CodexSidecarInfo> {
  if (canUseDesktopCodexRuntime()) {
    const { invoke } = await getTauriCore();
    return await invoke<CodexSidecarInfo>("detect_desktop_codex_sidecar");
  }

  return requireInfo(await fetchJson<CodexDetectPayload>("/api/codex-sidecar/detect"));
}
