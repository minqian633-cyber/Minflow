import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import { File as BufferFile } from "node:buffer";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);
const FileCtor = globalThis.File ?? BufferFile;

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
    File: FileCtor,
    FormData,
    URL,
    fetch,
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

function assertIncludes(source, needle, message) {
  assert(source.includes(needle), message);
}

function assertNotIncludes(source, needle, message) {
  assert(!source.includes(needle), message);
}

function makeImageNode(params = {}, artifacts = []) {
  return {
    id: "node-image-1",
    type: "workflowNode",
    position: { x: 0, y: 0 },
    data: {
      kind: "image",
      title: "Image",
      eyebrow: "Image",
      suggestions: [],
      references: [],
      inputs: [],
      outputs: [{ id: "image", label: "Image", kind: "image", artifactIds: [] }],
      artifacts,
      history: [],
      status: "success",
      params: {
        prompt: "",
        model: "gpt-image-2",
        aspectRatio: "1:1",
        quality: "high",
        resolution: "2k",
        cameraControl: false,
        panorama: false,
        multiplier: "1x",
        price: "",
        ...params,
      },
    },
  };
}

const canvasAssets = loadTsModule("src/components/workflow/canvas-assets.ts");
const desktopStableSourceCalls = [];
let desktopAssetStorageEnabled = false;
const workflowImageSource = loadTsModule("src/components/workflow/workflow-image-source.ts", {
  "./canvas-assets": canvasAssets,
  "./desktop-asset-storage": {
    canUseDesktopAssetStorage() {
      return desktopAssetStorageEnabled;
    },
    async storeDesktopWorkflowImageSource(blob, fileName, mimeType) {
      desktopStableSourceCalls.push({ blob, fileName, mimeType });
      return {
        imageUrl: "blob:desktop-stable-source",
        mimeType,
        sizeBytes: blob.size,
        mediaRef: "assets/originals/desktop-stable-source.png",
      };
    },
  },
  "./workflow-storage": {
    async getWorkflowAsset() {
      return null;
    },
  },
});

const stableUrl = "/api/asset-media/assets/originals/stable.png";
const stableNode = makeImageNode(
  {
    sourceImageUrl: stableUrl,
    sourceImageName: "stable.png",
    sourceImageArtifactId: "artifact-stable",
    sourceImageWidth: 320,
    sourceImageHeight: 240,
  },
  [{ id: "artifact-stable", kind: "image", label: "stable.png", createdAt: "now", url: stableUrl, width: 320, height: 240 }]
);
let stableUploadCalls = 0;
const stableResult = await workflowImageSource.ensureWorkflowImageStableSourceUrl(stableNode, {
  async uploadStableSource() {
    stableUploadCalls += 1;
    throw new Error("stable image should not upload");
  },
});
assert.equal(stableResult.imageUrl, stableUrl, "existing stable source URL should be returned directly");
assert.equal(stableUploadCalls, 0, "existing stable source URL should not be uploaded again");
assert.equal(stableResult.changed, false, "already stable node should not require a patch");

const sourceBlob = new Blob([Buffer.from("artifact-image")], { type: "image/png" });
let artifactUploadCalls = 0;
const artifactNode = makeImageNode(
  {
    sourceImageUrl: "blob:http://127.0.0.1:3020/source",
    sourceImageArtifactId: "workflow-upload-1",
  },
  [
    {
      id: "workflow-upload-1",
      kind: "image",
      label: "product.png",
      createdAt: "now",
      url: "blob:http://127.0.0.1:3020/source",
      width: 800,
      height: 600,
    },
  ]
);
const artifactResult = await workflowImageSource.ensureWorkflowImageStableSourceUrl(artifactNode, {
  async getAsset(id) {
    assert.equal(id, "workflow-upload-1", "sourceImageArtifactId should be used to read IndexedDB asset");
    return {
      id,
      kind: "image",
      blob: sourceBlob,
      mimeType: "image/png",
      fileName: "product.png",
      width: 800,
      height: 600,
      source: "upload",
      createdAt: "now",
      updatedAt: "now",
    };
  },
  async uploadStableSource(input) {
    artifactUploadCalls += 1;
    assert.equal(input.blob, sourceBlob, "artifact blob should be uploaded to stable media");
    return {
      imageUrl: "/api/asset-media/assets/originals/product.png",
      width: 800,
      height: 600,
      mediaRef: "assets/originals/product.png",
    };
  },
});
assert.equal(artifactUploadCalls, 1, "artifact-only source should upload once to stable media");
assert.equal(artifactResult.imageUrl, "/api/asset-media/assets/originals/product.png");
assert.equal(artifactResult.sourceImageArtifactId, "workflow-upload-1");
assert.equal(artifactResult.changed, true, "artifact-only source should patch node data");
const patchedArtifactNode = workflowImageSource.applyWorkflowImageStableSourceToNode(artifactNode, artifactResult);
assert.equal(patchedArtifactNode.data.params.sourceImageUrl, artifactResult.imageUrl, "patched node params should keep stable URL");
assert.equal(patchedArtifactNode.data.artifacts[0].url, artifactResult.imageUrl, "patched artifact should keep stable URL");

