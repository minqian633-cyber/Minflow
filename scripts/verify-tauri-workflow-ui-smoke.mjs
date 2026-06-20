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

const semanticTextToImagePlan = {
  userGoalType: "image_result",
  executionIntent: "text_to_image",
  requiresCanvasExecution: true,
  contextPolicy: {
    useMessageImages: false,
    useSelectedImage: false,
    useCurrentImage: false,
    usePreviousImageAnalysis: false,
    usePreviousGeneratedImage: false,
    ignoreAmbientImages: true,
    reason: "Pure new image request without using ambient canvas images.",
  },
  assistantReply: "我会为你生成一张新图。",
  intentSummary: "生成一张干净的产品渲染图。",
  confidence: 0.96,
  needsClarification: false,
};

const textToImagePlannerPlan = {
  route: "text_to_image",
  userIntentSummary: "Create a compact smoke-test product render.",
  finalImagePrompt:
    "A compact premium product render on a clean white background, crisp studio lighting, refined composition",
  negativeConstraints: ["low quality", "blur"],
  userVisibleSummary: "已整理为可执行的文生图提示词。",
  confidence: 0.96,
};

const bridgeState = {
  commands: [] as Array<{ command: string; args?: unknown }>,
  document: createSmokeDocument(),
  projectWrites: [] as WorkflowDocument[],
  imageRequests: [] as JsonRecord[],
  reasonInputs: [] as JsonRecord[],
  activeImageRequests: 0,
  cancelledImageRequestIds: [] as string[],
  failNextImageRequest: false,
  nextImageDelayMs: 0,
  storeUrlCalls: 0,
  storeBytesCalls: 0,
  resolveMediaRefCalls: 0,
  readMediaRefCalls: 0,
  historyStore: {
    assets: [] as unknown[],
    history: [] as unknown[],
    usage: [] as unknown[],
  },
  agentChat: null as JsonRecord | null,
  agentChatWrites: [] as JsonRecord[],
  codexChat: null as JsonRecord | null,
  codexChatWrites: [] as JsonRecord[],
};

const activeImageRequestCancellers = new Map<string, () => void>();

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

function readRequestId(args: unknown) {
  if (!args || typeof args !== "object") return "";
  const value = (args as JsonRecord).requestId;
  return typeof value === "string" ? value.trim() : "";
}

