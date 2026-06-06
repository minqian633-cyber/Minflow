import { isCanvasEditableEventTarget } from "../canvas-history";

export function isEditableEventTarget(target: EventTarget | null) {
  return isCanvasEditableEventTarget(target);
}
