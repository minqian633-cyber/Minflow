import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const probeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-workflow-ui-smoke");
const entryPath = path.join(probeRoot, "workflow-ui-entry.tsx");
const htmlPath = path.join(probeRoot, "index.html");
const mockPath = path.join(probeRoot, "tauri-core-mock.ts");
const projectId = "ui-smoke-project";
const savedCredentialValue = "__minflow_saved_provider_credential__";
const tinyPngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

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
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-workflow-ui-smoke`."
    );
  }
}

function escapeForSource(value) {
  return JSON.stringify(value);
}

const mockSource = `
import { buildWorkflowDocument, createWorkflowNode } from "../../src/components/workflow/workflow-data";
import type { WorkflowDocument, WorkflowImageParams } from "../../src/components/workflow/workflow-types";

const PROJECT_ID = ${escapeForSource(projectId)};
const SAVED_CREDENTIAL_VALUE = ${escapeForSource(savedCredentialValue)};
const TINY_PNG_DATA_URL = ${escapeForSource(tinyPngDataUrl)};

type JsonRecord = Record<string, unknown>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createSmokeDocument(): WorkflowDocument {
  const imageNode = createWorkflowNode("image", { x: 280, y: 150 }, 0);
  imageNode.id = "image-ui-smoke";
  imageNode.data.title = "Image UI Smoke";
  imageNode.data.params = {
    ...(imageNode.data.params as WorkflowImageParams),
    prompt: "A compact smoke-test product render on a clean background",
    model: "gpt-image-2-2k",
    providerId: "newapi",
    resolution: "2k",
    quality: "high",
    multiplier: "1x",
  };

  return buildWorkflowDocument({
    id: PROJECT_ID,
    name: "Tauri Workflow UI Smoke",
    nodes: [imageNode],
    edges: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  });
}

const apiSettings = {
  version: 1,
  global: {
    baseUrl: "",
    apiKey: "",
  },
  selectedModelIds: {
    chat: "gpt-5.5",
    image: "gpt-image-2-2k",
    video: "",
  },
  models: {
    chat: {},
    image: {},
    video: {},
  },
  providers: [
    {
      id: "newapi",
      name: "NewAPI Smoke",
      mark: "NA",
      enabled: true,
      primary: false,
      baseUrl: "https://apihost.cn",
      protocol: "openai",
      keyLabel: "API Key",
      tags: ["Image", "Chat"],
      capabilities: ["image", "chat"],
      modelGroups: {
        chat: ["gpt-5.5"],
        image: ["gpt-image-2-2k"],
        video: [],
      },
      modelProtocols: {},
      loras: [],
      runningHub: {
        apps: [],
        workflows: [],
      },
      volcengine: {
        projectName: "",
        region: "",
      },
      jimeng: {
        localSession: false,
      },
      source: "custom",
    },
  ],
  providerCredentials: {
    newapi: {
      apiKey: SAVED_CREDENTIAL_VALUE,
      walletApiKey: "",
      accessKeyId: "",
      secretAccessKey: "",
    },
  },
  updatedAt: String(Date.now()),
};

const bridgeState = {
  commands: [] as Array<{ command: string; args?: unknown }>,
  document: createSmokeDocument(),
  projectWrites: [] as WorkflowDocument[],
  imageRequests: [] as JsonRecord[],
  failNextImageRequest: false,
  storeUrlCalls: 0,
  storeBytesCalls: 0,
  resolveMediaRefCalls: 0,
  historyStore: {
    assets: [] as unknown[],
    history: [] as unknown[],
    usage: [] as unknown[],
  },
  agentChat: null as JsonRecord | null,
  agentChatWrites: [] as JsonRecord[],
};

function getNowIso() {
  return new Date().toISOString();
}

function getProjectMeta(document = bridgeState.document) {
  return {
    id: PROJECT_ID,
    name: document.name,
    createdAt: document.updatedAt,
    updatedAt: document.updatedAt,
  };
}

function makeProjectPayload(document = bridgeState.document) {
  return {
    meta: getProjectMeta(document),
    document,
    filePath: "C:\\\\MinflowSmoke\\\\projects\\\\ui-smoke-project.json",
  };
}

function readInput(args: unknown): JsonRecord {
  if (!args || typeof args !== "object") return {};
  const input = (args as JsonRecord).input;
  return input && typeof input === "object" && !Array.isArray(input) ? (input as JsonRecord) : {};
}

