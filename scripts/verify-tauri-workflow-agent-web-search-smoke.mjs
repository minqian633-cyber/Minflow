import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const probeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-workflow-agent-web-search-smoke");
const entryPath = path.join(probeRoot, "entry.ts");
const htmlPath = path.join(probeRoot, "index.html");
const mockPath = path.join(probeRoot, "tauri-core-mock.ts");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function loadPlaywright() {
  try {
    requireFromScript.resolve("playwright");
    return await import("playwright");
  } catch {
    throw new Error("Playwright is required for the Tauri Workflow Agent web search smoke.");
  }
}

const mockSource = `
type JsonRecord = Record<string, unknown>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readInput(args: unknown): JsonRecord {
  if (!args || typeof args !== "object") return {};
  const input = (args as JsonRecord).input;
  return input && typeof input === "object" && !Array.isArray(input) ? (input as JsonRecord) : {};
}

const semanticNormalChatPlan = {
  userGoalType: "normal_answer",
  executionIntent: "none",
  requiresCanvasExecution: false,
  contextPolicy: {
    useMessageImages: false,
    useSelectedImage: false,
    useCurrentImage: false,
    usePreviousImageAnalysis: false,
    usePreviousGeneratedImage: false,
    ignoreAmbientImages: true,
    reason: "Fresh information request without canvas execution.",
  },
  assistantReply: "I will answer with current information.",
  intentSummary: "Current information request.",
  confidence: 0.96,
  needsClarification: false,
};

const bridgeState = {
  commands: [] as Array<{ command: string; args?: unknown }>,
  reasonCalls: 0,
  webSearchCalls: 0,
};

if (typeof window !== "undefined") {
  (window as typeof window & { __MINFLOW_TAURI_WEB_SEARCH_SMOKE__?: unknown }).__MINFLOW_TAURI_WEB_SEARCH_SMOKE__ = {
    getState: () => clone(bridgeState),
  };
}

export async function invoke(command: string, args?: unknown) {
  bridgeState.commands.push({ command, args: clone(args ?? {}) });
  if (command === "run_desktop_ai_reason") {
    bridgeState.reasonCalls += 1;
    const input = readInput(args);
    const messagesText = JSON.stringify(input.messages ?? []);
    return {
      ok: true,
      text: messagesText.includes("semantic agent turn brain")
        ? JSON.stringify(semanticNormalChatPlan)
        : "Desktop normal chat fallback answer.",
      content: messagesText.includes("semantic agent turn brain")
        ? JSON.stringify(semanticNormalChatPlan)
        : "Desktop normal chat fallback answer.",
      source: "mock",
    };
  }
  if (command === "run_desktop_web_search") {
    bridgeState.webSearchCalls += 1;
    const input = readInput(args);
    if (!String(input.query ?? "").trim()) throw new Error("Desktop web search query is missing.");
    return {
      ok: true,
      provider: "desktop_web_search_mock",
      answer: "Desktop web search answer.",
      sources: [{ title: "Example Source", url: "https://example.com/current" }],
      searchToolUsed: true,
      attemptedProviderCall: true,
    };
  }
  throw new Error("Unexpected Tauri command in web search smoke: " + command);
}
`;

const entrySource = `
import { requestWorkflowAgentRun } from "../../src-tauri-ui/src/workflow-agent-run-client.desktop";

type SmokeWindow = typeof window & {
  __TAURI_INTERNALS__?: unknown;
  __MINFLOW_TAURI_WEB_SEARCH_SMOKE__?: { getState?: () => unknown };
  __MINFLOW_TAURI_WEB_SEARCH_SMOKE_RESULT__?: unknown;
};

const smokeWindow = window as SmokeWindow;
smokeWindow.__TAURI_INTERNALS__ = {};
const originalFetch = window.fetch.bind(window);
const blockedFetches: string[] = [];
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, window.location.href);
  if (url.pathname.startsWith("/api/")) {
    blockedFetches.push(rawUrl);
    throw new Error("Desktop web search smoke blocked Next API fetch: " + rawUrl);
  }
  return originalFetch(input, init);
};

requestWorkflowAgentRun({
  message: "请联网搜索今天最新的 Minflow 发布信息",
  canvasContext: {
    selectedNodeIds: [],
    selectedEdgeIds: [],
    focusedNodeId: null,
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    edges: [],
  },
  conversation: [],
  options: { webSearchEnabled: true },
})
  .then((response) => {
    smokeWindow.__MINFLOW_TAURI_WEB_SEARCH_SMOKE_RESULT__ = {
      ok: true,
      response,
      blockedFetches,
      state: smokeWindow.__MINFLOW_TAURI_WEB_SEARCH_SMOKE__?.getState?.(),
    };
  })
  .catch((error) => {
    smokeWindow.__MINFLOW_TAURI_WEB_SEARCH_SMOKE_RESULT__ = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      blockedFetches,
      state: smokeWindow.__MINFLOW_TAURI_WEB_SEARCH_SMOKE__?.getState?.(),
    };
  });
`;

const htmlSource = `<!doctype html><html><body><script type="module" src="/entry.ts"></script></body></html>`;

await rm(probeRoot, { recursive: true, force: true });
await mkdir(probeRoot, { recursive: true });
await writeFile(mockPath, mockSource, "utf8");
await writeFile(entryPath, entrySource, "utf8");
await writeFile(htmlPath, htmlSource, "utf8");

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
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repoRoot, probeRoot] } },
});

await server.listen();
const url = server.resolvedUrls?.local?.[0];
assert(url, "Vite probe server did not expose a local URL.");
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message.slice(0, 700)));

try {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__MINFLOW_TAURI_WEB_SEARCH_SMOKE_RESULT__), null, { timeout: 30_000 });
  const result = await page.evaluate(() => window.__MINFLOW_TAURI_WEB_SEARCH_SMOKE_RESULT__);

  assert(result?.ok === true, `Desktop web search smoke failed: ${result?.error ?? "unknown error"}`);
  assert(result.blockedFetches?.length === 0, "Desktop web search must not call a Next API route.");
  assert(result.state?.webSearchCalls === 1, "Desktop Agent should call the Rust web search bridge once.");
  assert(result.state?.reasonCalls >= 1, "Desktop Agent should keep GPT semantic reasoning before web search.");
  assert(result.response?.assistantMessage?.content?.includes("Desktop web search answer."), "Web search answer should be visible.");
  assert(result.response?.assistantMessage?.content?.includes("https://example.com/current"), "Web search source should be visible.");
  assert(result.response?.diagnostics?.webSearch?.webSearchUsed === true, "Web search diagnostics should report tool use.");
  assert(pageErrors.length === 0, `Page errors during desktop web search smoke:\n${pageErrors.join("\n")}`);

  console.log(
    [
      "Tauri Workflow Agent web search smoke passed:",
      `  probe=${pathToFileURL(probeRoot).href}`,
      `  reasoningCalls=${result.state.reasonCalls}`,
      `  webSearchCalls=${result.state.webSearchCalls}`,
      `  blockedNextApiFetches=${result.blockedFetches.length}`,
    ].join("\n")
  );
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
