import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import net from "node:net";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const releaseExe = path.join(repoRoot, "src-tauri", "target", "release", "minflow.exe");
const referenceImageMode = process.argv.includes("--reference-image");
const selectedBridgeOperation = readCliValue("--bridge-operation=", "");
const bridgeOperationOnlyMode = Boolean(selectedBridgeOperation);
const bridgeOperationMatrixMode =
  process.argv.includes("--bridge-operation-matrix") || bridgeOperationOnlyMode;
const liveAspectRatio = readCliValue("--aspect-ratio=", "1:1");
const liveResolution = readCliValue("--resolution=", "2k");
const expectedOutputSize = readCliValue("--expected-output-size=", "");
const liveProviderProtocol = readCliValue(
  "--provider-protocol=",
  String(process.env.MINFLOW_LIVE_PROVIDER_PROTOCOL ?? "").trim() || "openai",
);
const smokeRoot = path.join(
  repoRoot,
  ".codex-runlogs",
  referenceImageMode ? "tauri-release-reference-ui-live-smoke" : "tauri-release-ui-live-smoke",
);
const runRoot = path.join(smokeRoot, `run-${Date.now()}`);
const roamingRoot = path.join(runRoot, "Roaming");
const localAppDataRoot = path.join(runRoot, "Local");
const appDataRoot = path.join(roamingRoot, "MinflowTauriSpike");
const settingsPath = path.join(appDataRoot, "settings", "api-settings.json");
const projectId = referenceImageMode ? "release-reference-ui-live-project" : "release-ui-live-project";
const projectName = referenceImageMode ? "Release Reference UI Live Smoke" : "Release UI Live Smoke";
const providerId = referenceImageMode ? "release-reference-ui-live-provider" : "release-ui-live-provider";
const targetImageNodeId = referenceImageMode ? "image-reference-ui-live-target" : "image-release-ui-live";
const referenceSourceNodeId = "image-reference-ui-live-source";
const referenceArtifactId = "artifact-reference-ui-live-source";
const referenceMediaRef = "assets/originals/reference-ui-live-source.png";
const referenceFilePath = path.join(appDataRoot, ...referenceMediaRef.split("/"));
const referenceImageWidth = 512;
const referenceImageHeight = 512;
const projectPath = path.join(appDataRoot, "projects", `${projectId}.json`);
const requiredEnv = [
  "MINFLOW_LIVE_API_BASE",
  "MINFLOW_LIVE_API_KEY",
  "MINFLOW_LIVE_IMAGE_MODEL",
  "MINFLOW_LIVE_REASON_MODEL",
];
const keepRunRoot = process.argv.includes("--keep");

if (process.platform !== "win32") {
  throw new Error("Tauri release UI live smoke is Windows-only because it starts minflow.exe.");
}

for (const name of requiredEnv) {
  if (!String(process.env[name] ?? "").trim()) {
    throw new Error(`${name} is required for release UI live smoke validation.`);
  }
}

const liveApiBase = String(process.env.MINFLOW_LIVE_API_BASE).trim();
const liveApiKey = String(process.env.MINFLOW_LIVE_API_KEY).trim();
const liveImageModel = String(process.env.MINFLOW_LIVE_IMAGE_MODEL).trim();
const liveReasonModel = String(process.env.MINFLOW_LIVE_REASON_MODEL).trim();
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

assertFile(releaseExe, 5 * 1024 * 1024, "Tauri release executable");
prepareSeedData();
logStep("Seeded isolated desktop project and API settings");

const { chromium } = await loadPlaywright();
let browser = null;
let app = null;
let smokePassed = false;
let bridgeOperationMatrixResult = null;
let generationResult = null;