function responseJson(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

function createEmptyAgentSession(projectId: string) {
  const now = getNowIso();
  return {
    version: 2,
    projectId,
    updatedAt: now,
    activeSessionId: "session-ui-smoke",
    sessions: [
      {
        id: "session-ui-smoke",
        title: "UI Smoke",
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
    ],
    messages: [],
  };
}

function getAgentChat() {
  if (!bridgeState.agentChat) {
    bridgeState.agentChat = createEmptyAgentSession(PROJECT_ID);
  }

  return bridgeState.agentChat;
}

if (typeof window !== "undefined") {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const url = new URL(rawUrl, window.location.href);

    if (url.pathname.endsWith("/agent-chat")) {
      throw new Error("Desktop agent chat must use Tauri commands, not fetch: " + rawUrl);
    }

    if (url.pathname.endsWith("/codex-agent-chat")) {
      return responseJson({
        codexChat: {
          version: 1,
          projectId: PROJECT_ID,
          updatedAt: getNowIso(),
          activeSessionId: "codex-session-ui-smoke",
          sessions: [
            {
              id: "codex-session-ui-smoke",
              title: "Codex UI Smoke",
              createdAt: getNowIso(),
              updatedAt: getNowIso(),
              messages: [],
            },
          ],
          messages: [],
        },
      });
    }

    if (url.pathname === "/api/codex-sidecar/settings") {
      return responseJson({
        settings: {
          mode: "default",
          runtime: {},
          independent: {
            baseUrl: "",
            hasApiKey: false,
            model: "",
          },
        },
      });
    }

    if (rawUrl.startsWith("data:")) {
      return originalFetch(input, init);
    }

    throw new Error("Unexpected fetch in Tauri workflow UI smoke: " + rawUrl);
  };

  (window as typeof window & {
    __MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?: unknown;
  }).__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__ = {
    getState: () => clone(bridgeState),
    failNextImageRequest: () => {
      bridgeState.failNextImageRequest = true;
    },
  };
}

export function convertFileSrc(_filePath: string) {
  return TINY_PNG_DATA_URL;
}

export async function invoke(command: string, args?: unknown) {
  bridgeState.commands.push({ command, args: clone(args ?? {}) });

  if (command === "get_desktop_probe") {
    return {
      runtime: "tauri-ui-smoke",
      dataDir: "C:\\\\MinflowSmoke",
      probeFile: "C:\\\\MinflowSmoke\\\\probe.json",
      settingsPolicy: "Smoke probe uses redacted mock API settings.",
    };
  }

  if (command === "read_probe_document") {
    return {
      path: "C:\\\\MinflowSmoke\\\\probe.json",
      content: "workflow ui smoke",
      updatedAtMs: Date.now(),
    };
  }

  if (command === "list_desktop_projects") {
    return {
      dataDir: "C:\\\\MinflowSmoke\\\\projects",
      projects: [getProjectMeta()],
    };
  }

  if (command === "read_desktop_project") {
    return makeProjectPayload();
  }

  if (command === "write_desktop_project") {
    const input = readInput(args);
    const document = input.document as WorkflowDocument | undefined;
    if (!document || !Array.isArray(document.nodes)) {
      throw new Error("write_desktop_project received an invalid document.");
    }
    bridgeState.document = clone(document);
    bridgeState.projectWrites.push(clone(document));
    return makeProjectPayload(bridgeState.document);
  }

  if (command === "read_desktop_project_agent_chat") {
    return {
      agentChat: clone(getAgentChat()),
      filePath: "C:\\\\MinflowSmoke\\\\projects\\\\ui-smoke-project.agent-chat.json",
    };
  }

  if (command === "write_desktop_project_agent_chat") {
    const input = readInput(args);
    const agentChat = input.agentChat && typeof input.agentChat === "object" ? (input.agentChat as JsonRecord) : {};
    const nextAgentChat = {
      ...getAgentChat(),
      ...clone(agentChat),
      projectId: PROJECT_ID,
      updatedAt: getNowIso(),
    };
    bridgeState.agentChat = nextAgentChat;
    bridgeState.agentChatWrites.push(clone(nextAgentChat));
    return {
      agentChat: clone(nextAgentChat),
      filePath: "C:\\\\MinflowSmoke\\\\projects\\\\ui-smoke-project.agent-chat.json",
    };
  }

  if (command === "delete_desktop_project_agent_chat") {
    bridgeState.agentChat = null;
    bridgeState.agentChatWrites = [];
    return {
      dataDir: "C:\\\\MinflowSmoke\\\\projects",
      projects: [getProjectMeta()],
    };
  }

  if (command === "read_desktop_api_settings_status") {
    return {
      filePath: "C:\\\\MinflowSmoke\\\\api-settings.json",
      exists: true,
      updatedAt: apiSettings.updatedAt,
      global: {
        hasBaseUrl: false,
        hasApiKey: false,
      },
      modelCredentialCount: 0,
      providerCredentialCount: 1,
      providerCredentials: [
        {
          providerId: "newapi",
          credential: {
            hasApiKey: true,
            hasWalletApiKey: false,
            hasAccessKeyId: false,
            hasSecretAccessKey: false,
          },
        },
      ],
    };
  }

  if (command === "read_desktop_api_settings") {
    return {
      settings: clone(apiSettings),
    };
  }

  if (command === "read_desktop_asset_history_store") {
    return clone(bridgeState.historyStore);
  }

  if (command === "write_desktop_asset_history_store") {
    const input = readInput(args);
    bridgeState.historyStore = {
      assets: Array.isArray(input.assets) ? clone(input.assets) : [],
      history: Array.isArray(input.history) ? clone(input.history) : [],
      usage: Array.isArray(input.usage) ? clone(input.usage) : [],
    };
    return null;
  }

  if (command === "resolve_desktop_media_refs") {
    bridgeState.resolveMediaRefCalls += 1;
    const input = readInput(args);
    const mediaRefs = Array.isArray(input.mediaRefs) ? input.mediaRefs : [];
    return mediaRefs.map((mediaRef) => ({
      mediaRef,
      filePath: "C:\\\\MinflowSmoke\\\\media\\\\generated.png",
    }));
  }

  if (command === "run_desktop_ai_image") {
    const input = readInput(args);
    bridgeState.imageRequests.push(clone(input));
    await new Promise((resolve) => window.setTimeout(resolve, 900));
    if (bridgeState.failNextImageRequest) {
      bridgeState.failNextImageRequest = false;
      return {
        ok: false,
        error: "mock-openai-error",
      };
    }

    return {
      ok: true,
      images: [
        {
          url: TINY_PNG_DATA_URL,
        },
      ],
    };
  }

  if (command === "store_desktop_asset_media_from_url") {
    bridgeState.storeUrlCalls += 1;
    return {
      filePath: "C:\\\\MinflowSmoke\\\\media\\\\generated.png",
      mediaRef: "assets/originals/ui-smoke-generated.png",
      mimeType: "image/png",
      sizeBytes: 68,
    };
  }

  if (command === "store_desktop_asset_media" || command === "store_desktop_image_source") {
    bridgeState.storeBytesCalls += 1;
    throw new Error("Workflow UI smoke should not send generated image bytes over IPC.");
  }

  throw new Error("Unexpected Tauri command in workflow UI smoke: " + command);
}
`;

const entrySource = `
import React from "react";
import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import "../../src/app/globals.css";
import "../../src-tauri-ui/src/styles.css";
import App from "../../src-tauri-ui/src/App";

(window as typeof window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
window.history.replaceState(null, "", "/canvas/project/${projectId}");

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
`;

const htmlSource = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Minflow Tauri Workflow UI Smoke</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/workflow-ui-entry.tsx"></script>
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

async function readProbeState(page) {
  return await page.evaluate(() => {
    const probe = window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__;
    if (!probe || typeof probe.getState !== "function") {
      throw new Error("Missing workflow UI smoke probe state.");
    }
    return probe.getState();
  });
}

async function countAnimationFrames(page, durationMs) {
  return await page.evaluate((ms) => {
    return new Promise((resolve) => {
      let frames = 0;
      const startedAt = performance.now();

      function tick() {
        frames += 1;
        if (performance.now() - startedAt >= ms) {
          resolve(frames);
          return;
        }
        requestAnimationFrame(tick);
      }

      requestAnimationFrame(tick);
    });
  }, durationMs);
}

await prepareProbeFiles();

const { chromium } = await loadPlaywright();
const server = await createServer({
  configFile: false,
  root: probeRoot,
  logLevel: "error",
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
    const text = message.text();
    if (text.includes("mock-openai-error")) return;
    consoleMessages.push(`${message.type()}: ${text}`.slice(0, 700));
  }
});
page.on("pageerror", (error) => {
  pageErrors.push(error.message.slice(0, 700));
});

try {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const canvasRoot = page.getByTestId("workflow-canvas-root");
  await canvasRoot.waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 30_000 });

  const rootBox = await canvasRoot.boundingBox();
  assert(rootBox && rootBox.width > 900 && rootBox.height > 600, "Workflow canvas root should occupy the desktop viewport.");

  const fontFamily = await canvasRoot.evaluate((element) => getComputedStyle(element).fontFamily);
  assert(/Inter|PingFang|Microsoft YaHei|system-ui|sans-serif/i.test(fontFamily), `Desktop canvas font should use the web font stack, got: ${fontFamily}`);
  assert(!/Times New Roman|Georgia|Cambria/i.test(fontFamily), `Desktop canvas should not fall back to a default serif font, got: ${fontFamily}`);

  await page.locator(".react-flow__node").first().click({ position: { x: 80, y: 80 } });
  await page.locator(".mf-prompt-bar").waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".mf-prompt-bar .ml-auto button").last().click();

  await page.waitForFunction(() => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().imageRequests?.length === 1, null, {
    timeout: 30_000,
  });
  await page.locator(".mf-node-running-overlay").waitFor({ state: "visible", timeout: 10_000 });

  const framesDuringGeneration = await countAnimationFrames(page, 300);
  assert(framesDuringGeneration >= 5, `Canvas browser thread should stay responsive during generation, frames=${framesDuringGeneration}.`);

  await page.locator('.react-flow__node img[src^="data:image/png"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".mf-node-running-overlay").waitFor({ state: "detached", timeout: 30_000 });
  await page.waitForFunction(
    () =>
      window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().projectWrites?.some((document) =>
        JSON.stringify(document).includes("assets/originals/ui-smoke-generated.png")
      ),
    null,
    { timeout: 30_000 }
  );

  const state = await readProbeState(page);
  assert(state.imageRequests.length === 1, "Workflow UI smoke should call the desktop image bridge exactly once.");
  assert(state.imageRequests[0].model === "gpt-image-2-2k", "Desktop image request should keep the selected image model.");
  assert(state.imageRequests[0].providerId === "newapi", "Desktop image request should keep the provider id.");
  assert(state.imageRequests[0].resolution === "2k", "Desktop image request should keep the 2K resolution setting.");
  assert(
    state.commands.some((entry) => entry.command === "read_desktop_project_agent_chat"),
    "Workflow UI smoke should read Agent chat through the desktop project chat command."
  );
  assert(state.storeUrlCalls === 1, "Generated image result should be stored through the URL-based desktop asset command.");
  assert(state.storeBytesCalls === 0, "Generated image result should not send image bytes through the old desktop IPC path.");
  assert(state.historyStore.history.length >= 1, "Image generation should write desktop history entries.");

  const lastWrite = state.projectWrites[state.projectWrites.length - 1];
  const serializedLastWrite = JSON.stringify(lastWrite);
  assert(serializedLastWrite.includes("assets/originals/ui-smoke-generated.png"), "Saved project should persist the generated mediaRef.");
  assert(!serializedLastWrite.includes("data:image/png;base64"), "Saved project should not persist transient data URLs.");

  await page.evaluate(() => {
    const probe = window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__;
    if (!probe || typeof probe.failNextImageRequest !== "function") {
      throw new Error("Missing failNextImageRequest probe hook.");
    }
    probe.failNextImageRequest();
  });
  await page.locator(".mf-prompt-bar .ml-auto button").last().click();
  await page.waitForFunction(() => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().imageRequests?.length === 2, null, {
    timeout: 30_000,
  });
  await page.locator(".mf-node-running-overlay").waitFor({ state: "visible", timeout: 10_000 });
  const framesDuringFailure = await countAnimationFrames(page, 300);
  assert(framesDuringFailure >= 5, `Canvas browser thread should stay responsive during failed generation, frames=${framesDuringFailure}.`);
  await page.locator(".mf-node-running-overlay").waitFor({ state: "detached", timeout: 30_000 });

  const failureState = await readProbeState(page);
  assert(failureState.imageRequests.length === 2, "Workflow UI smoke should call the desktop image bridge for the failure case.");
  assert(failureState.storeUrlCalls === 1, "Failed generation should not store a new generated image.");
  assert(failureState.storeBytesCalls === 0, "Failed generation should not use the old desktop IPC byte path.");
  assert(pageErrors.length === 0, `Page errors during workflow UI smoke:\\n${pageErrors.join("\\n")}`);

  console.log(
    [
      "Tauri Workflow UI smoke passed:",
      `  probe=${pathToFileURL(probeRoot).href}`,
      `  font=${fontFamily}`,
      `  framesDuringGeneration=${framesDuringGeneration}`,
      `  framesDuringFailure=${framesDuringFailure}`,
      `  projectWrites=${failureState.projectWrites.length}`,
      `  historyItems=${failureState.historyStore.history.length}`,
    ].join("\n")
  );
  if (consoleMessages.length > 0) {
    console.log(`Workflow UI smoke console warnings/errors observed: ${consoleMessages.length}`);
  }
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
