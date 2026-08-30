import type {
  AgentCanvasContext,
  AgentImageGenerationSettings,
  AgentPatch,
  AgentToolCall,
  WorkflowAgentPlan,
} from "./agent-types";
import type { AgentBrainTurnPlan } from "./agent-brain-turn-schemas";
import { resolveAgentImageBatchSpec } from "./agent-image-batch";
import { ensureIndependentImagePrompt } from "./image-prompt-constraints";

export type AgentBrainActionCompilerFailureCode =
  | "invalid_decision"
  | "missing_action"
  | "prompt_count_mismatch"
  | "unsafe_prompt"
  | "duplicate_reference"
  | "missing_reference"
  | "unreadable_reference"
  | "lineage_mismatch"
  | "plan_capacity_exceeded";

export type AgentBrainActionCompilationResult =
  | {
      ok: true;
      plan: WorkflowAgentPlan;
      runId: string;
      batchId: string;
      generatedNodeIds: string[];
      orderedReferenceNodeIds: string[];
    }
  | {
      ok: false;
      code: AgentBrainActionCompilerFailureCode;
      detail: string;
    };

type AgentBrainActionCompilerInput = {
  userMessage: string;
  brainPlan: AgentBrainTurnPlan;
  canvasContext: AgentCanvasContext;
  imageGenerationSettings?: AgentImageGenerationSettings;
  runId?: string;
  createId?: (prefix: string) => string;
  createdAt?: string;
};

const unsafePromptPatterns = [
  /data:image\//i,
  /blob:/i,
  /sk-[a-z0-9_-]{10,}/i,
  /(authorization|api[-_ ]?key|token)\s*[:=]/i,
  /run_image_generation/i,
  /tool\s*call/i,
  /visual\s*task/i,
  /visual\s*brief/i,
  /gateway/i,
  /\bzod\b/i,
  /\bschema\b/i,
];