try {
  logStep("Launching final release EXE");
  app = await launchReleaseExe();
  logStep("Connecting to final EXE WebView2");
  browser = await connectToWebView(app.debugPort, app.getExitStatus);
  const page = await getFirstWebViewPage(browser);
  const consoleMessages = collectPageDiagnostics(page);

  logStep("Opening seeded project from ProjectHome");
  await openSeedProject(page);
  await assertCanvasReady(page);

  const fontFamily = await page
    .getByTestId("workflow-canvas-root")
    .evaluate((element) => getComputedStyle(element).fontFamily);
  assert(
    /Inter|PingFang|Microsoft YaHei|system-ui|sans-serif/i.test(fontFamily),
    `Desktop canvas font should use the web font stack, got: ${fontFamily}`,
  );
  assert(
    !/Times New Roman|Georgia|Cambria/i.test(fontFamily),
    `Desktop canvas should not fall back to a default serif font, got: ${fontFamily}`,
  );
  await assertDesktopCanvasTypography(page);

  if (!bridgeOperationOnlyMode) {
    logStep("Triggering real UI image generation");
    generationResult = await runUiGenerationFlow(page, app.pid);
    logStep("Verifying persisted generated media");
    await assertPersistedGeneratedMedia("initial generation");
  }

  if (bridgeOperationMatrixMode) {
    logStep("Running final EXE redraw/outpaint bridge operation matrix");
    bridgeOperationMatrixResult = await runBridgeOperationMatrix(
      page,
      app.pid,
      selectedBridgeOperation,
    );
    assertBridgeOperationMedia(bridgeOperationMatrixResult.operations, "initial bridge matrix");
  }

  logStep("Restarting final EXE for media restore check");
  await browser.close().catch(() => undefined);
  browser = null;
  await stopProcess(app.pid);
  app = null;

  app = await launchReleaseExe();
  browser = await connectToWebView(app.debugPort, app.getExitStatus);
  const restoredPage = await getFirstWebViewPage(browser);
  collectPageDiagnostics(restoredPage, consoleMessages);

  logStep("Reopening project after restart");
  await openSeedProject(restoredPage);
  await assertCanvasReady(restoredPage);
  if (!bridgeOperationOnlyMode) {
    logStep("Verifying generated image is visible after restart");
    await assertVisibleGeneratedImage(restoredPage, 60_000);
    await assertPersistedGeneratedMedia("restart restore");
  }
  if (bridgeOperationMatrixResult) {
    await assertBridgeMediaRefsResolvable(restoredPage, bridgeOperationMatrixResult.operations);
    assertBridgeOperationMedia(bridgeOperationMatrixResult.operations, "restart bridge matrix");
  }

  assert(
    consoleMessages.errors.length === 0,
    `Page errors during release UI live smoke:\n${consoleMessages.errors.join("\n")}`,
  );

  smokePassed = true;
  console.log("Tauri release UI live smoke passed:");
  console.log(`- executable: ${releaseExe}`);
  console.log(`- mode: ${referenceImageMode ? "reference-image" : "text-to-image"}`);
  console.log(`- font: ${fontFamily}`);
  console.log(`- imageModel: ${liveImageModel}`);
  console.log(`- providerProtocol: ${liveProviderProtocol}`);
  console.log(`- reasonModel: ${liveReasonModel}`);
  console.log(`- aspectRatio: ${liveAspectRatio}`);
  console.log(`- resolution: ${liveResolution}`);
  if (expectedOutputSize) console.log(`- expectedOutputSize: ${expectedOutputSize}`);
  if (generationResult) {
    console.log(`- framesDuringGeneration: ${generationResult.framesDuringGeneration}`);
    console.log(`- canvasPanDuringGeneration: ${generationResult.canvasPanChanged}`);
    console.log(`- responsivenessSamples: ${generationResult.responsiveness.samples}`);
    console.log(`- nonResponsiveSamples: ${generationResult.responsiveness.nonResponsiveSamples}`);
    console.log(
      `- maxConsecutiveNonResponsiveMs: ${generationResult.responsiveness.maxConsecutive * 500}`,
    );
    console.log(`- mediaRefs: ${generationResult.mediaRefs.join(", ")}`);
  }
  if (bridgeOperationMatrixResult) {
    console.log(`- bridgeFramesDuringOperations: ${bridgeOperationMatrixResult.framesDuringOperations}`);
    console.log(`- bridgeCanvasPanDuringOperations: ${bridgeOperationMatrixResult.canvasPanChanged}`);
    for (const operation of bridgeOperationMatrixResult.operations) {
      console.log(
        `- bridgeOperation: ${operation.name}, elapsedMs=${operation.elapsedMs}, dimensions=${operation.dimensions}, mediaRef=${operation.mediaRef}`,
      );
    }
  }
  console.log(`- warnings: ${consoleMessages.warnings.length}`);
  if (consoleMessages.warnings.length > 0) {
    console.log("- warningDetails:");
    for (const warning of consoleMessages.warnings.slice(0, 8)) {
      console.log(`  - ${warning}`);
    }
    if (consoleMessages.warnings.length > 8) {
      console.log(`  - ... ${consoleMessages.warnings.length - 8} more warning(s) omitted`);
    }
  }
} catch (error) {
  console.error(`Tauri release UI live smoke failed. Redacted isolated data was kept at: ${runRoot}`);
  throw error;
} finally {
  await browser?.close().catch(() => undefined);
  if (app?.pid) {
    await stopProcess(app.pid);
  }

  if (smokePassed && !keepRunRoot) {
    const removed = await removeRunRootWithRetries(runRoot);
    if (!removed) {
      redactSettingsFile();
      console.warn(`Tauri release UI live smoke passed, but cleanup was kept for inspection: ${runRoot}`);
    }
  } else {
    redactSettingsFile();
  }
}

function prepareSeedData() {
  mkdirSync(path.dirname(settingsPath), { recursive: true });
  mkdirSync(path.dirname(projectPath), { recursive: true });
  if (referenceImageMode) {
    const referenceImage = createReferencePngBuffer(referenceImageWidth, referenceImageHeight);
    mkdirSync(path.dirname(referenceFilePath), { recursive: true });
    writeFileSync(referenceFilePath, referenceImage);
  }
  writeJson(settingsPath, createLiveApiSettings());
  writeJson(projectPath, createSeedProject());
}

function logStep(message) {
  console.log(`[release-ui-live] ${message}`);
}

function readCliValue(prefix, fallback) {
  const argument = process.argv.find((value) => value.startsWith(prefix));
  const value = argument?.slice(prefix.length).trim();
  return value || fallback;
}