let imageArtifactUploadCalls = 0;
const imageArtifactNode = makeImageNode(
  {
    sourceImageUrl: "",
  },
  [
    {
      id: "image-artifact-1",
      kind: "image",
      label: "artifact-only.webp",
      createdAt: "now",
      url: "",
      width: 512,
      height: 512,
    },
  ]
);
const imageArtifactResult = await workflowImageSource.ensureWorkflowImageStableSourceUrl(imageArtifactNode, {
  async getAsset(id) {
    assert.equal(id, "image-artifact-1", "image artifact fallback should be used when sourceImageArtifactId is missing");
    return {
      id,
      kind: "image",
      blob: new Blob([Buffer.from("image-artifact")], { type: "image/webp" }),
      mimeType: "image/webp",
      fileName: "artifact-only.webp",
      width: 512,
      height: 512,
      source: "generated",
      createdAt: "now",
      updatedAt: "now",
    };
  },
  async uploadStableSource() {
    imageArtifactUploadCalls += 1;
    return {
      imageUrl: "/api/asset-media/assets/originals/artifact-only.webp",
      width: 512,
      height: 512,
      mediaRef: "assets/originals/artifact-only.webp",
    };
  },
});
assert.equal(imageArtifactUploadCalls, 1, "imageArtifactId/artifact fallback should upload to stable media");
const patchedImageArtifactNode = workflowImageSource.applyWorkflowImageStableSourceToNode(imageArtifactNode, imageArtifactResult);
assert.equal(patchedImageArtifactNode.data.params.sourceImageArtifactId, "image-artifact-1");
assert.equal(patchedImageArtifactNode.data.params.sourceImageUrl, "/api/asset-media/assets/originals/artifact-only.webp");

desktopAssetStorageEnabled = true;
const desktopSourceBlob = new Blob([Buffer.from("desktop-stable-source")], { type: "image/png" });
const desktopSourceResult = await workflowImageSource.ensureWorkflowImageStableSourceUrl(
  makeImageNode({ sourceImageUrl: "blob:http://tauri.localhost/transient", sourceImageArtifactId: "desktop-source" }),
  {
    async getAsset(id) {
      assert.equal(id, "desktop-source");
      return {
        id,
        kind: "image",
        blob: desktopSourceBlob,
        mimeType: "image/png",
        fileName: "desktop-source.png",
        width: 640,
        height: 480,
        source: "upload",
        createdAt: "now",
        updatedAt: "now",
      };
    },
  }
);
desktopAssetStorageEnabled = false;
assert.equal(desktopStableSourceCalls.length, 1, "desktop transient source should use the Tauri asset store once");
assert.equal(desktopStableSourceCalls[0].blob, desktopSourceBlob);
assert.equal(desktopStableSourceCalls[0].fileName, "desktop-source.png");
assert.equal(desktopSourceResult.imageUrl, "blob:desktop-stable-source");
assert.equal(desktopSourceResult.mediaRef, "assets/originals/desktop-stable-source.png");
assert.equal(desktopSourceResult.sourceImageWidth, 640);
assert.equal(desktopSourceResult.sourceImageHeight, 480);

let missingUploadCalls = 0;
await assert.rejects(
  () =>
    workflowImageSource.ensureWorkflowImageStableSourceUrl(makeImageNode({ sourceImageUrl: "", sourceImageArtifactId: "missing-artifact" }), {
      async getAsset() {
        return null;
      },
      async uploadStableSource() {
        missingUploadCalls += 1;
        throw new Error("missing artifact should not upload");
      },
    }),
  /当前图片无法读取/,
  "missing artifact should fail with a friendly error"
);
assert.equal(missingUploadCalls, 0, "missing artifact should not call stable upload");

