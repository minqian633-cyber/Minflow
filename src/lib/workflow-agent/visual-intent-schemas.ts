import { z } from "zod";
import type { VisualIntentDecision } from "./visual-intent-types";

const MAX_VISUAL_INTENT_ARRAY_ITEMS = 12;

const visualIntentTargetRefSchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  nodeId: z.string().trim().min(1).max(200).optional(),
  attachmentId: z.string().trim().min(1).max(200).optional(),
  role: z.enum([
    "edit_target",
    "product_reference",
    "style_reference",
    "layout_reference",
    "material_reference",
    "previous_result",
    "selected_target",
    "unknown",
  ]),
  reason: z.string().trim().min(1).max(500).optional(),
});

const visualIntentStringArraySchema = z.preprocess(
  (value) => (Array.isArray(value) ? value : []),
  z.array(z.string().trim().min(1).max(500)).max(MAX_VISUAL_INTENT_ARRAY_ITEMS)
);

export const visualIntentDecisionSchema = z.object({
  domain: z.enum(["visual", "canvas", "chat", "project", "ambiguous", "unsupported"]),
  intent: z.enum([
    "visual_new",
    "visual_regenerate",
    "visual_controlled_regenerate",
    "visual_element_replace",
    "visual_element_adjustment",
    "visual_style_reference",
    "visual_layout_reference",
    "canvas_node_operation",
    "normal_chat",
    "ask_clarify",
    "unsupported",
  ]),
  executionMode: z.enum([
    "visual_brief_generate",
    "visual_brief_regenerate",
    "visual_brief_controlled_regenerate",
    "canvas_operation",
    "normal_planner",
    "normal_chat",
    "ask_clarify",
    "unsupported",
  ]),
  targetRefs: z.preprocess(
    (value) => (Array.isArray(value) ? value : []),
    z.array(visualIntentTargetRefSchema).max(8)
  ),
  changeInstructions: visualIntentStringArraySchema.default([]),
  preserveInstructions: visualIntentStringArraySchema.default([]),
  materialInstructions: visualIntentStringArraySchema.default([]),
  negativeInstructions: visualIntentStringArraySchema.default([]),
  requiresClarification: z
    .object({
      question: z.string().trim().min(1).max(500),
      reason: z.string().trim().min(1).max(500),
    })
    .optional(),
  confidence: z.number().finite().min(0).max(1).default(0),
  reason: z.string().trim().min(1).max(800),
});

export function parseVisualIntentDecision(value: unknown): VisualIntentDecision {
  return visualIntentDecisionSchema.parse(value);
}
