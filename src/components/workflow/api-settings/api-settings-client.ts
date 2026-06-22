import type { ApiSettingsTab } from "@/lib/api-settings-defaults";
import type { ApiSettingsProviderProtocol } from "@/lib/api-settings-providers";

type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

type ApiSettingsPayload = {
  settings?: unknown;
  diagnostic?: { code?: unknown; message?: unknown };
  error?: unknown;
};

type ApiSettingsTestPayload = {
  ok?: unknown;
  message?: unknown;
};

type ProviderVerifyPayload = {
  ok?: unknown;
  protocol?: unknown;
  message?: unknown;
  error?: unknown;
};

type ProviderModelsPayload = {
  ok?: unknown;
  status?: unknown;
  protocol?: unknown;
  image_models?: unknown;
  chat_models?: unknown;
  video_models?: unknown;
  all?: unknown;
  message?: unknown;
  error?: unknown;
};

export function canUseDesktopApiSettingsBridge() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriInvoke(): Promise<TauriInvoke> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

async function readResponseJson(response: Response): Promise<ApiSettingsPayload> {
  const payload = (await response.json().catch(() => ({}))) as ApiSettingsPayload;
  if (!response.ok || !payload.settings) {
    throw new Error(typeof payload.error === "string" ? payload.error : "API settings request failed.");
  }

  return payload;
}

export async function readApiSettingsForWorkspace(): Promise<ApiSettingsPayload> {
  if (canUseDesktopApiSettingsBridge()) {
    const invoke = await getTauriInvoke();
    return invoke<ApiSettingsPayload>("read_desktop_api_settings");
  }

  const response = await fetch("/api/api-settings", { cache: "no-store" });
  return readResponseJson(response);
}

export async function writeApiSettingsForWorkspace(settings: unknown): Promise<ApiSettingsPayload> {
  if (canUseDesktopApiSettingsBridge()) {
    const invoke = await getTauriInvoke();
    return invoke<ApiSettingsPayload>("write_desktop_api_settings", { input: { settings } });
  }

  const response = await fetch("/api/api-settings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: JSON.stringify({ settings }),
  });
  return readResponseJson(response);
}

export async function testApiSettingsConnectionForWorkspace(input: {
  tab: ApiSettingsTab;
  modelConfigId: string;
}): Promise<ApiSettingsTestPayload> {
  if (canUseDesktopApiSettingsBridge()) {
    const invoke = await getTauriInvoke();
    return invoke<ApiSettingsTestPayload>("test_desktop_api_settings_connection", { input });
  }

  const response = await fetch("/api/api-settings/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: JSON.stringify(input),
  });
  return (await response.json().catch(() => ({}))) as ApiSettingsTestPayload;
}

export async function verifyProviderForWorkspace(input: {
  path: "test-connection" | "probe-async";
  providerId: string;
  provider: unknown;
  credential: unknown;
}): Promise<ProviderVerifyPayload> {
  if (canUseDesktopApiSettingsBridge()) {
    const invoke = await getTauriInvoke();
    const command = input.path === "probe-async" ? "probe_desktop_provider_protocol" : "test_desktop_provider_connection";
    return invoke<ProviderVerifyPayload>(command, {
      input: {
        providerId: input.providerId,
        provider: input.provider,
        credential: input.credential,
      },
    });
  }

  const response = await fetch(`/api/api-settings/providers/${input.path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      providerId: input.providerId,
      provider: input.provider,
      credential: input.credential,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as ProviderVerifyPayload;
  if (response.ok && payload.ok !== false) return payload;

  return {
    ...payload,
    ok: false,
  };
}

export async function fetchProviderModelsForWorkspace(input: {
  providerId: string;
  provider: unknown;
  credential: unknown;
}): Promise<ProviderModelsPayload> {
  if (canUseDesktopApiSettingsBridge()) {
    const invoke = await getTauriInvoke();
    const payload = await invoke<ProviderModelsPayload>("fetch_desktop_provider_models", { input });
    if (payload.ok === false && typeof payload.error !== "string") {
      return {
        ...payload,
        error: typeof payload.message === "string" ? payload.message : "拉取模型失败。",
      };
    }
    return payload;
  }

  const response = await fetch("/api/api-settings/providers/fetch-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      providerId: input.providerId,
      provider: input.provider,
      credential: input.credential,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as ProviderModelsPayload;

  if (!response.ok) {
    return {
      ...payload,
      error: typeof payload.error === "string" ? payload.error : "拉取模型失败。",
    };
  }

  return payload;
}

export function isApiSettingsProviderProtocol(value: unknown): value is ApiSettingsProviderProtocol {
  return (
    value === "openai" ||
    value === "gemini" ||
    value === "grsai_nano_banana" ||
    value === "apimart" ||
    value === "runninghub" ||
    value === "volcengine" ||
    value === "jimeng"
  );
}
