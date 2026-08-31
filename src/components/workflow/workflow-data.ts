import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowCanvasNodeKind,
  WorkflowArtifact,
  WorkflowDocumentAsset,
  WorkflowDocumentHistory,
  WorkflowDocumentHistoryAction,
  WorkflowDocumentSelection,
  WorkflowDocumentSnapshot,
  WorkflowDocument,
  WorkflowAnnotationParams,
  WorkflowAgentParams,
  WorkflowImageParams,
  WorkflowModel3DParams,
  WorkflowNodeData,
  WorkflowNodeInput,
  WorkflowNodeOutput,
  WorkflowNodeParams,
  WorkflowNodeRunError,
  WorkflowNodeRunHistoryEntry,
  WorkflowNodeReference,
  WorkflowTextParams,
  WorkflowValidationIssue,
} from "./workflow-types";
import { cleanupCanvasAssetRefsAfterNodeDelete, normalizeCanvasAssetRefs } from "./canvas-assets";
import { cleanupWorkflowCanvasGroups, normalizeWorkflowCanvasGroups } from "./canvas-groups";
import {
  CONTROL_MAP_INPUT_ID,
  CONTROL_MAP_OUTPUT_ID,
  defaultControlMapParams,
  normalizeWorkflowControlMapParams,
} from "./control-map/control-map-contract";

export const AGENT_SYSTEM_INPUT_ID = "system-prompt";
export const AGENT_USER_INPUT_ID = "user-request";
export const AGENT_MEDIA_INPUT_ID = "reference-media";

export const WORKFLOW_STORAGE_KEY = "minflow.workflow.local.v1";
const MAX_NODE_HISTORY = 20;
export const SERVER_WORKFLOW_DOCUMENT_HISTORY_UNDO_LIMIT = 10;
export const SERVER_WORKFLOW_DOCUMENT_HISTORY_REDO_LIMIT = 3;
export const SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT = 3 * 1024 * 1024;

const workflowDocumentTextEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

export const defaultTextParams: WorkflowTextParams = {
  prompt: "",
  model: "全能语言模型G3",
  mode: "script",
  textBoxWidth: 620,
  textBoxHeight: 300,
};

export const defaultAgentParams: WorkflowAgentParams = {
  systemPrompt: "",
  userRequest: "",
  outputText: "",
  model: "全能语言模型G3",
  width: 760,
  height: 720,
  collapsed: false,
  systemPromptHeight: 112,
  referenceMediaHeight: 72,
  userRequestHeight: 112,
  outputHeight: 180,
};

export const defaultImageParams: WorkflowImageParams = {
  prompt: "",
  model: "gpt-image-2",
  sourceImageUrl: "",
  sourceImageName: "",
  sourceImageArtifactId: "",
  sourceImageWidth: 0,
  sourceImageHeight: 0,
  aspectRatio: "1:1",
  quality: "high",
  resolution: "1k",
  cameraControl: false,
  panorama: false,
  multiplier: "1x",
  price: "0.586",
};

export const defaultAnnotationParams: WorkflowAnnotationParams = {
  text: "",
  width: 260,
  height: 48,
  fontSize: 28,
};

export const defaultModel3DParams: WorkflowModel3DParams = {};

const ANNOTATION_WIDTH_MIN = 80;
const ANNOTATION_WIDTH_MAX = 900;
const ANNOTATION_HEIGHT_MIN = 36;
const ANNOTATION_HEIGHT_MAX = 520;
const ANNOTATION_FONT_SIZE_MIN = 12;
const ANNOTATION_FONT_SIZE_MAX = 160;

const emptyWorkflowDocumentHistory: WorkflowDocumentHistory = {
  undoStack: [],
  redoStack: [],
};

function normalizeAgentDimension(value: unknown, fallback: number, min: number, max: number) {
  const candidate = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(Math.max(Math.round(candidate), min), max);
}

function normalizeWorkflowEdges(nodes: WorkflowCanvasNode[], edges: WorkflowCanvasEdge[]) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  return edges.map((edge) => {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    let nextEdge = edge;

    if (sourceNode?.data.kind === "agent" && (edge.sourceHandle === "text" || edge.sourceHandle === null || edge.sourceHandle === undefined)) {
      nextEdge = { ...nextEdge, sourceHandle: "right" };
    }

    // Migrate older generic Agent target handles to their typed input slot.
    if (targetNode?.data.kind === "agent" && (edge.targetHandle === "left" || edge.targetHandle === null || edge.targetHandle === undefined)) {
      nextEdge = {
        ...nextEdge,
        targetHandle: sourceNode?.data.kind === "image" ? AGENT_MEDIA_INPUT_ID : AGENT_USER_INPUT_ID,
      };
    }

    return nextEdge;
  });
}

function normalizeWorkflowAgentInputReferences(nodes: WorkflowCanvasNode[], edges: WorkflowCanvasEdge[]) {
  const edgeInputBySource = new Map<string, string>();
  for (const edge of edges) {
    const targetNode = nodes.find((node) => node.id === edge.target);
    if (targetNode?.data.kind !== "agent") continue;
    const targetInputId = edge.targetHandle === AGENT_MEDIA_INPUT_ID ? AGENT_MEDIA_INPUT_ID : AGENT_USER_INPUT_ID;
    edgeInputBySource.set(`${edge.source}->${edge.target}`, targetInputId);
  }

  return nodes.map((node) => {
    if (node.data.kind !== "agent") return node;
    const references = (node.data.references ?? []).map((reference) => {
      const migratedInputId = edgeInputBySource.get(`${reference.sourceNodeId}->${node.id}`);
      if (!migratedInputId || reference.targetInputId === migratedInputId) return reference;
      return { ...reference, targetInputId: migratedInputId };
    });
    return references.every((reference, index) => reference === node.data.references?.[index])
      ? node
      : { ...node, data: { ...node.data, references, inputs: createNodeInputs("agent", references) } };
  });
}

