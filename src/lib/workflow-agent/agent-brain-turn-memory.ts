import { z } from "zod";
import type { AgentMessage } from "./agent-types";
import {
  agentBrainContextUsageSchema,
  agentBrainDecisionSchema,
  agentBrainPendingPlanSchema,
  type AgentBrainContextUsage,
  type AgentBrainPendingPlan,
  type AgentBrainTurnPlan,
} from "./agent-brain-turn-schemas";

export const agentBrainTurnMemorySchema = z
  .object({
    version: z.literal(1),
    decision: agentBrainDecisionSchema,
    planId: z.string().trim().min(1).max(240).optional(),
    pendingPlan: agentBrainPendingPlanSchema.optional(),
    consumedPendingPlanId: z.string().trim().min(1).max(240).optional(),
    contextUsage: agentBrainContextUsageSchema,
    createdAt: z.string().trim().min(1).max(80),
  })
  .strict()
  .superRefine((memory, ctx) => {
    if (memory.decision === "propose" && (!memory.planId || !memory.pendingPlan)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pendingPlan"],
        message: "A proposed Brain turn must persist its pending plan and plan id.",
      });
    }
    if (memory.decision !== "propose" && (memory.planId || memory.pendingPlan)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["decision"],
        message: "Only proposed Brain turns may carry a pending plan.",
      });
    }
    if (memory.consumedPendingPlanId && memory.decision !== "execute") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["consumedPendingPlanId"],
        message: "Only an execute decision may consume a pending plan.",
      });
    }
    if (
      memory.pendingPlan &&
      (memory.contextUsage.lineageMode !== memory.pendingPlan.lineageMode ||
        memory.contextUsage.orderedReferenceNodeIds.length !== memory.pendingPlan.orderedReferenceNodeIds.length ||
        memory.contextUsage.orderedReferenceNodeIds.some(
          (nodeId, index) => nodeId !== memory.pendingPlan?.orderedReferenceNodeIds[index]
        ))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pendingPlan", "orderedReferenceNodeIds"],
        message: "Persisted pending plan context must preserve reference order and lineage.",
      });
    }
  });

export type AgentBrainTurnMemory = z.infer<typeof agentBrainTurnMemorySchema>;

export type AgentBrainPendingPlanRecord = {
  planId: string;
  pendingPlan: AgentBrainPendingPlan;
  contextUsage: AgentBrainContextUsage;
  createdAt: string;
};

export function parseAgentBrainTurnMemory(value: unknown): AgentBrainTurnMemory | undefined {
  const parsed = agentBrainTurnMemorySchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function sanitizePersistedBrainText(value: string, maxLength: number) {
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[image-data-redacted]")
    .replace(/blob:[^\s"']+/gi, "[blob-url-redacted]")
    .replace(/sk-[a-z0-9_-]{10,}/gi, "[secret-redacted]")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]")
    .trim()
    .slice(0, maxLength);
}

export function sanitizeAgentBrainTurnMemory(value: unknown): AgentBrainTurnMemory | undefined {
  const memory = parseAgentBrainTurnMemory(value);
  if (!memory) return undefined;

  return agentBrainTurnMemorySchema.parse({
    ...memory,
    contextUsage: {
      ...memory.contextUsage,
      reason: sanitizePersistedBrainText(memory.contextUsage.reason, 600),
    },
    ...(memory.pendingPlan
      ? {
          pendingPlan: {
            ...memory.pendingPlan,
            candidatePrompt: sanitizePersistedBrainText(memory.pendingPlan.candidatePrompt, 6000),
            ...(memory.pendingPlan.variationDirections
              ? {
                  variationDirections: memory.pendingPlan.variationDirections.map((direction) =>
                    sanitizePersistedBrainText(direction, 600)
                  ),
                }
              : {}),
          },
        }
      : {}),
  });
}

export function createAgentBrainProposalMemory(input: {
  plan: AgentBrainTurnPlan;
  planId: string;
  createdAt: string;
}): AgentBrainTurnMemory | undefined {
  if (input.plan.decision !== "propose" || !input.plan.pendingPlan) return undefined;

  return agentBrainTurnMemorySchema.parse({
    version: 1,
    decision: "propose",
    planId: input.planId,
    pendingPlan: input.plan.pendingPlan,
    contextUsage: input.plan.contextUsage,
    createdAt: input.createdAt,
  });
}

export function createAgentBrainExecutionMemory(input: {
  plan: AgentBrainTurnPlan;
  consumedPendingPlanId?: string;
  createdAt: string;
}): AgentBrainTurnMemory | undefined {
  if (input.plan.decision !== "execute") return undefined;

  return agentBrainTurnMemorySchema.parse({
    version: 1,
    decision: "execute",
    ...(input.consumedPendingPlanId
      ? { consumedPendingPlanId: input.consumedPendingPlanId }
      : {}),
    contextUsage: input.plan.contextUsage,
    createdAt: input.createdAt,
  });
}

export function resolveLatestAgentBrainPendingPlan(
  conversation: AgentMessage[] | undefined
): AgentBrainPendingPlanRecord | undefined {
  const consumedPlanIds = new Set<string>();

  for (let index = (conversation?.length ?? 0) - 1; index >= 0; index -= 1) {
    const memory = conversation?.[index]?.brainTurn;
    if (!memory) continue;
    if (memory.consumedPendingPlanId) consumedPlanIds.add(memory.consumedPendingPlanId);
    if (!memory.planId || !memory.pendingPlan || consumedPlanIds.has(memory.planId)) continue;

    return {
      planId: memory.planId,
      pendingPlan: memory.pendingPlan,
      contextUsage: memory.contextUsage,
      createdAt: memory.createdAt,
    };
  }

  return undefined;
}
