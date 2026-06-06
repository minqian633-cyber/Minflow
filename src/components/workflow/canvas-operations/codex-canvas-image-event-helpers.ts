import type { CodexSidecarGeneratedImageEvent } from "@/lib/codex-sidecar/codex-events";

export function isFinalCodexCanvasImageEvent(event: CodexSidecarGeneratedImageEvent) {
  const hasImagePayload =
    (typeof event.savedPath === "string" && event.savedPath.trim().length > 0) ||
    (typeof event.result === "string" && event.result.trim().length > 0);
  return event.final === true && (event.source === "final-marker" || event.source === "native-image-generation") && hasImagePayload;
}