function createNodeInputs(kind: WorkflowCanvasNodeKind, references: WorkflowNodeReference[]): WorkflowNodeInput[] {
  if (kind === "annotation" || kind === "model3d") return [];

  if (kind === "agent") {
    return [
      {
        id: AGENT_SYSTEM_INPUT_ID,
        label: "元提示词",
        kind: "text",
        multiple: true,
        required: false,
        sourceNodeIds: references
          .filter((reference) => (reference.targetInputId ?? AGENT_USER_INPUT_ID) === AGENT_SYSTEM_INPUT_ID)
          .map((reference) => reference.sourceNodeId),
      },
      {
        id: AGENT_USER_INPUT_ID,
        label: "用户需求",
        kind: "text",
        multiple: true,
        required: false,
        sourceNodeIds: references
          .filter((reference) => (reference.targetInputId ?? AGENT_USER_INPUT_ID) === AGENT_USER_INPUT_ID)
          .map((reference) => reference.sourceNodeId),
      },
      {
        id: AGENT_MEDIA_INPUT_ID,
        label: "引用媒体",
        kind: "image",
        multiple: true,
        required: false,
        sourceNodeIds: references
          .filter((reference) => reference.targetInputId === AGENT_MEDIA_INPUT_ID)
          .map((reference) => reference.sourceNodeId),
      },
    ];
  }

  if (kind === "control-map") {
    return [
      {
        id: CONTROL_MAP_INPUT_ID,
        label: "源图片",
        kind: "image",
        multiple: false,
        required: true,
        sourceNodeIds: references.map((reference) => reference.sourceNodeId),
      },
    ];
  }

  return [
    {
      id: "upstream",
      label: kind === "image" ? "参考素材" : "上游引用",
      kind: "any",
      multiple: true,
      required: false,
      sourceNodeIds: references.map((reference) => reference.sourceNodeId),
    },
  ];
}

function createNodeOutputs(kind: WorkflowCanvasNodeKind, artifacts: WorkflowArtifact[]): WorkflowNodeOutput[] {
  if (kind === "annotation" || kind === "model3d") return [];

  if (kind === "control-map") {
    return [
      {
        id: CONTROL_MAP_OUTPUT_ID,
        label: "控制图",
        kind: "image",
        artifactIds: artifacts.filter((artifact) => artifact.kind === "image").map((artifact) => artifact.id),
      },
    ];
  }

  const outputId = kind === "image" ? "image" : "text";
  const outputKind = kind === "image" ? "image" : "text";

  return [
    {
      id: outputId,
      label: kind === "image" ? "图片结果" : "文本结果",
      kind: outputKind,
      artifactIds: artifacts.filter((artifact) => artifact.kind === outputKind).map((artifact) => artifact.id),
    },
  ];
}

function normalizeWorkflowArtifacts(value: unknown): WorkflowArtifact[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((artifact) => {
    if (!artifact || typeof artifact !== "object") return [];

    const candidate = artifact as Partial<WorkflowArtifact>;
    if (typeof candidate.id !== "string" || typeof candidate.kind !== "string" || typeof candidate.label !== "string") return [];

    return [
      {
        ...candidate,
        id: candidate.id,
        kind: candidate.kind,
        label: candidate.label,
        createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : new Date().toISOString(),
      } as WorkflowArtifact,
    ];
  });
}

function normalizeRunHistory(value: unknown): WorkflowNodeRunHistoryEntry[] {
  if (!Array.isArray(value)) return [];

  return value
    .flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];

      const candidate = entry as Partial<WorkflowNodeRunHistoryEntry>;
      if (typeof candidate.id !== "string" || typeof candidate.startedAt !== "string") return [];

      return [
        {
          id: candidate.id,
          status: candidate.status ?? "idle",
          startedAt: candidate.startedAt,
          completedAt: candidate.completedAt,
          inputArtifactIds: Array.isArray(candidate.inputArtifactIds) ? candidate.inputArtifactIds.filter((id): id is string => typeof id === "string") : [],
          outputArtifactIds: Array.isArray(candidate.outputArtifactIds) ? candidate.outputArtifactIds.filter((id): id is string => typeof id === "string") : [],
          message: candidate.message,
        },
      ];
    })
    .slice(-MAX_NODE_HISTORY);
}

function normalizeRunError(value: unknown): WorkflowNodeRunError | undefined {
  if (!value || typeof value !== "object") return undefined;

  const candidate = value as Partial<WorkflowNodeRunError>;
  if (typeof candidate.message !== "string") return undefined;

  return {
    message: candidate.message,
    code: typeof candidate.code === "string" ? candidate.code : undefined,
    at: typeof candidate.at === "string" ? candidate.at : new Date().toISOString(),
  };
}

