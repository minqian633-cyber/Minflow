import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "canvas-assets");

// 转译产物按 ESM 直接 import，任何没带扩展名的相对导入都会在运行期抛 ERR_MODULE_NOT_FOUND。
// 这里提前拦住，并指明该补哪个模块，避免以后源码新增依赖时只看到一句莫名其妙的模块找不到。
function findExtensionlessRelativeImport(code) {
  const specifiers = Array.from(code.matchAll(/\bfrom\s*["'](\.[^"']+)["']|\bimport\s*["'](\.[^"']+)["']/g));
  return specifiers.map((match) => match[1] ?? match[2]).find((specifier) => !/\.[a-z0-9]+$/i.test(specifier));
}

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

  const unresolved = findExtensionlessRelativeImport(code);
  if (unresolved) {
    throw new Error(
      `${sourceRelativePath} 的转译产物里还有未处理的相对导入 "${unresolved}"：` +
        `请在 scripts/verify-canvas-assets.mjs 里把这个模块加入转译列表，并在 replacements 中补上 .mjs 后缀。`
    );
  }

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, code, "utf8");
  return outputPath;
}

await mkdir(outputDir, { recursive: true });
await transpileModule("src/components/workflow/canvas-groups.ts", "canvas-groups.mjs");
await transpileModule("src/components/workflow/canvas-assets.ts", "canvas-assets.mjs");
await transpileModule(
  "src/components/workflow/control-map/control-map-contract.ts",
  "control-map/control-map-contract.mjs"
);
await transpileModule("src/components/workflow/workflow-data.ts", "workflow-data.mjs", [
  ['from "./canvas-assets"', 'from "./canvas-assets.mjs"'],
  ['from "./canvas-groups"', 'from "./canvas-groups.mjs"'],
  ['from "./control-map/control-map-contract"', 'from "./control-map/control-map-contract.mjs"'],
]);
await transpileModule("src/components/workflow/canvas-history.ts", "canvas-history.mjs");

const assets = await import(pathToFileURL(path.join(outputDir, "canvas-assets.mjs")).href);
const workflowData = await import(pathToFileURL(path.join(outputDir, "workflow-data.mjs")).href);
const history = await import(pathToFileURL(path.join(outputDir, "canvas-history.mjs")).href);
const workflowCanvasSource = await readFile(path.join(repoRoot, "src", "components", "workflow", "WorkflowCanvas.tsx"), "utf8");
const assetHistoryActionsSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "canvas-panels", "use-asset-history-actions.ts"),
  "utf8"
);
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
const textArtifact = {
  id: "artifact-text-a-text-current",
  kind: "text",
  label: "Text A",
  createdAt: "2026-01-01T00:00:00.000Z",
  sourceNodeId: "text-a",
  sourceOutputId: "text",
  text: "hello",
};
const textArtifactNode = {
  ...textNode,
  data: {
    ...textNode.data,
    artifacts: [textArtifact],
    outputs: [{ id: "text", label: "Text", kind: "text", artifactIds: [textArtifact.id] }],
  },
};
const imageArtifact = {
  id: "artifact-image-a-image-current",
  kind: "image",
  label: "Image A",
  createdAt: "2026-01-01T00:00:00.000Z",
  sourceNodeId: "image-a",
  sourceOutputId: "image",
  url: "/api/history-media/history/originals/image-a.png",
  width: 1024,
  height: 768,
};
const imageArtifactNode = {
  ...imageNode,
  data: {
    ...imageNode.data,
    artifacts: [imageArtifact],
    outputs: [{ id: "image", label: "Image", kind: "image", artifactIds: [imageArtifact.id] }],
  },
};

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
  nodes: [
    {
      ...imageNode,
      selected: true,
      dragging: true,
      measured: { width: 360, height: 260 },
      resizing: true,
    },
  ],
  edges: [{ id: "edge-a", source: "image-a", target: "text-a", selected: true }],
  canvasAssetRefs: otherGroupAdd.refs,
  viewport: { x: 0, y: 0, zoom: 1 },
  history: { undoStack: [], redoStack: [] },
});
assert.equal(document.canvasAssetRefs.length, 2, "WorkflowDocument should include canvasAssetRefs");
assert.equal(document.nodes[0].selected, undefined, "WorkflowDocument should not persist node selection UI state");
assert.equal(document.nodes[0].dragging, undefined, "WorkflowDocument should not persist node dragging UI state");
assert.equal(document.nodes[0].measured, undefined, "WorkflowDocument should not persist measured runtime dimensions");
assert.equal(document.nodes[0].resizing, undefined, "WorkflowDocument should not persist node resizing UI state");
assert.equal(document.edges[0].selected, undefined, "WorkflowDocument should not persist edge selection UI state");
assert.deepEqual(
  workflowData.normalizeWorkflowDocument({ ...document, canvasAssetRefs: undefined })?.canvasAssetRefs,
  [],
  "WorkflowDocument normalize should default missing canvasAssetRefs to []"
);

