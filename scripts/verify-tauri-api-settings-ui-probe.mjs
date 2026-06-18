import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const probeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-api-settings-ui-probe");
const entryPath = path.join(probeRoot, "api-settings-ui-entry.tsx");
const htmlPath = path.join(probeRoot, "index.html");
const mockPath = path.join(probeRoot, "tauri-core-mock.ts");
const savedCredentialValue = "__minflow_saved_provider_credential__";
const secret = "ui-probe-secret-key";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function loadPlaywright() {
  try {
    requireFromScript.resolve("playwright");
    return await import("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-api-settings-ui`."
    );
  }
}

function escapeForSource(value) {
  return JSON.stringify(value);
}

const mockSource = `
const SAVED_CREDENTIAL_VALUE = ${escapeForSource(savedCredentialValue)};

type JsonRecord = Record<string, unknown>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function emptySettings() {
  return {
    version: 1,
    global: {
      baseUrl: "",
      apiKey: "",
    },
    selectedModelIds: {
      chat: "",
      image: "",
      video: "",
    },
    models: {
      chat: {},
      image: {},
      video: {},
    },
    providers: [],
    providerCredentials: {},
    updatedAt: "",
  };
}

function normalizeBaseUrl(value: unknown) {
  return readString(value).replace(/\\/+$/, "").replace(/\\/v1$/i, "");
}

function credentialForWrite(incoming: unknown, existing: unknown) {
  const value = readString(incoming);
  return value === SAVED_CREDENTIAL_VALUE ? readString(existing) : value;
}

function normalizeProviderCredentials(incoming: unknown, existing: unknown) {
  const incomingSource = isRecord(incoming) ? incoming : {};
  const existingSource = isRecord(existing) ? existing : {};
  const credentials: Record<string, unknown> = {};

  for (const [providerId, rawCredential] of Object.entries(incomingSource)) {
    if (!providerId.trim() || !isRecord(rawCredential)) continue;
    const existingCredential = isRecord(existingSource[providerId]) ? existingSource[providerId] : {};
    const credential = {
      apiKey: credentialForWrite(rawCredential.apiKey, existingCredential.apiKey),
      walletApiKey: credentialForWrite(rawCredential.walletApiKey, existingCredential.walletApiKey),
      accessKeyId: credentialForWrite(rawCredential.accessKeyId, existingCredential.accessKeyId),
      secretAccessKey: credentialForWrite(rawCredential.secretAccessKey, existingCredential.secretAccessKey),
    };
    if (credential.apiKey || credential.walletApiKey || credential.accessKeyId || credential.secretAccessKey) {
      credentials[providerId] = credential;
    }
  }

  return credentials;
}

function normalizeModels(incoming: unknown, existing: unknown) {
  const incomingSource = isRecord(incoming) ? incoming : {};
  const existingSource = isRecord(existing) ? existing : {};
  const models: Record<string, Record<string, unknown>> = {
    chat: {},
    image: {},
    video: {},
  };

  for (const tab of ["chat", "image", "video"]) {
    const tabSource = isRecord(incomingSource[tab]) ? incomingSource[tab] : {};
    const existingTab = isRecord(existingSource[tab]) ? existingSource[tab] : {};
    for (const [modelConfigId, rawModel] of Object.entries(tabSource)) {
      if (!modelConfigId.trim() || !isRecord(rawModel)) continue;
      const existingModel = isRecord(existingTab[modelConfigId]) ? existingTab[modelConfigId] : {};
      models[tab][modelConfigId] = {
        enabled: typeof rawModel.enabled === "boolean" ? rawModel.enabled : true,
        modelId: readString(rawModel.modelId),
        baseUrl: normalizeBaseUrl(rawModel.baseUrl),
        apiKey: credentialForWrite(rawModel.apiKey, existingModel.apiKey),
      };
    }
  }

  return models;
}

function normalizeSettingsForWrite(value: unknown, existing: unknown) {
  const source = isRecord(value) ? value : {};
  const existingSource = isRecord(existing) ? existing : {};
  const global = isRecord(source.global) ? source.global : {};
  const existingGlobal = isRecord(existingSource.global) ? existingSource.global : {};
  const selectedModelIds = isRecord(source.selectedModelIds) ? source.selectedModelIds : {};

  return {
    version: 1,
    global: {
      baseUrl: normalizeBaseUrl(global.baseUrl),
      apiKey: credentialForWrite(global.apiKey, existingGlobal.apiKey),
    },
    selectedModelIds: {
      chat: readString(selectedModelIds.chat),
      image: readString(selectedModelIds.image),
      video: readString(selectedModelIds.video),
    },
    models: normalizeModels(source.models, existingSource.models),
    providers: Array.isArray(source.providers) ? clone(source.providers) : [],
    providerCredentials: normalizeProviderCredentials(source.providerCredentials, existingSource.providerCredentials),
    updatedAt: String(Date.now()),
  };
}

function redactCredential(value: unknown) {
  return readString(value) ? SAVED_CREDENTIAL_VALUE : "";
}

function createPublicSettings(settings: unknown) {
  const publicSettings = clone(settings ?? emptySettings()) as JsonRecord;
  const global = isRecord(publicSettings.global) ? publicSettings.global : {};
  global.apiKey = redactCredential(global.apiKey);
  publicSettings.global = global;

  const models = isRecord(publicSettings.models) ? publicSettings.models : {};
  for (const tabModels of Object.values(models)) {
    if (!isRecord(tabModels)) continue;
    for (const model of Object.values(tabModels)) {
      if (!isRecord(model)) continue;
      model.apiKey = redactCredential(model.apiKey);
    }
  }

  const credentials = isRecord(publicSettings.providerCredentials) ? publicSettings.providerCredentials : {};
  const publicCredentials: Record<string, unknown> = {};
  for (const [providerId, rawCredential] of Object.entries(credentials)) {
    if (!isRecord(rawCredential)) continue;
    publicCredentials[providerId] = {
      apiKey: redactCredential(rawCredential.apiKey),
      walletApiKey: redactCredential(rawCredential.walletApiKey),
      accessKeyId: redactCredential(rawCredential.accessKeyId),
      secretAccessKey: redactCredential(rawCredential.secretAccessKey),
    };
  }
  publicSettings.providerCredentials = publicCredentials;

  return publicSettings;
}

const bridgeState = {
  reads: 0,
  writes: [] as unknown[],
  storedSettings: emptySettings(),
  publicSettings: createPublicSettings(emptySettings()),
};

if (typeof window !== "undefined") {
  (window as typeof window & {
    __MINFLOW_TAURI_API_SETTINGS_UI_PROBE__?: unknown;
  }).__MINFLOW_TAURI_API_SETTINGS_UI_PROBE__ = {
    savedCredentialValue: SAVED_CREDENTIAL_VALUE,
    getState: () => clone(bridgeState),
  };
}

export async function invoke(command: string, args?: { input?: { settings?: unknown } }) {
  if (command === "read_desktop_api_settings") {
    bridgeState.reads += 1;
    bridgeState.publicSettings = createPublicSettings(bridgeState.storedSettings);
    return {
      settings: bridgeState.publicSettings,
    };
  }

  if (command === "write_desktop_api_settings") {
    bridgeState.storedSettings = normalizeSettingsForWrite(args?.input?.settings, bridgeState.storedSettings);
    bridgeState.publicSettings = createPublicSettings(bridgeState.storedSettings);
    bridgeState.writes.push(clone(bridgeState.storedSettings));
    return {
      settings: bridgeState.publicSettings,
    };
  }

  throw new Error("Unexpected Tauri command in API settings UI probe: " + command);
}
`;