function createArtifactFromNode(node: WorkflowCanvasNode, params: WorkflowNodeParams): WorkflowArtifact | null {
  const createdAt = new Date().toISOString();

  if (node.data.kind === "annotation" || node.data.kind === "model3d" || node.data.kind === "control-map") return null;

  if (node.data.kind === "image") {
    const imageParams = params as WorkflowImageParams;
    if (!imageParams.sourceImageUrl && !imageParams.sourceImageArtifactId) return null;

    return {
      id: imageParams.sourceImageArtifactId || `artifact-${node.id}-image-current`,
      kind: "image",
      label: imageParams.sourceImageName || node.data.title,
      createdAt,
      sourceNodeId: node.id,
      sourceOutputId: "image",
      url: imageParams.sourceImageUrl || undefined,
      width: imageParams.sourceImageWidth || undefined,
      height: imageParams.sourceImageHeight || undefined,
      metadata: {
        ...(imageParams.sourceImageArtifactId ? { storage: "indexeddb" } : {}),
        ...(imageParams.sourceKind ? { sourceKind: imageParams.sourceKind } : {}),
        ...(imageParams.sourceId ? { sourceId: imageParams.sourceId } : {}),
        ...(imageParams.sourcePrompt ? { sourcePrompt: imageParams.sourcePrompt } : {}),
        ...(imageParams.sourceModelName ? { sourceModelName: imageParams.sourceModelName } : {}),
      },
    };
  }

  if (node.data.kind === "agent") {
    const agentParams = params as WorkflowAgentParams;
    const text = agentParams.outputText.trim();
    if (!text) return null;

    return {
      id: `artifact-${node.id}-text-current`,
      kind: "text",
      label: node.data.title,
      createdAt,
      sourceNodeId: node.id,
      sourceOutputId: "text",
      text,
    };
  }

  const textParams = params as WorkflowTextParams;
  const text = textParams.prompt.trim();
  if (!text) return null;

  return {
    id: `artifact-${node.id}-text-current`,
    kind: "text",
    label: node.data.title,
    createdAt,
    sourceNodeId: node.id,
    sourceOutputId: "text",
  };
}

function mergeCurrentArtifact(artifacts: WorkflowArtifact[], currentArtifact: WorkflowArtifact | null) {
  if (!currentArtifact) return artifacts;

  const existingArtifact = artifacts.find((artifact) => artifact.id === currentArtifact.id);
  const nextArtifact = existingArtifact
    ? {
        ...currentArtifact,
        createdAt: existingArtifact.createdAt,
        metadata: mergeWorkflowArtifactMetadata(existingArtifact.metadata, currentArtifact.metadata),
      }
    : currentArtifact;

  return [nextArtifact, ...artifacts.filter((artifact) => artifact.id !== currentArtifact.id)];
}

function mergeWorkflowArtifactMetadata(
  existingMetadata: WorkflowArtifact["metadata"],
  currentMetadata: WorkflowArtifact["metadata"]
): WorkflowArtifact["metadata"] {
  if (!existingMetadata) return currentMetadata;
  if (!currentMetadata) return existingMetadata;

  const merged = {
    ...existingMetadata,
    ...currentMetadata,
  };

  if (isWorkflowAssetMediaBackedMetadata(existingMetadata)) {
    merged.storage = "asset-media";
    merged.mediaRef = existingMetadata.mediaRef;
    if (typeof existingMetadata.thumbnailRef === "string") merged.thumbnailRef = existingMetadata.thumbnailRef;
    if (typeof existingMetadata.previewRef === "string") merged.previewRef = existingMetadata.previewRef;
    if (typeof existingMetadata.thumbnailUrl === "string") merged.thumbnailUrl = existingMetadata.thumbnailUrl;
    if (typeof existingMetadata.previewUrl === "string") merged.previewUrl = existingMetadata.previewUrl;
    if (typeof existingMetadata.mimeType === "string") merged.mimeType = existingMetadata.mimeType;
    if (typeof existingMetadata.sizeBytes === "number") merged.sizeBytes = existingMetadata.sizeBytes;
  }

  return merged;
}

function createNodeData(input: {
  kind: WorkflowCanvasNodeKind;
  title: string;
  eyebrow: string;
  status?: WorkflowNodeData["status"];
  params: WorkflowNodeParams;
  references?: WorkflowNodeReference[];
  suggestions: WorkflowNodeData["suggestions"];
  artifacts?: WorkflowArtifact[];
  history?: WorkflowNodeRunHistoryEntry[];
  error?: WorkflowNodeRunError;
  autoFocusAnnotation?: boolean;
}): WorkflowNodeData {
  const references = input.references ?? [];
  const artifacts = input.artifacts ?? [];

  return {
    kind: input.kind,
    title: input.title,
    eyebrow: input.eyebrow,
    status: input.status ?? "idle",
    params: input.params,
    references,
    suggestions: input.suggestions,
    inputs: createNodeInputs(input.kind, references),
    outputs: createNodeOutputs(input.kind, artifacts),
    artifacts,
    history: input.history ?? [],
    error: input.error,
    autoFocusAnnotation: input.autoFocusAnnotation,
  };
}

export function createWorkflowNode(kind: WorkflowCanvasNodeKind, position: { x: number; y: number }, index: number): WorkflowCanvasNode {
  if (kind === "model3d") {
    return {
      id: `model3d-${Date.now()}-${index}`,
      type: "model3dNode",
      position,
      data: createNodeData({
        kind,
        title: "3D Model",
        eyebrow: "3D 模型",
        status: "idle",
        params: { ...defaultModel3DParams },
        suggestions: [],
      }),
    };
  }

  if (kind === "annotation") {
    return {
      id: `annotation-${Date.now()}-${index}`,
      type: "workflowNode",
      position,
      data: createNodeData({
        kind,
        title: "Annotation",
        eyebrow: "标注",
        status: "idle",
        params: { ...defaultAnnotationParams },
        suggestions: [],
        autoFocusAnnotation: true,
      }),
    };
  }

  if (kind === "control-map") {
    return {
      id: `control-map-${Date.now()}-${index}`,
      type: "controlMapNode",
      position,
      data: createNodeData({
        kind,
        title: "ControlNet",
        eyebrow: "控制图",
        status: "idle",
        params: { ...defaultControlMapParams },
        suggestions: [],
      }),
    };
  }

  if (kind === "text") {
    return {
      id: `text-${Date.now()}-${index}`,
      type: "workflowNode",
      position,
      data: createNodeData({
        kind,
        title: "Text",
        eyebrow: "文本",
        status: "idle",
        params: { ...defaultTextParams },
        suggestions: [
          { icon: "pen", label: "自己编写内容" },
          { icon: "video", label: "文字生视频" },
          { icon: "prompt", label: "图片反推提示词" },
        ],
      }),
    };
  }

  if (kind === "agent") {
    return {
      id: `agent-${Date.now()}-${index}`,
      type: "agentNode",
      position,
      data: createNodeData({
        kind,
        title: "Agent",
        eyebrow: "LLM Agent",
        status: "idle",
        params: { ...defaultAgentParams },
        suggestions: [],
      }),
    };
  }

  return {
    id: `image-${Date.now()}-${index}`,
    type: "workflowNode",
    position,
    data: createNodeData({
      kind,
      title: "Image",
      eyebrow: "图片",
      status: "idle",
      params: { ...defaultImageParams },
      suggestions: [
        { icon: "image", label: "图生图" },
        { icon: "film", label: "图生视频" },
        { icon: "swap", label: "图片换背景" },
        { icon: "film", label: "首帧图生视频" },
      ],
    }),
  };
}