function createLiveApiSettings() {
  return {
    version: 1,
    global: {
      baseUrl: "",
      apiKey: "",
    },
    selectedModelIds: {
      chat: "release-ui-live-chat",
      image: "release-ui-live-image",
      video: "",
    },
    models: {
      chat: {
        "release-ui-live-chat": {
          enabled: true,
          modelId: liveReasonModel,
          baseUrl: liveApiBase,
          apiKey: liveApiKey,
        },
      },
      image: {
        "release-ui-live-image": {
          enabled: true,
          modelId: liveImageModel,
          baseUrl: liveApiBase,
          apiKey: liveApiKey,
        },
      },
      video: {},
    },
    providers: [
      {
        id: providerId,
        name: "Release UI Live Provider",
        mark: "RL",
        enabled: true,
        primary: false,
        baseUrl: liveApiBase,
        protocol: liveProviderProtocol,
        keyLabel: "API Key",
        tags: ["Image", "Chat"],
        capabilities: ["image", "chat"],
        modelGroups: {
          chat: [liveReasonModel],
          image: [liveImageModel],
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
      [providerId]: {
        apiKey: liveApiKey,
        walletApiKey: "",
        accessKeyId: "",
        secretAccessKey: "",
      },
    },
    updatedAt: String(Date.now()),
  };
}

function createSeedProject() {
  const now = new Date().toISOString();
  const imageNode = createTargetImageNode(now);
  const nodes = referenceImageMode ? [createReferenceSourceNode(now), imageNode] : [imageNode];
  const edges = referenceImageMode
    ? [
        {
          id: `edge-${referenceSourceNodeId}-${targetImageNodeId}`,
          source: referenceSourceNodeId,
          sourceHandle: "right",
          target: targetImageNodeId,
          targetHandle: "left",
          type: "workflow",
          animated: false,
        },
      ]
    : [];
  const document = {
    version: 1,
    id: projectId,
    name: projectName,
    updatedAt: now,
    nodes,
    edges,
    canvasGroups: [],
    canvasAssetRefs: [],
    assets: referenceImageMode
      ? [
          {
            id: referenceArtifactId,
            kind: "image",
            sourceNodeId: referenceSourceNodeId,
            fileName: "reference-ui-live-source.png",
            width: referenceImageWidth,
            height: referenceImageHeight,
          },
        ]
      : [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  };

  return {
    meta: {
      id: projectId,
      name: projectName,
      createdAt: now,
      updatedAt: now,
    },
    document,
  };
}

function createTargetImageNode(now) {
  return {
    id: targetImageNodeId,
    type: "workflowNode",
    position: referenceImageMode ? { x: 700, y: 160 } : { x: 280, y: 150 },
    data: {
      kind: "image",
      title: "Image",
      eyebrow: "Image",
      status: "idle",
      params: {
        prompt: referenceImageMode
          ? "Use the referenced image as the product identity reference. Preserve the simple red square and blue circle composition, then place it on a clean white studio background. No text."
          : `A clean ${liveAspectRatio} desktop UI smoke test image for Minflow: a simple blue square on a white background, no text.`,
        model: liveImageModel,
        providerId,
        sourceImageUrl: "",
        sourceImageName: "",
        sourceImageArtifactId: "",
        sourceImageWidth: 0,
        sourceImageHeight: 0,
        aspectRatio: liveAspectRatio,
        quality: "high",
        resolution: liveResolution,
        cameraControl: false,
        panorama: false,
        multiplier: "1x",
        price: "0.586",
      },
      references: referenceImageMode
        ? [
            {
              id: `ref-${referenceSourceNodeId}-${targetImageNodeId}`,
              sourceNodeId: referenceSourceNodeId,
              sourceNodeKind: "image",
              title: "Reference Source",
              label: "Reference",
              imageName: "reference-ui-live-source.png",
              imageArtifactId: referenceArtifactId,
              createdAt: now,
            },
          ]
        : [],
      suggestions: [
        { icon: "image", label: "Image to image" },
        { icon: "film", label: "Image to video" },
        { icon: "swap", label: "Change background" },
        { icon: "film", label: "First-frame video" },
      ],
      inputs: [
        {
          id: "upstream",
          label: "Reference",
          kind: "any",
          multiple: true,
          required: false,
          sourceNodeIds: referenceImageMode ? [referenceSourceNodeId] : [],
        },
      ],
      outputs: [
        {
          id: "image",
          label: "Image result",
          kind: "image",
          artifactIds: [],
        },
      ],
      artifacts: [],
      history: [],
    },
  };
}

function createReferenceSourceNode(now) {
  const referenceSize = existsSync(referenceFilePath) ? statSync(referenceFilePath).size : undefined;
  return {
    id: referenceSourceNodeId,
    type: "workflowNode",
    position: { x: 240, y: 160 },
    data: {
      kind: "image",
      title: "Reference Source",
      eyebrow: "Image",
      status: "success",
      params: {
        prompt: "Reference source image for desktop image-to-image smoke.",
        model: liveImageModel,
        providerId,
        sourceKind: "asset",
        sourceId: referenceArtifactId,
        sourceLabel: "reference-ui-live-source.png",
        sourceImageUrl: "",
        sourceImageName: "reference-ui-live-source.png",
        sourceImageArtifactId: referenceArtifactId,
        sourceImageWidth: referenceImageWidth,
        sourceImageHeight: referenceImageHeight,
        aspectRatio: "1:1",
        quality: "high",
        resolution: "2k",
        cameraControl: false,
        panorama: false,
        multiplier: "1x",
        price: "0.586",
      },
      references: [],
      suggestions: [
        { icon: "image", label: "Image to image" },
        { icon: "film", label: "Image to video" },
        { icon: "swap", label: "Change background" },
        { icon: "film", label: "First-frame video" },
      ],
      inputs: [
        {
          id: "upstream",
          label: "Reference",
          kind: "any",
          multiple: true,
          required: false,
          sourceNodeIds: [],
        },
      ],
      outputs: [
        {
          id: "image",
          label: "Image result",
          kind: "image",
          artifactIds: [referenceArtifactId],
        },
      ],
      artifacts: [
        {
          id: referenceArtifactId,
          kind: "image",
          label: "reference-ui-live-source.png",
          createdAt: now,
          sourceNodeId: referenceSourceNodeId,
          sourceOutputId: "image",
          width: referenceImageWidth,
          height: referenceImageHeight,
          mimeType: "image/png",
          metadata: {
            storage: "asset-media",
            mediaRef: referenceMediaRef,
            thumbnailRef: referenceMediaRef,
            previewRef: referenceMediaRef,
            mimeType: "image/png",
            ...(referenceSize ? { sizeBytes: referenceSize } : {}),
          },
        },
      ],
      history: [
        {
          id: `run-${referenceSourceNodeId}-${Date.now()}`,
          status: "success",
          startedAt: now,
          completedAt: now,
          inputArtifactIds: [],
          outputArtifactIds: [referenceArtifactId],
          message: "Reference source seeded for desktop smoke.",
        },
      ],
    },
  };
}

function createReferencePngBuffer(width, height) {
  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const raw = Buffer.alloc((stride + 1) * height);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (stride + 1);
    raw[rowOffset] = 0;
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = rowOffset + 1 + x * bytesPerPixel;
      const inRedSquare = x >= 96 && x <= 270 && y >= 120 && y <= 300;
      const dx = x - 330;
      const dy = y - 270;
      const inBlueCircle = dx * dx + dy * dy <= 82 * 82;

      raw[pixelOffset] = inRedSquare ? 228 : inBlueCircle ? 38 : 248;
      raw[pixelOffset + 1] = inRedSquare ? 55 : inBlueCircle ? 118 : 250;
      raw[pixelOffset + 2] = inRedSquare ? 68 : inBlueCircle ? 255 : 252;
      raw[pixelOffset + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    signature,
    createPngChunk("IHDR", ihdr),
    createPngChunk("IDAT", deflateSync(raw)),
    createPngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createPngChunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) {
    value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

async function runUiGenerationFlow(page, pid) {
  await selectImageNode(page);
  const promptBar = page.locator(".mf-prompt-bar").first();
  await promptBar.waitFor({ state: "visible", timeout: 30_000 });

  const generateButton = promptBar.locator(".ml-auto button").last();
  await generateButton.waitFor({ state: "visible", timeout: 30_000 });
  await generateButton.evaluate((button) => {
    if (button instanceof HTMLButtonElement && button.disabled) {
      throw new Error("Generate button is disabled before release UI live smoke.");
    }
  });

  const responsiveness = createResponsivenessTracker();
  const monitor = startResponsivenessMonitor(pid, responsiveness);
  const mediaRefsBefore = collectPersistedMediaRefs();

  try {
    const result = await Promise.race([
      (async () => {
        await generateButton.click();
        await page.locator(".mf-node-running-overlay").first().waitFor({
          state: "visible",
          timeout: 30_000,
        });

        const framesDuringGeneration = await countAnimationFrames(page, 500);
        assert(
          framesDuringGeneration >= 6,
          `Canvas browser thread should keep rendering during live generation, frames=${framesDuringGeneration}.`,
        );

        const transformBefore = await readViewportTransform(page);
        await dragCanvasPane(page, -130, -52);
        const transformAfter = await readViewportTransform(page);
        assert(transformAfter !== transformBefore, "Canvas pane should remain pannable during live generation.");

        await waitForGeneratedImageOrPersistedFailure(page, 8 * 60_000);
        await page.locator(".mf-node-running-overlay").first().waitFor({
          state: "detached",
          timeout: 30_000,
        });
        const mediaRefsAfter = await waitForNewPersistedMediaRef(mediaRefsBefore, 60_000);

        return {
          framesDuringGeneration,
          canvasPanChanged: true,
          responsiveness,
          mediaRefs: mediaRefsAfter,
        };
      })(),
      monitor.promise,
    ]);
    return result;
  } finally {
    monitor.stop();
    await monitor.promise.catch(() => undefined);
  }
}

async function runBridgeOperationMatrix(page, pid, selectedOperation = "") {
  const responsiveness = createResponsivenessTracker();
  const monitor = startResponsivenessMonitor(pid, responsiveness);
  const operationPromise = page.evaluate(
    async ({ imageModel, operationProviderId, operationName }) => {
      const invoke = window.__TAURI_INTERNALS__?.invoke;
      if (typeof invoke !== "function") throw new Error("Tauri internal invoke is unavailable.");

      function createCanvasDataUrl(width, height, draw) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Unable to create bridge operation canvas.");
        context.clearRect(0, 0, width, height);
        draw(context);
        return canvas.toDataURL("image/png");
      }

      const squareSource = createCanvasDataUrl(1024, 1024, (context) => {
        context.fillStyle = "#2457d6";
        context.fillRect(0, 0, 1024, 1024);
      });
      const squareMask = createCanvasDataUrl(1024, 1024, (context) => {
        context.fillStyle = "rgba(0,0,0,1)";
        context.fillRect(0, 0, 1024, 1024);
        context.clearRect(256, 256, 512, 512);
      });
      const outpaintSource = createCanvasDataUrl(1024, 768, (context) => {
        context.fillStyle = "#2457d6";
        context.fillRect(128, 96, 768, 576);
      });
      const outpaintMask = createCanvasDataUrl(1024, 768, (context) => {
        context.fillStyle = "rgba(255,255,255,1)";
        context.fillRect(128, 96, 768, 576);
      });

      const allCases = [
        {
          name: "manual_redraw",
          input: {
            prompt: "Edit only the masked center into a clean red square.",
            ratio: "1:1",
            resolution: "1k",
            quality: "high",
            count: 1,
            imageUrls: [squareSource],
            maskDataUrl: squareMask,
            redrawProcessMode: "manual",
            lockUnmaskedPixels: false,
            editSize: "1024x1024",
            model: imageModel,
            providerId: operationProviderId,
          },
        },
        {
          name: "pixel_lock_redraw",
          input: {
            prompt: "Edit the masked center into a clean green square while preserving all unmasked pixels.",
            ratio: "1:1",
            resolution: "1k",
            quality: "high",
            count: 1,
            imageUrls: [squareSource],
            maskDataUrl: squareMask,
            redrawProcessMode: "auto",
            lockUnmaskedPixels: true,
            pixelLockSourceImageUrl: squareSource,
            editSize: "1024x1024",
            model: imageModel,
            providerId: operationProviderId,
          },
        },
        {
          name: "outpaint",
          input: {
            prompt: "Extend the transparent outer area naturally while preserving the blue center exactly.",
            ratio: "4:3",
            resolution: "1k",
            quality: "high",
            count: 1,
            imageUrls: [outpaintSource],
            maskDataUrl: outpaintMask,
            redrawProcessMode: "auto",
            lockUnmaskedPixels: true,
            pixelLockSourceImageUrl: outpaintSource,
            editSize: "1024x768",
            model: imageModel,
            providerId: operationProviderId,
          },
        },
      ];
      const cases = operationName
        ? allCases.filter((item) => item.name === operationName)
        : allCases;
      if (cases.length === 0) {
        throw new Error(`Unknown bridge operation: ${operationName}`);
      }

      const results = [];
      for (const item of cases) {
        const startedAt = performance.now();
        const result = await invoke("run_desktop_ai_image", { input: item.input });
        if (!result?.ok || !result.images?.[0]?.url) {
          throw new Error(`${item.name} failed: ${result?.error || "missing image result"}`);
        }
        const image = result.images[0];
        const stored = await invoke("store_desktop_asset_media_from_url", {
          input: {
            imageUrl: image.url,
            fileName: `release-bridge-${item.name}.png`,
            mimeType: "image/png",
          },
        });
        const metadata = image.metadata && typeof image.metadata === "object" ? image.metadata : {};
        results.push({
          name: item.name,
          elapsedMs: Math.round(performance.now() - startedAt),
          mediaRef: String(stored?.mediaRef || ""),
          sizeBytes: Number(stored?.sizeBytes || 0),
          metadata: {
            composeMode: typeof metadata.composeMode === "string" ? metadata.composeMode : "",
            redrawProcessMode:
              typeof metadata.redrawProcessMode === "string" ? metadata.redrawProcessMode : "",
            lockUnmaskedPixels: metadata.lockUnmaskedPixels === true,
            savedImageKind: typeof metadata.savedImageKind === "string" ? metadata.savedImageKind : "",
          },
        });
      }
      return results;
    },
    {
      imageModel: liveImageModel,
      operationProviderId: providerId,
      operationName: selectedOperation,
    },
  );

  try {
    const framesDuringOperations = await countAnimationFrames(page, 500);
    assert(
      framesDuringOperations >= 6,
      `Canvas browser thread should keep rendering during bridge operations, frames=${framesDuringOperations}.`,
    );
    const transformBefore = await readViewportTransform(page);
    await dragCanvasPane(page, -110, -44);
    const transformAfter = await readViewportTransform(page);
    assert(transformAfter !== transformBefore, "Canvas pane should remain pannable during bridge operations.");

    const operations = await Promise.race([operationPromise, monitor.promise]);
    return {
      framesDuringOperations,
      canvasPanChanged: true,
      responsiveness,
      operations,
    };
  } finally {
    monitor.stop();
    await monitor.promise.catch(() => undefined);
  }
}

function assertBridgeOperationMedia(operations, label) {
  const expectedDimensions = {
    manual_redraw: "1024x1024",
    pixel_lock_redraw: "1024x1024",
    outpaint: "1024x768",
  };
  const expectedCount = selectedBridgeOperation ? 1 : 3;
  assert(
    operations.length === expectedCount,
    `${label}: bridge matrix should return ${expectedCount} operation(s).`,
  );
  for (const operation of operations) {
    assert(operation.mediaRef.startsWith("assets/originals/"), `${label}: ${operation.name} should store an asset mediaRef.`);
    assert(operation.sizeBytes > 1024, `${label}: ${operation.name} stored image should be non-empty.`);
    operation.dimensions = readPngMediaDimensions(operation.mediaRef);
    assert(
      operation.dimensions === expectedDimensions[operation.name],
      `${label}: ${operation.name} should be ${expectedDimensions[operation.name]}, got ${operation.dimensions || "unknown"}.`,
    );
  }

  const manual = operations.find((operation) => operation.name === "manual_redraw");
  if (manual) {
    assert(
      manual.metadata.redrawProcessMode === "manual",
      `${label}: manual redraw metadata should keep manual mode.`,
    );
    assert(
      manual.metadata.savedImageKind === "raw_edit",
      `${label}: manual redraw should store the raw edit result.`,
    );
  }

  for (const name of ["pixel_lock_redraw", "outpaint"]) {
    const operation = operations.find((item) => item.name === name);
    if (!operation) continue;
    assert(
      operation.metadata.composeMode === "pixel_locked",
      `${label}: ${name} should use pixel-locked composition.`,
    );
    assert(
      operation.metadata.lockUnmaskedPixels === true,
      `${label}: ${name} should lock unmasked pixels.`,
    );
    assert(
      operation.metadata.savedImageKind === "composite",
      `${label}: ${name} should store the composite result.`,
    );
  }
}

async function assertBridgeMediaRefsResolvable(page, operations) {
  const mediaRefs = operations.map((operation) => operation.mediaRef);
  const resolved = await page.evaluate(
    async (refs) => window.__TAURI_INTERNALS__.invoke("resolve_desktop_media_refs", { input: { mediaRefs: refs } }),
    mediaRefs,
  );
  const resolvedRefs = new Set((Array.isArray(resolved) ? resolved : []).map((item) => item?.mediaRef));
  for (const mediaRef of mediaRefs) {
    assert(resolvedRefs.has(mediaRef), `Restart bridge matrix should resolve ${mediaRef}.`);
  }
}

async function openSeedProject(page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => undefined);

  if (await isCanvasVisible(page, 2_000)) {
    return;
  }

  await page.locator(".mf-project-home-surface").first().waitFor({
    state: "visible",
    timeout: 30_000,
  });

  const projectArticle = page.locator("article").filter({ hasText: projectName }).first();
  await projectArticle.waitFor({ state: "visible", timeout: 30_000 });
  await projectArticle.locator("button").first().click();
  await assertCanvasReady(page);
}

async function assertCanvasReady(page) {
  const canvasRoot = page.getByTestId("workflow-canvas-root");
  await canvasRoot.waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 30_000 });
  const rootBox = await canvasRoot.boundingBox();
  assert(rootBox && rootBox.width > 900 && rootBox.height > 520, "Workflow canvas root should fill the desktop viewport.");
}

async function selectImageNode(page) {
  const node = page.locator(`.react-flow__node[data-id="${targetImageNodeId}"]`).first();
  await node.waitFor({ state: "visible", timeout: 30_000 });
  await node.click({ position: { x: 80, y: 80 } });
}

async function assertVisibleGeneratedImage(page, timeoutMs) {
  await page.waitForFunction(
    (nodeId) => {
      const root = document.querySelector(`.react-flow__node[data-id="${nodeId}"]`) ?? document;
      return Array.from(root.querySelectorAll("img")).some((image) => {
        const img = image;
        const rect = img.getBoundingClientRect();
        return img.complete && img.naturalWidth > 1 && img.naturalHeight > 1 && rect.width > 20 && rect.height > 20;
      });
    },
    targetImageNodeId,
    { timeout: timeoutMs },
  );
}

async function waitForGeneratedImageOrPersistedFailure(page, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await hasVisibleGeneratedImage(page)) {
      return;
    }

    const failure = readPersistedImageNodeFailure();
    if (failure) {
      throw new Error(`Live image generation failed before a visible image appeared: ${failure}`);
    }

    await sleep(500);
  }

  throw new Error("Timed out waiting for generated image to become visible in the final EXE UI.");
}

