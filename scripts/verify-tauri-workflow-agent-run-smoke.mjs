import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const probeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-workflow-agent-run-smoke");
const entryPath = path.join(probeRoot, "workflow-agent-run-entry.ts");
const htmlPath = path.join(probeRoot, "index.html");
const mockPath = path.join(probeRoot, "tauri-core-mock.ts");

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
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-workflow-agent-run-smoke`."
    );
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
    reason: "Ordinary chat without using canvas images.",
  },
  assistantReply: "I will answer this as ordinary chat.",
  intentSummary: "Ordinary chat smoke test.",
  confidence: 0.92,
  needsClarification: false,
};

const primaryBrainNormalReply = {
  decision: "reply",
  assistantReply: "Desktop Agent smoke answer from the Tauri reasoning bridge.",
  intentSummary: "Answer the ordinary chat message naturally.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousGeneratedImage: false,
    usePendingPlan: false,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
    reason: "No canvas context is needed for this ordinary reply.",
  },
  confidence: 0.95,
  requiresCanvasExecution: false,
};

const bridgeState = {
  commands: [] as Array<{ command: string; args?: unknown }>,
  reasonInputs: [] as JsonRecord[],
};

if (typeof window !== "undefined") {
  (window as typeof window & {
    __MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE__?: unknown;
  }).__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE__ = {
    getState: () => clone(bridgeState),
  };
}

export async function invoke(command: string, args?: unknown) {
  bridgeState.commands.push({ command, args: clone(args ?? {}) });

  if (command !== "run_desktop_ai_reason") {
    throw new Error("Unexpected Tauri command in workflow agent run smoke: " + command);
  }

  const input = readInput(args);
  bridgeState.reasonInputs.push(clone(input));
  const messagesText = JSON.stringify(input.messages ?? []);
  const content = messagesText.includes("single primary Brain for the Minflow canvas Agent")
    ? JSON.stringify(primaryBrainNormalReply)
    : messagesText.includes("semantic agent turn brain")
    ? JSON.stringify(semanticNormalChatPlan)
    : "Desktop Agent smoke answer from the Tauri reasoning bridge.";

  return {
    ok: true,
    text: content,
    content,
    source: "mock",
  };
}
`;

const entrySource = `
import { requestWorkflowAgentRun } from "../../src-tauri-ui/src/workflow-agent-run-client.desktop";

type SmokeWindow = typeof window & {
  __TAURI_INTERNALS__?: unknown;
  __MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__?: unknown;
};

const smokeWindow = window as SmokeWindow;
smokeWindow.__TAURI_INTERNALS__ = {};

const originalFetch = window.fetch.bind(window);
const blockedFetches: string[] = [];
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, window.location.href);
  if (url.pathname === "/api/workflow-agent/run") {
    blockedFetches.push(rawUrl);
    throw new Error("Desktop Agent run smoke blocked Next route fetch: " + rawUrl);
  }
  return originalFetch(input, init);
};

async function runSmoke() {
  const response = await requestWorkflowAgentRun({
    message: "hello desktop agent",
    canvasContext: {
      selectedNodeIds: [],
      selectedEdgeIds: [],
      focusedNodeId: null,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      edges: [],
    },
    conversation: [],
    options: {},
  });

  smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__ = {
    ok: true,
    blockedFetches,
    response,
    state: smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE__?.getState?.(),
  };
}

runSmoke().catch((error) => {
  smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__ = {
    ok: false,
    blockedFetches,
    error: error instanceof Error ? error.message : String(error),
    state: smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE__?.getState?.(),
  };
});
`;

const htmlSource = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Minflow Tauri Workflow Agent Run Smoke</title>
  </head>
  <body>
    <script type="module" src="/workflow-agent-run-entry.ts"></script>
  </body>
</html>
`;

async function prepareProbeFiles() {
  await rm(probeRoot, { recursive: true, force: true });
  await mkdir(probeRoot, { recursive: true });
  await writeFile(mockPath, mockSource, "utf8");
  await writeFile(entryPath, entrySource, "utf8");
  await writeFile(htmlPath, htmlSource, "utf8");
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
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
const pageErrors = [];
page.on("pageerror", (error) => {
  pageErrors.push(error.message.slice(0, 700));
});

try {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__), null, {
    timeout: 30_000,
  });
  const result = await page.evaluate(() => window.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__);

  assert(result?.ok === true, `Workflow Agent run smoke failed: ${result?.error ?? "unknown error"}`);
  assert(Array.isArray(result.blockedFetches) && result.blockedFetches.length === 0, "Desktop Agent must not fetch the Next route.");
  assert(result.response?.assistantMessage?.content === "Desktop Agent smoke answer from the Tauri reasoning bridge.", "Desktop Agent should return the mock reasoning answer.");
  assert(Array.isArray(result.response?.patches) && result.response.patches.length === 0, "Ordinary chat smoke should not create canvas patches.");
  assert(Array.isArray(result.response?.toolCalls) && result.response.toolCalls.length === 0, "Ordinary chat smoke should not create tool calls.");
  assert(result.state?.commands?.length === 1, "Ordinary chat should use one primary Brain call without legacy replanning.");
  assert(
    result.state.commands.every((entry) => entry.command === "run_desktop_ai_reason"),
    "Desktop Agent run smoke should only use the desktop reasoning command."
  );
  assert(pageErrors.length === 0, `Page errors during workflow Agent run smoke:\\n${pageErrors.join("\\n")}`);

  console.log(
    [
      "Tauri Workflow Agent run smoke passed:",
      `  probe=${pathToFileURL(probeRoot).href}`,
      `  reasoningCalls=${result.state.commands.length}`,
      `  blockedNextRouteFetches=${result.blockedFetches.length}`,
    ].join("\n")
  );
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
