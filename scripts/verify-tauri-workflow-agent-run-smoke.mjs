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
const nextServerMockPath = path.join(probeRoot, "next-server-mock.ts");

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

const primaryBrainImageExecution = {
  decision: "execute",
  assistantReply: "Desktop Agent will generate the image now.",
  intentSummary: "Generate one fresh image from the user's request.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousGeneratedImage: false,
    usePendingPlan: false,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
    reason: "The user directly requested a fresh image.",
  },
  action: {
    type: "generate_images",
    finalPrompts: ["A cinematic starry night landscape with crisp atmospheric lighting."],
    requestedCount: 8,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
  },
  confidence: 0.97,
  requiresCanvasExecution: true,
};

const primaryBrainProposal = {
  decision: "propose",
  assistantReply: "I found a stronger visual direction and can generate it when you confirm.",
  intentSummary: "Propose a stronger fresh image direction.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousGeneratedImage: false,
    usePendingPlan: false,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
    reason: "The proposal is based on the user's text goal.",
  },
  pendingPlan: {
    type: "generate_images",
    candidatePrompt: "A refined premium night landscape with luminous stars and layered depth.",
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
  },
  confidence: 0.94,
  requiresCanvasExecution: false,
};

const primaryBrainConfirmation = {
  decision: "execute",
  assistantReply: "I will generate the confirmed proposal now.",
  intentSummary: "Execute the latest pending image proposal.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousGeneratedImage: false,
    usePendingPlan: true,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
    reason: "The user naturally confirmed the latest pending proposal.",
  },
  action: {
    type: "generate_images",
    finalPrompts: ["A refined premium night landscape with luminous stars and layered depth."],
    requestedCount: 1,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
  },
  confidence: 0.97,
  requiresCanvasExecution: true,
};

const bridgeState = {
  commands: [] as Array<{ command: string; args?: unknown }>,
  reasonInputs: [] as JsonRecord[],
  webReasonInputs: [] as JsonRecord[],
};

const primaryCallGates = new Map<string, {
  entered: Promise<void>;
  markEntered: () => void;
  released: Promise<void>;
  release: () => void;
}>();
for (const marker of ["concurrent-model-a", "concurrent-model-b", "web-concurrent-a", "web-concurrent-b"]) {
  let markEntered!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => { markEntered = resolve; });
  const released = new Promise<void>((resolve) => { release = resolve; });
  primaryCallGates.set(marker, { entered, markEntered, released, release });
}

export async function waitForPrimaryCall(marker: string) {
  const gate = primaryCallGates.get(marker);
  if (!gate) throw new Error("Unknown fixture marker: " + marker);
  await gate.entered;
}

export function releasePrimaryCall(marker: string) {
  const gate = primaryCallGates.get(marker);
  if (!gate) throw new Error("Unknown fixture marker: " + marker);
  gate.release();
}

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
  return respondToReasoning(input);
}

export async function runReasoning(input: JsonRecord) {
  bridgeState.webReasonInputs.push(clone(input));
  return respondToReasoning(input);
}