async function hasVisibleGeneratedImage(page) {
  return await page.evaluate((nodeId) => {
    const root = document.querySelector(`.react-flow__node[data-id="${nodeId}"]`) ?? document;
    return Array.from(root.querySelectorAll("img")).some((image) => {
      const img = image;
      const rect = img.getBoundingClientRect();
      return img.complete && img.naturalWidth > 1 && img.naturalHeight > 1 && rect.width > 20 && rect.height > 20;
    });
  }, targetImageNodeId);
}

function readPersistedImageNodeFailure() {
  if (!existsSync(projectPath)) return null;

  try {
    const payload = readProjectPayload();
    const failedNode = payload.document?.nodes?.find?.((node) => node?.id === targetImageNodeId && node?.data?.status === "error");
    const message = failedNode?.data?.error?.message ?? failedNode?.data?.history?.findLast?.((entry) => entry?.status === "error")?.message;
    return typeof message === "string" && message.trim() ? message.trim() : failedNode ? "unknown image generation error" : null;
  } catch {
    return null;
  }
}

async function isCanvasVisible(page, timeoutMs) {
  try {
    await page.getByTestId("workflow-canvas-root").waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function countAnimationFrames(page, durationMs) {
  return await page.evaluate(
    (ms) =>
      new Promise((resolve) => {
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
      }),
    durationMs,
  );
}

async function readViewportTransform(page) {
  return await page
    .locator(".react-flow__viewport")
    .first()
    .evaluate((element) => getComputedStyle(element).transform);
}

async function dragCanvasPane(page, deltaX, deltaY) {
  const pane = page.locator(".react-flow__pane").first();
  const paneBox = await pane.boundingBox();
  assert(paneBox && paneBox.width > 500 && paneBox.height > 360, "Workflow canvas pane should be large enough to pan.");

  const dragStart = await findCanvasPaneDragStart(page);
  const startX = dragStart.x;
  const startY = dragStart.y;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 10 });
  await page.mouse.up();
}