function getReasoningMessagesText(input: JsonRecord) {
  return JSON.stringify({
    prompt: input.prompt,
    messages: input.messages,
  });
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

function createEmptyCodexChat(projectId: string) {
  const now = getNowIso();
  return {
    version: 1,
    projectId,
    updatedAt: now,
    activeSessionId: "codex-session-ui-smoke",
    sessions: [
      {
        id: "codex-session-ui-smoke",
        title: "Codex UI Smoke",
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

function getCodexChat() {
  if (!bridgeState.codexChat) {
    bridgeState.codexChat = createEmptyCodexChat(PROJECT_ID);
  }

  return bridgeState.codexChat;
}

function tinyPngBytes() {
  const base64 = TINY_PNG_DATA_URL.split(",", 2)[1] ?? "";
  const binary = atob(base64);
  return Array.from(binary, (character) => character.charCodeAt(0));
}

if (typeof window !== "undefined") {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const url = new URL(rawUrl, window.location.href);

    if (url.pathname === "/api/workflow-agent/run") {
      throw new Error("Desktop Agent run must use the Tauri workflow-agent client, not fetch: " + rawUrl);
    }

    if (url.pathname.endsWith("/agent-chat")) {
      throw new Error("Desktop agent chat must use Tauri commands, not fetch: " + rawUrl);
    }

    if (url.pathname.endsWith("/codex-agent-chat")) {
      throw new Error("Desktop Codex agent chat must use Tauri commands, not fetch: " + rawUrl);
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
    delayNextImageRequest: (delayMs: number) => {
      bridgeState.nextImageDelayMs = Math.max(0, Number(delayMs) || 0);
    },
  };
}

export function convertFileSrc(_filePath: string) {
  return "http://127.0.0.1:9/minflow-unloadable-asset.png";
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

  if (command === "read_desktop_project_codex_agent_chat") {
    return {
      codexChat: clone(getCodexChat()),
      filePath: "C:\\\\MinflowSmoke\\\\projects\\\\ui-smoke-project.codex-agent-chat.json",
    };
  }

  if (command === "write_desktop_project_codex_agent_chat") {
    const input = readInput(args);
    const codexChat = input.codexChat && typeof input.codexChat === "object" ? (input.codexChat as JsonRecord) : {};
    const nextCodexChat = {
      ...getCodexChat(),
      ...clone(codexChat),
      projectId: PROJECT_ID,
      updatedAt: getNowIso(),
    };
    bridgeState.codexChat = nextCodexChat;
    bridgeState.codexChatWrites.push(clone(nextCodexChat));
    return {
      codexChat: clone(nextCodexChat),
      filePath: "C:\\\\MinflowSmoke\\\\projects\\\\ui-smoke-project.codex-agent-chat.json",
    };
  }

  if (command === "delete_desktop_project_codex_agent_chat") {
    bridgeState.codexChat = null;
    bridgeState.codexChatWrites = [];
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

  if (command === "read_desktop_media_ref") {
    bridgeState.readMediaRefCalls += 1;
    const input = readInput(args);
    const mediaRef = typeof input.mediaRef === "string" ? input.mediaRef : "assets/originals/ui-smoke-generated.png";
    const bytes = tinyPngBytes();
    return {
      mediaRef,
      bytes,
      mimeType: "image/png",
      sizeBytes: bytes.length,
    };
  }

  if (command === "run_desktop_ai_reason") {
    const input = readInput(args);
    bridgeState.reasonInputs.push(clone(input));
    const messagesText = getReasoningMessagesText(input);

    if (messagesText.includes("semantic agent turn brain")) {
      const content = JSON.stringify(semanticTextToImagePlan);
      return { ok: true, text: content, content, source: "mock" };
    }

    if (messagesText.includes("Canvas Text-to-Image Planner")) {
      const content = JSON.stringify(textToImagePlannerPlan);
      return { ok: true, text: content, content, source: "mock" };
    }

    throw new Error("Unexpected desktop reasoning request in workflow UI smoke: " + messagesText.slice(0, 500));
  }

  if (command === "run_desktop_ai_image") {
    const input = readInput(args);
    const requestId = readRequestId(args);
    bridgeState.imageRequests.push(clone(input));
    bridgeState.activeImageRequests += 1;
    const delayMs = bridgeState.nextImageDelayMs || 900;
    bridgeState.nextImageDelayMs = 0;
    try {
      const outcome = await new Promise<"completed" | "cancelled">((resolve) => {
        const timeoutId = window.setTimeout(() => resolve("completed"), delayMs);
        if (requestId) {
          activeImageRequestCancellers.set(requestId, () => {
            window.clearTimeout(timeoutId);
            resolve("cancelled");
          });
        }
      });
      if (outcome === "cancelled") {
        return {
          ok: false,
          error: "Image generation cancelled.",
        };
      }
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
    } finally {
      if (requestId) activeImageRequestCancellers.delete(requestId);
      bridgeState.activeImageRequests = Math.max(0, bridgeState.activeImageRequests - 1);
    }
  }

  if (command === "cancel_desktop_ai_image") {
    const requestId = readRequestId(args);
    if (!requestId) return false;
    bridgeState.cancelledImageRequestIds.push(requestId);
    const cancelRequest = activeImageRequestCancellers.get(requestId);
    cancelRequest?.();
    return Boolean(cancelRequest);
  }

  if (command === "store_desktop_asset_media_from_url") {
    bridgeState.storeUrlCalls += 1;
    const suffix = bridgeState.storeUrlCalls === 1 ? "" : "-" + bridgeState.storeUrlCalls;
    return {
      filePath: "C:\\\\MinflowSmoke\\\\media\\\\generated.png",
      mediaRef: "assets/originals/ui-smoke-generated" + suffix + ".png",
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
    <script>
      window.addEventListener(
        "error",
        function (event) {
          if (String(event.message || "").includes("ResizeObserver loop completed with undelivered notifications")) {
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        },
        true
      );
    </script>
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

async function readViewportTransform(page) {
  return await page.locator(".react-flow__viewport").evaluate((element) => getComputedStyle(element).transform);
}

async function assertDesktopCanvasTypography(page) {
  const metrics = await page.evaluate(() => {
    function readStyle(selector) {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLElement)) return null;
      const style = getComputedStyle(element);
      return {
        fontSize: Number.parseFloat(style.fontSize),
        fontWeight: Number.parseInt(style.fontWeight, 10),
        lineHeight: Number.parseFloat(style.lineHeight),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        text: element.textContent?.trim() ?? "",
      };
    }

    return {
      canvasMenu: readStyle('button[aria-label="打开我的画布菜单"]'),
      assetsDock: readStyle('[data-testid="workflow-dock-assets"]'),
      workflowsDock: readStyle('[data-testid="workflow-dock-workflows"]'),
      directorDock: readStyle('[data-testid="workflow-dock-director"]'),
      apiSettings: readStyle('button[title="API 设置"]'),
      version: readStyle('button[title="版本"]'),
    };
  });

  assert(metrics.canvasMenu, "Desktop canvas menu button should be visible.");
  assert(metrics.canvasMenu.fontSize <= 11, `Desktop canvas menu button font should stay compact, got ${metrics.canvasMenu.fontSize}px.`);
  assert(metrics.canvasMenu.fontWeight >= 800, `Desktop canvas menu button should keep bold web styling, got ${metrics.canvasMenu.fontWeight}.`);

  for (const [label, item] of [
    ["assets dock", metrics.assetsDock],
    ["workflows dock", metrics.workflowsDock],
    ["director dock", metrics.directorDock],
  ]) {
    assert(item, `Desktop ${label} button should be visible.`);
    assert(item.fontSize <= 10, `Desktop ${label} font should stay at the web size, got ${item.fontSize}px.`);
    assert(item.scrollHeight <= item.clientHeight + 1, `Desktop ${label} text should not overflow vertically.`);
  }

  assert(metrics.apiSettings, "Desktop API settings footer button should be visible.");
  assert(metrics.apiSettings.fontSize <= 13, `Desktop API settings footer font should stay compact, got ${metrics.apiSettings.fontSize}px.`);
  assert(metrics.apiSettings.fontWeight >= 700, `Desktop API settings footer should keep bold web styling, got ${metrics.apiSettings.fontWeight}.`);

  assert(metrics.version, "Desktop version footer button should be visible.");
  assert(metrics.version.fontSize <= 10, `Desktop version footer font should stay compact, got ${metrics.version.fontSize}px.`);
  assert(metrics.version.scrollHeight <= metrics.version.clientHeight + 2, "Desktop version footer text should not overflow vertically.");
}

async function dragCanvasPane(page, deltaX, deltaY) {
  const pane = page.locator(".react-flow__pane").first();
  const paneBox = await pane.boundingBox();
  assert(paneBox && paneBox.width > 300 && paneBox.height > 300, "Workflow canvas pane should be large enough for pan regression.");

  const startX = paneBox.x + paneBox.width * 0.72;
  const startY = paneBox.y + paneBox.height * 0.42;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 8 });
  await page.mouse.up();
}

async function ensureAgentPanelOpen(page) {
  const panel = page.locator(".mf-agent-panel").first();
  if ((await panel.count()) === 0) {
    await page.locator('button[aria-label="打开 Workflow Agent"]').click();
  }
  await panel.waitFor({ state: "visible", timeout: 30_000 });
  return panel;
}

async function launchChromiumWithFallback(chromium) {
  const configuredChannel = process.env.MINFLOW_PLAYWRIGHT_CHANNEL?.trim();
  const candidates = configuredChannel ? [configuredChannel, null] : ["msedge", "chrome", null];
  let lastError = null;

  for (const channel of candidates) {
    try {
      return await chromium.launch(channel ? { channel, headless: true } : { headless: true });
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError ?? new Error("Unable to launch a Playwright Chromium browser.");
}

await prepareProbeFiles();

const { chromium } = await loadPlaywright();
const server = await createServer({
  configFile: false,
  root: probeRoot,
  logLevel: "error",
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: "@tauri-apps/api/core",
        replacement: mockPath,
      },
      {
        find: "@/components/workflow/agent/workflow-agent-run-client",
        replacement: path.join(repoRoot, "src-tauri-ui", "src", "workflow-agent-run-client.desktop.ts"),
      },
      {
        find: "@",
        replacement: path.join(repoRoot, "src"),
      },
    ],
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

const browser = await launchChromiumWithFallback(chromium);
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const consoleMessages = [];
const pageErrors = [];
page.on("console", (message) => {
  if (message.type() === "error" || message.type() === "warning") {
    const text = message.text();
    if (text.includes("mock-openai-error")) return;
    if (text.includes("minflow-unloadable-asset") || text.includes("127.0.0.1:9")) return;
    if (text.includes("ERR_UNSAFE_PORT") || text.includes("404 (Not Found)")) return;
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    consoleMessages.push(`${message.type()}: ${text}`.slice(0, 700));
  }
});
page.on("pageerror", (error) => {
  if (error.message.includes("ResizeObserver loop completed with undelivered notifications")) return;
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
  await assertDesktopCanvasTypography(page);

  await page.locator(".react-flow__node").first().click({ position: { x: 80, y: 80 } });
  await page.locator(".mf-prompt-bar").waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".mf-prompt-bar .ml-auto button").last().click();

  await page.waitForFunction(() => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().imageRequests?.length === 1, null, {
    timeout: 30_000,
  });
  await page.locator(".mf-node-running-overlay").waitFor({ state: "visible", timeout: 10_000 });

  const framesDuringGeneration = await countAnimationFrames(page, 300);
  assert(framesDuringGeneration >= 5, `Canvas browser thread should stay responsive during generation, frames=${framesDuringGeneration}.`);

  const transformBeforeGenerationPan = await readViewportTransform(page);
  await dragCanvasPane(page, -120, -48);
  const transformAfterGenerationPan = await readViewportTransform(page);
  assert(
    transformAfterGenerationPan !== transformBeforeGenerationPan,
    "Canvas pane should remain pannable while image generation is running."
  );

  await page.locator('.react-flow__node img[src^="blob:"]').waitFor({ state: "visible", timeout: 30_000 });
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
  assert(state.readMediaRefCalls >= 1, "Generated image display should fall back to read_desktop_media_ref when convertFileSrc is unloadable.");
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

  await page.evaluate(() => {
    const probe = window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__;
    if (!probe || typeof probe.delayNextImageRequest !== "function") {
      throw new Error("Missing delayNextImageRequest probe hook.");
    }
    probe.delayNextImageRequest(4_500);
  });
  const expectedCancelledRequestCount = failureState.imageRequests.length + 1;
  await page.locator(".mf-prompt-bar .ml-auto button").last().click();
  await page.waitForFunction((expected) => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().imageRequests?.length === expected, expectedCancelledRequestCount, {
    timeout: 30_000,
  });
  await page.locator(".mf-node-running-overlay").waitFor({ state: "visible", timeout: 10_000 });
  const cancelStartedAt = Date.now();
  await page.locator(".mf-node-running-cancel").click();
  await page.locator(".mf-node-running-overlay").waitFor({ state: "detached", timeout: 2_500 });
  const cancelUnlockMs = Date.now() - cancelStartedAt;
  assert(cancelUnlockMs < 2_500, `Desktop image cancellation should unlock the node quickly, got ${cancelUnlockMs}ms.`);
  await page.waitForFunction(() => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().activeImageRequests === 0, null, {
    timeout: 10_000,
  });

  const cancelledState = await readProbeState(page);
  assert(cancelledState.imageRequests.length === expectedCancelledRequestCount, "Cancelled generation should still issue exactly one desktop bridge request.");
  assert(cancelledState.cancelledImageRequestIds.length === 1, "Cancelled generation should call the desktop cancellation command exactly once.");
  assert(Boolean(cancelledState.cancelledImageRequestIds[0]), "Cancelled generation should send a non-empty desktop request id.");
  assert(cancelledState.storeUrlCalls === 1, "Cancelled generation should not store a generated image.");
  assert(cancelledState.storeBytesCalls === 0, "Cancelled generation should not use the old desktop IPC byte path.");

  const imageCountBeforeAgent = await page.locator('.react-flow__node img[src^="blob:"]').count();
  const agentPanel = await ensureAgentPanelOpen(page);
  await page.waitForFunction(
    () => document.querySelector(".mf-agent-panel .mf-agent-image-model")?.textContent?.includes("gpt-image-2-2k"),
    null,
    { timeout: 30_000 }
  );
  const agentTextarea = agentPanel.locator("textarea").last();
  await agentPanel.locator(".mf-agent-composer button").nth(1).click();
  await page.locator(".mf-agent-image-settings-popover").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".mf-agent-image-settings-popover button").filter({ hasText: "2K" }).click();
  const expectedAgentImageRequestCount = cancelledState.imageRequests.length + 1;
  const expectedAgentReasoningRequestCount = failureState.reasonInputs.length + 2;
  await agentTextarea.fill("Generate a compact smoke-test product render with crisp studio lighting.");
  await agentTextarea.press("Enter");

  await page.waitForFunction(
    (expected) => {
      const state = window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.();
      return (
        state?.reasonInputs?.length >= expected.reasoningRequestCount &&
        state?.imageRequests?.length >= expected.imageRequestCount
      );
    },
    {
      reasoningRequestCount: expectedAgentReasoningRequestCount,
      imageRequestCount: expectedAgentImageRequestCount,
    },
    { timeout: 30_000 }
  );
  await page.waitForFunction(() => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().activeImageRequests > 0, null, {
    timeout: 10_000,
  });
  const framesDuringAgentGeneration = await countAnimationFrames(page, 500);
  assert(
    framesDuringAgentGeneration >= 6,
    `Canvas browser thread should stay responsive during Agent-triggered generation, frames=${framesDuringAgentGeneration}.`
  );

  await page.waitForFunction(
    (previousCount) =>
      document.querySelectorAll('.react-flow__node img[src^="blob:"]').length > previousCount,
    imageCountBeforeAgent,
    { timeout: 30_000 }
  );
  await page.waitForFunction(() => window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().activeImageRequests === 0, null, {
    timeout: 30_000,
  });
  await page.waitForFunction(
    () =>
      window.__MINFLOW_TAURI_WORKFLOW_UI_SMOKE__?.getState?.().projectWrites?.some((document) =>
        JSON.stringify(document).includes("assets/originals/ui-smoke-generated-2.png")
      ),
    null,
    { timeout: 30_000 }
  );

  const agentState = await readProbeState(page);
  const agentReasoningText = JSON.stringify(agentState.reasonInputs);
  const agentImageRequest = agentState.imageRequests[agentState.imageRequests.length - 1];
  const agentLastWrite = agentState.projectWrites[agentState.projectWrites.length - 1];
  const serializedAgentLastWrite = JSON.stringify(agentLastWrite);
  assert(agentState.imageRequests.length === expectedAgentImageRequestCount, "Agent UI smoke should call the desktop image bridge after Agent submission.");
  assert(agentReasoningText.includes("semantic agent turn brain"), "Agent UI smoke should call the semantic turn brain through desktop reasoning.");
  assert(agentReasoningText.includes("Canvas Text-to-Image Planner"), "Agent UI smoke should call the text-to-image planner through desktop reasoning.");
  assert(
    typeof agentImageRequest.prompt === "string" && agentImageRequest.prompt.includes("compact premium product render"),
    "Agent-triggered image request should use the text-to-image planner final prompt."
  );
  assert(agentImageRequest.model === "gpt-image-2-2k", "Agent-triggered image request should keep the selected image model.");
  assert(agentImageRequest.providerId === "newapi", "Agent-triggered image request should keep the provider id.");
  assert(agentImageRequest.resolution === "2k", "Agent-triggered image request should keep the 2K resolution setting.");
  assert(agentState.storeUrlCalls === 2, "Agent-triggered generated image should be stored through the desktop asset command.");
  assert(agentState.readMediaRefCalls >= 2, "Agent-triggered generated image should also use the desktop mediaRef blob fallback.");
  assert(agentState.historyStore.history.length >= 2, "Agent-triggered image generation should write desktop history entries.");
  assert(agentState.agentChatWrites.length >= 1, "Agent-triggered generation should persist desktop Agent chat.");
  assert(agentState.codexChatWrites.length >= 1, "Workflow UI smoke should persist Codex sidecar chat through desktop storage.");
  assert(
    serializedAgentLastWrite.includes("assets/originals/ui-smoke-generated-2.png"),
    "Saved project should persist the Agent-generated mediaRef."
  );
  assert(!serializedAgentLastWrite.includes("data:image/png;base64"), "Saved project should not persist Agent transient data URLs.");
  assert(pageErrors.length === 0, `Page errors during workflow UI smoke:\\n${pageErrors.join("\\n")}`);

  console.log(
    [
      "Tauri Workflow UI smoke passed:",
      `  probe=${pathToFileURL(probeRoot).href}`,
      `  font=${fontFamily}`,
      `  framesDuringGeneration=${framesDuringGeneration}`,
      `  framesDuringFailure=${framesDuringFailure}`,
      `  framesDuringAgentGeneration=${framesDuringAgentGeneration}`,
      `  cancelUnlockMs=${cancelUnlockMs}`,
      `  backendCancelRequests=${agentState.cancelledImageRequestIds.length}`,
      `  reasoningCalls=${agentState.reasonInputs.length}`,
      `  imageRequests=${agentState.imageRequests.length}`,
      `  mediaRefFallbackReads=${agentState.readMediaRefCalls}`,
      `  codexChatWrites=${agentState.codexChatWrites.length}`,
      `  projectWrites=${agentState.projectWrites.length}`,
      `  historyItems=${agentState.historyStore.history.length}`,
    ].join("\n")
  );
  if (consoleMessages.length > 0) {
    if (process.env.MINFLOW_SMOKE_DEBUG_CONSOLE === "1") {
      console.log(consoleMessages.join("\n"));
    }
    console.log(`Workflow UI smoke console warnings/errors observed: ${consoleMessages.length}`);
  }
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