function normalizeNode(node: WorkflowCanvasNode): WorkflowCanvasNode {
  const references = Array.isArray(node.data.references)
    ? (node.data.references as WorkflowNodeReference[]).filter((reference) => reference && typeof reference.sourceNodeId === "string")
    : [];
  const history = normalizeRunHistory(node.data.history);
  const error = normalizeRunError(node.data.error);

  if (node.data.kind === "model3d") {
    return {
      ...node,
      type: "model3dNode",
      data: {
        ...node.data,
        ...createNodeData({
          kind: node.data.kind,
          title: node.data.title || "3D Model",
          eyebrow: node.data.eyebrow || "3D 模型",
          status: "idle",
          params: { ...defaultModel3DParams },
          references: [],
          suggestions: [],
          artifacts: [],
          history: [],
        }),
        references: [],
      },
    };
  }

  if (node.data.kind === "annotation") {
    const rawParams = node.data.params as Partial<WorkflowAnnotationParams>;
    const defaultWidth = defaultAnnotationParams.width ?? 320;
    const defaultHeight = defaultAnnotationParams.height ?? 140;
    const rawWidth = typeof rawParams.width === "number" && Number.isFinite(rawParams.width) ? rawParams.width : defaultWidth;
    const rawHeight = typeof rawParams.height === "number" && Number.isFinite(rawParams.height) ? rawParams.height : defaultHeight;
    const rawFontSize =
      typeof rawParams.fontSize === "number" && Number.isFinite(rawParams.fontSize)
        ? rawParams.fontSize
        : defaultAnnotationParams.fontSize;
    const params = {
      ...defaultAnnotationParams,
      ...rawParams,
      text: typeof rawParams.text === "string" ? rawParams.text : "",
      width: Math.min(Math.max(Math.round(rawWidth), ANNOTATION_WIDTH_MIN), ANNOTATION_WIDTH_MAX),
      height: Math.min(Math.max(Math.round(rawHeight), ANNOTATION_HEIGHT_MIN), ANNOTATION_HEIGHT_MAX),
      fontSize: Math.min(Math.max(Math.round(rawFontSize ?? 28), ANNOTATION_FONT_SIZE_MIN), ANNOTATION_FONT_SIZE_MAX),
    } satisfies WorkflowAnnotationParams;

    return {
      ...node,
      data: {
        ...node.data,
        ...createNodeData({
          kind: node.data.kind,
          title: node.data.title || "Annotation",
          eyebrow: node.data.eyebrow || "标注",
          status: "idle",
          params,
          references: [],
          suggestions: [],
          artifacts: [],
          history: [],
        }),
        references: [],
      },
    };
  }

  if (node.data.kind === "control-map") {
    const params = normalizeWorkflowControlMapParams(node.data.params);
    const imageReferences = references.filter((reference) => reference.sourceNodeKind === "image").slice(0, 1);
    const imageArtifacts = normalizeWorkflowArtifacts(node.data.artifacts).filter(
      (artifact) => artifact.kind === "image"
    );

    return {
      ...node,
      type: "controlMapNode",
      data: {
        ...node.data,
        ...createNodeData({
          kind: node.data.kind,
          title: node.data.title || "ControlNet",
          eyebrow: node.data.eyebrow || "控制图",
          status: node.data.status,
          params,
          references: imageReferences,
          suggestions: [],
          artifacts: imageArtifacts,
          history,
          error,
        }),
        references: imageReferences,
      },
    };
  }

  if (node.data.kind === "image") {
    const params = {
      ...defaultImageParams,
      ...(node.data.params as Partial<WorkflowImageParams>),
    } satisfies WorkflowImageParams;
    const artifacts = mergeCurrentArtifact(normalizeWorkflowArtifacts(node.data.artifacts), createArtifactFromNode(node, params));

    return {
      ...node,
      data: {
        ...node.data,
        ...createNodeData({
          kind: node.data.kind,
          title: node.data.title,
          eyebrow: node.data.eyebrow,
          status: node.data.status,
          params,
          references,
          suggestions: node.data.suggestions,
          artifacts,
          history,
          error,
        }),
        references,
      },
    };
  }

  if (node.data.kind === "agent") {
    const rawParams = node.data.params as Partial<WorkflowAgentParams>;
    const params = {
      ...defaultAgentParams,
      ...rawParams,
      systemPrompt: typeof rawParams.systemPrompt === "string" ? rawParams.systemPrompt : "",
      userRequest: typeof rawParams.userRequest === "string" ? rawParams.userRequest : "",
      outputText: typeof rawParams.outputText === "string" ? rawParams.outputText : "",
      model: typeof rawParams.model === "string" && rawParams.model.trim() ? rawParams.model : defaultAgentParams.model,
      width: normalizeAgentDimension(rawParams.width, defaultAgentParams.width ?? 760, 460, 1600),
      height: normalizeAgentDimension(rawParams.height, defaultAgentParams.height ?? 720, 520, 1800),
      collapsed: typeof rawParams.collapsed === "boolean" ? rawParams.collapsed : false,
      systemPromptHeight: normalizeAgentDimension(rawParams.systemPromptHeight, defaultAgentParams.systemPromptHeight ?? 112, 72, 520),
      referenceMediaHeight: normalizeAgentDimension(rawParams.referenceMediaHeight, defaultAgentParams.referenceMediaHeight ?? 72, 72, 520),
      userRequestHeight: normalizeAgentDimension(rawParams.userRequestHeight, defaultAgentParams.userRequestHeight ?? 112, 72, 520),
      outputHeight: normalizeAgentDimension(rawParams.outputHeight, defaultAgentParams.outputHeight ?? 180, 100, 900),
    } satisfies WorkflowAgentParams;
    const artifacts = mergeCurrentArtifact(normalizeWorkflowArtifacts(node.data.artifacts), createArtifactFromNode(node, params));

    return {
      ...node,
      data: {
        ...node.data,
        ...createNodeData({
          kind: node.data.kind,
          title: node.data.title || "Agent",
          eyebrow: node.data.eyebrow || "LLM Agent",
          status: node.data.status,
          params,
          references,
          suggestions: [],
          artifacts,
          history,
          error,
        }),
        references,
      },
    };
  }

  const params = {
    ...defaultTextParams,
    ...(node.data.params as Partial<WorkflowTextParams>),
  } satisfies WorkflowNodeParams;
  const artifacts = mergeCurrentArtifact(normalizeWorkflowArtifacts(node.data.artifacts), createArtifactFromNode(node, params));

  return {
    ...node,
    data: {
      ...node.data,
      ...createNodeData({
        kind: node.data.kind,
        title: node.data.title,
        eyebrow: node.data.eyebrow,
        status: node.data.status,
        params,
        references,
        suggestions: node.data.suggestions,
        artifacts,
        history,
        error,
      }),
      references,
    },
  };
}

