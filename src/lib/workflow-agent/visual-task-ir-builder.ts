import { isExplicitNoTextRequest, isReferenceTextCopyRequest } from "./visual-correction-schemas";
import {
  visualBriefRoleToTaskRole,
  type VisualTaskIR,
  type VisualTaskReference,
  type VisualTaskReferenceRole,
  type VisualTaskTextPolicy,
} from "./visual-task-ir";
import type { VisualBriefPlan, VisualBriefReferenceImage, VisualBriefReferenceRolePlan } from "./visual-brief-types";
import type { VisualIntentDecision, VisualIntentTargetRole } from "./visual-intent-types";

type BuildVisualTaskIRFromVisualIntentInput = {
  userMessage: string;
  decision: VisualIntentDecision;
  referenceImages: VisualBriefReferenceImage[];
  brief?: VisualBriefPlan;
};

function uniqueNonEmpty(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function normalizeForMatch(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s"'`.,;:!?，。；：！？、（）()[\]{}<>《》【】_\-\\/]+/g, "");
}

function hasAnyNormalized(value: string, needles: string[]) {
  const normalized = normalizeForMatch(value);
  return needles.some((needle) => normalized.includes(normalizeForMatch(needle)));
}

function intentRoleToTaskRole(role: VisualIntentTargetRole): VisualTaskReferenceRole {
  if (role === "edit_target" || role === "previous_result" || role === "selected_target") return "edit_target";
  if (role === "product_reference") return "product_reference";
  if (role === "style_reference") return "style_reference";
  if (role === "layout_reference") return "layout_reference";
  if (role === "material_reference") return "material_reference";
  return "unknown";
}

function findBriefRoleForImage(
  image: VisualBriefReferenceImage,
  referenceRoles: VisualBriefReferenceRolePlan[]
) {
  return referenceRoles.find((role) => role.nodeId === image.nodeId || role.order === image.order) ?? null;
}

function findDecisionRoleForImage(image: VisualBriefReferenceImage, decision: VisualIntentDecision) {
  return (
    decision.targetRefs.find(
      (ref) =>
        ref.nodeId === image.nodeId ||
        ref.label === image.label ||
        ref.label === `Image ${image.order}` ||
        ref.label === `图${image.order}`
    ) ?? null
  );
}

function buildTargetRefs(input: BuildVisualTaskIRFromVisualIntentInput): VisualTaskReference[] {
  const briefRoles = input.brief?.referenceRoles ?? [];
  return input.referenceImages
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((image, index) => {
      const briefRole = findBriefRoleForImage(image, briefRoles);
      const decisionRole = findDecisionRoleForImage(image, input.decision);
      const role = briefRole
        ? visualBriefRoleToTaskRole(briefRole.role)
        : decisionRole
          ? intentRoleToTaskRole(decisionRole.role)
          : index === 0
            ? "product_reference"
            : "style_reference";
      const description = uniqueNonEmpty([
        briefRole?.roleDescription ?? "",
        decisionRole?.reason ?? "",
      ]).join(" ");

      return {
        label: image.label || briefRole?.imageId || `Image ${image.order}`,
        nodeId: image.nodeId,
        role,
        description,
      };
    });
}

function hasPosterTextSignal(value: string) {
  return hasAnyNormalized(value, [
    "海报",
    "详情页",
    "主图",
    "标题",
    "副标题",
    "卖点",
    "文案",
    "poster",
    "detail page",
    "headline",
    "subtitle",
    "selling point",
    "copy",
  ]);
}

function inferVisualIntentTextPolicy(input: BuildVisualTaskIRFromVisualIntentInput): VisualTaskTextPolicy {
  const combinedText = [
    input.userMessage,
    ...input.decision.changeInstructions,
    ...input.decision.preserveInstructions,
    ...input.decision.materialInstructions,
    ...input.decision.negativeInstructions,
    ...(input.brief?.mustPreserve ?? []),
    ...(input.brief?.mustChange ?? []),
    ...(input.brief?.negativeConstraints ?? []),
  ].join("\n");
  const userRequestedNoText = isExplicitNoTextRequest(input.userMessage);

  return {
    allowPosterText: !userRequestedNoText && hasPosterTextSignal(combinedText),
    preserveExistingPosterTextStyle: !userRequestedNoText && hasPosterTextSignal(combinedText),
    doNotCopyReferenceText:
      !userRequestedNoText &&
      (isReferenceTextCopyRequest(input.userMessage) ||
        hasAnyNormalized(combinedText, ["do not copy reference text", "不要复制参考图文字"])),
    avoidGarbledText: true,
    avoidArrowsAndAnnotations: true,
    userRequestedNoText,
  };
}

function buildProductProtectionInstructions(targetRefs: VisualTaskReference[]) {
  const productRef = targetRefs.find((ref) => ref.role === "product_reference");
  if (!productRef) return [];

  return [
    `${productRef.label} is the only product appearance source.`,
    `Preserve the product shape, proportion, material, color, and key structures from ${productRef.label}.`,
    "Do not redesign the product.",
  ];
}

function buildCrossReferenceNegativeInstructions(targetRefs: VisualTaskReference[]) {
  const productRef = targetRefs.find((ref) => ref.role === "product_reference");
  if (!productRef) return [];

  return targetRefs
    .filter((ref) => ref.nodeId !== productRef.nodeId && ref.role !== "product_reference")
    .flatMap((ref) =>
      ref.role === "layout_reference" ||
      ref.role === "composition_reference" ||
      ref.role === "scene_reference" ||
      ref.role === "style_reference" ||
      ref.role === "material_reference"
        ? [`Do not copy product appearance, shape, or identity from ${ref.label}.`]
        : []
    );
}

export function buildVisualTaskIRFromVisualIntent(input: BuildVisualTaskIRFromVisualIntentInput): VisualTaskIR {
  const targetRefs = buildTargetRefs(input);
  const taskMode =
    input.decision.executionMode === "visual_brief_controlled_regenerate"
      ? "controlled_regenerate"
      : input.decision.executionMode === "visual_brief_regenerate"
        ? "continuation"
        : "new_generation";
  const textPolicy = inferVisualIntentTextPolicy(input);

  return {
    taskMode,
    targetRefs,
    changeInstructions: uniqueNonEmpty([
      input.userMessage,
      ...input.decision.changeInstructions,
      ...(input.brief?.mustChange ?? []),
    ]),
    preserveInstructions: uniqueNonEmpty([
      ...buildProductProtectionInstructions(targetRefs),
      ...input.decision.preserveInstructions,
      ...(input.brief?.mustPreserve ?? []),
      ...(input.brief?.referenceRoles.flatMap((role) => role.mustPreserve) ?? []),
    ]),
    materialInstructions: uniqueNonEmpty(input.decision.materialInstructions),
    compositionInstructions: uniqueNonEmpty([
      ...(input.brief?.compositionRequirements ?? []),
      ...(input.decision.intent === "visual_layout_reference" ? [input.userMessage] : []),
    ]),
    styleInstructions: uniqueNonEmpty([
      ...(input.brief?.styleRequirements ?? []),
      ...(input.brief?.sceneRequirements ?? []),
      ...(input.decision.intent === "visual_style_reference" ? [input.userMessage] : []),
    ]),
    lightingInstructions: [],
    negativeInstructions: uniqueNonEmpty([
      ...buildCrossReferenceNegativeInstructions(targetRefs),
      ...input.decision.negativeInstructions,
      ...(input.brief?.negativeConstraints ?? []),
      ...(input.brief?.referenceRoles.flatMap((role) => role.mustNotCopy) ?? []),
    ]),
    textPolicy,
    executionPolicy: {
      createNewImageNode: true,
      overwriteExistingNode: false,
      useMaskEdit: false,
      useInPlaceEdit: false,
    },
    internalExecutionNotes: [
      `Visual intent decision: ${input.decision.intent}; executionMode=${input.decision.executionMode}.`,
      "Compiled final image prompt from VisualTaskIR instead of using planner-authored finalImagePrompt.",
    ],
    userVisibleSummary: "I will generate a clean image prompt from the structured visual intent.",
  };
}
