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
  if (!existsSync(filePath)) throw new Error(`Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function loadTsRuntime(relativePath, requireMap = {}) {
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  vm.runInNewContext(output, {
    module: cjsModule,
    exports: cjsModule.exports,
    require: (id) => (id in requireMap ? requireMap[id] : require(id)),
  }, { filename: relativePath });
  return cjsModule.exports;
}

const imageSource = loadTsRuntime("src/components/workflow/agent/agent-visual-context-image-source.ts");
const nodeAdapters = loadTsRuntime("src/lib/workflow-agent/agent-node-adapters.ts");
const canvasContextCollector = loadTsRuntime("src/components/workflow/agent/collect-agent-canvas-context.ts", {
  "@/lib/workflow-agent/agent-node-adapters": nodeAdapters,
});
let capturedImageQuestionInput;
const imageQuestionPlanner = loadTsRuntime("src/lib/workflow-agent/image-question-planner.ts", {
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async (input) => {
      capturedImageQuestionInput = input;
      return { content: "我看到了这张图片。" };
    },
  },
});
const persistentImageUrl = "/api/asset-media/assets/originals/persisted-reference.png";
const persistentImageNode = {
  id: "persisted-image-node",
  data: {
    kind: "image",
    title: "正常图片节点",
    status: "success",
    params: {
      sourceImageUrl: persistentImageUrl,
      sourceImageArtifactId: "persisted-image-artifact",
      sourceImageWidth: 1024,
      sourceImageHeight: 1024,
    },
    artifacts: [{
      id: "persisted-image-artifact",
      kind: "image",
      label: "persisted-reference.png",
      url: persistentImageUrl,
      metadata: {
        storage: "asset-media",
        mediaRef: "assets/originals/persisted-reference.png",
      },
    }],
    history: [{ status: "success", outputArtifactIds: ["persisted-image-artifact"] }],
    outputs: [{ id: "image", kind: "image", artifactIds: ["persisted-image-artifact"] }],
    references: [],
  },
};
const persistentUsableImage = nodeAdapters.resolveAgentUsableImage(persistentImageNode);
assert.equal(
  persistentUsableImage?.imageUrl,
  persistentImageUrl,
  "the test fixture must be a normal successful persisted canvas image node"
);
const multiAngleResultNode = {
  id: "multi-angle-result-node",
  data: {
    kind: "image",
    title: "多角度结果",
    status: "success",
    params: {
      prompt: "多角度结果",
      sourceKind: "generated",
    },
    thumbnailUrl: "/api/asset-media/assets/thumbnails/multi-angle-result.png",
    artifacts: [],
    history: [],
    outputs: [],
    references: [],
  },
};
const multiAngleUsableImage = nodeAdapters.resolveAgentUsableImage(multiAngleResultNode);
assert.equal(
  multiAngleUsableImage?.imageUrl,
  "/api/asset-media/assets/thumbnails/multi-angle-result.png",
  "a visible multi-angle result thumbnail should remain a readable image candidate"
);
const multiAngleTransientParamNode = {
  id: "multi-angle-transient-param-node",
  data: {
    kind: "image",
    title: "多角度结果（临时原图）",
    status: "success",
    params: { sourceImageUrl: "blob:expired-multi-angle-preview" },
    thumbnailUrl: "/api/asset-media/assets/thumbnails/multi-angle-result.png",
    artifacts: [],
    history: [],
    outputs: [],
    references: [],
  },
};
const multiAngleTransientParamImage = nodeAdapters.resolveAgentUsableImage(multiAngleTransientParamNode);
assert.equal(
  multiAngleTransientParamImage?.imageUrl,
  "/api/asset-media/assets/thumbnails/multi-angle-result.png",
  "a stable node thumbnail should win over an expired blob source URL"
);
const pastedDesktopImageNode = {
  id: "pasted-desktop-image-node",
  data: {
    kind: "image",
    title: "桌面粘贴图片",
    status: "ready",
    params: {
      sourceImageUrl: "blob:expired-pasted-image",
      mediaRef: "assets/originals/pasted-desktop-image.png",
      previewRef: "assets/originals/pasted-desktop-image.png",
      thumbnailRef: "assets/originals/pasted-desktop-image.png",
    },
    artifacts: [],
    history: [],
    outputs: [],
    references: [],
  },
};
const pastedDesktopImage = nodeAdapters.resolveAgentUsableImage(pastedDesktopImageNode);
assert.equal(
  pastedDesktopImage?.imageUrl,
  "/api/asset-media/assets/originals/pasted-desktop-image.png",
  "a desktop-pasted image should derive a stable asset-media URL from its media reference"
);
const collectedDesktopCanvasContext = canvasContextCollector.collectAgentCanvasContext({
  nodes: [pastedDesktopImageNode],
  edges: [],
  selectedNodeIds: [pastedDesktopImageNode.id],
  selectedEdgeIds: [],
  focusedNodeId: pastedDesktopImageNode.id,
  viewport: { x: 0, y: 0, zoom: 1 },
});
assert.equal(
  collectedDesktopCanvasContext.nodes[0]?.imageSummary?.usableImage?.imageUrl,
  "/api/asset-media/assets/originals/pasted-desktop-image.png",
  "canvas context must preserve a stable media-ref URL when the visible image URL is a transient blob"
);
const canvasNodeWithExternalAgentReference = {
  ...pastedDesktopImageNode,
  id: "image-with-external-agent-reference",
  data: {
    ...pastedDesktopImageNode.data,
    references: [{
      sourceNodeId: "llm-agent-node",
      sourceNodeKind: "agent",
      title: "LLM Agent",
      label: "LLM Agent",
      hasImage: false,
      createdAt: new Date().toISOString(),
    }],
  },
};
const filteredExternalAgentReferenceContext = canvasContextCollector.collectAgentCanvasContext({
  nodes: [canvasNodeWithExternalAgentReference],
  edges: [],
  selectedNodeIds: [],
  selectedEdgeIds: [],
  focusedNodeId: null,
  viewport: { x: 0, y: 0, zoom: 1 },
});
assert.deepEqual(
  filteredExternalAgentReferenceContext.nodes[0]?.references,
  [],
  "Minflow Agent context must ignore references owned by the separate LLM Agent node"
);
const persistedMultiAngleArtifactNode = {
  id: "multi-angle-artifact-node",
  data: {
    kind: "image",
    title: "多角度结果（已保存）",
    status: "success",
    params: {
      sourceImageUrl: "blob:expired-multi-angle-preview",
      sourceImageArtifactId: "multi-angle-artifact",
    },
    artifacts: [{
      id: "multi-angle-artifact",
      kind: "image",
      url: "blob:expired-multi-angle-preview",
      metadata: {
        thumbnailUrl: "/api/asset-media/assets/thumbnails/multi-angle-result.png",
        previewUrl: "/api/asset-media/assets/originals/multi-angle-result.png",
      },
    }],
    history: [{ status: "success", outputArtifactIds: ["multi-angle-artifact"] }],
    outputs: [{ id: "image", kind: "image", artifactIds: ["multi-angle-artifact"] }],
    references: [],
  },
};
const persistedMultiAngleArtifactImage = nodeAdapters.resolveAgentUsableImage(persistedMultiAngleArtifactNode);
assert.equal(
  persistedMultiAngleArtifactImage?.imageUrl,
  "/api/asset-media/assets/thumbnails/multi-angle-result.png",
  "a stable artifact thumbnail should win over an expired blob artifact URL"
);
const readyAttachment = {
  id: "persisted-image-node",
  nodeId: "persisted-image-node",
  type: "image",
  label: "正常图片节点",
  imageUrl: persistentUsableImage.imageUrl,
  mediaRef: "assets/originals/persisted-reference.png",
  artifactId: "persisted-image-artifact",
  referenceStatus: "ready",
};

assert.equal(
  imageSource.getAgentAttachmentNodeId(readyAttachment),
  "persisted-image-node",
  "canvas image references should retain their node id"
);
assert.equal(
  imageSource.resolveAgentVisualContextImageSource({
    nodeImageUrl: undefined,
    attachment: readyAttachment,
  }),
  persistentImageUrl,
  "the current turn should use the prepared persistent image even when the React node snapshot is stale"
);
assert.equal(
  imageSource.resolveAgentVisualContextImageSource({
    nodeImageUrl: "blob:expired-node-snapshot",
    attachment: readyAttachment,
  }),
  persistentImageUrl,
  "the prepared persistent image should win over a transient node snapshot"
);
assert.equal(
  imageSource.resolveAgentVisualContextImageSource({
    nodeImageUrl: "/api/history-media/history/originals/node-result.png",
    attachment: { ...readyAttachment, imageUrl: "blob:expired-attachment" },
  }),
  "/api/history-media/history/originals/node-result.png",
  "an unreadable attachment must fall back to the node's valid persisted result"
);

await imageQuestionPlanner.planImageQuestion({
  userMessage: "分析下这张图",
  visualTaskContextPack: {
    userMessage: "分析下这张图",
    selectedImages: [],
    currentImageCandidates: [],
    messageImages: [{
      imageId: "node:data-image",
      nodeId: "persisted-image-node",
      label: "正常图片节点",
      title: "正常图片节点",
      imageUrl: "data:image/png;base64,AAAA",
      source: "selected_node",
      isUserAttached: true,
    }],
  },
});
assert.ok(capturedImageQuestionInput, "validated browser image data should reach image reasoning");
assert.ok(
  capturedImageQuestionInput.messages.some((message) =>
    Array.isArray(message.content) && message.content.some((part) => part.type === "image_url" && part.image_url?.url === "data:image/png;base64,AAAA")
  ),
  "validated browser image data should be forwarded as an image_url payload"
);

const hookSource = read("src/components/workflow/agent/use-workflow-agent.ts");
assert.ok(
  hookSource.includes("attachment: imageAttachmentByNodeId.get(node.id)"),
  "message image attachments must be passed into visual context assembly"
);
assert.ok(
  hookSource.includes("const rawImageUrl = reference.imageUrl || usableImage?.imageUrl;"),
  "Visual Brief must prefer the prepared current-turn reference URL"
);

let capturedReasoningInput;
const brainPlanner = loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-planner.ts", {
  "./agent-brain-turn-schemas": loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-schemas.ts"),
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async (input) => {
      capturedReasoningInput = input;
      return {
        content: JSON.stringify({
          decision: "reply",
          assistantReply: "我看到了这张图片。",
          intentSummary: "Inspect the selected persistent image.",
          contextUsage: {
            useMessageImages: false,
            useSelectedImage: true,
            usePreviousGeneratedImage: false,
            usePendingPlan: false,
            orderedReferenceNodeIds: ["persisted-image-node"],
            lineageMode: "explicit_references",
            reason: "Use the selected image.",
          },
          confidence: 0.95,
          requiresCanvasExecution: false,
        }),
      };
    },
  },
  "./image-question-planner": {
    collectImageQuestionImages: ({ referenceImages }) =>
      referenceImages.map((image) => ({
        ...image,
        imageId: `node:${image.nodeId}`,
        source: "selected_node",
        imageUrlKind: "asset_media",
      })),
    prepareImageQuestionImagesForReasoning: async ({ images }) => ({
      images: images.map((image) => ({
        ...image,
        providerImageUrl: "data:image/png;base64,cGVyc2lzdGVudC1pbWFnZQ==",
        transportOutputKind: "server_data_url",
      })),
      diagnostics: {},
    }),
  },
});
await brainPlanner.planAgentBrainTurn({
  userMessage: "帮我看看这张图。",
  requestOrigin: "http://127.0.0.1:3020",
  visualTaskContextPack: {
    userMessage: "帮我看看这张图。",
    messageImages: [],
    selectedImages: [{
      imageId: "node:persisted-image-node",
      nodeId: "persisted-image-node",
      label: "正常图片节点",
      imageUrl: persistentImageUrl,
      source: "selected_node",
    }],
    currentImageCandidates: [],
    recentVisualBriefTasks: [],
    capabilities: {
      canUseMaskEdit: false,
      canUseInPlaceEdit: false,
      overwritesExistingImage: false,
      executionMode: "controlled_regenerate_new_node",
    },
  },
});
const brainImageParts = Array.from(capturedReasoningInput.messages[1].content)
  .filter((part) => part.type === "image_url")
  .map((part) => part.image_url.url);
assert.deepEqual(
  brainImageParts,
  ["data:image/png;base64,cGVyc2lzdGVudC1pbWFnZQ=="],
  "Brain should receive a provider-readable payload for a persistent selected canvas image"
);

console.log("Workflow Agent persistent canvas image reference verification passed.");