async function findCanvasPaneDragStart(page) {
  const result = await page.evaluate(() => {
    const pane = document.querySelector(".react-flow__pane");
    if (!(pane instanceof HTMLElement)) {
      return { ok: false, reason: "missing-pane" };
    }

    const paneBox = pane.getBoundingClientRect();
    const candidates = [
      [0.76, 0.42],
      [0.58, 0.32],
      [0.36, 0.58],
      [0.84, 0.72],
      [0.28, 0.30],
      [0.50, 0.78],
    ];
    const blockedSelector = [
      ".react-flow__node",
      ".mf-prompt-bar",
      ".mf-agent-panel",
      ".mf-node-running-overlay",
      "button",
      "input",
      "textarea",
      "select",
      "[role='dialog']",
    ].join(",");
    const hits = [];

    for (const [ratioX, ratioY] of candidates) {
      const x = paneBox.left + paneBox.width * ratioX;
      const y = paneBox.top + paneBox.height * ratioY;
      const element = document.elementFromPoint(x, y);
      const descriptor = element
        ? `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${
            element.className ? `.${String(element.className).trim().replace(/\s+/g, ".")}` : ""
          }`
        : "null";
      hits.push(descriptor);
      if (!(element instanceof HTMLElement)) continue;
      if (element.closest(blockedSelector)) continue;
      if (element === pane || pane.contains(element) || element.closest(".react-flow")) {
        return { ok: true, x, y, hit: descriptor };
      }
    }

    return { ok: false, reason: `no-free-pane-point; hits=${hits.join(" | ")}` };
  });

  assert(result.ok, `Workflow canvas pane should expose a free drag point: ${result.reason ?? "unknown"}`);
  return result;
}

