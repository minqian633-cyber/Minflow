import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowAgentParams,
  WorkflowNodeKind,
  WorkflowNodeReference,
  WorkflowTextParams,
} from "../../components/workflow/workflow-types";
import { summarizeImageUrl } from "../image-url-diagnostics";

type ReferencedTextPrompt = {
  nodeId: string;
  prompt: string;
  depth: number;
};

type ReferencedImage = {
  nodeId: string;
  imageUrl?: string;
  artifactId?: string;
  width?: number;
  height?: number;
  source: string;
  depth: number;
};

type ReferenceInstructionKind = "product_identity" | "generic_reference" | "none";

export type GenerationContext = {
  targetNodeId: string;
  targetPrompt: string;
  referencedTextPrompts: ReferencedTextPrompt[];
  referencedImages: ReferencedImage[];
  finalPrompt: string;
  imageUrls: string[];
  inputArtifactIds: string[];
  diagnostics: {
    directReferenceCount: number;
    transitiveReferenceCount: number;
    referencedTextNodeCount: number;
    referencedImageNodeCount: number;
    referencedTextPromptCount: number;
    referencedImageCount: number;
    resolvedImageInputCount: number;
    skippedReferenceCount: number;
    hasReferenceInstruction: boolean;
    referenceInstructionKind: ReferenceInstructionKind;
    finalPromptSectionCount: number;
    warnings: string[];
  };
};

type CollectGenerationContextInput = {
  targetNodeId: string;
  nodes: WorkflowCanvasNode[];
  edges?: WorkflowCanvasEdge[];
  maxReferenceDepth?: number;
};

type ResolvedUsableImage = {
  imageUrl?: string;
  artifactId?: string;
  width?: number;
  height?: number;
  source: "history" | "artifact" | "output" | "node" | "param_url" | "param_artifact" | "reference";
};

type WorkflowReferenceSourceNode = WorkflowCanvasNode & {
  data: WorkflowCanvasNode["data"] & { kind: WorkflowNodeKind };
};

const DEFAULT_MAX_REFERENCE_DEPTH = 1;
const PRODUCT_IDENTITY_INSTRUCTION =
  "Use the referenced image as the product identity reference. Preserve the product shape, structure, color, logo, material, and key appearance details. Only change the scene, background, lighting, composition, and visual style.";
const GENERIC_REFERENCE_INSTRUCTION =
  "Use the referenced image as a visual reference when relevant. Keep important subject cues aligned where appropriate, while adapting the scene, background, lighting, composition, and style to the prompt.";
const PRODUCT_REFERENCE_KEYWORDS = [
  "产品",
  "商品",
  "白底图",
  "电商",
  "主图",
  "海报",
  "保留主体",
  "product",
  "ecommerce",
  "product image",
  "hero image",
  "keep the subject",
];

function getNodePrompt(node: WorkflowCanvasNode) {
  if (node.data.kind === "text") {
    return ((node.data.params as WorkflowTextParams).prompt ?? "").trim();
  }

  if (node.data.kind === "image") {
    return ((node.data.params as WorkflowImageParams).prompt ?? "").trim();
  }

  if (node.data.kind === "agent") {
    return ((node.data.params as WorkflowAgentParams).outputText ?? "").trim();
  }

  return "";
}

function isUsableImageUrl(value: unknown) {
  if (typeof value !== "string") return false;
  const normalized = value.trim();
  if (!normalized) return false;
  if (normalized.startsWith("blob:")) return true;
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(normalized)) return true;
  if (/^https?:\/\//i.test(normalized)) return true;
  if (normalized.startsWith("/")) return true;
  return false;
}

function getRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  return value as Record<string, unknown>;
}

function readNestedString(root: unknown, path: string[]) {
  let current: unknown = root;

  for (const key of path) {
    const record = getRecord(current);
    if (!record) return undefined;
    current = record[key];
  }

  return typeof current === "string" && current.trim().length > 0 ? current.trim() : undefined;
}