const storedOriginals = [];
const route = loadTsModule("src/app/api/workflow/stable-image-source/route.ts", {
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
  "@/lib/asset-media-store": {
    async storeAssetOriginal(buffer, mimeType) {
      storedOriginals.push({ buffer, mimeType });
      return {
        url: "/api/asset-media/assets/originals/uploaded-source.png",
        mediaRef: "assets/originals/uploaded-source.png",
        width: 1024,
        height: 768,
        mimeType,
        sizeBytes: buffer.length,
      };
    },
  },
});
const formData = new FormData();
formData.set("file", new FileCtor([Buffer.from("png")], "uploaded-source.png", { type: "image/png" }));
const routeResponse = await route.POST({
  async formData() {
    return formData;
  },
});
assert.equal(routeResponse.status, 200, "stable source upload route should accept image files");
assert.equal(routeResponse.body.imageUrl, "/api/asset-media/assets/originals/uploaded-source.png");
assert.equal(storedOriginals.length, 1, "stable source upload route should save through asset media store");

const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const imageInsertActionsSource = read("src/components/workflow/canvas-operations/use-canvas-image-insert-actions.ts");
const cropRunnerSource = read("src/components/workflow/canvas-operations/use-image-crop-runner.ts");
const outpaintRunnerSource = read("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");
const redrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");
const workflowDataSource = read("src/components/workflow/workflow-data.ts");
const helperSource = read("src/components/workflow/workflow-image-source.ts");
const routeSource = read("src/app/api/workflow/stable-image-source/route.ts");
const cropScriptSource = read("scripts/verify-canvas-crop.mjs");
const outpaintScriptSource = read("scripts/verify-canvas-outpaint.mjs");
const cropExecutorSource = read("src/components/workflow/crop/crop-command-executor.ts");
const outpaintExecutorSource = read("src/components/workflow/expand/outpaint-command-executor.ts");
const outpaintClientSource = read("src/components/workflow/expand/outpaint-api-client.ts");

assertIncludes(
  workflowCanvasSource,
  'const { runImageExpand } = useImageOutpaintRunner({',
  "WorkflowCanvas should wire the outpaint runner hook"
);
const expandStart = outpaintRunnerSource.indexOf("const runImageExpand = useCallback(");
const expandEnd = outpaintRunnerSource.indexOf("return { runImageExpand };", expandStart);
assert(expandStart > 0 && expandEnd > expandStart, "runImageExpand block should be present");
const expandSource = outpaintRunnerSource.slice(expandStart, expandEnd);
assertIncludes(expandSource, "await stabilizeWorkflowImageNodeSource(generationTargetNode)", "outpaint should stabilize the source before request");
assertIncludes(expandSource, "executeOutpaintCommand({", "outpaint should run through the command executor");
assert(expandSource.indexOf("await stabilizeWorkflowImageNodeSource(generationTargetNode)") < expandSource.indexOf("executeOutpaintCommand({"));
assertIncludes(expandSource, "sourceImageUrl,", "outpaint body should use the stabilized sourceImageUrl variable");
assertNotIncludes(expandSource, "resolveOutpaintSourceImageUrl", "outpaint should not inline blob/data URLs anymore");
assertNotIncludes(expandSource, "outpaintSourceImageUrl", "outpaint should not use a transient conversion variable");
assertIncludes(outpaintExecutorSource, "requestOutpaintForWorkflow", "outpaint executor should use the workflow outpaint facade");
assertIncludes(outpaintClientSource, 'fetch("/api/ai/outpaint"', "outpaint client should keep the Web outpaint API fallback");
assertIncludes(outpaintClientSource, "requestAiImageForWorkflow", "outpaint client should bridge desktop outpaint through the Tauri image command");

assertIncludes(helperSource, "canUseDesktopAssetStorage", "stable image source should detect the Tauri runtime");
assertIncludes(helperSource, "storeDesktopWorkflowImageSource", "stable image source should use the desktop asset store");
assert(
  helperSource.indexOf("if (canUseDesktopAssetStorage())") < helperSource.indexOf("fetch(STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT"),
  "desktop stable image storage must run before the Web API fallback"
);