const assetIndexDocument = workflowData.buildWorkflowDocument({
  id: "project-assets",
  name: "Asset index",
  nodes: [imageArtifactNode, textArtifactNode],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  history: { undoStack: [], redoStack: [] },
});
assert.equal(
  Object.hasOwn(assetIndexDocument.nodes.find((node) => node.id === "text-a")?.data.artifacts?.[0] ?? {}, "text"),
  false,
  "persisted current text artifacts should omit text duplicated by params.prompt"
);
assert.deepEqual(
  assetIndexDocument.nodes.find((node) => node.id === "text-a")?.data.outputs?.[0]?.artifactIds,
  [textArtifact.id],
  "text output artifact ids should remain on their source node"
);
assert.equal(
  assetIndexDocument.assets.some((asset) => asset.id === imageArtifact.id),
  true,
  "image artifacts should remain in the top-level document asset index"
);
assert.equal(
  assetIndexDocument.assets.some((asset) => asset.id === textArtifact.id),
  false,
  "text artifacts should not duplicate into the top-level document asset index"
);
assert.equal(
  Object.hasOwn(
    workflowData.normalizeWorkflowDocument(assetIndexDocument)?.nodes.find((node) => node.id === "text-a")?.data.artifacts?.[0] ?? {},
    "text"
  ),
  false,
  "normalized current text artifacts should not duplicate params.prompt"
);

const mediaBackedArtifact = {
  ...imageArtifact,
  id: "artifact-image-media-ref",
  url: "asset://localhost/C:/Minflow/media/generated.png",
  metadata: {
    storage: "asset-media",
    mediaRef: "assets/originals/generated.png",
    thumbnailRef: "assets/originals/generated.png",
    previewRef: "assets/originals/generated.png",
    thumbnailUrl: "data:image/png;base64,aaaa",
    previewUrl: "asset://localhost/C:/Minflow/media/generated.png",
  },
};
const mediaBackedDocument = workflowData.buildWorkflowDocument({
  id: "project-media-backed",
  name: "Media backed asset",
  nodes: [
    {
      ...makeImageNode("media-backed", {
        sourceImageUrl: "asset://localhost/C:/Minflow/media/generated.png",
        sourceImageArtifactId: mediaBackedArtifact.id,
      }),
      data: {
        ...makeImageNode("media-backed").data,
        artifacts: [mediaBackedArtifact],
        outputs: [{ id: "image", label: "Image", kind: "image", artifactIds: [mediaBackedArtifact.id] }],
        params: {
          ...makeImageNode("media-backed").data.params,
          sourceImageUrl: "asset://localhost/C:/Minflow/media/generated.png",
          sourceImageArtifactId: mediaBackedArtifact.id,
        },
      },
    },
  ],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  history: { undoStack: [], redoStack: [] },
});
const persistedMediaArtifact = mediaBackedDocument.nodes[0].data.artifacts[0];
assert.equal(persistedMediaArtifact.url, undefined, "asset-media artifact display URL should be rebuilt from mediaRef, not persisted");
assert.equal(
  persistedMediaArtifact.metadata.thumbnailUrl,
  undefined,
  "asset-media artifact metadata should not persist transient thumbnail display URLs"
);
assert.equal(
  persistedMediaArtifact.metadata.previewUrl,
  undefined,
  "asset-media artifact metadata should not persist transient preview display URLs"
);
assert.equal(
  persistedMediaArtifact.metadata.mediaRef,
  "assets/originals/generated.png",
  "asset-media artifact metadata should preserve the stable mediaRef"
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
  assetHistoryActionsSource.includes("current.filter((ref) => ref.assetId !== asset.id)"),
  "deleting an asset from the asset library should remove matching canvasAssetRefs"
);
assert.ok(
  workflowCanvasSource.includes("useCanvasAssetHistoryActions"),
  "WorkflowCanvas should delegate asset and history modal actions to the extracted hook"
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
