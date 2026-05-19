import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "canvas-assets");

async function transpileModule(sourceRelativePath, outputName, replacements = []) {
  const sourcePath = path.join(repoRoot, sourceRelativePath);
  const outputPath = path.join(outputDir, outputName);
  const source = await readFile(sourcePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  });

  let code = transpiled.outputText;
  for (const [from, to] of replacements) {
    code = code.replaceAll(from, to);
  }
  await writeFile(outputPath, code, "utf8");
  return outputPath;
}

await mkdir(outputDir, { recursive: true });
await transpileModule("src/components/workflow/canvas-groups.ts", "canvas-groups.mjs");
await transpileModule("src/components/workflow/canvas-assets.ts", "canvas-assets.mjs");
await transpileModule("src/components/workflow/workflow-data.ts", "workflow-data.mjs", [
  ['from "./canvas-assets"', 'from "./canvas-assets.mjs"'],
  ['from "./canvas-groups"', 'from "./canvas-groups.mjs"'],
]);
await transpileModule("src/components/workflow/canvas-history.ts", "canvas-history.mjs");

const assets = await import(pathToFileURL(path.join(outputDir, "canvas-assets.mjs")).href);
const workflowData = await import(pathToFileURL(path.join(outputDir, "workflow-data.mjs")).href);
const history = await import(pathToFileURL(path.join(outputDir, "canvas-history.mjs")).href);
const workflowCanvasSource = await readFile(path.join(repoRoot, "src", "components", "workflow", "WorkflowCanvas.tsx"), "utf8");
const assetMediaStoreSource = await readFile(path.join(repoRoot, "src", "lib", "asset-media-store.ts"), "utf8");

function makeImageNode(id, params = {}) {
  return {
    id,
    type: "workflowNode",
    position: { x: 0, y: 0 },
    selected: false,
    data: {
      kind: "image",
      title: id,
      eyebrow: "",
      suggestions: [],
      references: [],
      inputs: [],
      outputs: [],
      artifacts: [],
      history: [],
      params: {
        prompt: "",
        model: "gpt-image-2",
        aspectRatio: "1:1",
        quality: "medium",
        resolution: "2k",
        cameraControl: false,
        panorama: false,
        multiplier: "1",
        price: "",
        ...params,
      },
      status: "ready",
    },
  };
}

function makeTextNode(id) {
  return {
    ...makeImageNode(id),
    data: {
      ...makeImageNode(id).data,
      kind: "text",
      params: {
        prompt: "hello",
        model: "gpt-5.5",
        mode: "script",
        textBoxWidth: 620,
        textBoxHeight: 300,
      },
    },
  };
}

const legacyRefs = assets.normalizeCanvasAssetRefs(undefined);
assert.deepEqual(legacyRefs, [], "old documents without canvasAssetRefs should normalize to []");

const imageNode = makeImageNode("image-a", {
  sourceKind: "history",
  sourceId: "history-a",
  sourceImageUrl: "https://example.com/image-a.png",
  sourceImageName: "image-a.png",
  sourceImageWidth: 1024,
  sourceImageHeight: 768,
});
const textNode = makeTextNode("text-a");

assert.equal(assets.isImageAssetCandidate(imageNode), true, "image nodes are asset candidates");
assert.equal(assets.isImageAssetCandidate(textNode), false, "non-image nodes are skipped");
assert.equal(
  assets.extractCanvasAssetSourceFromNode(makeImageNode("data-url", { sourceImageUrl: "data:image/png;base64,aaaa" }))?.url,
  "data:image/png;base64,aaaa",
  "data URLs should be accepted for explicit asset saves"
);
assert.equal(
  assets.extractCanvasAssetSourceFromNode(makeImageNode("blob-url", { sourceImageUrl: "blob:http://local/temp" }))?.url,
  "blob:http://local/temp",
  "blob URLs should be accepted before the UI materializes them for writing"
);

const stableNodeSource = assets.extractCanvasAssetSourceFromNode(imageNode);
assert.ok(stableNodeSource, "stable http image source should be accepted");
const payload = assets.buildSavedFromCanvasAssetPayload(imageNode, "person", "project-a", "canvas-a", stableNodeSource);
assert.equal(payload.source, "saved_from_canvas");
assert.equal(payload.category, "person");
assert.equal(payload.sourceNodeId, "image-a");
assert.equal(payload.projectId, "project-a");
assert.equal(payload.canvasId, "canvas-a");
assert.equal(payload.url, "https://example.com/image-a.png");
assert.equal(payload.mediaType, "image");

