import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const probeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-workflow-agent-image-question-smoke");
const entryPath = path.join(probeRoot, "workflow-agent-image-question-entry.ts");
const htmlPath = path.join(probeRoot, "index.html");
const mockPath = path.join(probeRoot, "tauri-core-mock.ts");
const tinyPngBytes = [
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8,
  4, 0, 0, 0, 181, 28, 12, 2, 0, 0, 0, 11, 73, 68, 65, 84, 120, 218, 99, 252, 255, 31, 0,
  3, 3, 2, 0, 239, 191, 167, 219, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
];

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
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-workflow-agent-image-question-smoke`."
    );
  }
}

const mockSource = `
type JsonRecord = Record<string, unknown>;

const TINY_PNG_BYTES = ${JSON.stringify(tinyPngBytes)};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readInput(args: unknown): JsonRecord {
  if (!args || typeof args !== "object") return {};
  const input = (args as JsonRecord).input;
  return input && typeof input === "object" && !Array.isArray(input) ? (input as JsonRecord) : {};
}

const semanticImageQuestionPlan = {
  userGoalType: "image_analysis",
  executionIntent: "image_question",
  requiresCanvasExecution: false,
  contextPolicy: {
    useMessageImages: false,
    useSelectedImage: true,
    useCurrentImage: false,
    usePreviousImageAnalysis: false,
    usePreviousGeneratedImage: false,
    ignoreAmbientImages: false,
    reason: "Use the selected image for visual analysis.",
  },
  assistantReply: "I will analyze the selected image.",
  intentSummary: "Analyze the selected image.",
  confidence: 0.94,
  needsClarification: false,
};

const primaryBrainImageReply = {
  decision: "reply",
  assistantReply: "Desktop image question smoke answer.",
  intentSummary: "Answer the user's question about the selected image.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: true,
    usePreviousGeneratedImage: false,
    usePendingPlan: false,
    orderedReferenceNodeIds: ["image-1"],
    targetNodeId: "image-1",
    lineageMode: "explicit_references",
    reason: "Use the selected image to answer the visual question.",
  },
  confidence: 0.96,
  requiresCanvasExecution: false,
};

const bridgeState = {
  commands: [] as Array<{ command: string; args?: unknown }>,
  mediaReads: [] as JsonRecord[],
  reasonInputs: [] as JsonRecord[],
};

if (typeof window !== "undefined") {
  (window as typeof window & {
    __MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE__?: unknown;
  }).__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE__ = {
    getState: () => clone(bridgeState),
  };
}

export async function invoke(command: string, args?: unknown) {
  bridgeState.commands.push({ command, args: clone(args ?? {}) });
  const input = readInput(args);

  if (command === "read_desktop_media_ref") {
    bridgeState.mediaReads.push(clone(input));
    if (input.mediaRef !== "assets/originals/source.png") {
      return null;
    }
    return {
      mediaRef: input.mediaRef,
      bytes: TINY_PNG_BYTES,
      mimeType: "image/png",
      sizeBytes: TINY_PNG_BYTES.length,
    };
  }

  if (command === "run_desktop_ai_reason") {
    bridgeState.reasonInputs.push(clone(input));
    const messagesText = JSON.stringify(input.messages ?? []);
    const content = messagesText.includes("single primary Brain for the Minflow canvas Agent")
      ? JSON.stringify(primaryBrainImageReply)
      : messagesText.includes("semantic agent turn brain")
      ? JSON.stringify(semanticImageQuestionPlan)
      : messagesText.includes("data:image/png;base64")
        ? "Desktop image question smoke answer."
        : "Unexpected reasoning input without image payload.";

    return {
      ok: true,
      text: content,
      content,
      source: "mock",
    };
  }

  throw new Error("Unexpected Tauri command in workflow agent image question smoke: " + command);
}
`;

const entrySource = `
import { requestWorkflowAgentRun } from "../../src-tauri-ui/src/workflow-agent-run-client.desktop";

type SmokeWindow = typeof window & {
  __TAURI_INTERNALS__?: unknown;
  __MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE_RESULT__?: unknown;
};

const smokeWindow = window as SmokeWindow;
smokeWindow.__TAURI_INTERNALS__ = {};

const originalFetch = window.fetch.bind(window);
const blockedFetches: string[] = [];
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, window.location.href);
  if (
    url.pathname === "/api/workflow-agent/run" ||
    url.pathname.startsWith("/api/asset-media/") ||
    url.pathname.startsWith("/api/history-media/")
  ) {
    blockedFetches.push(rawUrl);
    throw new Error("Desktop image question smoke blocked API fetch: " + rawUrl);
  }
  return originalFetch(input, init);
};

