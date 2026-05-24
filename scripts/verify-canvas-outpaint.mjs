import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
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
    URL,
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

const geometry = loadTsModule("src/components/workflow/expand/expand-geometry.ts");
const imageDiagnostics = loadTsModule("src/lib/image-url-diagnostics.ts");
const imageOutpaint = loadTsModule("src/lib/ai/image-outpaint.ts");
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
  "@/lib/ai/image-outpaint": imageOutpaint,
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

const validRouteBody = {
  sourceNodeId: "node-image-1",
  sourceImageUrl: "data:image/png;base64,AAAA",
  sourceNaturalWidth: 1000,
  sourceNaturalHeight: 500,
  sourceCanvasRect: { x: 0, y: 0, width: 200, height: 100 },
  targetCanvasRect: { x: -40, y: -10, width: 300, height: 140 },
  marginsCanvas: { left: 40, top: 10, right: 60, bottom: 30 },
  aspectRatioPreset: "custom",
  model: "gpt-image-2",
  resolution: "2k",
  count: 3,
  dryRun: true,
};

const routeResponse = await route.POST(makeRequest(validRouteBody, { host: "127.0.0.1:3020" }));
assert.equal(routeResponse.status, 200, "outpaint route dry-run should succeed");
assert.equal(routeResponse.body.outpaintStrategy, "single_global_outpaint");
assert.equal(routeResponse.body.maskSummary.editableRegionCount, 1);
assertJsonEqual(routeResponse.body.marginsPixels, { left: 200, top: 50, right: 300, bottom: 150 });
assertJsonEqual(routeResponse.body.targetImage, { width: 1500, height: 700 });
assertJsonEqual(routeResponse.body.imagePlacement, { x: 200, y: 50, width: 1000, height: 500 });
assert.equal(routeResponse.body.metadata.count, 3);

const blobResponse = await route.POST(
  makeRequest({ ...validRouteBody, sourceImageUrl: "blob:http://127.0.0.1:3020/temporary" })
);
assert.equal(blobResponse.status, 400, "outpaint route should reject blob URLs");

const smallerTargetResponse = await route.POST(
  makeRequest({
    ...validRouteBody,
    targetCanvasRect: { x: 0, y: 0, width: 120, height: 100 },
    marginsCanvas: { left: 0, top: 0, right: 0, bottom: 0 },
  })
);
assert.equal(smallerTargetResponse.status, 400, "outpaint route should reject target rects that do not contain the source");

const nonDryRunResponse = await route.POST(makeRequest({ ...validRouteBody, dryRun: false }));
assert.equal(nonDryRunResponse.status, 501, "phase 1 route should not call a real provider");

const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const outpaintFetchCount = (workflowCanvasSource.match(/fetch\("\/api\/ai\/outpaint"/g) ?? []).length;
assert.equal(outpaintFetchCount, 1, "frontend should submit exactly one outpaint request");
assert(workflowCanvasSource.includes("sourceNaturalWidth"), "frontend request should include source natural width");
assert(workflowCanvasSource.includes("sourceNaturalHeight"), "frontend request should include source natural height");
assert(workflowCanvasSource.includes("targetCanvasRect: input.targetFrameRect"), "frontend should submit one target rect");
assert(workflowCanvasSource.includes("dryRun: true"), "frontend should submit phase 1 dry-run requests");
assert(!workflowCanvasSource.includes("sourceCanvasSize: input.sourceFrameSize"), "frontend should not use the old sourceCanvasSize-only request");

const routeSource = read("src/app/api/ai/outpaint/route.ts");
assert(routeSource.includes('trimmed.startsWith("blob:")'), "outpaint API should reject blob URLs");
assert(routeSource.includes("createOutpaintDryRunResult"), "outpaint API should use the dry-run geometry helper");
assert(!routeSource.includes("generateImageWithEdit"), "phase 1 route must not call the image edit provider");
assert(!routeSource.includes("prepareOutpaintEdit"), "phase 1 route must not prepare real edit images");
assert(!routeSource.includes("composeOutpaintResult"), "phase 1 route must not post-process real generated images");

const unsupportedSideTaskTerms = ["leftOutpaintTask", "rightOutpaintTask", "sideRequests", "sideTasks"];
for (const term of unsupportedSideTaskTerms) {
  assert(!workflowCanvasSource.includes(term), `frontend should not use split side task term: ${term}`);
  assert(!routeSource.includes(term), `route should not use split side task term: ${term}`);
}

console.log("canvas outpaint dry-run verification passed");
