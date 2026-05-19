import { clampVisualBriefPrompt } from "./visual-brief-schemas";
import type { VisualBriefReferenceRolePlan } from "./visual-brief-types";

export type VisualTaskMode = "new_generation" | "controlled_regenerate" | "correction" | "continuation";

export type VisualTaskReferenceRole =
  | "edit_target"
  | "product_reference"
  | "style_reference"
  | "layout_reference"
  | "material_reference"
  | "scene_reference"
  | "composition_reference"
  | "unknown";

export type VisualTaskReference = {
  label: string;
  nodeId?: string;
  role: VisualTaskReferenceRole;
  description?: string;
};

export type VisualTaskExecutionPolicy = {
  createNewImageNode: true;
  overwriteExistingNode: false;
  useMaskEdit: false;
  useInPlaceEdit: false;
  useOriginalReferenceSet?: boolean;
  disallowFailedOutputAsReference?: boolean;
};

export type VisualCorrectionOperation = "fix" | "replace" | "adjust" | "remove" | "restore" | "refine";

export type VisualCorrectionDelta = {
  targetElement?: string;
  operation?: VisualCorrectionOperation;
  deltaInstructions: string[];
  preserveEverythingElse?: boolean;
  preservePriority?: "strict" | "normal";
};

export type VisualTaskTextPolicy = {
  allowPosterText?: boolean;
  preserveExistingPosterTextStyle?: boolean;
  doNotCopyReferenceText?: boolean;
  avoidGarbledText?: boolean;
  avoidArrowsAndAnnotations?: boolean;
  userRequestedNoText?: boolean;
};

export type VisualTaskIR = {
  taskMode: VisualTaskMode;
  targetRefs: VisualTaskReference[];
  correctionDelta?: VisualCorrectionDelta;
  changeInstructions: string[];
  preserveInstructions: string[];
  materialInstructions: string[];
  compositionInstructions: string[];
  styleInstructions: string[];
  lightingInstructions: string[];
  negativeInstructions: string[];
  textPolicy?: VisualTaskTextPolicy;
  executionPolicy: VisualTaskExecutionPolicy;
  internalExecutionNotes: string[];
  userVisibleSummary?: string;
};

const INTERNAL_PROMPT_PATTERNS = [
  /gpt-5\.5 visual intent router/gi,
  /visual intent router/gi,
  /visualbriefplan/gi,
  /based on the previous visualbrief/gi,
  /visualbrief feedback correction/gi,
  /visualbrief/gi,
  /do not edit the previous failed output/gi,
  /failed output/gi,
  /reference image or edit_target/gi,
  /controlled regenerate/gi,
  /in-place edit/gi,
  /mask editing/gi,
  /mask edit/gi,
  /taskref/gi,
  /taskid/gi,
  /parenttaskid/gi,
  /orchestrator/gi,
  /dispatcher/gi,
  /router/gi,
  /planner/gi,
  /schema/gi,
  /zod/gi,
  /run_image_generation/gi,
  /executionmode/gi,
  /execution mode/gi,
  /\bnode\b/gi,
  /\bpatch\b/gi,
  /toolcall/gi,
  /tool call/gi,
  /执行方式约束/g,
  /执行模式/g,
  /后台/g,
  /系统内部/g,
  /节点/g,
];

