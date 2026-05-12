import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeReference,
  WorkflowTextParams,
} from "../../components/workflow/workflow-types";
import { prepareComflyImageUrlsForRequest } from "../comfly";
import { collectGenerationContext } from "./generation-context-collector";

function createImageNode(id: string, prompt = "", sourceImageUrl = ""): WorkflowCanvasNode {
  const params: WorkflowImageParams = {
    prompt,
    model: "gpt-image-2",
    sourceImageUrl,
    aspectRatio: "1:1",
    quality: "medium",
    resolution: "1k",
    cameraControl: false,
    panorama: false,
    multiplier: "1",
    price: "0",
  };

  return {
    id,
    type: "workflowNode",
    position: { x: 0, y: 0 },
    data: {
      kind: "image",
      title: id,
      eyebrow: "Image",
      suggestions: [],
      references: [],
      inputs: [],
      outputs: [],
      artifacts: [],
      history: [],
      params,
      status: "idle",
    },
  };
}

function createTextNode(id: string, prompt: string, references: WorkflowNodeReference[] = []): WorkflowCanvasNode {
  const params: WorkflowTextParams = {
    prompt,
    model: "gpt-5.2",
    mode: "script",
  };

  return {
    id,
    type: "workflowNode",
    position: { x: 0, y: 0 },
    data: {
      kind: "text",
      title: id,
      eyebrow: "Text",
      suggestions: [],
      references,
      inputs: [],
      outputs: [],
      artifacts: [],
      history: [],
      params,
      status: "idle",
    },
  };
}

function createReference(sourceNodeId: string, imageUrl?: string): WorkflowNodeReference {
  return {
    id: `ref-${sourceNodeId}`,
    sourceNodeId,
    sourceNodeKind: "image",
    title: sourceNodeId,
    label: sourceNodeId,
    imageUrl,
    createdAt: "2026-05-10T00:00:00.000Z",
  };
}

function expect(condition: unknown, message: string) {
  if (!condition) {
    throw new Error(`[generation-context-self-check] ${message}`);
  }
}

export function runGenerationContextCollectorSelfCheck() {
  const oldImageUrl = "https://cdn.example.test/old-product.png";
  const freshImageUrl = "data:image/png;base64,fresh-product";
  const productNode = createImageNode("product", "", freshImageUrl);
  const targetNode = createImageNode("target", "生成一张产品主图");
  const textNode = createTextNode("text", "保留产品主体，生成高级电商主图", [createReference("product")]);
  const edgeOnly: WorkflowCanvasEdge = { id: "edge-product-target", source: "product", target: "target" };

  const edgeOnlyContext = collectGenerationContext({
    targetNodeId: "target",
    nodes: [productNode, targetNode],
    edges: [edgeOnly],
  });
  expect(edgeOnlyContext.imageUrls.includes(freshImageUrl), "edge fallback should resolve source image url");

  const emptyReferenceTarget = {
    ...targetNode,
    data: {
      ...targetNode.data,
      references: [createReference("product")],
    },
  };
  const emptyReferenceContext = collectGenerationContext({
    targetNodeId: "target",
    nodes: [productNode, emptyReferenceTarget],
  });
  expect(emptyReferenceContext.imageUrls.includes(freshImageUrl), "empty reference imageUrl should use source node url");

  const staleReferenceTarget = {
    ...targetNode,
    data: {
      ...targetNode.data,
      references: [createReference("product", oldImageUrl)],
    },
  };
  const staleReferenceContext = collectGenerationContext({
    targetNodeId: "target",
    nodes: [productNode, staleReferenceTarget],
  });
  expect(staleReferenceContext.imageUrls.includes(freshImageUrl), "source node url should beat stale reference imageUrl");
  expect(!staleReferenceContext.imageUrls.includes(oldImageUrl), "stale reference imageUrl should not win over source node url");

  const indirectContext = collectGenerationContext({
    targetNodeId: "target",
    nodes: [productNode, textNode, { ...targetNode, data: { ...targetNode.data, references: [] } }],
    edges: [
      { id: "edge-product-text", source: "product", target: "text" },
      { id: "edge-text-target", source: "text", target: "target" },
    ],
  });
  expect(indirectContext.imageUrls.includes(freshImageUrl), "transitive edge fallback should resolve product image url");

  const preparedImageUrls = prepareComflyImageUrlsForRequest(["blob:local-preview", "", freshImageUrl]);
  expect(preparedImageUrls.length === 1 && preparedImageUrls[0] === freshImageUrl, "comfly preflight should drop blob and empty urls");

  return {
    ok: true,
    checked: [
      "edge fallback without target references",
      "source node url fallback when reference imageUrl is empty",
      "source node latest url beats stale reference imageUrl",
      "transitive product image edge fallback",
      "comfly preflight filters blob and empty urls",
    ],
  };
}
