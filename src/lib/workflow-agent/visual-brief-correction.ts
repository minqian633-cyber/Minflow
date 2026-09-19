import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import { interpretVisualCorrectionFeedback } from "./visual-correction-interpreter";
import type { VisualCorrectionIntent } from "./visual-correction-schemas";
import {
  compileFinalImagePromptFromVisualTaskIR,
  visualBriefRolesToTaskRefs,
  type VisualTaskIR,
} from "./visual-task-ir";
import type { VisualBriefReferenceRolePlan, WorkflowVisualBriefMetadata } from "./visual-brief-types";

type BuildVisualBriefCorrectionPromptInput = {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  baseVisualBrief: WorkflowVisualBriefMetadata;
  userFeedback: string;
};

function uniqueNonEmpty(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function imageLabel(role: VisualBriefReferenceRolePlan) {
  return role.imageId || `Image ${role.order}`;
}

function buildRolePreserveInstructions(referenceRoles: VisualBriefReferenceRolePlan[]) {
  return referenceRoles.flatMap((role) => {
    const label = imageLabel(role);

    if (role.role === "product_reference") {
      return [
        `${label} is the primary product appearance reference. Preserve the product shape, proportion, material, color, key structure, logo, and product patterns.`,
        ...role.mustPreserve.map((item) => `Preserve ${item} from ${label}.`),
      ];
    }

    if (role.role === "edit_target") {
      return [`Use ${label} as the visual target and preserve all areas that are not explicitly requested to change.`];
    }

    if (role.role === "layout_reference") {
      return [`Preserve the layout, placement relationship, camera angle, and composition logic indicated by ${label}.`];
    }

    if (role.role === "scene_reference") {
      return [`Preserve the scene, environment, spatial relationship, and background mood indicated by ${label}.`];
    }

    if (role.role === "style_reference") {
      return [`Preserve the color tone, lighting mood, texture quality, and product photography style indicated by ${label}.`];
    }

    if (role.role === "position_marker_reference") {
      return [`Use the marked position in ${label} as an accurate placement reference, not as a style reference.`];
    }

    return [];
  });
}

function buildRoleNegativeInstructions(referenceRoles: VisualBriefReferenceRolePlan[]) {
  return referenceRoles.flatMap((role) => {
    const label = imageLabel(role);
    const roleNegatives = role.mustNotCopy.map((item) => `${item} (${label}).`);

    if (role.role === "product_reference") {
      return [
        ...roleNegatives,
        `Do not redesign the product appearance from ${label}.`,
        "Do not borrow product shapes from layout, scene, style, or material references.",
      ];
    }

    return roleNegatives;
  });
}

function fallbackDeltaInstruction(userFeedback: string) {
  return userFeedback.trim() || "Refine the image according to the latest correction feedback.";
}

export function buildVisualTaskIRFromCorrection(
  input: BuildVisualBriefCorrectionPromptInput,
  correctionIntent: VisualCorrectionIntent
): VisualTaskIR {
  const baseVisualBrief = input.baseVisualBrief;
  const targetRefs = visualBriefRolesToTaskRefs(baseVisualBrief.referenceRoles);
  const rolePreserveInstructions = buildRolePreserveInstructions(baseVisualBrief.referenceRoles);
  const roleNegativeInstructions = buildRoleNegativeInstructions(baseVisualBrief.referenceRoles);
  const deltaInstructions = correctionIntent.deltaInstructions.length
    ? correctionIntent.deltaInstructions
    : [fallbackDeltaInstruction(input.userFeedback)];

  return {
    taskMode: "correction",
    targetRefs,
    correctionDelta: {
      targetElement: correctionIntent.targetElement,
      operation: correctionIntent.operation,
      deltaInstructions,
      preserveEverythingElse: correctionIntent.preserveEverythingElse,
      preservePriority: correctionIntent.preservePriority,
    },
    changeInstructions: deltaInstructions,
    preserveInstructions: uniqueNonEmpty([
      ...rolePreserveInstructions,
      ...baseVisualBrief.mustPreserve,
      ...baseVisualBrief.mustChange.map((item) => `Keep the intended visual requirement: ${item}`),
      ...correctionIntent.preserveInstructions,
    ]),
    materialInstructions: correctionIntent.materialInstructions,
    compositionInstructions: correctionIntent.compositionInstructions,
    styleInstructions: correctionIntent.styleInstructions,
    lightingInstructions: correctionIntent.lightingInstructions,
    negativeInstructions: uniqueNonEmpty([
      ...roleNegativeInstructions,
      ...baseVisualBrief.negativeConstraints,
      ...correctionIntent.negativeInstructions,
    ]),
    textPolicy: correctionIntent.textPolicy,
    executionPolicy: {
      createNewImageNode: true,
      overwriteExistingNode: false,
      useMaskEdit: false,
      useInPlaceEdit: false,
      useOriginalReferenceSet: true,
      disallowFailedOutputAsReference: true,
    },
    internalExecutionNotes: [
      "Create a new image node through the existing canvas patch/toolCall chain.",
      "Use only the stored original sourceReferenceNodeIds as generation references.",
      "Do not use the previous generated result as an edit target or reference image.",
      "Keep execution on the existing run_image_generation tool path.",
      `Visual correction intent: ${correctionIntent.correctionType}; confidence=${correctionIntent.confidence}.`,
      ...(correctionIntent.reason ? [`Correction interpreter reason: ${correctionIntent.reason}`] : []),
    ],
    userVisibleSummary: "I will regenerate a focused corrected version from the original references.",
  };
}

export async function buildVisualBriefCorrectionPrompt(input: BuildVisualBriefCorrectionPromptInput) {
  const correctionIntent = await interpretVisualCorrectionFeedback({
    reasoningRunner: input.reasoningRunner,
    baseVisualBrief: input.baseVisualBrief,
    userFeedback: input.userFeedback,
  });
  const visualTaskIR = buildVisualTaskIRFromCorrection(input, correctionIntent);
  const strengthenedPrompt = compileFinalImagePromptFromVisualTaskIR(visualTaskIR);
  const correctionDelta = visualTaskIR.correctionDelta;
  const feedbackConstraints = uniqueNonEmpty([
    ...(correctionDelta?.deltaInstructions ?? []),
    ...visualTaskIR.preserveInstructions,
    ...visualTaskIR.materialInstructions,
    ...visualTaskIR.compositionInstructions,
    ...visualTaskIR.styleInstructions,
    ...visualTaskIR.lightingInstructions,
    ...visualTaskIR.negativeInstructions,
  ]);

  return {
    strengthenedPrompt,
    feedbackConstraints,
    visualTaskIR,
    correctionIntent,
    internalExecutionNotes: visualTaskIR.internalExecutionNotes,
  };
}
