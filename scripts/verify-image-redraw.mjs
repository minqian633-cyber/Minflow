import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

const workflowNode = read("src/components/workflow/WorkflowNode.tsx");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");
const imageRoute = read("src/app/api/ai/image/route.ts");
const comfly = read("src/lib/comfly.ts");
const overlay = read("src/components/workflow/redraw/ImageRedrawOverlay.tsx");
const mask = read("src/components/workflow/redraw/redraw-mask.ts");

assertIncludes(workflowNode, "startRedraw(nodeId)", "redraw toolbar entry");
assertIncludes(workflowNode, "ImageRedrawOverlay", "redraw node overlay");
assertIncludes(workflowNode, "!isRedrawActive", "normal image toolbar hiding");
assertIncludes(workflowCanvas, "selectedNode.id !== activeRedrawNodeId", "normal prompt bar hiding");
assertIncludes(workflowCanvas, "NODE_IMAGE_REDRAW_SUBMIT_EVENT", "redraw submit event");
assertIncludes(workflowCanvas, "maskDataUrl", "redraw submit payload");
assertIncludes(workflowCanvas, 'editMode: "inpaint"', "redraw API edit mode");
assertIncludes(workflowCanvas, "lockUnmaskedPixels: true", "redraw pixel lock flag");
assertIncludes(workflowCanvas, "pixelLockSourceImageUrl", "redraw pixel lock source payload");
assertIncludes(workflowCanvas, "preserveDimensions: true", "redraw model image size preservation");
assertIncludes(workflowCanvas, 'composeMode: "pixel_locked"', "redraw pixel lock metadata");
assertIncludes(workflowCanvas, "resultBaseNode", "redraw creates a result node");
assertIncludes(workflowCanvas, "getRedrawResultNodePosition", "redraw result node placement");
assertIncludes(workflowCanvas, "addEdge(redrawEdge", "redraw result edge");
assertIncludes(workflowCanvas, "局部重绘完成，已从原图接出新图片节点。", "redraw result node notice");
assertIncludes(workflowCanvas, "局部重绘中，已从原图接出新的图片节点。", "redraw running result node notice");
assertIncludes(workflowCanvas, "nodeId: resultBaseNode.id", "redraw history belongs to result node");
assertIncludes(overlay, "/ rect.width) * frameSize.width", "zoom-aware pointer x mapping");
assertIncludes(overlay, "/ rect.height) * frameSize.height", "zoom-aware pointer y mapping");
assertIncludes(mask, "redrawBrushSliderValueToSize", "nonlinear brush slider mapping");
assertIncludes(mask, "REDRAW_BRUSH_SLIDER_CURVE", "brush slider curve");
assertIncludes(mask, "REDRAW_MASK_COLORS", "redraw mask color palette");
assertIncludes(overlay, "maskColor.rgb", "redraw preview color state");
assertIncludes(overlay, "colorCanvasRef", "persistent per-stroke color preview canvas");
assertIncludes(overlay, "RedrawMaskSnapshot", "mask undo stores color snapshots");
assertIncludes(read("src/components/workflow/redraw/ImageRedrawToolbar.tsx"), "PaintBucket", "redraw color selector icon");
assertIncludes(overlay, "hasEditableMaskPixels", "empty mask guard");
assertIncludes(overlay, "drawBrushSegment", "brush mask drawing");
assertIncludes(overlay, "drawRect", "rect mask drawing");
assertIncludes(overlay, 'tool === "eraser"', "eraser mask drawing");
assertIncludes(overlay, "undo", "mask undo");
assertIncludes(overlay, "redo", "mask redo");
assertIncludes(mask, "createOpenAiEditMaskDataUrl", "OpenAI-compatible mask export");
assertIncludes(mask, "mapFramePointToNaturalPoint", "display-to-natural coordinate mapping");
assertIncludes(imageRoute, "normalizeMaskDataUrl", "mask route normalization");
assertIncludes(imageRoute, "buildImageEditPrompt", "clean backend edit prompt");
assertIncludes(imageRoute, "composeInpaintResult", "pixel-locked composite helper");
assertIncludes(imageRoute, "applyPixelLockedComposite", "pixel-locked image edit branch");
assertIncludes(imageRoute, "lockUnmaskedPixels", "pixel-locked route flag");
assertIncludes(imageRoute, "transparent_is_editable", "OpenAI mask semantics for compositing");
assertIncludes(imageRoute, "当前模型暂不支持局部重绘", "unsupported model error");
assertIncludes(comfly, 'formData.append("mask"', "provider mask form data");
assertIncludes(read("src/lib/ai/image-composite.ts"), 'composeMode: "pixel_locked"', "pixel-locked composite metadata");

console.log("Image redraw verification passed.");