assertIncludes(
  workflowCanvasSource,
  "const { insertMediaNodeToCanvas, sendImageNodeToCanvas } = useCanvasImageInsertActions({",
  "WorkflowCanvas should wire the image insert actions hook"
);
const sendStart = imageInsertActionsSource.indexOf("const sendImageNodeToCanvas = useCallback(");
const sendEnd = imageInsertActionsSource.indexOf("const insertMediaNodeToCanvas = useCallback(", sendStart);
assert(sendStart > 0 && sendEnd > sendStart, "sendImageNodeToCanvas block should be present");
const sendSource = imageInsertActionsSource.slice(sendStart, sendEnd);
assertIncludes(sendSource, "await stabilizeWorkflowImageNodeSource(sourceNode)", "send to canvas should stabilize source node first");
assertIncludes(sendSource, "stableSource.imageUrl", "send to canvas should copy stable URLs");

const cropStart = cropRunnerSource.indexOf("const runImageCrop = useCallback(");
const cropEnd = cropRunnerSource.indexOf("return { runImageCrop };", cropStart);
assert(cropStart > 0 && cropEnd > cropStart, "runImageCrop block should be present");
const cropSource = cropRunnerSource.slice(cropStart, cropEnd);
assertIncludes(cropSource, "await stabilizeWorkflowImageNodeSource(generationTargetNode)", "crop should normalize source URL before local export");
assertIncludes(cropSource, "executeCropCommand({", "crop should run through the command executor");
assert(cropSource.indexOf("await stabilizeWorkflowImageNodeSource(generationTargetNode)") < cropSource.indexOf("executeCropCommand({"));
assertIncludes(cropExecutorSource, "exportImageCropToBlob", "crop executor should keep local pixel crop export");
assertNotIncludes(cropSource, 'fetch("/api/ai/outpaint"', "crop should not call outpaint");
assertNotIncludes(cropSource, 'fetch("/api/ai/image"', "crop should not call image generation");
assertIncludes(cropScriptSource, "crop workflow must not call the image AI API", "existing crop verification should still guard local crop");

assertIncludes(
  workflowCanvasSource,
  "const { runImageRedraw } = useImageRedrawRunner({",
  "WorkflowCanvas should wire the redraw runner hook"
);
const redrawStart = redrawRunnerSource.indexOf("const runImageRedraw = useCallback(");
const redrawEnd = redrawRunnerSource.indexOf("return { runImageRedraw };", redrawStart);
assert(redrawStart > 0 && redrawEnd > redrawStart, "runImageRedraw block should be present");
const redrawSource = redrawRunnerSource.slice(redrawStart, redrawEnd);
assertIncludes(redrawSource, "await stabilizeWorkflowImageNodeSource(generationTargetNode)", "redraw should normalize source URL before AI edit");

assertIncludes(helperSource, "isStableWorkflowImageSourceUrl", "helper should expose stable URL detection");
assertIncludes(helperSource, "getWorkflowAsset", "helper should resolve IndexedDB workflow artifacts");
assertIncludes(helperSource, "STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT", "helper should upload only through the stable image source route");
assertIncludes(helperSource, "FormData", "helper should upload Blob content as form data");
assertNotIncludes(helperSource, 'sourceImageUrl: "blob:', "helper should not create backend blob payloads");

assertIncludes(routeSource, "storeAssetOriginal", "stable source route should use asset media storage");
assertIncludes(routeSource, "MAX_STABLE_IMAGE_SOURCE_BYTES", "stable source route should enforce a size limit");
assertIncludes(routeSource, "imageUrl: stored.url", "stable source route should return a stable asset-media URL");

assertIncludes(workflowDataSource, "if (isTransientWorkflowAssetUrl(value)) return true", "project persistence should still strip transient source URLs");
assertIncludes(workflowDataSource, "isWorkflowAssetMediaDisplayUrl(value)", "project persistence should strip Tauri display URLs only when mediaRef exists");
assertIncludes(workflowDataSource, "shouldStripWorkflowAssetUrlForStorage(imageParams.sourceImageUrl, hasPersistentMediaRef)", "project persistence should use mediaRef-aware source URL stripping");
assertIncludes(workflowDataSource, "url: params.sourceImageUrl", "project persistence should keep stable source URLs in document assets");
assertIncludes(outpaintScriptSource, "outpaint API should reject blob URLs", "outpaint verification should continue to guard blob rejection");

console.log("canvas image source stability verification passed");