export function isTransientWorkflowAssetUrl(url?: string | null) {
  return Boolean(url?.startsWith("blob:") || url?.startsWith("data:"));
}

export function isWorkflowAssetMediaRef(value?: string | null) {
  if (!value) return false;
  const normalized = value.replace(/^\/+/, "");
  return /^(assets|history)\/(originals|thumbnails)\//.test(normalized);
}

export function isWorkflowAssetMediaDisplayUrl(value?: string | null) {
  return Boolean(value && (/^https?:\/\/asset\.localhost\//i.test(value) || /^asset:\/\/localhost\//i.test(value)));
}

export function shouldStripWorkflowAssetUrlForStorage(value: unknown, hasPersistentMediaRef = false) {
  if (typeof value !== "string" || !value) return false;
  if (isTransientWorkflowAssetUrl(value)) return true;
  if (!hasPersistentMediaRef) return false;
  return isWorkflowAssetMediaRef(value) || isWorkflowAssetMediaDisplayUrl(value);
}

function readWorkflowArtifactMetadataString(metadata: WorkflowArtifact["metadata"], key: string) {
  if (!metadata) return undefined;
  const value = metadata[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isWorkflowAssetMediaBackedMetadata(metadata: WorkflowArtifact["metadata"]) {
  const mediaRef = readWorkflowArtifactMetadataString(metadata, "mediaRef");
  return metadata?.storage === "asset-media" && isWorkflowAssetMediaRef(mediaRef);
}

export function getWorkflowArtifactMediaRef(artifact?: WorkflowArtifact | null) {
  const mediaRef = readWorkflowArtifactMetadataString(artifact?.metadata, "mediaRef");
  return isWorkflowAssetMediaRef(mediaRef) ? mediaRef : undefined;
}

export function isWorkflowArtifactMediaBacked(artifact?: WorkflowArtifact | null) {
  return Boolean(getWorkflowArtifactMediaRef(artifact));
}

function collectWorkflowArtifactMediaRefs(nodes: readonly WorkflowCanvasNode[]) {
  const refs = new globalThis.Map<string, string>();

  for (const node of nodes) {
    for (const artifact of node.data.artifacts ?? []) {
      const mediaRef = getWorkflowArtifactMediaRef(artifact);
      if (artifact.id && mediaRef) refs.set(artifact.id, mediaRef);
    }
  }

  return refs;
}

function sanitizeWorkflowReferenceForStorage(
  reference: WorkflowNodeReference,
  artifactMediaRefs: ReadonlyMap<string, string>
): WorkflowNodeReference {
  const hasPersistentMediaRef = Boolean(reference.imageArtifactId && artifactMediaRefs.get(reference.imageArtifactId));
  if (!reference.imageArtifactId || !shouldStripWorkflowAssetUrlForStorage(reference.imageUrl, hasPersistentMediaRef)) return reference;

  return {
    ...reference,
    imageUrl: undefined,
  };
}

function sanitizeWorkflowArtifactForStorage(artifact: WorkflowArtifact, node: WorkflowCanvasNode): WorkflowArtifact {
  let nextArtifact = artifact;

  if (node.data.kind === "text" && artifact.kind === "text" && artifact.id === `artifact-${node.id}-text-current`) {
    const textParams = node.data.params as WorkflowTextParams;
    if (typeof artifact.text === "string" && artifact.text === textParams.prompt.trim()) {
      nextArtifact = { ...artifact };
      delete nextArtifact.text;
    }
  }

  const hasPersistentMediaRef = isWorkflowArtifactMediaBacked(nextArtifact);
  if (nextArtifact.metadata) {
    const nextMetadata = { ...nextArtifact.metadata };
    let metadataChanged = false;

    for (const key of ["thumbnailUrl", "previewUrl"] as const) {
      if (shouldStripWorkflowAssetUrlForStorage(nextMetadata[key], hasPersistentMediaRef)) {
        delete nextMetadata[key];
        metadataChanged = true;
      }
    }

    if (metadataChanged) {
      nextArtifact = {
        ...nextArtifact,
        metadata: nextMetadata,
      };
    }
  }
  if (hasPersistentMediaRef && shouldStripWorkflowAssetUrlForStorage(nextArtifact.url, true)) {
    return {
      ...nextArtifact,
      url: undefined,
    };
  }

  const isIndexedDbBacked = nextArtifact.metadata?.storage === "indexeddb";
  if (!isIndexedDbBacked || !shouldStripWorkflowAssetUrlForStorage(nextArtifact.url)) return nextArtifact;

  return {
    ...nextArtifact,
    url: undefined,
  };
}

type WorkflowStorageSanitizeOptions = {
  preserveUiState?: boolean;
  artifactMediaRefs?: ReadonlyMap<string, string>;
};

function sanitizeWorkflowNodeForStorage(
  node: WorkflowCanvasNode,
  options: WorkflowStorageSanitizeOptions = {}
): WorkflowCanvasNode {
  const artifactMediaRefs = options.artifactMediaRefs ?? collectWorkflowArtifactMediaRefs([node]);
  const references = (node.data.references ?? []).map((reference) => sanitizeWorkflowReferenceForStorage(reference, artifactMediaRefs));
  const artifacts = (node.data.artifacts ?? []).map((artifact) => sanitizeWorkflowArtifactForStorage(artifact, node));
  const nextNode = { ...node };
  let params = node.data.params;

  if (!options.preserveUiState) {
    delete nextNode.selected;
    delete nextNode.dragging;
    delete nextNode.measured;
    delete (nextNode as WorkflowCanvasNode & { resizing?: boolean }).resizing;
  }

  if (node.data.kind === "image") {
    const imageParams = node.data.params as WorkflowImageParams;
    const hasPersistentMediaRef = Boolean(
      imageParams.sourceImageArtifactId && artifactMediaRefs.get(imageParams.sourceImageArtifactId)
    );
    if (
      imageParams.sourceImageArtifactId &&
      shouldStripWorkflowAssetUrlForStorage(imageParams.sourceImageUrl, hasPersistentMediaRef)
    ) {
      params = {
        ...imageParams,
        sourceImageUrl: "",
      };
    }
  }

  return {
    ...nextNode,
    data: {
      ...node.data,
      params,
      references,
      artifacts,
    },
  };
}

function sanitizeWorkflowEdgeForStorage(
  edge: WorkflowCanvasEdge,
  options: WorkflowStorageSanitizeOptions = {}
): WorkflowCanvasEdge {
  if (options.preserveUiState) return edge;

  const nextEdge = { ...edge };
  delete nextEdge.selected;
  return nextEdge;
}

function addWorkflowDocumentAsset(
  assets: globalThis.Map<string, WorkflowDocumentAsset>,
  asset: WorkflowDocumentAsset
) {
  if (!asset.id) return;
  const current = assets.get(asset.id);
  assets.set(asset.id, {
    ...current,
    ...asset,
    url: asset.url && !shouldStripWorkflowAssetUrlForStorage(asset.url) ? asset.url : current?.url,
  });
}

export function collectWorkflowDocumentAssets(nodes: WorkflowCanvasNode[]): WorkflowDocumentAsset[] {
  const assets = new globalThis.Map<string, WorkflowDocumentAsset>();

  for (const node of nodes) {
    if (node.data.kind === "image") {
      const params = node.data.params as WorkflowImageParams;
      if (params.sourceImageArtifactId) {
        addWorkflowDocumentAsset(assets, {
          id: params.sourceImageArtifactId,
          kind: "image",
          sourceNodeId: node.id,
          fileName: params.sourceImageName,
          url: params.sourceImageUrl,
          width: params.sourceImageWidth,
          height: params.sourceImageHeight,
        });
      }
    }

    for (const reference of node.data.references ?? []) {
      if (!reference.imageArtifactId) continue;
      addWorkflowDocumentAsset(assets, {
        id: reference.imageArtifactId,
        kind: "image",
        sourceNodeId: reference.sourceNodeId,
        fileName: reference.imageName,
        url: reference.imageUrl,
      });
    }

    for (const artifact of node.data.artifacts ?? []) {
      if (!artifact.id || artifact.kind === "text") continue;
      addWorkflowDocumentAsset(assets, {
        id: artifact.id,
        kind: artifact.kind,
        sourceNodeId: artifact.sourceNodeId ?? node.id,
        fileName: artifact.label,
        url: artifact.url,
        width: artifact.width,
        height: artifact.height,
      });
    }
  }

  return Array.from(assets.values());
}

function sanitizeWorkflowDocumentSnapshot(snapshot: WorkflowDocumentSnapshot): WorkflowDocumentSnapshot {
  const artifactMediaRefs = collectWorkflowArtifactMediaRefs(snapshot.nodes);

  return {
    nodes: snapshot.nodes.map((node) =>
      sanitizeWorkflowNodeForStorage(node, { preserveUiState: true, artifactMediaRefs })
    ),
    edges: snapshot.edges.map((edge) => sanitizeWorkflowEdgeForStorage(edge, { preserveUiState: true })),
    canvasGroups: normalizeWorkflowCanvasGroups(snapshot.canvasGroups),
    canvasAssetRefs: normalizeCanvasAssetRefs(snapshot.canvasAssetRefs),
    selection: normalizeWorkflowDocumentSelection(snapshot.selection),
  };
}

function sanitizeWorkflowDocumentHistory(history?: WorkflowDocumentHistory): WorkflowDocumentHistory {
  if (!history) return emptyWorkflowDocumentHistory;

  return {
    undoStack: history.undoStack.map((action) => ({
      ...action,
      before: sanitizeWorkflowDocumentSnapshot(action.before),
      after: sanitizeWorkflowDocumentSnapshot(action.after),
    })),
    redoStack: history.redoStack.map((action) => ({
      ...action,
      before: sanitizeWorkflowDocumentSnapshot(action.before),
      after: sanitizeWorkflowDocumentSnapshot(action.after),
    })),
  };
}

function getJsonByteLength(value: unknown) {
  const json = JSON.stringify(value);
  return workflowDocumentTextEncoder ? workflowDocumentTextEncoder.encode(json).length : json.length;
}

function getWorkflowDocumentHistoryByteLength(
  undoStack: { bytes: number }[],
  redoStack: { bytes: number }[]
) {
  const emptyHistoryBytes = getJsonByteLength({ undoStack: [], redoStack: [] });
  const undoBytes = undoStack.reduce((total, action) => total + action.bytes, 0);
  const redoBytes = redoStack.reduce((total, action) => total + action.bytes, 0);
  const undoCommaBytes = undoStack.length > 1 ? undoStack.length - 1 : 0;
  const redoCommaBytes = redoStack.length > 1 ? redoStack.length - 1 : 0;
  return emptyHistoryBytes + undoBytes + redoBytes + undoCommaBytes + redoCommaBytes;
}

function trimWorkflowDocumentHistoryByByteLimit(history: WorkflowDocumentHistory): WorkflowDocumentHistory {
  const undoStack = history.undoStack.map((action) => ({ action, bytes: getJsonByteLength(action) }));
  const redoStack = history.redoStack.map((action) => ({ action, bytes: getJsonByteLength(action) }));
  let historyBytes = getWorkflowDocumentHistoryByteLength(undoStack, redoStack);

  while (historyBytes > SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT) {
    if (redoStack.length > 1) {
      const [removed] = redoStack.splice(0, 1);
      historyBytes -= removed.bytes + 1;
      continue;
    }

    if (undoStack.length > 1) {
      const [removed] = undoStack.splice(0, 1);
      historyBytes -= removed.bytes + 1;
      continue;
    }

    break;
  }

  return {
    undoStack: undoStack.map((item) => item.action),
    redoStack: redoStack.map((item) => item.action),
  };
}

export function trimWorkflowDocumentHistoryForServerStorage(history?: WorkflowDocumentHistory): WorkflowDocumentHistory {
  const limitedRawHistory: WorkflowDocumentHistory = {
    undoStack: history?.undoStack.slice(-SERVER_WORKFLOW_DOCUMENT_HISTORY_UNDO_LIMIT) ?? [],
    redoStack: history?.redoStack.slice(-SERVER_WORKFLOW_DOCUMENT_HISTORY_REDO_LIMIT) ?? [],
  };
  const sanitizedHistory = sanitizeWorkflowDocumentHistory(limitedRawHistory);
  const limitedHistory = {
    undoStack: sanitizedHistory.undoStack,
    redoStack: sanitizedHistory.redoStack,
  };

  return trimWorkflowDocumentHistoryByByteLimit(limitedHistory);
}

export function buildServerWorkflowDocument(document: WorkflowDocument): WorkflowDocument {
  return {
    ...document,
    history: trimWorkflowDocumentHistoryForServerStorage(document.history),
  };
}

function normalizeWorkflowDocumentSelection(value: unknown): WorkflowDocumentSelection {
  const candidate = value && typeof value === "object" ? (value as Partial<WorkflowDocumentSelection>) : {};
  const selectedNodeIds = Array.isArray(candidate.selectedNodeIds)
    ? candidate.selectedNodeIds.filter((id): id is string => typeof id === "string")
    : [];
  const selectedEdgeIds = Array.isArray(candidate.selectedEdgeIds)
    ? candidate.selectedEdgeIds.filter((id): id is string => typeof id === "string")
    : [];
  const selectedNodeId =
    typeof candidate.selectedNodeId === "string" && selectedNodeIds.includes(candidate.selectedNodeId)
      ? candidate.selectedNodeId
      : (selectedNodeIds[0] ?? null);

  return {
    selectedNodeId,
    selectedNodeIds: Array.from(new Set(selectedNodeIds)),
    selectedEdgeIds: Array.from(new Set(selectedEdgeIds)),
  };
}

function normalizeWorkflowDocumentSnapshot(value: unknown): WorkflowDocumentSnapshot | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<WorkflowDocumentSnapshot>;
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) return null;

  const normalizedNodes = (candidate.nodes as WorkflowCanvasNode[]).map(normalizeNode);
  const edges = normalizeWorkflowEdges(normalizedNodes, candidate.edges as WorkflowCanvasEdge[]);
  const nodes = normalizeWorkflowAgentInputReferences(normalizedNodes, edges);

  return {
    nodes,
    edges,
    canvasGroups: normalizeWorkflowCanvasGroups(candidate.canvasGroups),
    canvasAssetRefs: normalizeCanvasAssetRefs(candidate.canvasAssetRefs),
    selection: normalizeWorkflowDocumentSelection(candidate.selection),
  };
}

function normalizeWorkflowDocumentHistoryAction(value: unknown): WorkflowDocumentHistoryAction | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<WorkflowDocumentHistoryAction>;
  const before = normalizeWorkflowDocumentSnapshot(candidate.before);
  const after = normalizeWorkflowDocumentSnapshot(candidate.after);
  if (!before || !after) return null;

  return {
    type: "SNAPSHOT",
    label: typeof candidate.label === "string" ? candidate.label : "Canvas action",
    before,
    after,
  };
}

function normalizeWorkflowDocumentHistory(value: unknown): WorkflowDocumentHistory {
  if (!value || typeof value !== "object") return emptyWorkflowDocumentHistory;

  const candidate = value as Partial<WorkflowDocumentHistory>;
  const undoStack = Array.isArray(candidate.undoStack)
    ? candidate.undoStack.map(normalizeWorkflowDocumentHistoryAction).filter((action): action is WorkflowDocumentHistoryAction => Boolean(action))
    : [];
  const redoStack = Array.isArray(candidate.redoStack)
    ? candidate.redoStack.map(normalizeWorkflowDocumentHistoryAction).filter((action): action is WorkflowDocumentHistoryAction => Boolean(action))
    : [];

  return {
    undoStack,
    redoStack,
  };
}

function normalizeWorkflowDocumentAssets(value: unknown): WorkflowDocumentAsset[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((asset) => {
    if (!asset || typeof asset !== "object") return [];
    const candidate = asset as Partial<WorkflowDocumentAsset>;
    if (typeof candidate.id !== "string") return [];

    return [
      {
        id: candidate.id,
        kind: candidate.kind ?? "asset",
        sourceNodeId: typeof candidate.sourceNodeId === "string" ? candidate.sourceNodeId : undefined,
        fileName: typeof candidate.fileName === "string" ? candidate.fileName : undefined,
        url: typeof candidate.url === "string" && !isTransientWorkflowAssetUrl(candidate.url) ? candidate.url : undefined,
        width: typeof candidate.width === "number" ? candidate.width : undefined,
        height: typeof candidate.height === "number" ? candidate.height : undefined,
      },
    ];
  });
}

export function buildWorkflowDocument(input: {
  id: string;
  name: string;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups?: WorkflowCanvasGroup[];
  canvasAssetRefs?: WorkflowCanvasAssetRef[];
  assets?: WorkflowDocumentAsset[];
  viewport: WorkflowDocument["viewport"];
  history?: WorkflowDocumentHistory;
}): WorkflowDocument {
  const artifactMediaRefs = collectWorkflowArtifactMediaRefs(input.nodes);
  const sanitizedNodes = input.nodes.map((node) => sanitizeWorkflowNodeForStorage(node, { artifactMediaRefs }));
  const sanitizedEdges = input.edges.map((edge) => sanitizeWorkflowEdgeForStorage(edge));
  const nodeIds = sanitizedNodes.map((node) => node.id);

  return {
    version: 1,
    id: input.id,
    name: input.name,
    nodes: sanitizedNodes,
    edges: sanitizedEdges,
    canvasGroups: cleanupWorkflowCanvasGroups(normalizeWorkflowCanvasGroups(input.canvasGroups), nodeIds),
    canvasAssetRefs: cleanupCanvasAssetRefsAfterNodeDelete(normalizeCanvasAssetRefs(input.canvasAssetRefs), sanitizedNodes),
    assets: input.assets ?? collectWorkflowDocumentAssets(sanitizedNodes),
    viewport: input.viewport,
    history: sanitizeWorkflowDocumentHistory(input.history),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeWorkflowDocument(value: unknown): WorkflowDocument | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<WorkflowDocument>;
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) return null;
  const normalizedNodes = (candidate.nodes as WorkflowCanvasNode[]).map(normalizeNode);
  const edges = normalizeWorkflowEdges(normalizedNodes, candidate.edges as WorkflowCanvasEdge[]);
  const nodes = normalizeWorkflowAgentInputReferences(normalizedNodes, edges);

  return {
    version: 1,
    id: typeof candidate.id === "string" ? candidate.id : "local-workflow",
    name: typeof candidate.name === "string" ? candidate.name : "Untitled",
    updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : new Date().toISOString(),
    nodes,
    edges,
    canvasGroups: cleanupWorkflowCanvasGroups(normalizeWorkflowCanvasGroups(candidate.canvasGroups), nodes.map((node) => node.id)),
    canvasAssetRefs: cleanupCanvasAssetRefsAfterNodeDelete(normalizeCanvasAssetRefs(candidate.canvasAssetRefs), nodes),
    assets: normalizeWorkflowDocumentAssets(candidate.assets),
    viewport: candidate.viewport ?? { x: 0, y: 0, zoom: 1 },
    history: normalizeWorkflowDocumentHistory(candidate.history),
  };
}

export function validateWorkflow(nodes: WorkflowCanvasNode[], edges: WorkflowCanvasEdge[]): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = [];
  const executableNodes = nodes.filter((node) => node.data.kind === "text" || node.data.kind === "image" || node.data.kind === "agent");

  if (executableNodes.length === 0) {
    issues.push({ level: "error", message: "画布里还没有节点，请先添加 Text 或 Image 节点。" });
    return issues;
  }

  for (const node of executableNodes) {
    const hasImageReference = node.data.references?.some((reference) => reference.sourceNodeKind === "image") ?? false;

    if (node.data.kind === "text") {
      const params = node.data.params as WorkflowTextParams;
      if (!hasImageReference && !String(params.prompt ?? "").trim()) {
        issues.push({ nodeId: node.id, level: "warning", message: "Text 节点还没有填写提示词。" });
      }
    }

    if (node.data.kind === "image") {
      const params = node.data.params as WorkflowImageParams;
      if (!String(params.prompt ?? "").trim()) {
        issues.push({ nodeId: node.id, level: "warning", message: "Image 节点还没有填写生成描述。" });
      }
    }

    if (node.data.kind === "agent") {
      const params = node.data.params as WorkflowAgentParams;
      if (!String(params.systemPrompt ?? "").trim() && !String(params.userRequest ?? "").trim() && (node.data.references?.length ?? 0) === 0) {
        issues.push({ nodeId: node.id, level: "warning", message: "Agent 节点还没有填写元提示词或用户需求。" });
      }
    }
  }

  if (executableNodes.length > 1 && edges.length === 0) {
    issues.push({ level: "warning", message: "当前有多个节点但还没有连线，后续执行时可能无法形成完整工作流。" });
  }

  return issues;
}