const entrySource = `
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/app/globals.css";
import { ApiSettingsWorkspace } from "../../src/components/workflow/api-settings/ApiSettingsWorkspace";

(window as typeof window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};

function Harness() {
  const [open, setOpen] = useState(true);

  return (
    <React.StrictMode>
      <div style={{ minHeight: "100vh" }}>
        <div data-testid="probe-controls" style={{ position: "fixed", left: 8, top: 8, zIndex: 60 }}>
          <button data-testid="toggle-settings" type="button" onClick={() => setOpen((value) => !value)}>
            toggle settings
          </button>
        </div>
        <ApiSettingsWorkspace open={open} onClose={() => setOpen(false)} />
      </div>
    </React.StrictMode>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
`;

const htmlSource = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Minflow Tauri API Settings UI Probe</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/api-settings-ui-entry.tsx"></script>
  </body>
</html>
`;

async function prepareProbeFiles() {
  await rm(probeRoot, { recursive: true, force: true });
  await mkdir(probeRoot, { recursive: true });
  await writeFile(entryPath, entrySource, "utf8");
  await writeFile(htmlPath, htmlSource, "utf8");
  await writeFile(mockPath, mockSource, "utf8");
}

async function clickOnboardingSave(page) {
  await page.locator('input[aria-label="API Key"]').evaluate((input) => {
    const section = input.closest("section");
    if (!section) throw new Error("Could not find onboarding section.");
    const buttons = Array.from(section.querySelectorAll("button"));
    const saveButton = buttons.find((button) => !button.disabled);
    if (!saveButton) throw new Error("Could not find enabled onboarding save button.");
    saveButton.click();
  });
}

async function readProbeState(page) {
  return await page.evaluate(() => {
    const probe = window.__MINFLOW_TAURI_API_SETTINGS_UI_PROBE__;
    if (!probe || typeof probe.getState !== "function") {
      throw new Error("Missing API settings UI probe state.");
    }
    return probe.getState();
  });
}

await prepareProbeFiles();

const { chromium } = await loadPlaywright();
const server = await createServer({
  configFile: false,
  root: probeRoot,
  logLevel: "warn",
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.join(repoRoot, "src"),
      "@tauri-apps/api/core": mockPath,
    },
  },
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: {
      allow: [repoRoot, probeRoot],
    },
  },
});

await server.listen();
const url = server.resolvedUrls?.local?.[0];
assert(url, "Vite probe server did not expose a local URL.");

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const consoleMessages = [];
const pageErrors = [];
page.on("console", (message) => {
  if (message.type() === "error" || message.type() === "warning") {
    consoleMessages.push(`${message.type()}: ${message.text()}`.slice(0, 500));
  }
});
page.on("pageerror", (error) => {
  pageErrors.push(error.message.slice(0, 500));
});

try {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.locator('[role="dialog"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('input[aria-label="API Key"]').fill(secret);
  await clickOnboardingSave(page);
  await page.waitForFunction(() => {
    const probe = window.__MINFLOW_TAURI_API_SETTINGS_UI_PROBE__;
    return Boolean(probe?.getState?.().writes?.length);
  }, null, { timeout: 30_000 });

  const writtenState = await readProbeState(page);
  assert(writtenState.reads >= 1, "API settings UI should read through the Tauri bridge.");
  assert(writtenState.writes.length === 1, "API settings UI should save exactly once in the onboarding flow.");
  assert(
    writtenState.storedSettings.providerCredentials?.modelscope?.apiKey === secret,
    "Mock desktop settings should persist the ModelScope API key."
  );
  assert(
    writtenState.publicSettings.providerCredentials?.modelscope?.apiKey === savedCredentialValue,
    "Public desktop settings should redact the saved ModelScope API key."
  );
  assert(
    !JSON.stringify(writtenState.publicSettings).includes(secret),
    "Public desktop settings must not expose the raw API key."
  );

  await page.getByTestId("toggle-settings").click();
  await page.locator('[role="dialog"]').waitFor({ state: "detached", timeout: 30_000 });
  await page.getByTestId("toggle-settings").click();
  await page.locator('[role="dialog"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('input[aria-label="ModelScope ModelScope Token"]').waitFor({ state: "visible", timeout: 30_000 });

  const restoredValue = await page.locator('input[aria-label="ModelScope ModelScope Token"]').inputValue();
  assert(restoredValue === "", "Saved provider key should not be refilled into the UI input after remount.");

  const restoredState = await readProbeState(page);
  assert(restoredState.reads >= 2, "Remounting API settings should read through the Tauri bridge again.");
  assert(
    restoredState.publicSettings.providerCredentials?.modelscope?.apiKey === savedCredentialValue,
    "Remounted UI should still receive a redacted saved credential placeholder."
  );
  assert(
    !JSON.stringify(restoredState.publicSettings).includes(secret),
    "Remounted public settings must not expose the raw API key."
  );
  assert(pageErrors.length === 0, `Page errors during UI probe: ${pageErrors.join("\\n")}`);

  console.log(`Tauri API settings UI probe passed: ${pathToFileURL(probeRoot).href}`);
  if (consoleMessages.length > 0) {
    console.log(`UI probe console warnings/errors observed: ${consoleMessages.length}`);
  }
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
