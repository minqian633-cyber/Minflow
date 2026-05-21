export type VisualBriefReferenceRole =
  | "product_reference"
  | "layout_reference"
  | "scene_reference"
  | "style_reference"
  | "position_marker_reference"
  | "edit_target";

export type VisualBriefReferenceImage = {
  nodeId: string;
  order: number;
  label: string;
  imageUrl: string;
};

export type VisualBriefIntent =
  | "generate_image"
  | "layout_transfer"
  | "scene_transfer"
  | "style_transfer"
  | "add_elements"
  | "remove_elements";

export type VisualBriefReferenceRolePlan = {
  imageId: string;
  nodeId: string;
  order: number;
  role: VisualBriefReferenceRole;
  roleDescription: string;
  mustPreserve: string[];
  mustNotCopy: string[];
};

export type VisualBriefPlan = {
  intent: VisualBriefIntent;
  referenceRoles: VisualBriefReferenceRolePlan[];
  mustPreserve: string[];
  mustChange: string[];
  compositionRequirements: string[];
  sceneRequirements: string[];
  styleRequirements: string[];
  negativeConstraints: string[];
  finalImagePrompt: string;
};

export type VisualBriefCorrectionMetadata = {
  correctionOf: string;
  userFeedback: string;
  baseFinalImagePrompt: string;
  strengthenedPrompt: string;
  sourceReferenceNodeIds: string[];
  createdAt: string;
  internalExecutionNotes?: string[];
};

export type WorkflowVisualBriefMetadata = {
  route?: "text_to_image";
  taskId?: string;
  parentTaskId?: string;
  originalUserMessage: string;
  finalImagePrompt: string;
  referenceRoles: VisualBriefPlan["referenceRoles"];
  mustPreserve: string[];
  mustChange: string[];
  negativeConstraints: string[];
  sourceReferenceNodeIds: string[];
  createdAt: string;
  correction?: VisualBriefCorrectionMetadata;
};
