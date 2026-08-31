import type { Edge, Node, Viewport } from "@xyflow/react";
import type { WorkflowVisualBriefMetadata } from "@/lib/workflow-agent/visual-brief-types";

export type WorkflowNodeKind = "text" | "image" | "annotation" | "agent";
export type WorkflowCanvasNodeKind = WorkflowNodeKind | "model3d" | "control-map";
export type WorkflowExecutableNodeKind = "text" | "image" | "agent";
export type WorkflowControlMapProcessor = "canny" | "lineart" | "depth" | "pose";
export type WorkflowRunStatus = "idle" | "ready" | "warning" | "running" | "success" | "error" | "cancelled";
export type WorkflowArtifactKind = "text" | "image" | "video" | "asset" | "json";
export type WorkflowNodePortKind = WorkflowArtifactKind | "any";

export type WorkflowSuggestion = {
  label: string;
  icon: "pen" | "video" | "prompt" | "image" | "film" | "swap";
};

export type WorkflowNodeReference = {
  id: string;
  sourceNodeId: string;
  sourceNodeKind: WorkflowNodeKind;
  title: string;
  label: string;
  targetInputId?: string;
  imageUrl?: string;
  imageName?: string;
  imageArtifactId?: string;
  createdAt: string;
};

export type WorkflowNodeInput = {
  id: string;
  label: string;
  kind: WorkflowNodePortKind;
  multiple: boolean;
  required: boolean;
  sourceNodeIds: string[];
};

export type WorkflowNodeOutput = {
  id: string;
  label: string;
  kind: WorkflowNodePortKind;
  artifactIds: string[];
};

export type WorkflowArtifact = {
  id: string;
  kind: WorkflowArtifactKind;
  label: string;
  createdAt: string;
  sourceNodeId?: string;
  sourceOutputId?: string;
  url?: string;
  text?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  metadata?: Record<string, unknown>;
};

export type WorkflowNodeRunError = {
  message: string;
  code?: string;
  at: string;
};

export type WorkflowNodeRunHistoryEntry = {
  id: string;
  status: WorkflowRunStatus;
  startedAt: string;
  completedAt?: string;
  inputArtifactIds: string[];
  outputArtifactIds: string[];
  message?: string;
};

export type WorkflowTextParams = {
  prompt: string;
  model: string;
  providerId?: string;
  mode: "script" | "video" | "reverse-prompt";
  textBoxWidth?: number;
  textBoxHeight?: number;
};

export type WorkflowAgentParams = {
  systemPrompt: string;
  userRequest: string;
  outputText: string;
  model: string;
  providerId?: string;
  width?: number;
  height?: number;
  collapsed?: boolean;
  systemPromptHeight?: number;
  referenceMediaHeight?: number;
  userRequestHeight?: number;
  outputHeight?: number;
};

export type WorkflowAnnotationParams = {
  text: string;
  width?: number;
  height?: number;
  fontSize?: number;
};

export type WorkflowModel3DParams = Record<string, unknown>;

export type WorkflowControlMapParams = {
  processor: WorkflowControlMapProcessor;
};

export type WorkflowImageParams = {
  prompt: string;
  model: string;
  providerId?: string;
  sourceKind?: "asset" | "history" | "upload" | "generated";
  sourceId?: string;
  sourceLabel?: string;
  sourcePrompt?: string;
  sourceModelName?: string;
  sourceImageUrl?: string;
  sourceImageName?: string;
  sourceImageArtifactId?: string;
  sourceImageWidth?: number;
  sourceImageHeight?: number;
  displayImageWidth?: number;
  displayImageHeight?: number;
  promptBoxHeight?: number;
  aspectRatio: string;
  quality: "low" | "medium" | "high";
  resolution: "1k" | "2k" | "4k";
  cameraControl: boolean;
  panorama: boolean;
  multiplier: string;
  price: string;
};

export type WorkflowNodeParams =
  | WorkflowTextParams
  | WorkflowAgentParams
  | WorkflowImageParams
  | WorkflowAnnotationParams
  | WorkflowModel3DParams
  | WorkflowControlMapParams;

export type WorkflowNodeData = Record<string, unknown> & {
  kind: WorkflowCanvasNodeKind;
  title: string;
  eyebrow: string;
  suggestions: WorkflowSuggestion[];
  references: WorkflowNodeReference[];
  inputs: WorkflowNodeInput[];
  outputs: WorkflowNodeOutput[];
  artifacts: WorkflowArtifact[];
  error?: WorkflowNodeRunError;
  history: WorkflowNodeRunHistoryEntry[];
  params: WorkflowNodeParams;
  status: WorkflowRunStatus;
  runningStartedAt?: string;
  canCancelGeneration?: boolean;
  highlighted?: boolean;
  autoFocusAnnotation?: boolean;
  visualBrief?: WorkflowVisualBriefMetadata;
};

export type WorkflowCanvasNode = Node<WorkflowNodeData, "workflowNode" | "agentNode" | "model3dNode" | "controlMapNode">;
export type WorkflowCanvasEdge = Edge;

export type WorkflowModal = "assets" | "workflows" | "history" | "director" | "edit" | null;

export type WorkflowDocumentAsset = {
  id: string;
  kind: WorkflowArtifactKind;
  sourceNodeId?: string;
  fileName?: string;
  url?: string;
  width?: number;
  height?: number;
};

export type WorkflowCanvasGroup = {
  id: string;
  name: string;
  nodeIds: string[];
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WorkflowCanvasAssetRefGroup = "person" | "scene" | "object" | "style" | "other";

export type WorkflowCanvasAssetRef = {
  id: string;
  assetId: string;
  group: WorkflowCanvasAssetRefGroup;
  sourceNodeId: string;
  createdAt: string;
  updatedAt: string;
};

export type WorkflowDocumentSelection = {
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
};

export type WorkflowDocumentSnapshot = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  selection: WorkflowDocumentSelection;
};

export type WorkflowDocumentHistoryAction = {
  type: "SNAPSHOT";
  label: string;
  before: WorkflowDocumentSnapshot;
  after: WorkflowDocumentSnapshot;
};

export type WorkflowDocumentHistory = {
  undoStack: WorkflowDocumentHistoryAction[];
  redoStack: WorkflowDocumentHistoryAction[];
};

export type WorkflowDocument = {
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  assets: WorkflowDocumentAsset[];
  viewport: Viewport;
  history: WorkflowDocumentHistory;
};

export type WorkflowValidationIssue = {
  nodeId?: string;
  level: "error" | "warning";
  message: string;
};
