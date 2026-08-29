import { z } from "zod";

const idSchema = z.string().trim().min(1).max(240);
const summarySchema = z.string().trim().min(1).max(2_000);
const userGoalSchema = z.string().trim().min(1).max(12_000);
const timestampSchema = z.string().trim().min(1).max(80);
const referenceOrderSchema = z.number().int().min(1).max(16);

export const agentTaskKindSchema = z.enum([
  "normal_chat",
  "image_question",
  "text_to_image",
  "image_question_to_generation",
  "reference_image_generation",
  "refine_latest",
  "regenerate_from_original",
]);

export const agentTaskStatusSchema = z.enum(["active", "completed", "superseded", "failed"]);
export const agentTaskStageSchema = z.enum([
  "understanding",
  "proposed",
  "awaiting_confirmation",
  "executing",
  "waiting_for_generation",
  "completed",
  "rejected",
  "failed",
]);

export const agentTaskLineageModeSchema = z.enum([
  "fresh",
  "refine_latest",
  "reuse_original_references",
  "explicit_references",
]);

export const agentContextCandidateSourceSchema = z.enum([
  "active_task_baseline",
  "current_user_message",
  "explicit_message_image",
  "explicit_node_reference",
  "previous_generated_result",
  "original_reference",
  "selected_canvas_image",
  "ambient_canvas_image",
  "long_term_preference",
]);

export const agentContextCandidateAuthoritySchema = z.enum([
  "task",
  "explicit",
  "selected",
  "ambient",
  "memory",
]);

export const agentContextCandidateStatusSchema = z.enum([
  "available",
  "unreadable",
  "generating",
  "completed",
  "failed",
  "rejected",
]);