function getImageUrlFromNode(node: WorkflowCanvasNode | undefined): string | undefined {
  if (!node) return undefined;

  const data = node.data as Record<string, unknown>;
  const candidates = [
    readNestedString(data, ["imageUrl"]),
    readNestedString(data, ["url"]),
    readNestedString(data, ["src"]),
    readNestedString(data, ["image", "url"]),
    readNestedString(data, ["image", "src"]),
    readNestedString(data, ["asset", "url"]),
    readNestedString(data, ["artifact", "url"]),
    readNestedString(data, ["output", "imageUrl"]),
    readNestedString(data, ["output", "url"]),
    readNestedString(data, ["outputs", "imageUrl"]),
    readNestedString(data, ["generatedImage", "url"]),
    readNestedString(data, ["uploadedImage", "url"]),
    readNestedString(data, ["images", "0", "url"]),
    readNestedString(data, ["imageUrls", "0"]),
    readNestedString(data, ["params", "sourceImageUrl"]),
  ];

  return candidates.find((value) => typeof value === "string" && value.trim().length > 0);
}

function resolveUsableImage(node: WorkflowCanvasNode): ResolvedUsableImage | undefined {
  if (node.data.kind !== "image") return undefined;

  const params = node.data.params as WorkflowImageParams;
  const imageArtifacts = (node.data.artifacts ?? []).filter((artifact) => artifact.kind === "image");
  const artifactById = new Map(imageArtifacts.map((artifact) => [artifact.id, artifact]));

  if (params.sourceImageArtifactId) {
    const artifact = artifactById.get(params.sourceImageArtifactId);
    if (artifact?.url && isUsableImageUrl(artifact.url)) {
      return {
        source: "param_artifact",
        imageUrl: artifact.url,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  if (isUsableImageUrl(params.sourceImageUrl)) {
    return {
      source: "param_url",
      imageUrl: params.sourceImageUrl,
      artifactId: params.sourceImageArtifactId || undefined,
      width: params.sourceImageWidth,
      height: params.sourceImageHeight,
    };
  }

  for (const historyEntry of [...(node.data.history ?? [])].reverse()) {
    if (historyEntry.status !== "success") continue;
    for (const artifactId of [...historyEntry.outputArtifactIds].reverse()) {
      const artifact = artifactById.get(artifactId);
      if (!artifact?.url || !isUsableImageUrl(artifact.url)) continue;
      return {
        source: "history",
        imageUrl: artifact.url,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  for (const artifact of imageArtifacts) {
    if (!artifact.url || !isUsableImageUrl(artifact.url)) continue;
    return {
      source: "artifact",
      imageUrl: artifact.url,
      artifactId: artifact.id,
      width: artifact.width ?? params.sourceImageWidth,
      height: artifact.height ?? params.sourceImageHeight,
    };
  }

  for (const output of node.data.outputs ?? []) {
    if (output.kind !== "image") continue;
    for (const artifactId of output.artifactIds) {
      const artifact = artifactById.get(artifactId);
      if (!artifact?.url || !isUsableImageUrl(artifact.url)) continue;
      return {
        source: "output",
        imageUrl: artifact.url,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  const nodeImageUrl = getImageUrlFromNode(node);
  if (isUsableImageUrl(nodeImageUrl)) {
    return {
      source: "node",
      imageUrl: nodeImageUrl,
      artifactId: params.sourceImageArtifactId || undefined,
      width: params.sourceImageWidth,
      height: params.sourceImageHeight,
    };
  }

  return undefined;
}

function resolveReferenceImage(reference: WorkflowNodeReference): ResolvedUsableImage | undefined {
  if (!isUsableImageUrl(reference.imageUrl)) return undefined;

  return {
    source: "reference",
    imageUrl: reference.imageUrl,
    artifactId: reference.imageArtifactId || undefined,
  };
}

function createReferenceId(sourceNodeId: string, targetNodeId: string) {
  return `ref-${sourceNodeId}-${targetNodeId}`;
}

function isWorkflowReferenceSourceNode(node: WorkflowCanvasNode): node is WorkflowReferenceSourceNode {
  return node.data.kind === "text" || node.data.kind === "image" || node.data.kind === "agent" || node.data.kind === "annotation";
}

function createEdgeReference(edge: WorkflowCanvasEdge, sourceNode: WorkflowReferenceSourceNode): WorkflowNodeReference {
  const imageUrl = getImageUrlFromNode(sourceNode);
  const imageParams = sourceNode.data.kind === "image" ? (sourceNode.data.params as WorkflowImageParams) : undefined;

  return {
    id: createReferenceId(sourceNode.id, edge.target),
    sourceNodeId: sourceNode.id,
    sourceNodeKind: sourceNode.data.kind,
    title: sourceNode.data.title,
    label: sourceNode.data.eyebrow || sourceNode.data.title,
    imageUrl,
    imageName: imageParams?.sourceImageName,
    imageArtifactId: imageParams?.sourceImageArtifactId,
    createdAt: new Date().toISOString(),
  };
}

function collectIncomingReferencesFromEdges(params: {
  targetNodeId: string;
  nodes: WorkflowCanvasNode[];
  edges?: WorkflowCanvasEdge[];
}): WorkflowNodeReference[] {
  const { targetNodeId, nodes, edges = [] } = params;
  const nodesById = new Map(nodes.map((node) => [node.id, node]));

  return edges.flatMap((edge) => {
    if (edge.target !== targetNodeId) return [];

    const sourceNode = nodesById.get(edge.source);
    if (!sourceNode || !isWorkflowReferenceSourceNode(sourceNode)) return [];

    return [createEdgeReference(edge, sourceNode)];
  });
}

function scoreReferenceCompleteness(reference: WorkflowNodeReference) {
  return [
    reference.imageUrl,
    reference.imageArtifactId,
    reference.imageName,
    reference.title,
    reference.label,
    reference.createdAt,
  ].filter((value) => typeof value === "string" && value.trim().length > 0).length;
}

function mergeReference(existing: WorkflowNodeReference, incoming: WorkflowNodeReference): WorkflowNodeReference {
  const preferIncoming = scoreReferenceCompleteness(incoming) > scoreReferenceCompleteness(existing);
  const primary = preferIncoming ? incoming : existing;
  const fallback = preferIncoming ? existing : incoming;

  return {
    ...fallback,
    ...primary,
    imageUrl: primary.imageUrl || fallback.imageUrl,
    imageName: primary.imageName || fallback.imageName,
    imageArtifactId: primary.imageArtifactId || fallback.imageArtifactId,
    title: primary.title || fallback.title,
    label: primary.label || fallback.label,
  };
}

function mergeReferencesBySourceNodeId(references: WorkflowNodeReference[]) {
  const merged = new Map<string, WorkflowNodeReference>();

  for (const reference of references) {
    const sourceNodeId = reference.sourceNodeId?.trim();
    if (!sourceNodeId) continue;

    const existing = merged.get(sourceNodeId);
    merged.set(sourceNodeId, existing ? mergeReference(existing, reference) : reference);
  }

  return Array.from(merged.values());
}

function makeWarning(code: string, nodeId: string) {
  return `${code}:${nodeId}`;
}

function createImageDedupKey(image: ReferencedImage) {
  return `${image.nodeId}:${image.artifactId ?? image.imageUrl ?? image.source}`;
}

function normalizePromptForDedup(value: string) {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function dedupeReferencedTextPrompts(referencedTextPrompts: ReferencedTextPrompt[]) {
  const seen = new Set<string>();
  const deduped: ReferencedTextPrompt[] = [];

  for (const item of referencedTextPrompts) {
    const normalizedPrompt = normalizePromptForDedup(item.prompt);
    if (!normalizedPrompt || seen.has(normalizedPrompt)) continue;
    seen.add(normalizedPrompt);
    deduped.push(item);
  }

  return deduped;
}

function classifyReferenceInstructionKind(input: {
  targetPrompt: string;
  referencedTextPrompts: ReferencedTextPrompt[];
  referencedImages: ReferencedImage[];
}): ReferenceInstructionKind {
  if (input.referencedImages.length === 0) return "none";

  const promptCorpus = normalizePromptForDedup(
    [input.targetPrompt, ...input.referencedTextPrompts.map((item) => item.prompt)].join("\n")
  );

  return PRODUCT_REFERENCE_KEYWORDS.some((keyword) => promptCorpus.includes(keyword.toLowerCase()))
    ? "product_identity"
    : "generic_reference";
}

function buildReferenceImageInstruction(input: {
  targetPrompt: string;
  referencedTextPrompts: ReferencedTextPrompt[];
  referencedImages: ReferencedImage[];
}) {
  const kind = classifyReferenceInstructionKind(input);

  if (kind === "none") {
    return {
      instruction: "",
      kind,
    };
  }

  return {
    instruction: kind === "product_identity" ? PRODUCT_IDENTITY_INSTRUCTION : GENERIC_REFERENCE_INSTRUCTION,
    kind,
  };
}

function buildFinalPrompt(
  targetPrompt: string,
  referencedTextPrompts: ReferencedTextPrompt[],
  referencedImages: ReferencedImage[]
) {
  const sections: string[] = [];
  const trimmedTargetPrompt = targetPrompt.trim();
  const dedupedReferencedTextPrompts = dedupeReferencedTextPrompts(referencedTextPrompts);
  const referenceInstruction = buildReferenceImageInstruction({
    targetPrompt: trimmedTargetPrompt,
    referencedTextPrompts: dedupedReferencedTextPrompts,
    referencedImages,
  });

  if (trimmedTargetPrompt) {
    sections.push(trimmedTargetPrompt);
  }

  if (dedupedReferencedTextPrompts.length > 0) {
    sections.push(
      `Referenced text context:\n${dedupedReferencedTextPrompts.map((item) => `- ${item.prompt}`).join("\n")}`
    );
  }

  if (referenceInstruction.instruction) {
    sections.push(`Reference image guidance:\n${referenceInstruction.instruction}`);
  }

  return {
    finalPrompt: sections.filter((section) => section.trim().length > 0).join("\n\n").trim(),
    referenceInstructionKind: referenceInstruction.kind,
    hasReferenceInstruction: Boolean(referenceInstruction.instruction),
    finalPromptSectionCount: sections.length,
    referencedTextPromptCount: dedupedReferencedTextPrompts.length,
  };
}

export function collectGenerationContext(input: CollectGenerationContextInput): GenerationContext {
  const maxReferenceDepth = input.maxReferenceDepth ?? DEFAULT_MAX_REFERENCE_DEPTH;
  const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
  const targetNode = nodeById.get(input.targetNodeId);
  const warnings: string[] = [];

  if (!targetNode || targetNode.data.kind !== "image") {
    return {
      targetNodeId: input.targetNodeId,
      targetPrompt: "",
      referencedTextPrompts: [],
      referencedImages: [],
      finalPrompt: "",
      imageUrls: [],
      inputArtifactIds: [],
      diagnostics: {
        directReferenceCount: 0,
        transitiveReferenceCount: 0,
        referencedTextNodeCount: 0,
        referencedImageNodeCount: 0,
        referencedTextPromptCount: 0,
        referencedImageCount: 0,
        resolvedImageInputCount: 0,
        skippedReferenceCount: 1,
        hasReferenceInstruction: false,
        referenceInstructionKind: "none",
        finalPromptSectionCount: 0,
        warnings: [makeWarning("target_image_not_found", input.targetNodeId)],
      },
    };
  }

  const targetPrompt = getNodePrompt(targetNode);
  const collectReferencesForNode = (node: WorkflowCanvasNode) =>
    mergeReferencesBySourceNodeId([
      ...(node.data.references ?? []),
      ...collectIncomingReferencesFromEdges({
        targetNodeId: node.id,
        nodes: input.nodes,
        edges: input.edges,
      }),
    ]);
  const directReferences = collectReferencesForNode(targetNode);
  const referencedTextPrompts: ReferencedTextPrompt[] = [];
  const referencedImages: ReferencedImage[] = [];
  const imageKeys = new Set<string>();
  const textNodeIds = new Set<string>();
  const imageNodeIds = new Set<string>();
  let transitiveReferenceCount = 0;
  let skippedReferenceCount = 0;

  const addResolvedImageReference = (nodeId: string, usableImage: ResolvedUsableImage | undefined, depth: number) => {
    if (!usableImage?.imageUrl) {
      skippedReferenceCount += 1;
      warnings.push(makeWarning("image_reference_without_usable_image", nodeId));
      return;
    }

    const image: ReferencedImage = {
      nodeId,
      imageUrl: usableImage.imageUrl,
      artifactId: usableImage.artifactId,
      width: usableImage.width,
      height: usableImage.height,
      source: usableImage.source,
      depth,
    };
    const key = createImageDedupKey(image);
    if (imageKeys.has(key)) return;

    imageKeys.add(key);
    imageNodeIds.add(nodeId);
    referencedImages.push(image);
  };

  const addImageReference = (node: WorkflowCanvasNode, depth: number, reference?: WorkflowNodeReference) => {
    addResolvedImageReference(node.id, resolveUsableImage(node) ?? (reference ? resolveReferenceImage(reference) : undefined), depth);
  };

  for (const reference of directReferences) {
    const sourceNode = nodeById.get(reference.sourceNodeId);
    if (!sourceNode) {
      if (reference.sourceNodeKind === "image") {
        addResolvedImageReference(reference.sourceNodeId, resolveReferenceImage(reference), 0);
        continue;
      }

      skippedReferenceCount += 1;
      warnings.push(makeWarning("direct_reference_source_missing", reference.sourceNodeId));
      continue;
    }

    if (sourceNode.data.kind === "text" || sourceNode.data.kind === "agent") {
      const prompt = getNodePrompt(sourceNode);
      if (prompt) {
        textNodeIds.add(sourceNode.id);
        referencedTextPrompts.push({
          nodeId: sourceNode.id,
          prompt,
          depth: 0,
        });
      } else {
        skippedReferenceCount += 1;
        warnings.push(makeWarning("text_reference_without_prompt", sourceNode.id));
      }

      if (maxReferenceDepth >= 1) {
        for (const nestedReference of collectReferencesForNode(sourceNode)) {
          transitiveReferenceCount += 1;
          if (nestedReference.sourceNodeId === targetNode.id) {
            skippedReferenceCount += 1;
            warnings.push(makeWarning("reference_cycle_skipped", nestedReference.sourceNodeId));
            continue;
          }

          const nestedSourceNode = nodeById.get(nestedReference.sourceNodeId);
          if (!nestedSourceNode) {
            if (nestedReference.sourceNodeKind === "image") {
              addResolvedImageReference(nestedReference.sourceNodeId, resolveReferenceImage(nestedReference), 1);
              continue;
            }

            skippedReferenceCount += 1;
            warnings.push(makeWarning("transitive_reference_source_missing", nestedReference.sourceNodeId));
            continue;
          }

          if (nestedSourceNode.data.kind === "image") {
            addImageReference(nestedSourceNode, 1, nestedReference);
          } else if (nestedSourceNode.data.kind === "text" || nestedSourceNode.data.kind === "agent") {
            const nestedPrompt = getNodePrompt(nestedSourceNode);
            if (nestedPrompt) {
              textNodeIds.add(nestedSourceNode.id);
              referencedTextPrompts.push({ nodeId: nestedSourceNode.id, prompt: nestedPrompt, depth: 1 });
            }
          }
        }
      }
      continue;
    }

    if (sourceNode.data.kind === "image") {
      addImageReference(sourceNode, 0, reference);
    }
  }

  const imageUrls = Array.from(
    new Set(referencedImages.map((image) => image.imageUrl).filter((url): url is string => Boolean(url)))
  );
  const inputArtifactIds = Array.from(
    new Set(referencedImages.map((image) => image.artifactId).filter((artifactId): artifactId is string => Boolean(artifactId)))
  );
  const promptBuildResult = buildFinalPrompt(targetPrompt, referencedTextPrompts, referencedImages);

  const generationContext: GenerationContext = {
    targetNodeId: targetNode.id,
    targetPrompt,
    referencedTextPrompts,
    referencedImages,
    finalPrompt: promptBuildResult.finalPrompt,
    imageUrls,
    inputArtifactIds,
    diagnostics: {
      directReferenceCount: directReferences.length,
      transitiveReferenceCount,
      referencedTextNodeCount: textNodeIds.size,
      referencedImageNodeCount: imageNodeIds.size,
      referencedTextPromptCount: promptBuildResult.referencedTextPromptCount,
      referencedImageCount: referencedImages.length,
      resolvedImageInputCount: imageUrls.length,
      skippedReferenceCount,
      hasReferenceInstruction: promptBuildResult.hasReferenceInstruction,
      referenceInstructionKind: promptBuildResult.referenceInstructionKind,
      finalPromptSectionCount: promptBuildResult.finalPromptSectionCount,
      warnings,
    },
  };

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] collector output", {
      targetNodeId: targetNode.id,
      finalPromptLength: generationContext.finalPrompt.length,
      finalPromptPreview: generationContext.finalPrompt.slice(0, 300),
      imageUrlsLength: generationContext.imageUrls.length,
      imageUrlsSummary: generationContext.imageUrls.map(summarizeImageUrl),
      inputArtifactIds: generationContext.inputArtifactIds,
      diagnostics: generationContext.diagnostics,
    });
  }
  console.info("[workflow-canvas] generation context", {
    targetNodeId: targetNode.id,
    finalPromptLength: generationContext.finalPrompt.length,
    imageUrlsCount: generationContext.imageUrls.length,
    referencedTextCount: generationContext.diagnostics.referencedTextPromptCount,
    referencedImageCount: generationContext.diagnostics.referencedImageCount,
    resolvedImageInputCount: generationContext.diagnostics.resolvedImageInputCount,
    directReferences: generationContext.diagnostics.directReferenceCount,
    hasReferenceInstruction: generationContext.diagnostics.hasReferenceInstruction,
    instructionKind: generationContext.diagnostics.referenceInstructionKind,
    warnings: generationContext.diagnostics.warnings,
  });

  return generationContext;
}
