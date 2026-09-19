import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import {
  createFallbackVisualCorrectionIntent,
  inferVisualCorrectionTextPolicy,
  parseVisualCorrectionIntent,
  type VisualCorrectionIntent,
} from "./visual-correction-schemas";
import type { WorkflowVisualBriefMetadata } from "./visual-brief-types";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";

type InterpretVisualCorrectionFeedbackInput = {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userFeedback: string;
  baseVisualBrief: WorkflowVisualBriefMetadata;
};

const VISUAL_CORRECTION_INTERPRETER_SYSTEM_PROMPT = [
  "You are Minflow's GPT-5.5 Visual Correction Semantic Interpreter.",
  "Your only job is to understand the user's correction feedback and output fixed JSON.",
  "You are not an executor. You must not output patches, tool calls, free steps, or finalImagePrompt.",
  "The app will use controlled regenerate: create a new image node, do not use mask edit, do not edit in place, and do not overwrite the previous image.",
  "Interpret local visual corrections as structured deltas. If the user says only this part should change, set preserveEverythingElse=true and preservePriority=strict.",
  "Important text policy rule: 'do not copy reference text' is not the same as 'no text'. Only set userRequestedNoText=true when the user explicitly asks for no text, remove all text, no captions, or a text-free version.",
  "If the previous task is an ecommerce poster/detail-page task, poster headline/subtitle/selling-point text may remain allowed unless the user explicitly asks to remove text.",
  "Return JSON only. Do not include markdown.",
  "JSON schema:",
  JSON.stringify(
    {
      correctionType:
        "localized_delta | global_style_adjustment | regenerate_with_constraints | clarification_needed",
      targetElement: "optional element name, such as strap/tray/background/product angle",
      operation: "fix | replace | adjust | remove | restore | refine",
      deltaInstructions: ["what should change in this correction"],
      preserveInstructions: ["what should remain unchanged"],
      materialInstructions: ["material/color constraints"],
      compositionInstructions: ["composition/position/layout constraints"],
      styleInstructions: ["style/mood/poster constraints"],
      lightingInstructions: ["lighting constraints"],
      negativeInstructions: ["what must not happen"],
      preserveEverythingElse: true,
      preservePriority: "strict | normal",
      textPolicy: {
        allowPosterText: true,
        preserveExistingPosterTextStyle: true,
        doNotCopyReferenceText: true,
        avoidGarbledText: true,
        avoidArrowsAndAnnotations: true,
        userRequestedNoText: false,
      },
      confidence: 0.9,
      clarificationQuestion: "optional question only if correctionType is clarification_needed",
      reason: "short reason",
    },
    null,
    2
  ),
].join("\n");

function getVisualCorrectionReasoningModel() {
  return undefined;
}

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("VisualCorrectionInterpreter returned an empty response.");

  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("VisualCorrectionInterpreter did not return valid JSON.");
    }
    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

function compactBaseVisualBrief(baseVisualBrief: WorkflowVisualBriefMetadata) {
  return {
    originalUserMessage: baseVisualBrief.originalUserMessage.slice(0, 500),
    referenceRoles: baseVisualBrief.referenceRoles
      .slice()
      .sort((left, right) => left.order - right.order)
      .map((role) => ({
        imageId: role.imageId,
        nodeId: role.nodeId,
        order: role.order,
        role: role.role,
        roleDescription: role.roleDescription.slice(0, 300),
        mustPreserve: role.mustPreserve.slice(0, 8),
        mustNotCopy: role.mustNotCopy.slice(0, 8),
      })),
    mustPreserve: baseVisualBrief.mustPreserve.slice(0, 12),
    mustChange: baseVisualBrief.mustChange.slice(0, 12),
    negativeConstraints: baseVisualBrief.negativeConstraints.slice(0, 12),
    sourceReferenceNodeIds: baseVisualBrief.sourceReferenceNodeIds,
    hasCorrectionHistory: Boolean(baseVisualBrief.correction),
  };
}

export async function interpretVisualCorrectionFeedback(
  input: InterpretVisualCorrectionFeedbackInput
): Promise<VisualCorrectionIntent> {
  const fallbackTextPolicy = inferVisualCorrectionTextPolicy({
    userFeedback: input.userFeedback,
    baseVisualBrief: input.baseVisualBrief,
  });

  try {
    const result = await runWorkflowAgentReasoning({
      reasoningRunner: input.reasoningRunner,
      model: getVisualCorrectionReasoningModel(),
      messages: [
        {
          role: "system",
          content: VISUAL_CORRECTION_INTERPRETER_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: [
            "User correction feedback:",
            input.userFeedback,
            "",
            "Previous VisualBrief structured summary. Do not expand this into a full prompt:",
            JSON.stringify(compactBaseVisualBrief(input.baseVisualBrief), null, 2),
            "",
            "Inferred text policy summary:",
            JSON.stringify(fallbackTextPolicy, null, 2),
            "",
            "Current capability boundary:",
            "Use controlled regenerate and create a new image node. Do not output finalImagePrompt, patches, steps, or tool calls.",
          ].join("\n"),
        },
      ],
    });

    return parseVisualCorrectionIntent({
      value: extractJsonObject(result.content),
      userFeedback: input.userFeedback,
      baseVisualBrief: input.baseVisualBrief,
    });
  } catch {
    return createFallbackVisualCorrectionIntent({
      userFeedback: input.userFeedback,
      baseVisualBrief: input.baseVisualBrief,
      reason: "Visual correction interpreter failed and used deterministic fallback.",
    });
  }
}
