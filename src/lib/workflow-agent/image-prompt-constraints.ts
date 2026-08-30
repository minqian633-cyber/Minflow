/**
 * Every Agent image node represents exactly one independent image result.
 * Keep this invariant in the executable prompt, because image providers may
 * otherwise interpret a request for several outputs as a collage/contact sheet.
 */
export const INDEPENDENT_IMAGE_OUTPUT_CONSTRAINT =
  "The canvas executor handles the requested quantity. Output exactly one standalone image for this node, and ignore any wording asking for multiple outputs. Do not combine multiple scenes, views, panels, collages, contact sheets, split screens, or storyboards in one image.";

export function ensureIndependentImagePrompt(prompt: string) {
  const normalized = prompt.trim();
  if (!normalized) return INDEPENDENT_IMAGE_OUTPUT_CONSTRAINT;
  if (normalized.includes(INDEPENDENT_IMAGE_OUTPUT_CONSTRAINT)) return normalized;
  return `${normalized}\n\n${INDEPENDENT_IMAGE_OUTPUT_CONSTRAINT}`;
}