async function waitForNewPersistedMediaRef(previousRefs, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const nextRefs = collectPersistedMediaRefs();
    const newRefs = nextRefs.filter((ref) => !previousRefs.includes(ref));
    if (newRefs.length > 0) {
      for (const mediaRef of newRefs) {
        assertMediaRefFileExists(mediaRef);
      }
      return newRefs;
    }
    await sleep(500);
  }

  throw new Error("Timed out waiting for generated mediaRef to be persisted to the project file.");
}

async function assertPersistedGeneratedMedia(label) {
  const payload = readProjectPayload();
  const serialized = JSON.stringify(payload.document);
  assert(!serialized.includes("data:image/"), `${label}: saved project must not contain transient data URLs.`);
  assert(!serialized.includes(liveApiKey), `${label}: saved project must not contain the live API key.`);

  const refs = collectPersistedMediaRefs(payload);
  assert(refs.length > 0, `${label}: saved project should contain at least one persisted mediaRef.`);
  for (const mediaRef of refs) {
    assertMediaRefFileExists(mediaRef);
  }

  if (expectedOutputSize) {
    const matchingRef = refs.find((mediaRef) => {
      if (!mediaRef.startsWith("assets/originals/")) return false;
      const dimensions = readPngMediaDimensions(mediaRef);
      return dimensions === expectedOutputSize;
    });
    assert(
      matchingRef,
      `${label}: persisted generated PNG should match expected output size ${expectedOutputSize}.`,
    );
  }
}

