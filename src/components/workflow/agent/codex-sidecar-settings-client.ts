import type {
  CodexSidecarConnectionTestResult,
  CodexSidecarPublicSettings,
  CodexSidecarRuntimePublicSettings,
  CodexSidecarConnectionMode,
} from "@/lib/codex-sidecar/codex-settings-types";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

export type CodexSidecarSettingsWriteInput = {
  mode?: CodexSidecarConnectionMode;
  runtime?: Partial<CodexSidecarRuntimePublicSettings>;
  independent?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    clearApiKey?: boolean;
  };
};

export type CodexSidecarConnectionTestInput = {
  baseUrl: string;
  apiKey?: string;
  model: string;
};

type SettingsPayload = {
  settings?: CodexSidecarPublicSettings;
  error?: string;
};

type ConnectionTestPayload = SettingsPayload & {
  result?: CodexSidecarConnectionTestResult;
};

function canUseDesktopCodexSettings() {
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

function requireSettings(payload: SettingsPayload): CodexSidecarPublicSettings {
  if (!payload.settings) throw new Error("Codex settings response is missing settings.");
  return payload.settings;
}

function requireConnectionResult(payload: ConnectionTestPayload): CodexSidecarConnectionTestResult {
  if (!payload.result) throw new Error("Codex connection test response is missing result.");
  return payload.result;
}

// Codex sidecar settings can contain real API keys, so desktop reads/writes are
// routed through Rust commands and only public, redacted settings return to UI.
export async function readCodexSidecarSettings(): Promise<CodexSidecarPublicSettings> {
  if (canUseDesktopCodexSettings()) {
    const { invoke } = await getTauriCore();
    return requireSettings(await invoke<SettingsPayload>("read_desktop_codex_sidecar_settings"));
  }

  return requireSettings(await fetchJson<SettingsPayload>("/api/codex-sidecar/settings"));
}

export async function writeCodexSidecarSettings(
  input: CodexSidecarSettingsWriteInput
): Promise<CodexSidecarPublicSettings> {
  if (canUseDesktopCodexSettings()) {
    const { invoke } = await getTauriCore();
    return requireSettings(
      await invoke<SettingsPayload>("write_desktop_codex_sidecar_settings", {
        input,
      })
    );
  }

  return requireSettings(
    await fetchJson<SettingsPayload>("/api/codex-sidecar/settings", {
      method: "POST",
      body: JSON.stringify(input),
    })
  );
}

export async function testCodexSidecarIndependentConnection(input: CodexSidecarConnectionTestInput) {
  if (canUseDesktopCodexSettings()) {
    const { invoke } = await getTauriCore();
    const payload = await invoke<ConnectionTestPayload>("test_desktop_codex_sidecar_independent_connection", {
      input,
    });
    return {
      result: requireConnectionResult(payload),
      settings: payload.settings,
    };
  }

  const payload = await fetchJson<ConnectionTestPayload>("/api/codex-sidecar/settings/test", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return {
    result: requireConnectionResult(payload),
    settings: payload.settings,
  };
}
