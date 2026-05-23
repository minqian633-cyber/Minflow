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
assertIncludes(imageRoute, "当前模型暂不支持局部重绘", "unsupported model error");
assertIncludes(comfly, 'formData.append("mask"', "provider mask form data");

console.log("Image redraw verification passed.");
