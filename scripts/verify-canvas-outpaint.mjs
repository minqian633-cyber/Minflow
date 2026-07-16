import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import sharp from "sharp";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }
  return readFileSync(filePath, "utf8");
}

function loadTsModule(relativePath, requireMap = {}) {
  const source = read(relativePath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  const sandbox = {
    module: cjsModule,
    exports: cjsModule.exports,
    require: (id) => {
      if (id in requireMap) return requireMap[id];
      return require(id);
    },
    console,
    Buffer,
    Blob,
    FormData,
    URL,
    fetch,
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

function makeRequest(body, headers = {}) {
  const normalizedHeaders = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
  );
  return {
    headers: {
      get(key) {
        return normalizedHeaders[key.toLowerCase()] ?? null;
      },
    },
    async json() {
      return body;
    },
  };
}

function assertJsonEqual(actual, expected, message) {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected), message);
}

function bufferToDataUrl(buffer, mimeType = "image/png") {
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

function parseImageDataUrl(dataUrl) {
  const commaIndex = dataUrl.indexOf(",");
  const header = dataUrl.slice(0, commaIndex);
  const mimeType = /^data:([^;,]+)/i.exec(header)?.[1] ?? "image/png";
  return {
    buffer: Buffer.from(dataUrl.slice(commaIndex + 1), "base64"),
    mimeType,
  };
}

async function imageDataUrlInfo(dataUrl) {
  const { buffer } = parseImageDataUrl(dataUrl);
  const raw = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return raw;
}

function rgbaAt(raw, x, y) {
  const index = (y * raw.info.width + x) * 4;
  return Array.from(raw.data.slice(index, index + 4));
}

function alphaAt(raw, x, y) {
  return raw.data[(y * raw.info.width + x) * 4 + 3];
}

const geometry = loadTsModule("src/components/workflow/expand/expand-geometry.ts");
const imageDiagnostics = loadTsModule("src/lib/image-url-diagnostics.ts");
const imageOutpaint = loadTsModule("src/lib/ai/image-outpaint.ts");
const imageProfiles = loadTsModule("src/lib/api-settings-image-profiles.ts");

const providerCalls = [];
const providerCallKinds = [];
async function createMockProviderResult(input, kind) {
  providerCalls.push(input);
  providerCallKinds.push(kind);
  const [width, height] = String(input.size)
    .split("x")
    .map((value) => Number.parseInt(value, 10));
  const count = Math.min(Math.max(Number(input.count) || 1, 1), 4);
  const images = [];
  for (let index = 0; index < count; index += 1) {
    const buffer = await sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r: 20, g: 80, b: 240, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    images.push({ url: bufferToDataUrl(buffer) });
  }
  return { images, raw: { mocked: true, count, kind } };
}
const mockComfly = {
  async generateImageWithEdit(input) {
    return createMockProviderResult(input, "edit");
  },
  async generateImageWithChat(input) {
    return createMockProviderResult(input, "reference");
  },
};
const providerModule = loadTsModule("src/lib/ai/image-outpaint-provider.ts", {
  "@/lib/comfly": mockComfly,
  "@/lib/api-settings-image-profiles": imageProfiles,
});

const mockApiSettingsResolver = {
  async resolveApiSettingsRuntimeConfig(input) {
    const modelId = input.requestedModelId || "gpt-image-2";
    return {
      ok: true,
      source: input.providerId ? "provider" : "env",
      capability: "image",
      providerId: input.providerId,
      modelConfigId: input.modelConfigId,
      protocol: modelId.toLowerCase().includes("banana") ? "grsai_nano_banana" : "openai",
      modelId,
      baseUrl: "https://example.test/v1",
      apiKey: "test-only",
    };
  },
};

const storedOriginals = [];
const mockAssetMediaStore = {
  async storeAssetOriginal(buffer, mimeType) {
    const metadata = await sharp(buffer).metadata();
    const index = storedOriginals.length + 1;
    storedOriginals.push({ buffer, mimeType, metadata });
    return {
      mediaRef: `assets/originals/mock-outpaint-${index}.png`,
      url: `/api/asset-media/assets/originals/mock-outpaint-${index}.png`,
      previewUrl: `/api/asset-media/assets/originals/mock-outpaint-${index}.png`,
      mimeType,
      width: metadata.width,
      height: metadata.height,
      sizeBytes: buffer.length,
    };
  },
};
const route = loadTsModule("src/app/api/ai/outpaint/route.ts", {
  "next/server": {
    NextResponse: {
      json(body, init = {}) {
        return {
          body,
          init,
          status: init.status ?? 200,
          async json() {
            return body;
          },
        };
      },
    },
  },
  "@/lib/image-url-diagnostics": imageDiagnostics,
  "@/lib/api-settings-resolver": mockApiSettingsResolver,
  "@/lib/asset-media-store": mockAssetMediaStore,
  "@/lib/ai/image-outpaint": imageOutpaint,
  "@/lib/ai/image-outpaint-provider": providerModule,
});

const sourceRect = geometry.createSourceExpandRect({ width: 240, height: 360 });
const squareRect = geometry.computePresetExpandRect(sourceRect, "1:1", { width: 800, height: 1200 });
assert.equal(squareRect.width, squareRect.height, "1:1 preset should produce a square target");
assert(squareRect.x <= sourceRect.x, "preset target should include source left edge");
assert(squareRect.y <= sourceRect.y, "preset target should include source top edge");
assert(squareRect.x + squareRect.width >= sourceRect.x + sourceRect.width, "preset target should include source right edge");
assert(squareRect.y + squareRect.height >= sourceRect.y + sourceRect.height, "preset target should include source bottom edge");

const wideRect = geometry.computePresetExpandRect(sourceRect, "16:9", { width: 800, height: 1200 });
assert(Math.abs(wideRect.width / wideRect.height - 16 / 9) < 0.02, "16:9 preset should be close to 16:9");

const tallRect = geometry.computePresetExpandRect(sourceRect, "9:16", { width: 800, height: 1200 });
assert(Math.abs(tallRect.width / tallRect.height - 9 / 16) < 0.02, "9:16 preset should be close to 9:16");

const draggedRect = geometry.resizeExpandRectFromHandle(sourceRect, sourceRect, "right", { x: 80, y: 0 });
assert.equal(draggedRect.width, 320, "right handle drag should expand width");
assertJsonEqual(geometry.getExpandMargins(sourceRect, draggedRect), { left: 0, top: 0, right: 80, bottom: 0 });

const attemptedShrink = geometry.resizeExpandRectFromHandle(sourceRect, sourceRect, "right", { x: -80, y: 0 });
assert.equal(attemptedShrink.width, sourceRect.width, "target rect must not shrink below source width");

const dryRun = imageOutpaint.createOutpaintDryRunResult({
  sourceNaturalWidth: 1000,
  sourceNaturalHeight: 500,
  sourceCanvasRect: { x: 0, y: 0, width: 200, height: 100 },
  targetCanvasRect: { x: -40, y: -10, width: 300, height: 140 },
  marginsCanvas: { left: 40, top: 10, right: 60, bottom: 30 },
});
assert.equal(dryRun.outpaintStrategy, "single_global_outpaint", "dry-run should use one global target canvas");
assert.equal(dryRun.dryRun, true, "outpaint helper should return a dry-run result");
assertJsonEqual(dryRun.marginsPixels, { left: 200, top: 50, right: 300, bottom: 150 });
assertJsonEqual(dryRun.targetImage, { width: 1500, height: 700 });
assertJsonEqual(dryRun.imagePlacement, { x: 200, y: 50, width: 1000, height: 500 });
assert.equal(dryRun.maskSummary.width, 1500, "mask summary width should match target image");
assert.equal(dryRun.maskSummary.height, 700, "mask summary height should match target image");
assert.equal(dryRun.maskSummary.editableRegionCount, 1, "all expanded sides should be represented as one combined mask");
assertJsonEqual(dryRun.maskSummary.editableBounds, { x: 0, y: 0, width: 1500, height: 700 });

const horizontalDryRun = imageOutpaint.createOutpaintDryRunResult({
  sourceNaturalWidth: 1000,
  sourceNaturalHeight: 500,
  sourceCanvasRect: { x: 0, y: 0, width: 200, height: 100 },
  targetCanvasRect: { x: -40, y: 0, width: 300, height: 100 },
  marginsCanvas: { left: 40, top: 0, right: 60, bottom: 0 },
});
assert.equal(horizontalDryRun.maskSummary.editableRegionCount, 1, "left and right expansion should stay one mask");
assertJsonEqual(horizontalDryRun.maskSummary.editableBounds, { x: 0, y: 0, width: 1500, height: 500 });

assert.throws(
  () =>
    imageOutpaint.createOutpaintDryRunResult({
      sourceNaturalWidth: 1000,
      sourceNaturalHeight: 500,
      sourceCanvasRect: { x: 0, y: 0, width: 200, height: 100 },
      targetCanvasRect: { x: 10, y: 0, width: 190, height: 100 },
      marginsCanvas: { left: 0, top: 0, right: 0, bottom: 0 },
    }),
  /完整包含原图区域/,
  "target rect smaller than the source should be rejected"
);

const sourceImageBuffer = await sharp({
  create: {
    width: 100,
    height: 80,
    channels: 4,
    background: { r: 240, g: 20, b: 20, alpha: 1 },
  },
})
  .png()
  .toBuffer();
const sourceImageDataUrl = bufferToDataUrl(sourceImageBuffer);

const validRouteBody = {
  sourceNodeId: "node-image-1",
  sourceImageUrl: sourceImageDataUrl,
  sourceNaturalWidth: 100,
  sourceNaturalHeight: 80,
  sourceCanvasRect: { x: 0, y: 0, width: 200, height: 160 },
  targetCanvasRect: { x: -20, y: -10, width: 250, height: 210 },
  marginsCanvas: { left: 20, top: 10, right: 30, bottom: 40 },
  aspectRatioPreset: "custom",
  model: "gpt-image-2",
  resolution: "2k",
  count: 3,
};

const routeDryRunResponse = await route.POST(makeRequest({ ...validRouteBody, dryRun: true }, { host: "127.0.0.1:3020" }));
assert.equal(routeDryRunResponse.status, 200, "outpaint route dry-run should succeed");
assert.equal(routeDryRunResponse.body.dryRun, true);
assert.equal(providerCalls.length, 0, "dry-run should not call the provider");

const routeResponse = await route.POST(makeRequest({ ...validRouteBody, dryRun: false }, { host: "127.0.0.1:3020" }));
assert.equal(routeResponse.status, 200, "outpaint route real branch should succeed with mocked provider");
assert.equal(routeResponse.body.dryRun, false);
assert.equal(routeResponse.body.outpaintStrategy, "single_global_outpaint");
assert.equal(routeResponse.body.images.length, 3, "count=3 should return three images");
assert.equal(providerCalls.length, 1, "provider should receive one global outpaint request");
assert.equal(providerCallKinds[0], "edit", "GPT outpaint should use the native mask edit protocol");
assert.equal(providerCalls[0].count, 3, "provider should receive the requested count");
assert.equal(providerCalls[0].imageUrls.length, 1, "provider should receive one target canvas image");
assert(providerCalls[0].maskDataUrl, "provider should receive one combined mask");

const providerImage = await imageDataUrlInfo(providerCalls[0].imageUrls[0]);
const providerMask = await imageDataUrlInfo(providerCalls[0].maskDataUrl);
assert.equal(providerImage.info.width, 128, "real provider target canvas width should be aligned to provider granularity");
assert.equal(providerImage.info.height, 112, "real provider target canvas height should be aligned to provider granularity");
assert.equal(providerImage.info.width % imageOutpaint.OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX, 0, "provider width should be divisible by the outpaint granularity");
assert.equal(providerImage.info.height % imageOutpaint.OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX, 0, "provider height should be divisible by the outpaint granularity");
assert.equal(providerMask.info.width, providerImage.info.width, "mask width should match target canvas");
assert.equal(providerMask.info.height, providerImage.info.height, "mask height should match target canvas");
assert.equal(alphaAt(providerMask, 0, 0), 0, "expanded area should be transparent/editable in the combined mask");
assert.equal(alphaAt(providerMask, 60, 45), 255, "source center should be opaque/preserved in the combined mask");
assertJsonEqual(routeResponse.body.images[0].sourceRectInOutput, { x: 10, y: 5, width: 100, height: 80 });
assertJsonEqual(routeResponse.body.images[0].metadata.marginsPixels, { left: 10, top: 5, right: 18, bottom: 27 });
assertJsonEqual(routeResponse.body.images[0].metadata.targetImage, { width: 128, height: 112 });
assert.equal(storedOriginals.length, 3, "real branch should save each post-processed result");

const output = await sharp(storedOriginals[0].buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
assert.deepEqual(rgbaAt(output, 60, 45), [240, 20, 20, 255], "source center should be pixel-locked after postprocess");
assert.deepEqual(rgbaAt(output, 2, 2), [20, 80, 240, 255], "expanded area should come from provider result");
const seamPixel = rgbaAt(output, 10, 45);
assert.notDeepEqual(seamPixel, [240, 20, 20, 255], "feather should blend the immediate source edge");
assert.notDeepEqual(seamPixel, [20, 80, 240, 255], "feather should not erase the source edge entirely");
assert(routeResponse.body.images[0].metadata.featherRadius > 0, "feather radius should be recorded");
assert(routeResponse.body.images[0].metadata.featherRadius < 40, "feather radius should not cover the full source interior");

const bananaCallIndex = providerCalls.length;
const bananaRouteResponse = await route.POST(
  makeRequest(
    {
      ...validRouteBody,
      model: "nano banana pro",
      providerId: "banana-provider",
      count: 1,
      dryRun: false,
    },
    { host: "127.0.0.1:3020" }
  )
);
assert.equal(bananaRouteResponse.status, 200, "Banana outpaint should use its reference-image protocol");
assert.equal(providerCallKinds[bananaCallIndex], "reference", "Banana outpaint should not use the GPT mask endpoint");
assert.equal(providerCalls[bananaCallIndex].maskDataUrl, undefined, "Banana outpaint should not send an unsupported provider mask");
assert.equal(providerCalls[bananaCallIndex].imageUrls.length, 1, "Banana outpaint should receive the prepared target canvas as a reference image");
assert.equal(providerCalls[bananaCallIndex].runtimeConfig.providerId, "banana-provider", "outpaint should preserve provider routing");
assert.equal(bananaRouteResponse.body.images[0].metadata.providerId, "banana-provider", "outpaint metadata should preserve provider id");

const blobResponse = await route.POST(
  makeRequest({ ...validRouteBody, sourceImageUrl: "blob:http://127.0.0.1:3020/temporary", dryRun: false })
);
assert.equal(blobResponse.status, 400, "outpaint route should reject blob URLs");

const smallerTargetResponse = await route.POST(
  makeRequest({
    ...validRouteBody,
    targetCanvasRect: { x: 0, y: 0, width: 120, height: 100 },
    marginsCanvas: { left: 0, top: 0, right: 0, bottom: 0 },
    dryRun: false,
  })
);
assert.equal(smallerTargetResponse.status, 400, "outpaint route should reject target rects that do not contain the source");

const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const nodeEventListenersSource = read("src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts");
const outpaintRunnerSource = read("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");
const outpaintExecutorSource = read("src/components/workflow/expand/outpaint-command-executor.ts");
const outpaintClientSource = read("src/components/workflow/expand/outpaint-api-client.ts");
const outpaintFrontendExecutionSource = `${workflowCanvasSource}\n${outpaintRunnerSource}\n${outpaintExecutorSource}`;
const outpaintFetchCount = (outpaintFrontendExecutionSource.match(/fetch\("\/api\/ai\/outpaint"/g) ?? []).length;
assert.equal(outpaintFetchCount, 0, "frontend runner/executor should not call the outpaint route directly");
assert(outpaintClientSource.includes('fetch("/api/ai/outpaint"'), "outpaint client should keep the Web route fallback");
assert(outpaintClientSource.includes("requestAiImageForWorkflow"), "outpaint client should use the desktop AI image bridge");
assert(outpaintClientSource.includes("pixelLockSourceImageUrl"), "desktop outpaint should pixel-lock the source area");
assert(outpaintClientSource.includes("editSize"), "desktop outpaint should request the aligned target edit size");
assert(read("src/components/workflow/expand/ImageExpandOverlay.tsx").includes("useApiSettingsModelOptions"), "outpaint model selector should use shared image model options");
assert(read("src/components/workflow/expand/ImageExpandOverlay.tsx").includes("providerId: option.providerId"), "outpaint model selector should preserve provider routing");
assert(outpaintExecutorSource.includes("sourceNaturalWidth"), "frontend executor request should include source natural width");
assert(outpaintExecutorSource.includes("sourceNaturalHeight"), "frontend executor request should include source natural height");
assert(outpaintExecutorSource.includes("targetCanvasRect: input.targetFrameRect"), "frontend executor should submit one target rect");
assert(outpaintExecutorSource.includes("dryRun: false"), "frontend executor should submit real outpaint requests");
assert(outpaintExecutorSource.includes("requestOutpaintForWorkflow"), "frontend executor should delegate request transport to the outpaint client");
assert(outpaintExecutorSource.includes('visualOperation: "outpaint"'), "frontend executor result node should record outpaint operation");
assert(outpaintExecutorSource.includes("sourceRectInOutput"), "frontend executor result node should keep source rect metadata");
assert(outpaintRunnerSource.includes("applyCanvasStateChange("), "frontend outpaint node creation should enter canvas history");
assert(!outpaintFrontendExecutionSource.includes("sourceCanvasSize: input.sourceFrameSize"), "frontend should not use the old sourceCanvasSize-only request");

const expandSubmitStart = nodeEventListenersSource.indexOf("const handleNodeImageExpandSubmit = (event: Event) => {");
const expandSubmitEnd = nodeEventListenersSource.indexOf("window.addEventListener(NODE_IMAGE_EXPAND_EXIT_EVENT", expandSubmitStart);
assert(expandSubmitStart > 0 && expandSubmitEnd > expandSubmitStart, "node event listeners should have an isolated expand submit handler");
const expandSubmitSource = nodeEventListenersSource.slice(expandSubmitStart, expandSubmitEnd);
const expandRunIndex = expandSubmitSource.indexOf("void runImageExpand({");
assert(expandRunIndex > 0, "expand submit should call runImageExpand");
assert(
  !expandSubmitSource.slice(0, expandRunIndex).includes("setActiveExpandNodeId"),
  "expand submit should not close the expand overlay before the operation completes"
);
assert(
  expandSubmitSource.slice(expandRunIndex).includes("setActiveExpandNodeId"),
  "expand submit should close the expand overlay after successful completion"
);

const routeSource = read("src/app/api/ai/outpaint/route.ts");
assert(routeSource.includes('trimmed.startsWith("blob:")'), "outpaint API should reject blob URLs");
assert(routeSource.includes("prepareOutpaintEdit"), "outpaint API should prepare one global target canvas and mask");
assert(routeSource.includes("runOutpaintProvider"), "outpaint API should call the outpaint provider adapter");
assert(routeSource.includes("composeOutpaintResult"), "outpaint API should post-process provider results");
assert(routeSource.includes("storeAssetOriginal"), "outpaint API should save results before returning URLs");

const providerSource = read("src/lib/ai/image-outpaint-provider.ts");
assert(providerSource.includes("generateImageWithEdit"), "outpaint provider should reuse image edit provider");
assert(providerSource.includes("maskDataUrl"), "outpaint provider should pass a mask to image edit");

const unsupportedSideTaskTerms = ["leftOutpaintTask", "rightOutpaintTask", "sideRequests", "sideTasks"];
for (const term of unsupportedSideTaskTerms) {
  assert(!workflowCanvasSource.includes(term), `frontend should not use split side task term: ${term}`);
  assert(!routeSource.includes(term), `route should not use split side task term: ${term}`);
  assert(!providerSource.includes(term), `provider should not use split side task term: ${term}`);
}

console.log("canvas outpaint global execution verification passed");