function collectPersistedMediaRefs(payload = readProjectPayload()) {
  const refs = new Set();
  visitJson(payload.document, (value) => {
    if (typeof value === "string" && /^(assets|history)\/(originals|thumbnails)\//.test(value)) {
      refs.add(value.replace(/^\/+/, ""));
    }
  });
  return Array.from(refs).sort();
}

function assertMediaRefFileExists(mediaRef) {
  const parts = mediaRef.split(/[\\/]+/).filter(Boolean);
  const filePath = path.join(appDataRoot, ...parts);
  assertFile(filePath, 1024, `Generated media file for ${mediaRef}`);
}

function readPngMediaDimensions(mediaRef) {
  const parts = mediaRef.split(/[\\/]+/).filter(Boolean);
  const filePath = path.join(appDataRoot, ...parts);
  const buffer = readFileSync(filePath);
  const isPng =
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer.subarray(1, 4).toString("ascii") === "PNG";
  if (!isPng) return "";
  return `${buffer.readUInt32BE(16)}x${buffer.readUInt32BE(20)}`;
}

function readProjectPayload() {
  if (!existsSync(projectPath)) {
    throw new Error(`Seed project file is missing: ${projectPath}`);
  }
  return JSON.parse(readFileSync(projectPath, "utf8"));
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
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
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

function visitJson(value, visitor) {
  visitor(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      visitJson(item, visitor);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      visitJson(item, visitor);
    }
  }
}

async function launchReleaseExe() {
  const debugPort = await getFreePort();
  const child = spawn(releaseExe, [], {
    cwd: path.dirname(releaseExe),
    env: {
      ...process.env,
      APPDATA: roamingRoot,
      LOCALAPPDATA: localAppDataRoot,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
      WEBVIEW2_USER_DATA_FOLDER: path.join(localAppDataRoot, "WebView2UserData"),
    },
    windowsHide: false,
    stdio: "ignore",
  });

  let exitStatus = null;
  child.on("exit", (code, signal) => {
    exitStatus = { code, signal };
  });

  return {
    child,
    pid: child.pid,
    debugPort,
    getExitStatus: () => exitStatus,
  };
}

async function connectToWebView(debugPort, getExitStatus) {
  const httpEndpoint = `http://127.0.0.1:${debugPort}`;
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < 60_000) {
    const exitStatus = getExitStatus?.();
    if (exitStatus) {
      throw new Error(
        `minflow.exe exited before WebView2 CDP connected: code=${exitStatus.code}, signal=${exitStatus.signal}`,
      );
    }
    try {
      await readDevToolsVersion(debugPort);
      return await chromium.connectOverCDP(httpEndpoint, { timeout: 2_000 });
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }

  throw lastError ?? new Error(`Timed out connecting to WebView2 DevTools at ${httpEndpoint}.`);
}

async function getFirstWebViewPage(connectedBrowser) {
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    for (const context of connectedBrowser.contexts()) {
      const pages = context.pages();
      if (pages.length > 0) {
        const page = pages[0];
        await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => undefined);
        return page;
      }
    }
    await sleep(250);
  }

  throw new Error("Timed out waiting for the WebView2 page from the final EXE.");
}

