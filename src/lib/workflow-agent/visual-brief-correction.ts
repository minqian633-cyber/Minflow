import {
  compileFinalImagePromptFromVisualTaskIR,
  visualBriefRolesToTaskRefs,
  type VisualTaskIR,
} from "./visual-task-ir";
import type { VisualBriefReferenceRolePlan, WorkflowVisualBriefMetadata } from "./visual-brief-types";

type BuildVisualBriefCorrectionPromptInput = {
  baseVisualBrief: WorkflowVisualBriefMetadata;
  userFeedback: string;
};

function normalizeFeedback(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function uniqueNonEmpty(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function includesAny(normalized: string, keywords: string[]) {
  return keywords.some((keyword) => normalized.includes(keyword.toLowerCase()));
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

function buildFeedbackInstructionGroups(userFeedback: string) {
  const normalized = normalizeFeedback(userFeedback);
  const changeInstructions: string[] = [];
  const preserveInstructions: string[] = [];
  const materialInstructions: string[] = [];
  const compositionInstructions: string[] = [];
  const styleInstructions: string[] = [];
  const lightingInstructions: string[] = [];
  const negativeInstructions: string[] = [];

  if (userFeedback.trim()) {
    changeInstructions.push(`Apply the latest user visual feedback: ${userFeedback.trim()}`);
  }

  if (
    includesAny(normalized, [
      "产品变形",
      "造型变了",
      "杯子变了",
      "产品变了",
      "形状变了",
      "主体变形",
      "变形",
      "deformed",
      "shapechanged",
    ])
  ) {
    preserveInstructions.push(
      "Strictly preserve the original product silhouette, proportions, material, color, and key structural details."
    );
    negativeInstructions.push(
      "Do not redesign the product, change the cup body, cup rim, cup bottom, handle structure, or handle-free structure."
    );
  }

  if (
    includesAny(normalized, [
      "背景不是纯白",
      "不够白",
      "纯白",
      "白底",
      "背景不白",
      "purewhite",
      "whitebackground",
    ])
  ) {
    styleInstructions.push("Use a clean pure white background when requested.");
    negativeInstructions.push(
      "Do not use off-white, warm gray, gradients, lifestyle scenes, environmental shadows, text, numbers, size lines, or annotation marks."
    );
  }

  if (includesAny(normalized, ["角度不像", "视角不像", "透视不像", "角度不对", "angle", "perspective"])) {
    compositionInstructions.push(
      "Match the camera angle, viewing height, perspective relationship, and product facing direction more strictly."
    );
  }

  if (
    includesAny(normalized, [
      "摆放不像",
      "构图不像",
      "摆放不对",
      "构图不对",
      "位置关系不对",
      "placement",
      "layout",
      "composition",
    ])
  ) {
    compositionInstructions.push(
      "Match the product placement, spacing, foreground/background layering, quantity relationship, and overall composition more strictly."
    );
  }

  if (includesAny(normalized, ["主体偏右", "偏右", "right"])) {
    compositionInstructions.push("Move the main subject away from the right side and restore a balanced visual center.");
  }

  if (includesAny(normalized, ["主体偏左", "偏左", "left"])) {
    compositionInstructions.push("Move the main subject away from the left side and restore a balanced visual center.");
  }

  if (includesAny(normalized, ["不居中", "没居中", "没有居中", "center"])) {
    compositionInstructions.push("Keep the main subject visually centered with balanced left and right negative space.");
  }

  if (
    includesAny(normalized, [
      "上方留白不够",
      "顶部留白不够",
      "留白不够",
      "上面太满",
      "顶部太满",
      "topspace",
      "whitespace",
    ])
  ) {
    compositionInstructions.push(
      "Reserve a larger clean top whitespace area, roughly 30%-40% of the frame, with no product, hands, text, or clutter in the top area."
    );
  }

  if (includesAny(normalized, ["材质", "胡桃木", "木色", "walnut", "material"])) {
    materialInstructions.push("Follow the material and color requirement stated in the latest user feedback exactly.");
  }

  if (includesAny(normalized, ["托盘", "杯垫", "tray", "coaster"])) {
    changeInstructions.push("Adjust only the tray/coaster-related element unless the user explicitly requested other changes.");
    preserveInstructions.push("Keep the cups, toothbrushes, toothpaste, main composition, camera angle, and lighting unchanged unless explicitly requested.");
  }

  if (
    includesAny(normalized, [
      "重新生成",
      "再来一版",
      "重做",
      "重新",
      "再做",
      "retry",
      "regenerate",
      "again",
    ])
  ) {
    changeInstructions.push("Create a revised version that better satisfies the visual requirements and feedback.");
  }

  if (
    changeInstructions.length === 0 &&
    preserveInstructions.length === 0 &&
    materialInstructions.length === 0 &&
    compositionInstructions.length === 0 &&
    styleInstructions.length === 0 &&
    lightingInstructions.length === 0 &&
    negativeInstructions.length === 0
  ) {
    changeInstructions.push("Refine the image to better match the visual requirements and user feedback.");
  }

  return {
    changeInstructions: uniqueNonEmpty(changeInstructions),
    preserveInstructions: uniqueNonEmpty(preserveInstructions),
    materialInstructions: uniqueNonEmpty(materialInstructions),
    compositionInstructions: uniqueNonEmpty(compositionInstructions),
    styleInstructions: uniqueNonEmpty(styleInstructions),
    lightingInstructions: uniqueNonEmpty(lightingInstructions),
    negativeInstructions: uniqueNonEmpty(negativeInstructions),
  };
}

export function buildVisualTaskIRFromCorrection(input: BuildVisualBriefCorrectionPromptInput): VisualTaskIR {
  const baseVisualBrief = input.baseVisualBrief;
  const feedback = buildFeedbackInstructionGroups(input.userFeedback);
  const targetRefs = visualBriefRolesToTaskRefs(baseVisualBrief.referenceRoles);
  const rolePreserveInstructions = buildRolePreserveInstructions(baseVisualBrief.referenceRoles);
  const roleNegativeInstructions = buildRoleNegativeInstructions(baseVisualBrief.referenceRoles);

  return {
    taskMode: "correction",
    targetRefs,
    changeInstructions: feedback.changeInstructions,
    preserveInstructions: uniqueNonEmpty([
      ...rolePreserveInstructions,
      ...baseVisualBrief.mustPreserve,
      ...baseVisualBrief.mustChange.map((item) => `Keep the intended change requirement: ${item}`),
      ...feedback.preserveInstructions,
    ]),
    materialInstructions: feedback.materialInstructions,
    compositionInstructions: feedback.compositionInstructions,
    styleInstructions: feedback.styleInstructions,
    lightingInstructions: feedback.lightingInstructions,
    negativeInstructions: uniqueNonEmpty([
      ...roleNegativeInstructions,
      ...baseVisualBrief.negativeConstraints,
      ...feedback.negativeInstructions,
    ]),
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
    ],
    userVisibleSummary: "I will regenerate a corrected version from the original references while preserving unchanged visual elements.",
  };
}

export function buildVisualBriefCorrectionPrompt(input: BuildVisualBriefCorrectionPromptInput) {
  const visualTaskIR = buildVisualTaskIRFromCorrection(input);
  const strengthenedPrompt = compileFinalImagePromptFromVisualTaskIR(visualTaskIR);
  const feedbackConstraints = uniqueNonEmpty([
    ...visualTaskIR.changeInstructions,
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
    internalExecutionNotes: visualTaskIR.internalExecutionNotes,
  };
}
