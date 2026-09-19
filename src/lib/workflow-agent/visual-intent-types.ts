import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import type { AgentImageGenerationSettings, VisualBriefTaskRef } from "./agent-types";
import type { VisualBriefReferenceImage } from "./visual-brief-types";

export type VisualIntentDomain = "visual" | "canvas" | "chat" | "project" | "ambiguous" | "unsupported";

export type VisualIntentKind =
  | "visual_new"
  | "visual_regenerate"
  | "visual_controlled_regenerate"
  | "visual_element_replace"
  | "visual_element_adjustment"
  | "visual_style_reference"
  | "visual_layout_reference"
  | "canvas_node_operation"
  | "normal_chat"
  | "ask_clarify"
  | "unsupported";

export type VisualIntentExecutionMode =
  | "visual_brief_generate"
  | "visual_brief_regenerate"
  | "visual_brief_controlled_regenerate"
  | "canvas_operation"
  | "normal_planner"
  | "normal_chat"
  | "ask_clarify"
  | "unsupported";

export type VisualIntentTargetRole =
  | "edit_target"
  | "product_reference"
  | "style_reference"
  | "layout_reference"
  | "material_reference"
  | "previous_result"
  | "selected_target"
  | "unknown";

export type VisualIntentTargetRef = {
  label?: string;
  nodeId?: string;
  attachmentId?: string;
  role: VisualIntentTargetRole;
  reason?: string;
};

export type VisualIntentDecision = {
  domain: VisualIntentDomain;
  intent: VisualIntentKind;
  executionMode: VisualIntentExecutionMode;
  targetRefs: VisualIntentTargetRef[];
  changeInstructions: string[];
  preserveInstructions: string[];
  materialInstructions: string[];
  negativeInstructions: string[];
  requiresClarification?: {
    question: string;
    reason: string;
  };
  confidence: number;
  reason: string;
};

export type VisualIntentContextPack = {
  userMessage: string;
  messageImages: Array<{
    label: string;
    nodeId?: string;
    attachmentId?: string;
    filename?: string;
    source: "message_chip" | "selected_node" | "recent_task" | "canvas_node";
  }>;
  selectedNodeIds: string[];
  selectedImages: Array<{
    nodeId: string;
    title?: string;
    visualBriefTaskId?: string;
  }>;
  recentVisualBriefTasks: VisualBriefTaskRef[];
  recentAgentMessages: Array<{
    messageId: string;
    role: "user" | "assistant" | "system";
    summary?: string;
    taskRefs?: VisualBriefTaskRef[];
  }>;
  availableCapabilities: {
    visualBriefGenerate: true;
    visualBriefControlledRegenerate: true;
    inPlaceImageEdit: false;
    maskEdit: false;
    canvasNodeOperation: true;
    normalPlanner: true;
  };
  imageGenerationSettings?: AgentImageGenerationSettings;
};

export type RouteVisualIntentInput = {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  referenceImages: VisualBriefReferenceImage[];
  contextPack: VisualIntentContextPack;
};