function collectPageDiagnostics(page, existing = { warnings: [], errors: [] }) {
  page.on("console", (message) => {
    if (message.type() !== "error" && message.type() !== "warning") return;
    const text = sanitizeDiagnostic(message.text());
    const locationUrl = message.location().url;
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    if (
      message.type() === "error" &&
      text.includes("Failed to load resource") &&
      text.includes("403") &&
      (!locationUrl || locationUrl.includes("asset.localhost"))
    ) {
      existing.errors.push(`asset protocol 403: ${sanitizeDiagnostic(locationUrl)}`.slice(0, 900));
      return;
    }
    if (message.type() === "error") {
      existing.errors.push(`console: ${text}`.slice(0, 900));
    } else {
      existing.warnings.push(`console: ${text}`.slice(0, 900));
    }
  });
  page.on("pageerror", (error) => {
    const text = sanitizeDiagnostic(error.message);
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    existing.errors.push(`pageerror: ${text}`.slice(0, 900));
  });
  return existing;
}

function sanitizeDiagnostic(value) {
  return String(value).replaceAll(liveApiKey, "[redacted-api-key]");
}

function startResponsivenessMonitor(pid, tracker) {
  let stopped = false;
  const promise = (async () => {
    while (!stopped) {
      await assertWindowResponsive(pid, tracker);
      await sleep(500);
    }
  })();

  return {
    promise,
    stop() {
      stopped = true;
    },
  };
}

function createResponsivenessTracker() {
  return {
    samples: 0,
    nonResponsiveSamples: 0,
    consecutive: 0,
    maxConsecutive: 0,
  };
}

async function assertWindowResponsive(pid, tracker) {
  const state = await readWindowState(pid);
  if (!state?.exists) {
    throw new Error(`minflow.exe exited while the release UI live smoke was running: pid=${pid}`);
  }
  if (state.mainWindowTitle !== "Minflow") {
    return;
  }

  tracker.samples += 1;
  if (state.responding === false) {
    tracker.nonResponsiveSamples += 1;
    tracker.consecutive += 1;
    tracker.maxConsecutive = Math.max(tracker.maxConsecutive, tracker.consecutive);
    if (tracker.consecutive >= 10) {
      throw new Error(
        `Minflow window became unresponsive during UI-triggered live generation for at least ${
          tracker.consecutive * 500
        }ms.`,
      );
    }
    return;
  }

  tracker.consecutive = 0;
}

async function readWindowState(pid) {
  const command = [
    "$ErrorActionPreference = 'Stop';",
    `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue;`,
    "if ($null -eq $p) {",
    "  '{\"exists\":false}'",
    "} else {",
    "  [PSCustomObject]@{",
    "    exists = $true;",
    "    id = $p.Id;",
    "    processName = $p.ProcessName;",
    "    mainWindowTitle = $p.MainWindowTitle;",
    "    responding = $p.Responding",
    "  } | ConvertTo-Json -Compress",
    "}",
  ].join(" ");

  const output = await runPowerShell(command);
  const trimmed = output.trim();
  return trimmed ? JSON.parse(trimmed) : null;
}

async function stopProcess(pid) {
  if (!pid) {
    return;
  }

  try {
    await runPowerShell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`);
  } catch {
    // The process may already have exited.
  }
}

async function removeRunRootWithRetries(targetPath) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      rmSync(targetPath, { recursive: true, force: true });
      return true;
    } catch {
      await sleep(500);
    }
  }

  return false;
}

async function runPowerShell(command) {
  return new Promise((resolve, reject) => {
    const childProcess = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
      {
        cwd: repoRoot,
        windowsHide: true,
      },
    );

    let stdout = "";
    let stderr = "";
    childProcess.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    childProcess.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    childProcess.on("error", reject);
    childProcess.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }

      reject(new Error(`PowerShell exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

async function getFreePort() {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const port = 45_000 + Math.floor(Math.random() * 16_000);
    if (await canBindPort(port)) {
      return port;
    }
  }

  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (!address || typeof address === "string") {
          reject(new Error("Unable to reserve a local debug port."));
          return;
        }
        resolve(address.port);
      });
    });
  });
}

async function canBindPort(port) {
  return await new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}

async function readDevToolsVersion(debugPort) {
  const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
  if (!response.ok) {
    throw new Error(`WebView2 DevTools version probe returned HTTP ${response.status}.`);
  }
  return await response.json();
}

async function loadPlaywright() {
  try {
    requireFromScript.resolve("playwright");
    return await import("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-release-ui-live-smoke`.",
    );
  }
}

function redactSettingsFile() {
  if (!existsSync(settingsPath)) {
    return;
  }

  try {
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    visitJson(settings, (value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      for (const key of ["apiKey", "walletApiKey", "accessKeyId", "secretAccessKey"]) {
        if (typeof value[key] === "string" && value[key]) {
          value[key] = "[redacted]";
        }
      }
    });
    writeJson(settingsPath, settings);
  } catch {
    // Do not mask the original smoke failure with cleanup errors.
  }
}

function writeJson(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function assertFile(filePath, minimumSizeBytes, label) {
  if (!existsSync(filePath)) {
    throw new Error(`${label} is missing: ${filePath}`);
  }

  const stats = statSync(filePath);
  if (!stats.isFile()) {
    throw new Error(`${label} is not a file: ${filePath}`);
  }
  if (stats.size < minimumSizeBytes) {
    throw new Error(`${label} is unexpectedly small: ${stats.size} bytes`);
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
