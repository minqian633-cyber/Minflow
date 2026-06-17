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

export type CanvasProjectMeta = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  coverUrl?: string;
};

export type StoredDesktopProject = {
  meta: CanvasProjectMeta;
  document: Record<string, unknown>;
  filePath: string;
};

export type DesktopProjectList = {
  dataDir: string;
  projects: CanvasProjectMeta[];
};

export type CredentialFlags = {
  hasApiKey: boolean;
  hasWalletApiKey: boolean;
  hasAccessKeyId: boolean;
  hasSecretAccessKey: boolean;
};

export type ProviderCredentialStatus = {
  providerId: string;
  credential: CredentialFlags;
};

export type DesktopApiSettingsStatus = {
  filePath: string;
  exists: boolean;
  updatedAt: string;
  global: {
    hasBaseUrl: boolean;
    hasApiKey: boolean;
  };
  modelCredentialCount: number;
  providerCredentialCount: number;
  providerCredentials: ProviderCredentialStatus[];
  diagnostic?: string;
};

export type WriteDesktopProjectInput = {
  projectId: string;
  document: Record<string, unknown>;
  meta?: Partial<CanvasProjectMeta>;
};

function isTauriRuntime(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function nowStamp(): string {
  return Date.now().toString();
}

function createMockProject(name = "Browser preview project"): StoredDesktopProject {
  const updatedAt = nowStamp();
  const id = `project_preview_${updatedAt}`;
  const document = {
    version: 1,
    id,
    name,
    updatedAt,
    nodes: [],
    edges: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  };

  return {
    meta: {
      id,
      name,
      createdAt: updatedAt,
      updatedAt,
    },
    document,
    filePath: "",
  };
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

export async function listDesktopProjects(): Promise<DesktopProjectList> {
  if (!isTauriRuntime()) {
    return {
      dataDir: "Browser preview",
      projects: [],
    };
  }

  try {
    return await invoke<DesktopProjectList>("list_desktop_projects");
  } catch (error) {
    throw toError(error);
  }
}

export async function createDesktopProject(name?: string): Promise<StoredDesktopProject> {
  if (!isTauriRuntime()) {
    return createMockProject(name);
  }

  try {
    return await invoke<StoredDesktopProject>("create_desktop_project", { name });
  } catch (error) {
    throw toError(error);
  }
}

export async function readDesktopProject(projectId: string): Promise<StoredDesktopProject | null> {
  if (!isTauriRuntime()) {
    return createMockProject("Browser preview project");
  }

  try {
    return await invoke<StoredDesktopProject | null>("read_desktop_project", { projectId });
  } catch (error) {
    throw toError(error);
  }
}

export async function writeDesktopProject(input: WriteDesktopProjectInput): Promise<StoredDesktopProject> {
  if (!isTauriRuntime()) {
    return {
      meta: {
        id: input.projectId,
        name: input.meta?.name ?? "Browser preview project",
        createdAt: input.meta?.createdAt ?? nowStamp(),
        updatedAt: input.meta?.updatedAt ?? nowStamp(),
        coverUrl: input.meta?.coverUrl,
      },
      document: input.document,
      filePath: "",
    };
  }

  try {
    return await invoke<StoredDesktopProject>("write_desktop_project", { input });
  } catch (error) {
    throw toError(error);
  }
}

export async function deleteDesktopProject(projectId: string): Promise<DesktopProjectList> {
  if (!isTauriRuntime()) {
    return {
      dataDir: "Browser preview",
      projects: [],
    };
  }

  try {
    return await invoke<DesktopProjectList>("delete_desktop_project", { projectId });
  } catch (error) {
    throw toError(error);
  }
}

export async function readDesktopApiSettingsStatus(): Promise<DesktopApiSettingsStatus> {
  if (!isTauriRuntime()) {
    return {
      filePath: "Browser preview",
      exists: false,
      updatedAt: "",
      global: {
        hasBaseUrl: false,
        hasApiKey: false,
      },
      modelCredentialCount: 0,
      providerCredentialCount: 0,
      providerCredentials: [],
      diagnostic: "Browser preview does not read API settings.",
    };
  }

  try {
    return await invoke<DesktopApiSettingsStatus>("read_desktop_api_settings_status");
  } catch (error) {
    throw toError(error);
  }
}

export async function ensureDesktopApiSettingsFile(): Promise<DesktopApiSettingsStatus> {
  if (!isTauriRuntime()) {
    return readDesktopApiSettingsStatus();
  }

  try {
    return await invoke<DesktopApiSettingsStatus>("ensure_desktop_api_settings_file");
  } catch (error) {
    throw toError(error);
  }
}