function uniqueNonEmpty(items: string[]) {
  return Array.from(
    new Set(
      items
        .map((item) => sanitizeVisualPromptText(item))
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
}

function sanitizeVisualPromptText(value: string) {
  return INTERNAL_PROMPT_PATTERNS.reduce((current, pattern) => current.replace(pattern, ""), value).replace(/\s+/g, " ").trim();
}

function formatInstructionList(title: string, values: string[]) {
  const items = uniqueNonEmpty(values);
  if (items.length === 0) return "";
  return [title, ...items.map((item) => `- ${item}`)].join("\n");
}

function formatReferenceRole(ref: VisualTaskReference) {
  const description = ref.description ? ` ${sanitizeVisualPromptText(ref.description)}` : "";
  const label = sanitizeVisualPromptText(ref.label);

  if (ref.role === "product_reference") {
    return `- ${label}: Use this image as the only source for product appearance. Preserve product shape, proportion, material, color, key structures, logo or product patterns when visible.${description}`;
  }
  if (ref.role === "edit_target") {
    return `- ${label}: Use this as the target image. Preserve all areas that are not explicitly requested to change.${description}`;
  }
  if (ref.role === "layout_reference" || ref.role === "composition_reference") {
    return `- ${label}: Use this image only for layout, placement, camera angle, composition, and spatial relationship. Do not copy product appearance from it.${description}`;
  }
  if (ref.role === "scene_reference") {
    return `- ${label}: Use this image only for scene, environment, background, and spatial context. Do not replace the main product appearance with objects from it.${description}`;
  }
  if (ref.role === "style_reference") {
    return `- ${label}: Use this image only for visual style, color tone, lighting mood, atmosphere, texture quality, and product photography feeling. Do not copy product appearance from it.${description}`;
  }
  if (ref.role === "material_reference") {
    return `- ${label}: Use this image only for the requested material and color reference. Do not copy its product structure unless explicitly requested.${description}`;
  }

  return `- ${label}: Use this image as a visual reference according to the user request.${description}`;
}

function normalizeForPolicyMatch(value: string) {
  return value
    .toLowerCase()
    .replace(/[\s"'`.,;:!?，。；：！？、（）()[\]{}<>《》【】_\-\\/]+/g, "");
}

function isGlobalNoTextConstraint(value: string) {
  const normalized = normalizeForPolicyMatch(value);
  return [
    "notext",
    "nocaptions",
    "nopostercopy",
    "removealltext",
    "removeallcopy",
    "withouttext",
    "textfree",
    "不要文字",
    "不要任何文字",
    "去掉文字",
    "去掉所有文字",
    "无文字",
    "无文字版",
    "不要文案",
    "不要任何文案",
    "无额外营销文字",
    "无说明文字",
  ].some((needle) => normalized.includes(needle));
}

function limitInstructionList(values: string[], limit: number) {
  return uniqueNonEmpty(values).slice(0, limit);
}

function filterNegativeInstructionsForTextPolicy(values: string[], textPolicy?: VisualTaskTextPolicy) {
  const instructions = uniqueNonEmpty(values);
  if (textPolicy?.userRequestedNoText) return instructions;
  return instructions.filter((item) => !isGlobalNoTextConstraint(item));
}

function formatTextPolicy(policy?: VisualTaskTextPolicy) {
  if (!policy) return "";

  if (policy.userRequestedNoText) {
    return formatInstructionList("Text policy:", [
      "No poster text, no captions, no labels, no watermarks, and no annotation text.",
      "Keep the image clean and text-free because the user explicitly requested a no-text version.",
    ]);
  }

  const instructions: string[] = [];
  if (policy.allowPosterText) {
    instructions.push(
      "Clean ecommerce poster headline, subtitle, and selling-point copy is allowed when it supports the poster design."
    );
  }
  if (policy.preserveExistingPosterTextStyle) {
    instructions.push("Preserve the existing clean poster text style and hierarchy when the previous task used poster copy.");
  }
  if (policy.doNotCopyReferenceText) {
    instructions.push("Do not copy reference-image text verbatim; use clean, relevant, non-garbled copy only when text is needed.");
  }
  if (policy.avoidGarbledText) {
    instructions.push("Avoid garbled characters, random letters, fake brand marks, and unreadable typography.");
  }
  if (policy.avoidArrowsAndAnnotations) {
    instructions.push("Do not add arrows, measurement lines, annotation marks, or UI-like labels unless explicitly requested.");
  }

  return formatInstructionList("Text policy:", instructions);
}

function formatCorrectionObjective(delta: VisualCorrectionDelta) {
  const target = delta.targetElement ? ` for ${sanitizeVisualPromptText(delta.targetElement)}` : "";
  const operation = delta.operation ? `${delta.operation} ` : "";
  const objective = `Only ${operation}the requested correction${target}. Preserve everything else unless explicitly stated.`;
  return formatInstructionList("Correction objective:", [objective]);
}

function compileCorrectionFinalImagePrompt(task: VisualTaskIR) {
  const delta = task.correctionDelta;
  const negativeInstructions = filterNegativeInstructionsForTextPolicy(task.negativeInstructions, task.textPolicy);
  const productIdentityGuard = limitInstructionList(task.preserveInstructions, 8);
  const deltaInstructions = limitInstructionList(
    [...(delta?.deltaInstructions ?? []), ...task.changeInstructions],
    8
  );
  const preserveInstructions = limitInstructionList(
    [
      delta?.preserveEverythingElse
        ? delta.preservePriority === "strict"
          ? "Strictly preserve all visual areas that are not part of this correction."
          : "Preserve all visual areas that are not part of this correction."
        : "",
      ...task.compositionInstructions,
      ...task.styleInstructions,
      ...task.lightingInstructions,
    ],
    8
  );

  const promptSections = [
    "Generate a corrected version of the image using the provided references.",
    delta ? formatCorrectionObjective(delta) : "",
    task.targetRefs.length ? ["Image reference guidance:", ...task.targetRefs.map(formatReferenceRole)].join("\n") : "",
    formatInstructionList("Keep the previous result stable:", preserveInstructions),
    formatInstructionList("Product identity guard:", productIdentityGuard),
    formatInstructionList("Correction details:", deltaInstructions),
    formatInstructionList("Material and color requirements:", limitInstructionList(task.materialInstructions, 6)),
    formatTextPolicy(task.textPolicy),
    formatInstructionList("Core negative constraints:", limitInstructionList(negativeInstructions, 8)),
  ].filter((section) => section.trim().length > 0);

  return clampVisualBriefPrompt(promptSections.join("\n\n"));
}

export function visualBriefRoleToTaskRole(role: VisualBriefReferenceRolePlan["role"]): VisualTaskReferenceRole {
  if (role === "product_reference") return "product_reference";
  if (role === "layout_reference") return "layout_reference";
  if (role === "scene_reference") return "scene_reference";
  if (role === "style_reference") return "style_reference";
  if (role === "position_marker_reference") return "composition_reference";
  if (role === "edit_target") return "edit_target";
  return "unknown";
}

export function visualBriefRolesToTaskRefs(referenceRoles: VisualBriefReferenceRolePlan[]): VisualTaskReference[] {
  return referenceRoles
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((role) => ({
      label: role.imageId || `Image ${role.order}`,
      nodeId: role.nodeId,
      role: visualBriefRoleToTaskRole(role.role),
      description: role.roleDescription,
    }));
}

export function compileFinalImagePromptFromVisualTaskIR(task: VisualTaskIR) {
  if (task.taskMode === "correction" && task.correctionDelta) {
    return compileCorrectionFinalImagePrompt(task);
  }

  const promptSections = [
    "Generate a premium product photography image.",
    task.targetRefs.length ? ["Image reference guidance:", ...task.targetRefs.map(formatReferenceRole)].join("\n") : "",
    formatInstructionList("Required changes:", task.changeInstructions),
    formatInstructionList("Must preserve:", task.preserveInstructions),
    formatInstructionList("Material and color requirements:", task.materialInstructions),
    formatInstructionList("Composition requirements:", task.compositionInstructions),
    formatInstructionList("Style requirements:", task.styleInstructions),
    formatInstructionList("Lighting requirements:", task.lightingInstructions),
    formatInstructionList("Negative constraints:", task.negativeInstructions),
  ].filter((section) => section.trim().length > 0);

  return clampVisualBriefPrompt(promptSections.join("\n\n"));
}
