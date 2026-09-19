import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import type { AgentCanvasContext, AgentMessage } from "./agent-types";
import {
  createAgentBrainTurnFallbackPlan,
  parseAgentBrainTurnPlan,
  type AgentBrainPendingPlan,
  type AgentBrainRawShape,
  type AgentBrainTurnParseResult,
  type AgentBrainTurnPlan,
} from "./agent-brain-turn-schemas";
import type { ReasoningMessageContent } from "./reasoning-runtime";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";
import type {
  AgentActiveTaskContext,
  AgentContextCandidate,
  AgentTurnEnvelope,
} from "./agent-task-context";
import type { VisualTaskContextImage, VisualTaskContextPack } from "./visual-task-context-pack";
import {
  collectImageQuestionImages,
  prepareImageQuestionImagesForReasoning,
} from "./image-question-planner";

const AGENT_BRAIN_SYSTEM_PROMPT = [
  "You are the single primary Brain for the Minflow canvas Agent.",
  "Understand the user's natural-language goal before considering any tool or canvas action.",
  "Return one JSON object only. Do not include markdown or text outside the JSON.",
  "Allowed decision values: reply, clarify, propose, execute.",
  "reply: answer naturally without a canvas action.",
  "clarify: ask only when a required image/target is missing or several targets are equally plausible.",
  "propose: analyze the actual image and show a concise diagnosis/optimization proposal, but do not execute.",
  "execute: the user has authorized image generation; return a generate_images action.",
  "Natural confirmation such as 按这个方案生成, 可以就这么改, or 那你做一版 may authorize the latest pending plan.",
  "A direct request such as 优化并生成 or 直接生成四张 is already authorized and must not be confirmed again.",
  "The user never needs to mention canvas, nodes, routes, tools, or generation APIs.",
  "Use explicit message images in their provided order. A selected image is ambient unless the wording refers to it.",
  "Treat the active task baseline as the current user's ongoing goal, not as an automatic image reference.",
  "Choose references from the candidate list by semantic meaning. Explicit message/node references outrank selected or ambient candidates.",
  "Candidate explicitReferenceOrder is only the user's current reference order; lineageOrder is only the original task reference order; priority ranks candidates and never determines reference order.",
  "Do not let an unrelated selected canvas image override the active task or the current message.",
  "For a fresh text-to-image request, ignore ambient selected images and use lineageMode=fresh with no references.",
  "For 更亮/更高级 after one unambiguous result, use lineageMode=refine_latest and target that result.",
  "For a completely rejected reference-based result, use lineageMode=reuse_original_references and exclude the rejected output.",
  "For a completely rejected text-only result, start fresh with no reference edge.",
  "Never invent reference ids. Only use ids listed in Allowed reference ids.",
  "Do not choose or change image model, aspect ratio, resolution, quality, provider, cost, retry, or API parameters.",
  "Do not output tool calls, patches, node positions, raw image URLs, data URLs, secrets, internal route names, or implementation terms.",
  "assistantReply is user-visible. Give conclusions, not private chain-of-thought.",
  "requiresCanvasExecution is true only when decision=execute.",
  "For execute, finalPrompts contains either one shared final prompt or one prompt per explicitly requested output, up to 8.",
  "When the user expresses an output count, set action.requestedCount to that count. If finalPrompts has multiple entries, requestedCount is required and must equal finalPrompts.length. The count comes only from the user's natural-language intent, never from image-generation settings.",
  "Every requested output is an independent image-generation task and independent canvas image node. Never combine multiple outputs into a collage, contact sheet, or single multi-panel image.",
  "JSON shape: { decision, assistantReply, intentSummary, contextUsage, pendingPlan?, action?, clarificationQuestion?, confidence, requiresCanvasExecution }.",
].join("\n");

type BrainImageRole =
  | "explicit_message_reference"
  | "selected_target"
  | "pending_plan_reference"
  | "lineage_candidate";

type BrainImageInput = {
  referenceId: string;
  nodeId?: string;
  label?: string;
  role: BrainImageRole;
  imageUrl?: string;
  source: VisualTaskContextImage["source"];
};

export type AgentBrainTurnPlannerInput = {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  conversation?: AgentMessage[];
  canvasContext?: AgentCanvasContext;
  visualTaskContextPack?: VisualTaskContextPack;
  pendingPlan?: AgentBrainPendingPlan;
  model?: string;
  requestOrigin?: string;
  activeTaskContext?: AgentActiveTaskContext;
  turnEnvelope?: AgentTurnEnvelope;
  contextCandidates?: AgentContextCandidate[];
};