function defaultCreateId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function clampText(value: string, maxLength: number) {
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : `${trimmed.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function isSafeFinalPrompt(prompt: string) {
  const normalized = prompt.trim();
  return Boolean(normalized) && !unsafePromptPatterns.some((pattern) => pattern.test(normalized));
}

function resolveNodePosition(
  context: AgentCanvasContext,
  orderedReferenceNodeIds: string[],
  index: number
) {
  const column = index % 4;
  const row = Math.floor(index / 4);
  const anchor = orderedReferenceNodeIds.length
    ? context.nodes.find((node) => node.id === orderedReferenceNodeIds[0])
    : undefined;
  if (anchor) {
    return {
      x: anchor.position.x + 420 + column * 280,
      y: anchor.position.y + row * 360,
    };
  }

  return {
    x: context.viewport.x + 120 + column * 280,
    y: context.viewport.y + 120 + row * 360,
  };
}

function validateReferences(input: AgentBrainActionCompilerInput): AgentBrainActionCompilationResult | undefined {
  const action = input.brainPlan.action;
  if (!action) {
    return { ok: false, code: "missing_action", detail: "The Brain execute decision has no image action." };
  }

  const referenceIds = action.orderedReferenceNodeIds;
  if (new Set(referenceIds).size !== referenceIds.length) {
    return { ok: false, code: "duplicate_reference", detail: "Reference ids must be unique and ordered." };
  }

  const imageNodesById = new Map(
    input.canvasContext.nodes.filter((node) => node.kind === "image").map((node) => [node.id, node] as const)
  );
  for (const nodeId of referenceIds) {
    const node = imageNodesById.get(nodeId);
    if (!node) {
      return { ok: false, code: "missing_reference", detail: `Reference image is no longer available: ${nodeId}` };
    }
    if (!node.imageSummary?.hasUsableImage && !node.imageSummary?.usableImage) {
      return { ok: false, code: "unreadable_reference", detail: `Reference image is not readable: ${nodeId}` };
    }
  }

  if (action.lineageMode === "fresh" && referenceIds.length > 0) {
    return { ok: false, code: "lineage_mismatch", detail: "Fresh generation cannot use reference images." };
  }
  if (
    action.lineageMode === "refine_latest" &&
    (!input.brainPlan.contextUsage.targetNodeId || !referenceIds.includes(input.brainPlan.contextUsage.targetNodeId))
  ) {
    return {
      ok: false,
      code: "lineage_mismatch",
      detail: "Refining the latest image requires that image in the ordered references.",
    };
  }
  if (
    (action.lineageMode === "explicit_references" || action.lineageMode === "reuse_original_references") &&
    referenceIds.length === 0
  ) {
    return { ok: false, code: "lineage_mismatch", detail: "This generation mode requires reference images." };
  }

  return undefined;
}

export function compileAgentBrainAction(
  input: AgentBrainActionCompilerInput
): AgentBrainActionCompilationResult {
  if (input.brainPlan.decision !== "execute") {
    return { ok: false, code: "invalid_decision", detail: "Only execute decisions can be compiled." };
  }

  const action = input.brainPlan.action;
  if (!action) {
    return { ok: false, code: "missing_action", detail: "The Brain execute decision has no image action." };
  }

  const referenceFailure = validateReferences(input);
  if (referenceFailure) return referenceFailure;

  const batchSpec = resolveAgentImageBatchSpec({
    requestedCount: action.requestedCount,
    imageGenerationSettings: input.imageGenerationSettings,
  });
  const count = batchSpec.batchCount;
  if (count < 1 || count > 8 || (action.finalPrompts.length !== 1 && action.finalPrompts.length !== count)) {
    return {
      ok: false,
      code: "prompt_count_mismatch",
      detail: "Final prompts must contain one shared prompt or one prompt per output.",
    };
  }
  if (action.finalPrompts.some((prompt) => !isSafeFinalPrompt(prompt))) {
    return { ok: false, code: "unsafe_prompt", detail: "The final image prompt failed the execution safety check." };
  }
  if (count * (1 + action.orderedReferenceNodeIds.length * 2) > 56) {
    return {
      ok: false,
      code: "plan_capacity_exceeded",
      detail: "The requested output and reference combination exceeds the safe patch limit.",
    };
  }

  const createId = input.createId ?? defaultCreateId;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const runId = input.runId ?? createId("agent_brain_run");
  const batchId = createId("agent_brain_batch");
  const imageGenerationSettings = batchSpec.nodeImageGenerationSettings;
  const prompts = Array.from({ length: count }, (_, index) => action.finalPrompts[index] ?? action.finalPrompts[0]);
  const createNodePatches: AgentPatch[] = [];
  const referencePatches: AgentPatch[] = [];
  const toolCalls: AgentToolCall[] = [];
  const generatedNodeIds: string[] = [];

  prompts.forEach((prompt, index) => {
    const nodeId = createId("agent_brain_image");
    const batchItemId = createId("agent_brain_batch_item");
    const finalImagePrompt = ensureIndependentImagePrompt(prompt);
    generatedNodeIds.push(nodeId);
    createNodePatches.push({
      op: "create_node",
      nodeId,
      nodeKind: "image",
      position: resolveNodePosition(input.canvasContext, action.orderedReferenceNodeIds, index),
      node: {
        title: count === 1 ? "AI Image" : `AI Image ${index + 1}`,
        eyebrow: "Image",
        prompt: finalImagePrompt,
        model: imageGenerationSettings?.model ?? "gpt-image-2",
        mode: "generate",
        status: "running",
        imageGenerationSettings,
        visualBrief: {
          ...(action.orderedReferenceNodeIds.length === 0 ? { route: "text_to_image" as const } : {}),
          taskId: batchId,
          originalUserMessage: input.userMessage,
          finalImagePrompt,
          referenceRoles: action.orderedReferenceNodeIds.map((sourceNodeId, referenceIndex) => ({
            imageId: `node:${sourceNodeId}`,
            nodeId: sourceNodeId,
            order: referenceIndex + 1,
            role:
              action.lineageMode === "refine_latest" && sourceNodeId === input.brainPlan.contextUsage.targetNodeId
                ? ("edit_target" as const)
                : ("style_reference" as const),
            roleDescription: "Use this canvas image as an ordered visual reference for the current request.",
            mustPreserve: [],
            mustNotCopy: ["Do not copy unreadable or distorted text from the reference image."],
          })),
          mustPreserve: [],
          mustChange: [clampText(input.brainPlan.intentSummary, 500)],
          negativeConstraints: [],
          sourceReferenceNodeIds: [...action.orderedReferenceNodeIds],
          createdAt,
        },
      },
    });

    for (const sourceNodeId of action.orderedReferenceNodeIds) {
      referencePatches.push(
        { op: "create_edge", sourceNodeId, targetNodeId: nodeId },
        { op: "add_node_reference", nodeId, sourceNodeId }
      );
    }
    toolCalls.push({
      id: batchItemId,
      name: "run_image_generation",
      arguments: {
        nodeId,
        runId,
        batchId,
        batchItemId,
        batchIndex: index + 1,
        batchCount: count,
      },
    });
  });

  return {
    ok: true,
    runId,
    batchId,
    generatedNodeIds,
    orderedReferenceNodeIds: [...action.orderedReferenceNodeIds],
    plan: {
      source: "brain",
      intent: "create_image_node",
      summary: clampText(input.brainPlan.intentSummary, 400),
      estimatedNodeCount: count,
      estimatedToolCallCount: count,
      steps: [
        { kind: "analysis", title: "理解生成目标", detail: "由统一 Brain 完成本轮语义判断和最终提示词编写。" },
        { kind: "patch", title: "创建图片节点与引用", detail: "先写入提示词、参数和有序参考关系。" },
        { kind: "tool_call", title: "执行图片生成", detail: "使用现有图片生成执行器回填结果。" },
      ],
      actions: [],
      patches: [...createNodePatches, ...referencePatches],
      toolCalls,
      requiresConfirmation: false,
    },
  };
}
