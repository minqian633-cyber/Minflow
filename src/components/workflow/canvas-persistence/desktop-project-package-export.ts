type TauriCoreApi = typeof import("@tauri-apps/api/core");

type DesktopProjectPackageExportTicket = {
  token?: string;
};

type DesktopProjectPackageExportPayload = {
  fileName?: string;
  filePath?: string;
  sizeBytes?: number;
};

export type DesktopProjectPackageExportResult = {
  fileName: string;
  filePath: string;
  sizeBytes: number;
};

export type DesktopProjectPackageExportPhase = "selecting-location" | "writing-file";

type DesktopProjectPackageExportOptions = {
  onPhaseChange?: (phase: DesktopProjectPackageExportPhase) => void;
};

const EXPORT_TOKEN_HEADER = "x-minflow-project-package-export-token";

export function canUseDesktopProjectPackageExport() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readPayloadSize(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

export async function saveDesktopProjectPackage(
  blob: Blob,
  fileName: string,
  options: DesktopProjectPackageExportOptions = {}
): Promise<DesktopProjectPackageExportResult | null> {
  const { invoke } = await getTauriCore();
  options.onPhaseChange?.("selecting-location");
  const ticket = await invoke<DesktopProjectPackageExportTicket | null>("prepare_desktop_project_package_export", {
    fileName,
  });
  const token = readPayloadString(ticket?.token);
  if (!token) return null;

  options.onPhaseChange?.("writing-file");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const payload = await invoke<DesktopProjectPackageExportPayload>("write_desktop_project_package", bytes, {
    headers: {
      [EXPORT_TOKEN_HEADER]: token,
    },
  });
  const savedFileName = readPayloadString(payload.fileName);
  const filePath = readPayloadString(payload.filePath);
  const sizeBytes = readPayloadSize(payload.sizeBytes);
  if (!savedFileName || !filePath || !sizeBytes) {
    throw new Error("desktop-project-package-export-invalid-result");
  }

  return {
    fileName: savedFileName,
    filePath,
    sizeBytes,
  };
}