const sourceImageUrl = "/api/asset-media/assets/originals/source.png";
const selectedImage = {
  imageId: "node:image-1",
  nodeId: "image-1",
  label: "Selected 1",
  imageUrl: sourceImageUrl,
  title: "Source image",
  source: "selected_node" as const,
};

async function runSmoke() {
  const response = await requestWorkflowAgentRun({
    message: "what is in this image?",
    canvasContext: {
      selectedNodeIds: ["image-1"],
      selectedEdgeIds: [],
      focusedNodeId: "image-1",
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        {
          id: "image-1",
          kind: "image",
          title: "Source image",
          eyebrow: "Image",
          status: "success",
          position: { x: 0, y: 0 },
          prompt: "",
          model: "gpt-image-2-2k",
          imageSummary: {
            hasImage: true,
            hasUsableImage: true,
            usableImage: {
              source: "artifact",
              imageUrl: sourceImageUrl,
            },
          },
          referenceCount: 0,
          references: [],
        },
      ],
      edges: [],
    },
    conversation: [],
    options: {
      visualTaskContextPack: {
        userMessage: "what is in this image?",
        messageImages: [],
        selectedImages: [selectedImage],
        currentImageCandidates: [
          {
            ...selectedImage,
            priority: 110,
            reason: "Selected image for image question smoke.",
          },
        ],
        recentVisualBriefTasks: [],
        capabilities: {
          canUseMaskEdit: false,
          canUseInPlaceEdit: false,
          overwritesExistingImage: false,
          executionMode: "controlled_regenerate_new_node",
        },
      },
    },
  });

  smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE_RESULT__ = {
    ok: true,
    blockedFetches,
    response,
    state: smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE__?.getState?.(),
  };
}

runSmoke().catch((error) => {
  smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE_RESULT__ = {
    ok: false,
    blockedFetches,
    error: error instanceof Error ? error.message : String(error),
    state: smokeWindow.__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE__?.getState?.(),
  };
});
`;

const htmlSource = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Minflow Tauri Workflow Agent Image Question Smoke</title>
  </head>
  <body>
    <script type="module" src="/workflow-agent-image-question-entry.ts"></script>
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
  await page.waitForFunction(() => Boolean(window.__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE_RESULT__), null, {
    timeout: 30_000,
  });
  const result = await page.evaluate(() => window.__MINFLOW_TAURI_WORKFLOW_AGENT_IMAGE_QUESTION_SMOKE_RESULT__);

  assert(result?.ok === true, `Workflow Agent image question smoke failed: ${result?.error ?? "unknown error"}`);
  assert(Array.isArray(result.blockedFetches) && result.blockedFetches.length === 0, "Desktop image question must not fetch Next media APIs.");
  assert(result.response?.assistantMessage?.content === "Desktop image question smoke answer.", "Desktop image question should return the mock visual reasoning answer.");
  assert(result.response?.assistantMessage?.imageQuestionContext?.status === "success", "Assistant message should persist successful image question context.");
  assert(Array.isArray(result.response?.patches) && result.response.patches.length === 0, "Image question smoke should not create canvas patches.");
  assert(Array.isArray(result.response?.toolCalls) && result.response.toolCalls.length === 0, "Image question smoke should not create tool calls.");
  assert(result.state?.mediaReads?.length === 1, "Desktop image question should read exactly one mediaRef.");
  assert(result.state.mediaReads[0].mediaRef === "assets/originals/source.png", "Desktop image question should read the selected asset mediaRef.");

  const serializedReasonInputs = JSON.stringify(result.state.reasonInputs ?? []);
  assert(serializedReasonInputs.includes("data:image/png;base64"), "Visual reasoning input should receive a data URL image payload.");
  assert(!serializedReasonInputs.includes("/api/asset-media/assets/originals/source.png"), "Visual reasoning input should not receive the local Next asset URL.");
  assert(pageErrors.length === 0, `Page errors during workflow Agent image question smoke:\\n${pageErrors.join("\\n")}`);

  console.log(
    [
      "Tauri Workflow Agent image question smoke passed:",
      `  probe=${pathToFileURL(probeRoot).href}`,
      `  reasoningCalls=${result.state.reasonInputs.length}`,
      `  mediaReads=${result.state.mediaReads.length}`,
      `  blockedApiFetches=${result.blockedFetches.length}`,
    ].join("\n")
  );
} finally {
  await browser.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}
