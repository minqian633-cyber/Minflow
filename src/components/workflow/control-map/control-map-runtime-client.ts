import type { WorkflowControlMapProcessor } from "../workflow-types";
import {
  CONTROL_MAP_RUNTIME_CANCEL_COMMAND,
  CONTROL_MAP_RUNTIME_INSTALL_COMMAND,
  CONTROL_MAP_RUNTIME_PROBE_COMMAND,
  CONTROL_MAP_RUNTIME_PROGRESS_EVENT,
  parseControlMapRuntimeInstallProgress,
  parseControlMapRuntimeInstallResult,
  parseControlMapRuntimeProbeResult,
  type ControlMapRuntimeAdapter,
  type ControlMapRuntimeCancelRequest,
  type ControlMapRuntimeInstallProgress,
  type ControlMapRuntimeInstallRequest,
  type ControlMapRuntimeInstallResult,
  type ControlMapRuntimeProbeResult,
} from "./control-map-runtime-contract";

type TauriCoreApi = typeof import("@tauri-apps/api/core");
type TauriEventApi = typeof import("@tauri-apps/api/event");

type InstallStreamFrame =
  | { type: "progress"; progress: unknown }
  | { type: "result"; result: unknown }
  | { type: "error"; error?: unknown };

const WEB_RUNTIME_ROUTE = "/api/control-map/runtime";

export function canUseDesktopControlMapRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

async function getTauriEventApi(): Promise<TauriEventApi> {
  return import("@tauri-apps/api/event");
}

async function readErrorResponse(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof payload.error === "string" && payload.error.trim()
    ? payload.error.trim()
    : `Control Map runtime request failed: ${response.status}`;
}

async function probeControlMapRuntime(
  processor: WorkflowControlMapProcessor
): Promise<ControlMapRuntimeProbeResult> {
  if (canUseDesktopControlMapRuntime()) {
    const { invoke } = await getTauriCore();
    return parseControlMapRuntimeProbeResult(
      await invoke<unknown>(CONTROL_MAP_RUNTIME_PROBE_COMMAND, { processor })
    );
  }

  const response = await fetch(`${WEB_RUNTIME_ROUTE}?processor=${encodeURIComponent(processor)}`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error(await readErrorResponse(response));
  return parseControlMapRuntimeProbeResult(await response.json());
}

function parseInstallStreamFrame(value: string): InstallStreamFrame {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("control-map-runtime-invalid-stream-frame");
  }
  const record = parsed as Record<string, unknown>;
  if (record.type === "progress") return { type: "progress", progress: record.progress };
  if (record.type === "result") return { type: "result", result: record.result };
  if (record.type === "error") return { type: "error", error: record.error };
  throw new Error("control-map-runtime-invalid-stream-frame");
}

async function installWebControlMapRuntime(
  request: ControlMapRuntimeInstallRequest,
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void
): Promise<ControlMapRuntimeInstallResult> {
  const response = await fetch(WEB_RUNTIME_ROUTE, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: request }),
  });
  if (!response.ok) throw new Error(await readErrorResponse(response));
  if (!response.body) throw new Error("Control Map runtime install stream is unavailable.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let result: ControlMapRuntimeInstallResult | null = null;

  const consumeLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const frame = parseInstallStreamFrame(trimmed);
    if (frame.type === "progress") {
      onProgress(parseControlMapRuntimeInstallProgress(frame.progress));
      return;
    }
    if (frame.type === "result") {
      result = parseControlMapRuntimeInstallResult(frame.result);
      return;
    }
    throw new Error(
      typeof frame.error === "string" && frame.error.trim()
        ? frame.error.trim()
        : "Control Map runtime installation failed."
    );
  };

  while (true) {
    const { done, value } = await reader.read();
    buffered += decoder.decode(value, { stream: !done });
    let newline = buffered.indexOf("\n");
    while (newline >= 0) {
      consumeLine(buffered.slice(0, newline));
      buffered = buffered.slice(newline + 1);
      newline = buffered.indexOf("\n");
    }
    if (done) break;
  }
  consumeLine(buffered);
  if (!result) throw new Error("Control Map runtime install result is missing.");
  return result;
}

async function installControlMapRuntime(
  request: ControlMapRuntimeInstallRequest,
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void
): Promise<ControlMapRuntimeInstallResult> {
  if (!canUseDesktopControlMapRuntime()) {
    return installWebControlMapRuntime(request, onProgress);
  }

  const [{ invoke }, { listen }] = await Promise.all([getTauriCore(), getTauriEventApi()]);
  const unlisten = await listen<unknown>(CONTROL_MAP_RUNTIME_PROGRESS_EVENT, (event) => {
    try {
      const progress = parseControlMapRuntimeInstallProgress(event.payload);
      if (progress.requestId === request.requestId) onProgress(progress);
    } catch {
      // Ignore malformed or unrelated desktop events; invoke still returns the terminal error.
    }
  });
  try {
    return parseControlMapRuntimeInstallResult(
      await invoke<unknown>(CONTROL_MAP_RUNTIME_INSTALL_COMMAND, { input: request })
    );
  } finally {
    unlisten();
  }
}

async function cancelControlMapRuntime(request: ControlMapRuntimeCancelRequest) {
  if (canUseDesktopControlMapRuntime()) {
    const { invoke } = await getTauriCore();
    await invoke(CONTROL_MAP_RUNTIME_CANCEL_COMMAND, { input: request });
    return;
  }

  const response = await fetch(WEB_RUNTIME_ROUTE, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: request }),
  });
  if (!response.ok) throw new Error(await readErrorResponse(response));
}

export const controlMapRuntimeAdapter: ControlMapRuntimeAdapter = {
  probe: probeControlMapRuntime,
  install: installControlMapRuntime,
  cancel: cancelControlMapRuntime,
};