const historySource = assets.extractCanvasAssetSourceFromHistory(
  makeImageNode("history-node", { sourceImageUrl: "blob:http://local/temp" }),
  [
    {
      id: "history-stable",
      userId: "local",
      projectId: "project-a",
      canvasId: "canvas-a",
      nodeId: "history-node",
      runId: null,
      mediaType: "image",
      status: "success",
      source: "generation",
      title: "stable history image",
      prompt: "",
      modelName: "gpt-image-2",
      url: "/api/history-media/history/originals/stable.png",
      thumbnailUrl: "/api/history-media/history/thumbnails/stable.webp",
      previewUrl: "/api/history-media/history/originals/stable.png",
      mediaRef: "history/originals/stable.png",
      thumbnailRef: "history/thumbnails/stable.webp",
      previewRef: "history/originals/stable.png",
      mimeType: "image/png",
      sizeBytes: 1234,
      width: 640,
      height: 640,
      durationMs: undefined,
      assetId: null,
      errorMessage: null,
      isDeleted: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      deletedAt: null,
      metadata: undefined,
    },
  ]
);
assert.ok(historySource, "stable history media should be usable as fallback source");
assert.equal(historySource.historyId, "history-stable");

const firstAdd = assets.addCanvasAssetRefs([], [{ assetId: "asset-a", sourceNodeId: "image-a" }], "person", "2026-01-01T00:00:00.000Z");
assert.equal(firstAdd.addedCount, 1, "first sourceNodeId + group registration should be added");
const duplicateAdd = assets.addCanvasAssetRefs(firstAdd.refs, [{ assetId: "asset-b", sourceNodeId: "image-a" }], "person");
assert.equal(duplicateAdd.addedCount, 0, "same sourceNodeId + group should not duplicate");
assert.equal(duplicateAdd.duplicateCount, 1);
const otherGroupAdd = assets.addCanvasAssetRefs(firstAdd.refs, [{ assetId: "asset-c", sourceNodeId: "image-a" }], "style");
assert.equal(otherGroupAdd.addedCount, 1, "same node may be registered in another group");

const cleanedRefs = assets.cleanupCanvasAssetRefsAfterNodeDelete(otherGroupAdd.refs, [imageNode]);
assert.equal(cleanedRefs.length, 2, "existing node refs should remain after cleanup");
assert.deepEqual(
  assets.cleanupCanvasAssetRefsAfterNodeDelete(otherGroupAdd.refs, [textNode]),
  [],
  "refs to deleted nodes should be removed"
);

const document = workflowData.buildWorkflowDocument({
  id: "project-a",
  name: "Asset refs",
  nodes: [imageNode],
  edges: [],
  canvasAssetRefs: otherGroupAdd.refs,
  viewport: { x: 0, y: 0, zoom: 1 },
  history: { undoStack: [], redoStack: [] },
});
assert.equal(document.canvasAssetRefs.length, 2, "WorkflowDocument should include canvasAssetRefs");
assert.deepEqual(
  workflowData.normalizeWorkflowDocument({ ...document, canvasAssetRefs: undefined })?.canvasAssetRefs,
  [],
  "WorkflowDocument normalize should default missing canvasAssetRefs to []"
);

const snapshot = history.createCanvasSnapshot(
  [imageNode],
  [],
  { selectedNodeId: "image-a", selectedNodeIds: ["image-a"], selectedEdgeIds: [] },
  [],
  otherGroupAdd.refs
);
assert.equal(snapshot.canvasAssetRefs.length, 2, "CanvasSnapshot should include canvasAssetRefs");
const changedSnapshot = history.createCanvasSnapshot(
  [imageNode],
  [],
  { selectedNodeId: "image-a", selectedNodeIds: ["image-a"], selectedEdgeIds: [] },
  [],
  []
);
assert.equal(history.areCanvasSnapshotsEqual(snapshot, changedSnapshot), false, "canvasAssetRefs should participate in history signatures");
assert.ok(
  workflowCanvasSource.includes("current.filter((ref) => ref.assetId !== asset.id)"),
  "deleting an asset from the asset library should remove matching canvasAssetRefs"
);
assert.ok(
  assetMediaStoreSource.includes("assets/deleted/"),
  "deleted asset media should be archived under the fixed deleted asset media directory"
);
assert.ok(
  assetMediaStoreSource.includes("shouldCopySavedCanvasOriginal"),
  "saved_from_canvas asset creation should copy originals into asset media storage"
);

console.log("Canvas asset verification passed.");