async function respondToReasoning(input: JsonRecord) {
  const messagesText = JSON.stringify(input.messages ?? []);
  const concurrentMarker = [...primaryCallGates.keys()].find((marker) => messagesText.includes(marker));
  if (concurrentMarker && messagesText.includes("single primary Brain for the Minflow canvas Agent")) {
    const gate = primaryCallGates.get(concurrentMarker)!;
    gate.markEntered();
    await gate.released;
    return { ok: true, content: "not-json", text: "not-json", source: "mock" };
  }
  const content = messagesText.includes("single primary Brain for the Minflow canvas Agent")
    ? messagesText.includes("invalid brain output")
      ? "not-json"
      : JSON.stringify(
          messagesText.includes("confirm pending plan")
            ? primaryBrainConfirmation
            : messagesText.includes("analyze and propose")
              ? primaryBrainProposal
              : messagesText.includes("generate desktop image")
                ? primaryBrainImageExecution
                : primaryBrainNormalReply
        )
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
import { releasePrimaryCall, waitForPrimaryCall } from "./tauri-core-mock";
import { POST as postWebAgentRun } from "../../src/app/api/workflow-agent/run/route";
import { NextRequest } from "next/server";
import {
  createAgentTurnLifecycleForStatus,
  syncAgentTurnLifecycle,
  transitionAgentTurnLifecycle,
} from "../../src/lib/workflow-agent/agent-turn-lifecycle";

type SmokeWindow = typeof window & {
  __TAURI_INTERNALS__?: unknown;
  __MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__?: unknown;
};

const smokeWindow = window as SmokeWindow;
smokeWindow.__TAURI_INTERNALS__ = {};

const canvasWithTerminalStates = {
  selectedNodeIds: [],
  selectedEdgeIds: [],
  focusedNodeId: null,
  viewport: { x: 0, y: 0, zoom: 1 },
  nodes: [
    {
      id: "cancelled-image",
      kind: "image",
      title: "Cancelled image",
      eyebrow: "Image",
      status: "cancelled",
      position: { x: 0, y: 0 },
      prompt: "A cancelled image generation job.",
      model: "test-image-model",
      imageSummary: { hasImage: false },
      referenceCount: 0,
      references: [],
    },
    {
      id: "annotation-note",
      kind: "annotation",
      title: "Canvas note",
      eyebrow: "Annotation",
      status: "ready",
      position: { x: 240, y: 0 },
      prompt: "A note attached to the canvas.",
      model: "",
      referenceCount: 0,
      references: [],
    },
  ],
  edges: [],
};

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
  let invalidCanvasError = "";
  try {
    await requestWorkflowAgentRun({
      message: "invalid canvas context",
      canvasContext: {
        ...canvasWithTerminalStates,
        nodes: [{ ...canvasWithTerminalStates.nodes[0], status: "unknown-status" }],
      },
      conversation: [],
      options: {},
    });
  } catch (error) {
    invalidCanvasError = error instanceof Error ? error.message : String(error);
  }

  const response = await requestWorkflowAgentRun({
    message: "hello desktop agent",
    canvasContext: canvasWithTerminalStates,
    conversation: [],
    options: {},
  });
  const actionResponse = await requestWorkflowAgentRun({
    message: "generate desktop image",
    canvasContext: {
      selectedNodeIds: [],
      selectedEdgeIds: [],
      focusedNodeId: null,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      edges: [],
    },
    conversation: [],
    options: {
      plannerModel: "fixture-image-planner",
      plannerModelConfigId: "fixture-image-planner-config",
      imageGenerationSettings: {
        model: "desktop-configured-image-model",
        aspectRatio: "16:9",
        quality: "high",
        resolution: "2k",
        multiplier: "4x",
      },
    },
  });
  const invalidBrainResponse = await requestWorkflowAgentRun({
    message: "invalid brain output",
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
  const proposalResponse = await requestWorkflowAgentRun({
    message: "analyze and propose",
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
  const confirmationResponse = await requestWorkflowAgentRun({
    message: "confirm pending plan",
    canvasContext: {
      selectedNodeIds: [],
      selectedEdgeIds: [],
      focusedNodeId: null,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      edges: [],
    },
    conversation: [proposalResponse.assistantMessage],
    options: {},
  });

  // Both primary calls stay in flight, then A completes its fallback while B is
  // still pending. A global runner swap would route A's fallback through B.
  const concurrentA = requestWorkflowAgentRun({
    message: "concurrent-model-a: discuss a visual idea",
    canvasContext: canvasWithTerminalStates,
    conversation: [],
    options: {
      plannerModel: "fixture-shared-model-name",
      plannerModelConfigId: "fixture-config-a",
    },
  });
  await waitForPrimaryCall("concurrent-model-a");
  const concurrentB = requestWorkflowAgentRun({
    message: "concurrent-model-b: discuss another visual idea",
    canvasContext: canvasWithTerminalStates,
    conversation: [],
    options: {
      plannerModel: "fixture-shared-model-name",
      plannerProviderId: "fixture-provider-b",
    },
  });
  await waitForPrimaryCall("concurrent-model-b");
  releasePrimaryCall("concurrent-model-a");
  const concurrentResponseA = await concurrentA;
  releasePrimaryCall("concurrent-model-b");
  const concurrentResponseB = await concurrentB;

  async function requestWebAgentRun(message: string, options: Record<string, string>) {
    const response = await postWebAgentRun(new NextRequest("http://localhost/api/workflow-agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, options, canvasContext: canvasWithTerminalStates, conversation: [] }),
    }));
    if (!response.ok) throw new Error("Web fixture request failed: " + response.status);
    return response.json();
  }
  const webDefaultResponse = await requestWebAgentRun("hello web agent", {});
  const webConcurrentA = requestWebAgentRun("web-concurrent-a: discuss a visual idea", {
    plannerModel: "fixture-shared-model-name",
    plannerModelConfigId: "fixture-config-a",
  });
  await waitForPrimaryCall("web-concurrent-a");
  const webConcurrentB = requestWebAgentRun("web-concurrent-b: discuss another visual idea", {
    plannerModel: "fixture-shared-model-name",
    plannerProviderId: "fixture-provider-b",
  });
  await waitForPrimaryCall("web-concurrent-b");
  releasePrimaryCall("web-concurrent-a");
  const webConcurrentResponseA = await webConcurrentA;
  releasePrimaryCall("web-concurrent-b");
  const webConcurrentResponseB = await webConcurrentB;
  const queuedLifecycle = createAgentTurnLifecycleForStatus("queued", "2026-01-01T00:00:00.000Z");
  const executingLifecycle = syncAgentTurnLifecycle(
    queuedLifecycle,
    "running",
    "2026-01-01T00:00:01.000Z"
  );
  const waitingLifecycle = transitionAgentTurnLifecycle(
    executingLifecycle,
    "waiting_for_generation",
    "2026-01-01T00:00:02.000Z"
  );
  const completedLifecycle = syncAgentTurnLifecycle(
    waitingLifecycle,
    "completed",
    "2026-01-01T00:00:03.000Z"
  );
  const waitingStatusLifecycle = syncAgentTurnLifecycle(
    waitingLifecycle,
    "running",
    "2026-01-01T00:00:02.500Z"
  );
  const undoneLifecycle = syncAgentTurnLifecycle(
    completedLifecycle,
    "undone",
    "2026-01-01T00:00:04.000Z"
  );
  const cancelledLifecycle = transitionAgentTurnLifecycle(
    executingLifecycle,
    "cancelled",
    "2026-01-01T00:00:05.000Z"
  );

  smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_RUN_SMOKE_RESULT__ = {
    ok: true,
    blockedFetches,
    invalidCanvasError,
    response,
    actionResponse,
    invalidBrainResponse,
    proposalResponse,
    confirmationResponse,
    concurrentResponseA,
    concurrentResponseB,
    webDefaultResponse,
    webConcurrentResponseA,
    webConcurrentResponseB,
    lifecycle: {
      queuedLifecycle,
      executingLifecycle,
      waitingLifecycle,
      waitingStatusLifecycle,
      completedLifecycle,
      undoneLifecycle,
      cancelledLifecycle,
    },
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
  await writeFile(nextServerMockPath, `
export class NextRequest extends Request {
  get nextUrl() { return new URL(this.url); }
}
export const NextResponse = {
  json(value: unknown, init?: ResponseInit) {
    return new Response(JSON.stringify(value), {
      ...init,
      headers: { "Content-Type": "application/json" },
    });
  },
};
`, "utf8");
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
      "@/lib/comfly": mockPath,
      "@": path.join(repoRoot, "src"),
      "@tauri-apps/api/core": mockPath,
      "next/server": nextServerMockPath,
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
  assert(result.invalidCanvasError === "Agent 无法读取当前画布状态，请刷新画布后再试。", "Invalid canvas context should use the shared safe validation message.");
  assert(result.response?.assistantMessage?.content === "Desktop Agent smoke answer from the Tauri reasoning bridge.", "Desktop Agent should return the mock reasoning answer.");
  assert(result.response?.run?.turnLifecycle?.phase === "completed", "Ordinary chat should return a completed turn lifecycle.");
  assert(Array.isArray(result.response?.patches) && result.response.patches.length === 0, "Ordinary chat smoke should not create canvas patches.");
  assert(Array.isArray(result.response?.toolCalls) && result.response.toolCalls.length === 0, "Ordinary chat smoke should not create tool calls.");
  assert(Array.isArray(result.actionResponse?.patches) && result.actionResponse.patches.length === 8, "Primary Brain execution should compile eight image node patches.");
  assert(result.actionResponse?.run?.turnLifecycle?.phase === "queued", "Canvas execution should return a queued turn lifecycle before frontend execution.");
  assert(Array.isArray(result.actionResponse?.toolCalls) && result.actionResponse.toolCalls.length === 8, "Primary Brain execution should compile eight image tool calls.");
  assert(
    result.actionResponse?.patches?.[0]?.node?.prompt?.startsWith(
      "A cinematic starry night landscape with crisp atmospheric lighting."
    ),
    "Compiled desktop node should preserve the Brain final prompt."
  );
  assert(
    result.actionResponse?.patches?.[0]?.node?.prompt?.includes("Output exactly one standalone image"),
    "Compiled desktop node should enforce independent image output."
  );
  assert(result.actionResponse?.patches?.[0]?.node?.imageGenerationSettings?.model === "desktop-configured-image-model", "Desktop settings snapshot should map to the compiled node.");
  assert(result.actionResponse?.patches?.[0]?.node?.imageGenerationSettings?.multiplier === "1x", "Every desktop batch node must request exactly one image.");
  assert(result.actionResponse?.patches?.every((patch) => patch.node?.status === "running"), "All desktop batch nodes should be visible as generating before API execution.");
  assert(result.actionResponse?.toolCalls?.every((toolCall, index) => toolCall.arguments?.batchIndex === index + 1 && toolCall.arguments?.batchCount === 8), "Desktop batch tool calls should preserve stable serial order.");
  assert(new Set(result.actionResponse?.toolCalls?.map((toolCall) => toolCall.arguments?.batchId)).size === 1, "Desktop batch tool calls should share one batch id.");
  assert(result.actionResponse?.toolCalls?.every((toolCall) => toolCall.arguments?.runId === result.actionResponse?.run?.id), "Compiled batch run ids must match the returned Agent run.");
  assert(result.actionResponse?.assistantMessage?.brainTurn?.decision === "execute", "Desktop execute response should preserve Brain turn memory.");
  assert(Array.isArray(result.invalidBrainResponse?.patches) && result.invalidBrainResponse.patches.length === 0, "Invalid Brain output must produce zero canvas patches.");
  assert(Array.isArray(result.invalidBrainResponse?.toolCalls) && result.invalidBrainResponse.toolCalls.length === 0, "Invalid Brain output must produce zero tool calls.");
  assert(result.proposalResponse?.assistantMessage?.brainTurn?.decision === "propose", "Desktop proposal should persist pending Brain memory.");
  assert(result.proposalResponse?.run?.turnLifecycle?.phase === "proposed", "Brain proposal should return a proposed turn lifecycle.");
  assert(Array.isArray(result.confirmationResponse?.patches) && result.confirmationResponse.patches.length === 1, "Natural confirmation should compile the pending proposal.");
  assert(result.confirmationResponse?.assistantMessage?.brainTurn?.consumedPendingPlanId === result.proposalResponse?.assistantMessage?.brainTurn?.planId, "Natural confirmation should consume the restored pending plan.");
  assert(result.confirmationResponse?.run?.turnLifecycle?.phase === "queued", "Confirmed execution should start a new queued lifecycle.");
  assert(result.lifecycle?.queuedLifecycle?.phase === "queued", "Queued Agent run status should map to queued lifecycle phase.");
  assert(result.lifecycle?.executingLifecycle?.phase === "executing", "Running Agent run status should map to executing lifecycle phase.");
  assert(result.lifecycle?.waitingLifecycle?.phase === "waiting_for_generation", "Lifecycle should support waiting for generation independently from legacy run status.");
  assert(result.lifecycle?.waitingStatusLifecycle?.phase === "waiting_for_generation", "Running step updates must preserve waiting-for-generation lifecycle.");
  assert(result.lifecycle?.completedLifecycle?.phase === "completed" && result.lifecycle.completedLifecycle.completedAt === "2026-01-01T00:00:03.000Z", "Completed lifecycle should record its terminal timestamp.");
  assert(JSON.stringify(result.lifecycle?.undoneLifecycle) === JSON.stringify(result.lifecycle?.completedLifecycle), "Canvas undo should preserve the completed Agent turn lifecycle.");
  assert(result.lifecycle?.cancelledLifecycle?.phase === "cancelled", "Lifecycle should represent cancellation without overloading failure.");
  const primaryBrainCallCount = (result.state?.reasonInputs ?? []).filter((input) =>
    JSON.stringify(input.messages ?? []).includes("single primary Brain for the Minflow canvas Agent")
  ).length;
  assert(primaryBrainCallCount === 7, "Each desktop turn should use one primary Brain call.");
  const defaultCalls = result.state.reasonInputs.filter((input) =>
    JSON.stringify(input.messages ?? []).includes("hello desktop agent")
  );
  assert(defaultCalls.length === 1, "Default selection should need only the existing primary Brain call.");
  assert(defaultCalls.every((input) => !input.model && !input.modelConfigId && !input.providerId), "No explicit selection must preserve runtime API defaults.");
  const imagePlannerCalls = result.state.reasonInputs.filter((input) =>
    JSON.stringify(input.messages ?? []).includes("generate desktop image")
  );
  assert(imagePlannerCalls.length === 1 && imagePlannerCalls[0].model === "fixture-image-planner" && imagePlannerCalls[0].modelConfigId === "fixture-image-planner-config", "Selected Chat model/config must reach the desktop bridge without changing the image model.");
  for (const [marker, configId, providerId, response] of [
    ["concurrent-model-a", "fixture-config-a", undefined, result.concurrentResponseA],
    ["concurrent-model-b", undefined, "fixture-provider-b", result.concurrentResponseB],
  ]) {
    const calls = result.state.reasonInputs.filter((input) =>
      JSON.stringify(input.messages ?? []).includes(marker)
    );
    assert(calls.length === 3, `${marker} must exercise primary, semantic fallback, and ordinary-chat reasoning.`);
    assert(calls.some((input) => JSON.stringify(input.messages ?? []).includes("semantic agent turn brain")), `${marker} must reach the semantic fallback.`);
    assert(calls.some((input) => JSON.stringify(input.messages ?? []).includes("ordinary chat assistant")), `${marker} must reach the final natural answer.`);
    assert(calls.every((input) => input.model === "fixture-shared-model-name" && input.modelConfigId === configId && input.providerId === providerId), `${marker} must keep its own model/config/provider across every interleaved reasoning call.`);
    assert(response?.assistantMessage?.content === "Desktop Agent smoke answer from the Tauri reasoning bridge.", `${marker} fallback must remain usable.`);
    assert(response?.patches?.length === 0 && response?.toolCalls?.length === 0, `${marker} chat fallback must not create canvas work.`);
  }
  const webDefaultCalls = result.state.webReasonInputs.filter((input) =>
    JSON.stringify(input.messages ?? []).includes("hello web agent")
  );
  assert(webDefaultCalls.length === 1 && webDefaultCalls.every((input) => !input.model && !input.modelConfigId && !input.providerId), "Web without an explicit selection must preserve runtime API defaults.");
  assert(result.webDefaultResponse?.assistantMessage?.content === "Desktop Agent smoke answer from the Tauri reasoning bridge.", "Web default model route must still return the reasoning answer.");
  for (const [marker, configId, providerId, response] of [
    ["web-concurrent-a", "fixture-config-a", undefined, result.webConcurrentResponseA],
    ["web-concurrent-b", undefined, "fixture-provider-b", result.webConcurrentResponseB],
  ]) {
    const calls = result.state.webReasonInputs.filter((input) =>
      JSON.stringify(input.messages ?? []).includes(marker)
    );
    assert(calls.length === 3, `${marker} must exercise primary, semantic fallback, and ordinary-chat reasoning.`);
    assert(calls.every((input) => input.model === "fixture-shared-model-name" && input.modelConfigId === configId && input.providerId === providerId), `${marker} must keep its own model/config/provider across every interleaved Web reasoning call.`);
    assert(response?.assistantMessage?.content === "Desktop Agent smoke answer from the Tauri reasoning bridge.", `${marker} Web fallback must remain usable.`);
    assert(response?.patches?.length === 0 && response?.toolCalls?.length === 0, `${marker} Web chat fallback must not create canvas work.`);
  }
  assert(
    result.state?.commands?.length >= primaryBrainCallCount,
    "Brain degradation may use the existing semantic/normal-chat fallback without leaving the desktop bridge."
  );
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
      `  webReasoningCalls=${result.state.webReasonInputs.length}`,
      `  blockedNextRouteFetches=${result.blockedFetches.length}`,
    ].join("\n")
  );
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