export const agentContextCandidateSchema = z
  .object({
    candidateId: idSchema,
    source: agentContextCandidateSourceSchema,
    authority: agentContextCandidateAuthoritySchema,
    taskId: idSchema.optional(),
    nodeId: idSchema.optional(),
    label: z.string().trim().min(1).max(240).optional(),
    summary: z.string().trim().min(1).max(2_000).optional(),
    // These values describe different evidence and must never be substituted
    // for one another when Brain chooses the final ordered references.
    explicitReferenceOrder: referenceOrderSchema.optional(),
    lineageOrder: referenceOrderSchema.optional(),
    priority: z.number().finite().optional(),
    readable: z.boolean().default(false),
    status: agentContextCandidateStatusSchema.default("available"),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const agentActiveTaskContextSchema = z
  .object({
    version: z.literal(1),
    taskId: idSchema,
    kind: agentTaskKindSchema,
    status: agentTaskStatusSchema,
    stage: agentTaskStageSchema,
    originalUserGoal: userGoalSchema,
    goalSummary: summarySchema.optional(),
    semanticTarget: summarySchema.optional(),
    sourceTurnId: idSchema,
    originalReferenceNodeIds: z.array(idSchema).max(16).default([]),
    latestGeneratedNodeIds: z.array(idSchema).max(16).default([]),
    acceptedGeneratedNodeIds: z.array(idSchema).max(16).default([]),
    rejectedGeneratedNodeIds: z.array(idSchema).max(16).default([]),
    pendingPlanId: idSchema.optional(),
    updatedAt: timestampSchema,
  })
  .strict();

export const agentTurnEnvelopeSchema = z
  .object({
    version: z.literal(1),
    turnId: idSchema,
    userMessage: userGoalSchema,
    activeTaskId: idSchema.optional(),
    explicitAttachmentIds: z.array(idSchema).max(12).default([]),
    explicitNodeReferenceIds: z.array(idSchema).max(16).default([]),
    selectedNodeIds: z.array(idSchema).max(16).default([]),
    createdAt: timestampSchema,
  })
  .strict();

export const agentContextDecisionSchema = z
  .object({
    version: z.literal(1),
    turnId: idSchema,
    taskRelation: z.enum([
      "new_task",
      "continue_active_task",
      "refine_latest",
      "regenerate_from_original",
      "reference_composition",
      "answer_only",
      "unclear",
    ]),
    activeTaskId: idSchema.optional(),
    taskKind: agentTaskKindSchema.optional(),
    nextStage: agentTaskStageSchema.optional(),
    primaryCandidateId: idSchema.optional(),
    orderedReferenceCandidateIds: z.array(idSchema).max(16).default([]),
    useActiveTask: z.boolean().default(false),
    useMessageImages: z.boolean().default(false),
    useSelectedImage: z.boolean().default(false),
    usePreviousGeneratedImage: z.boolean().default(false),
    useHistoricalTask: z.boolean().default(false),
    lineageMode: agentTaskLineageModeSchema,
    reason: z.string().trim().min(1).max(1_000),
    confidence: z.number().min(0).max(1),
    createdAt: timestampSchema,
  })
  .strict();

export const agentTaskCheckpointSchema = z
  .object({
    version: z.literal(1),
    lastTurnId: idSchema,
    activeTask: agentActiveTaskContextSchema.optional(),
    lastContextDecision: agentContextDecisionSchema.optional(),
    updatedAt: timestampSchema,
  })
  .strict();

export type AgentTaskKind = z.infer<typeof agentTaskKindSchema>;
export type AgentTaskStatus = z.infer<typeof agentTaskStatusSchema>;
export type AgentTaskStage = z.infer<typeof agentTaskStageSchema>;
export type AgentTaskLineageMode = z.infer<typeof agentTaskLineageModeSchema>;
export type AgentContextCandidate = z.infer<typeof agentContextCandidateSchema>;
export type AgentActiveTaskContext = z.infer<typeof agentActiveTaskContextSchema>;
export type AgentTurnEnvelope = z.infer<typeof agentTurnEnvelopeSchema>;
export type AgentContextDecision = z.infer<typeof agentContextDecisionSchema>;
export type AgentTaskCheckpoint = z.infer<typeof agentTaskCheckpointSchema>;

export function parseAgentActiveTaskContext(value: unknown) {
  const parsed = agentActiveTaskContextSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function parseAgentContextDecision(value: unknown) {
  const parsed = agentContextDecisionSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function parseAgentTaskCheckpoint(value: unknown) {
  const parsed = agentTaskCheckpointSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function parseAgentTurnEnvelope(value: unknown) {
  const parsed = agentTurnEnvelopeSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function validateAgentContextDecision(
  decision: AgentContextDecision,
  candidates: AgentContextCandidate[]
) {
  const knownIds = new Set(candidates.map((candidate) => candidate.candidateId));
  const referencedIds = [
    ...(decision.primaryCandidateId ? [decision.primaryCandidateId] : []),
    ...decision.orderedReferenceCandidateIds,
  ];
  const unknownCandidateIds = Array.from(new Set(referencedIds.filter((id) => !knownIds.has(id))));

  return {
    ok: unknownCandidateIds.length === 0,
    unknownCandidateIds,
  };
}

export function createAgentTurnEnvelope(input: {
  turnId: string;
  userMessage: string;
  activeTaskId?: string;
  explicitAttachmentIds?: string[];
  explicitNodeReferenceIds?: string[];
  selectedNodeIds?: string[];
  createdAt?: string;
}): AgentTurnEnvelope {
  return agentTurnEnvelopeSchema.parse({
    version: 1,
    turnId: input.turnId,
    userMessage: input.userMessage,
    ...(input.activeTaskId ? { activeTaskId: input.activeTaskId } : {}),
    explicitAttachmentIds: input.explicitAttachmentIds ?? [],
    explicitNodeReferenceIds: input.explicitNodeReferenceIds ?? [],
    selectedNodeIds: input.selectedNodeIds ?? [],
    createdAt: input.createdAt ?? new Date().toISOString(),
  });
}
