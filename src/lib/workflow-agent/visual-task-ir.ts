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

export type VisualTaskIR = {
  taskMode: VisualTaskMode;
  targetRefs: VisualTaskReference[];
  changeInstructions: string[];
  preserveInstructions: string[];
  materialInstructions: string[];
  compositionInstructions: string[];
  styleInstructions: string[];
  lightingInstructions: string[];
  negativeInstructions: string[];
  executionPolicy: VisualTaskExecutionPolicy;
  internalExecutionNotes: string[];
  userVisibleSummary?: string;
};

const INTERNAL_PROMPT_PATTERNS = [
  /based on the previous visualbrief/gi,
  /visualbrief feedback correction/gi,
  /do not edit the previous failed output/gi,
  /failed output/gi,
  /reference image or edit_target/gi,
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
  return `- ${ref.label}: ${ref.role}.${description}`.trim();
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
  const promptSections = [
    "Generate a premium product photography image.",
    task.targetRefs.length ? ["Reference roles:", ...task.targetRefs.map(formatReferenceRole)].join("\n") : "",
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
