import { invoke } from "@tauri-apps/api/core";

export type DesktopProbe = {
  runtime: string;
  dataDir: string;
  probeFile: string;
  settingsPolicy: string;
};

export type ProbeDocument = {
  path: string;
  content: string;
  updatedAtMs: number;
};

function isTauriRuntime(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export async function getDesktopProbe(): Promise<DesktopProbe> {
  if (!isTauriRuntime()) {
    return {
      runtime: "browser-preview",
      dataDir: "Tauri command is only available inside the desktop runtime.",
      probeFile: "Tauri command is only available inside the desktop runtime.",
      settingsPolicy: "Browser preview never reads real API settings.",
    };
  }

  try {
    return await invoke<DesktopProbe>("get_desktop_probe");
  } catch (error) {
    throw toError(error);
  }
}

export async function readProbeDocument(): Promise<ProbeDocument> {
  if (!isTauriRuntime()) {
    return {
      path: "",
      content: "",
      updatedAtMs: 0,
    };
  }

  try {
    return await invoke<ProbeDocument>("read_probe_document");
  } catch (error) {
    throw toError(error);
  }
}

export async function writeProbeDocument(content: string): Promise<ProbeDocument> {
  if (!isTauriRuntime()) {
    return {
      path: "",
      content,
      updatedAtMs: Date.now(),
    };
  }

  try {
    return await invoke<ProbeDocument>("write_probe_document", { content });
  } catch (error) {
    throw toError(error);
  }
}