export type AgentBrainTurnPlannerResult = AgentBrainTurnParseResult;

type ReasoningPart = Exclude<ReasoningMessageContent, string>[number];

function sanitizeContextText(value: string | undefined, maxLength: number) {
  return (value ?? "")
    .replace(/data:image\/[^\s"']+/gi, "[image-data]")
    .replace(/blob:[^\s"']+/gi, "[blob-url]")
    .replace(/sk-[a-z0-9_-]{10,}/gi, "[secret]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isReadableBrainImageUrl(value: string | undefined) {
  const normalized = value?.trim();
  return Boolean(normalized) && !normalized?.toLowerCase().startsWith("blob:");
}

function getReferenceId(image: VisualTaskContextImage) {
  return image.nodeId?.trim() || image.imageId.trim();
}

function collectBrainImages(input: AgentBrainTurnPlannerInput) {
  const result: BrainImageInput[] = [];
  const seen = new Set<string>();

  const append = (image: VisualTaskContextImage, role: BrainImageRole) => {
    const referenceId = getReferenceId(image);
    if (!referenceId || seen.has(referenceId) || result.length >= 12) return;
    seen.add(referenceId);
    result.push({
      referenceId,
      nodeId: image.nodeId,
      label: sanitizeContextText(image.label || image.title, 120) || undefined,
      role,
      imageUrl: isReadableBrainImageUrl(image.imageUrl) ? image.imageUrl?.trim() : undefined,
      source: image.source,
    });
  };

  for (const image of input.visualTaskContextPack?.messageImages ?? []) append(image, "explicit_message_reference");
  for (const image of input.visualTaskContextPack?.selectedImages ?? []) append(image, "selected_target");

  for (const nodeId of input.pendingPlan?.orderedReferenceNodeIds ?? []) {
    const node = input.canvasContext?.nodes.find((candidate) => candidate.id === nodeId && candidate.kind === "image");
    if (!node) continue;
    append(
      {
        imageId: `node:${node.id}`,
        nodeId: node.id,
        label: node.title,
        title: node.title,
        imageUrl: node.imageSummary?.usableImage?.imageUrl,
        source: "visual_brief_task",
        isGenerated: false,
      },
      "pending_plan_reference"
    );
  }

  for (const image of input.visualTaskContextPack?.currentImageCandidates ?? []) append(image, "lineage_candidate");

  return result;
}

async function prepareBrainImagesForReasoning(images: BrainImageInput[], requestOrigin: string | undefined) {
  const prepared: BrainImageInput[] = [];

  for (const [index, image] of images.entries()) {
    const imageUrl = image.imageUrl?.trim();
    if (!imageUrl || imageUrl.toLowerCase().startsWith("blob:")) {
      prepared.push({ ...image, imageUrl: undefined });
      continue;
    }
    if (imageUrl.toLowerCase().startsWith("data:image/")) {
      prepared.push(image);
      continue;
    }

    try {
      const collected = collectImageQuestionImages({
        referenceImages: [
          {
            nodeId: image.nodeId ?? image.referenceId,
            order: index + 1,
            label: image.label ?? `Image ${index + 1}`,
            imageUrl,
          },
        ],
        requestOrigin,
        userMessage: "Inspect this image for the current Agent turn.",
      });
      const transport = await prepareImageQuestionImagesForReasoning({
        images: collected,
        requestOrigin,
      });
      prepared.push({ ...image, imageUrl: transport.images[0]?.providerImageUrl });
    } catch {
      prepared.push({ ...image, imageUrl: undefined });
    }
  }

  return prepared;
}

function summarizeCanvasContext(context: AgentCanvasContext | undefined) {
  const nodes = context?.nodes ?? [];
  const selectedNodeIds = new Set(context?.selectedNodeIds ?? []);
  const selectedNodes = nodes.filter((node) => selectedNodeIds.has(node.id));
  return {
    nodeCount: nodes.length,
    imageNodeCount: nodes.filter((node) => node.kind === "image").length,
    selectedNodeCount: selectedNodes.length,
    selectedImageNodeIds: selectedNodes.filter((node) => node.kind === "image").map((node) => node.id).slice(0, 8),
    focusedNodeId: context?.focusedNodeId,
  };
}

function summarizeConversation(conversation: AgentMessage[] | undefined) {
  return (conversation ?? []).slice(-8).map((message) => ({
    role: message.role,
    content: sanitizeContextText(message.content, 500),
    hasImageQuestionContext: message.imageQuestionContext?.status === "success",
    generatedNodeIds: message.visualAgentGenerationPlan?.generatedNodeIds.slice(0, 8) ?? [],
    visualBriefTasks: (message.visualBriefTaskRefs ?? []).slice(-3).map((task) => ({
      taskId: task.taskId,
      sourceReferenceNodeIds: task.sourceReferenceNodeIds.slice(0, 8),
      generatedNodeIds: task.generatedNodeIds.slice(0, 8),
      primaryGeneratedNodeId: task.primaryGeneratedNodeId,
    })),
  }));
}

function summarizeLineage(contextPack: VisualTaskContextPack | undefined) {
  return (contextPack?.recentVisualBriefTasks ?? []).slice(-8).map((task) => ({
    taskId: task.taskId,
    sourceReferenceNodeIds: task.sourceReferenceNodeIds.slice(0, 8),
    generatedNodeIds: task.generatedNodeIds.slice(0, 8),
    primaryGeneratedNodeId: task.primaryGeneratedNodeId,
    originalUserMessage: sanitizeContextText(task.originalUserMessage, 500) || undefined,
    finalImagePromptSummary: sanitizeContextText(task.finalImagePromptSummary, 700) || undefined,
  }));
}

function rawShapeOf(value: unknown): AgentBrainRawShape {
  if (value == null) return "empty";
  if (typeof value === "string") return value.trim() ? "text" : "empty";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  return "primitive";
}

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Agent Brain returned an empty response.");
  const schemaIssueCodes: string[] = [];
  const hasFence = /^```(?:json)?\s*/i.test(trimmed) || /\s*```$/i.test(trimmed);
  const withoutFence = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  if (hasFence) schemaIssueCodes.push("stripped_markdown_fence");

  try {
    const value = JSON.parse(withoutFence) as unknown;
    return { value, rawShape: rawShapeOf(value), schemaIssueCodes };
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("Agent Brain did not return valid JSON.");
    }
    const value = JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
    return {
      value,
      rawShape: rawShapeOf(value),
      schemaIssueCodes: [...schemaIssueCodes, "extracted_json_object"],
    };
  }
}

function referencedIds(plan: AgentBrainTurnPlan) {
  return [
    ...plan.contextUsage.orderedReferenceNodeIds,
    ...(plan.contextUsage.targetNodeId ? [plan.contextUsage.targetNodeId] : []),
    ...(plan.pendingPlan?.orderedReferenceNodeIds ?? []),
    ...(plan.action?.orderedReferenceNodeIds ?? []),
  ];
}

function validateKnownReferenceIds(result: AgentBrainTurnParseResult, allowedReferenceIds: Set<string>) {
  if (result.failureReason) return result;
  const unknownIds = Array.from(new Set(referencedIds(result.plan).filter((id) => !allowedReferenceIds.has(id))));
  if (unknownIds.length === 0) return result;
  const failureReason = `unknown_reference_id:${unknownIds.slice(0, 4).join(",")}`;
  return {
    plan: createAgentBrainTurnFallbackPlan(failureReason),
    failureReason,
    schemaIssueCodes: [...result.schemaIssueCodes, "unknown_reference_id"].slice(0, 12),
    rawShape: result.rawShape,
    recoveredByNormalizer: false,
  } satisfies AgentBrainTurnParseResult;
}

function buildUserContent(input: AgentBrainTurnPlannerInput, images: BrainImageInput[]) {
  const explicitReferenceIds = images
    .filter((image) => image.role === "explicit_message_reference")
    .map((image) => image.referenceId);
  const allowedReferenceIds = images.map((image) => image.referenceId);
  const safeContext = {
    canvas: summarizeCanvasContext(input.canvasContext),
    images: images.map((image, index) => ({
      index: index + 1,
      referenceId: image.referenceId,
      nodeId: image.nodeId,
      label: image.label,
      role: image.role,
      source: image.source,
      readable: Boolean(image.imageUrl),
    })),
    orderedExplicitReferenceIds: explicitReferenceIds,
    allowedReferenceIds,
    pendingPlan: input.pendingPlan,
    recentConversation: summarizeConversation(input.conversation),
    recentLineage: summarizeLineage(input.visualTaskContextPack),
    activeTaskContext: input.activeTaskContext
      ? {
          taskId: input.activeTaskContext.taskId,
          kind: input.activeTaskContext.kind,
          status: input.activeTaskContext.status,
          stage: input.activeTaskContext.stage,
          originalUserGoal: sanitizeContextText(input.activeTaskContext.originalUserGoal, 1200),
          goalSummary: sanitizeContextText(input.activeTaskContext.goalSummary, 700),
          semanticTarget: sanitizeContextText(input.activeTaskContext.semanticTarget, 700),
          originalReferenceNodeIds: input.activeTaskContext.originalReferenceNodeIds.slice(0, 16),
          latestGeneratedNodeIds: input.activeTaskContext.latestGeneratedNodeIds.slice(0, 16),
          rejectedGeneratedNodeIds: input.activeTaskContext.rejectedGeneratedNodeIds.slice(0, 16),
        }
      : undefined,
    contextCandidates: (input.contextCandidates ?? []).map((candidate) => ({
      candidateId: candidate.candidateId,
      source: candidate.source,
      authority: candidate.authority,
      taskId: candidate.taskId,
      nodeId: candidate.nodeId,
      label: sanitizeContextText(candidate.label, 160),
      summary: sanitizeContextText(candidate.summary, 700),
      explicitReferenceOrder: candidate.explicitReferenceOrder,
      lineageOrder: candidate.lineageOrder,
      priority: candidate.priority,
      readable: candidate.readable,
      status: candidate.status,
      reason: sanitizeContextText(candidate.reason, 400),
    })),
  };

  const content: ReasoningPart[] = [
    {
      type: "text",
      text: [
        "User message:",
        sanitizeContextText(input.userMessage, 12000),
        "",
        "Safe Brain context JSON:",
        JSON.stringify(safeContext, null, 2),
        "",
        `Allowed reference ids: ${allowedReferenceIds.length ? allowedReferenceIds.join(", ") : "(none)"}`,
        "Return only AgentBrainTurnPlan JSON.",
      ].join("\n"),
    },
  ];

  for (const [index, image] of images.entries()) {
    if (!image.imageUrl) continue;
    content.push({
      type: "text",
      text: `Image context ${index + 1}: role=${image.role}; referenceId=${image.referenceId}; label=${image.label ?? "image"}`,
    });
    content.push({ type: "image_url", image_url: { url: image.imageUrl } });
  }

  return content;
}

export async function planAgentBrainTurn(input: AgentBrainTurnPlannerInput): Promise<AgentBrainTurnPlannerResult> {
  const images = await prepareBrainImagesForReasoning(collectBrainImages(input), input.requestOrigin);
  const allowedReferenceIds = new Set([
    ...images.map((image) => image.referenceId),
    ...(input.contextCandidates ?? [])
      .filter(
        (candidate): candidate is AgentContextCandidate & { nodeId: string } =>
          candidate.source !== "active_task_baseline" && Boolean(candidate.nodeId)
      )
      .map((candidate) => candidate.nodeId),
  ]);

  try {
    const result = await runWorkflowAgentReasoning({
      reasoningRunner: input.reasoningRunner,
      model: input.model?.trim() || undefined,
      messages: [
        { role: "system", content: AGENT_BRAIN_SYSTEM_PROMPT },
        { role: "user", content: buildUserContent(input, images) },
      ],
    });
    const extracted = extractJsonObject(result.content);
    const parsed = parseAgentBrainTurnPlan(extracted.value, {
      rawShape: extracted.rawShape,
      schemaIssueCodes: extracted.schemaIssueCodes,
      recoveredByNormalizer: extracted.schemaIssueCodes.length > 0,
    });
    return validateKnownReferenceIds(parsed, allowedReferenceIds);
  } catch (error) {
    const failureReason = sanitizeContextText(error instanceof Error ? error.message : "unknown_brain_turn_failure", 240);
    const issueCode = failureReason.includes("empty response")
      ? "empty_response"
      : failureReason.includes("valid JSON")
        ? "invalid_json"
        : "planner_exception";
    return {
      plan: createAgentBrainTurnFallbackPlan(failureReason || "unknown_brain_turn_failure"),
      failureReason: failureReason || "unknown_brain_turn_failure",
      schemaIssueCodes: [issueCode],
      rawShape: issueCode === "empty_response" ? "empty" : "text",
      recoveredByNormalizer: false,
    };
  }
}
