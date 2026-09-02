import assert from "node:assert/strict";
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

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

const workflowNode = read("src/components/workflow/WorkflowNode.tsx");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");
const nodeEventListeners = read("src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts");
const redrawRunner = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");
const redrawExecutor = read("src/components/workflow/redraw/redraw-command-executor.ts");
const redrawOperation = read("src/components/workflow/redraw/redraw-operation.ts");
const imageRoute = read("src/app/api/ai/image/route.ts");
const comfly = read("src/lib/comfly.ts");
const overlay = read("src/components/workflow/redraw/ImageRedrawOverlay.tsx");
const workspace = read("src/components/workflow/redraw/ImageRedrawWorkspace.tsx");
const promptBar = read("src/components/workflow/redraw/ImageRedrawPromptBar.tsx");
const mask = read("src/components/workflow/redraw/redraw-mask.ts");

assertIncludes(workflowNode, "startRedraw(nodeId)", "redraw toolbar entry");
assertNotIncludes(workflowNode, "ImageRedrawOverlay", "redraw should render in the canvas workspace");
assertIncludes(workflowNode, "!isRedrawActive", "normal image toolbar hiding");
assertIncludes(workflowCanvas, "activeRedrawNodeId={activeRedrawNodeId}", "redraw active node wiring");
assertIncludes(workflowCanvas, "redrawWorkspaceProps={redrawWorkspaceProps}", "redraw workspace wiring");
const redrawWorkspaceSubmitStart = workflowCanvas.indexOf("onSubmit: (payload: RedrawSubmitPayload) => {");
const redrawWorkspaceSubmitEnd = workflowCanvas.indexOf("        },\n      }\n    : null;", redrawWorkspaceSubmitStart);
assert(redrawWorkspaceSubmitStart > 0 && redrawWorkspaceSubmitEnd > redrawWorkspaceSubmitStart, "redraw workspace submit handler should be isolated");
const redrawWorkspaceSubmitSource = workflowCanvas.slice(redrawWorkspaceSubmitStart, redrawWorkspaceSubmitEnd);
assert(
  redrawWorkspaceSubmitSource.indexOf("NODE_IMAGE_REDRAW_SUBMIT_EVENT") < redrawWorkspaceSubmitSource.indexOf("NODE_IMAGE_REDRAW_EXIT_EVENT"),
  "redraw workspace should close immediately when submit starts"
);
assertIncludes(workspace, "ImageRedrawOverlay", "redraw workspace should host the editor overlay");
assertIncludes(workspace, 'data-testid="image-redraw-workspace"', "redraw workspace test id");
assertIncludes(workflowCanvas, "useWorkflowNodeEventListeners({", "redraw event listener hook wiring");
assertIncludes(nodeEventListeners, "NODE_IMAGE_REDRAW_SUBMIT_EVENT", "redraw submit event");
assertIncludes(nodeEventListeners, "maskDataUrl", "redraw submit payload");
assertIncludes(workflowCanvas, "const { runImageRedraw } = useImageRedrawRunner({", "redraw runner hook wiring");
assertIncludes(redrawRunner, "buildRedrawCommandRunOptions({", "redraw run options delegate to executor");
assertIncludes(redrawExecutor, "redrawProcessMode", "redraw process mode metadata");
assertIncludes(redrawExecutor, 'processMode === "manual"', "manual redraw mode branch");
assertIncludes(redrawExecutor, 'redrawProcessMode === "auto"', "auto redraw mode locks pixels");
assertIncludes(redrawExecutor, "normalizeRedrawCommandMultiplier", "redraw count normalizes unsupported multipliers");
assertIncludes(redrawRunner, "buildRedrawCommandRequestParams({", "redraw request params delegate to executor");
assertIncludes(redrawExecutor, "getRedrawCommandCountForRequest(input.redrawMultiplier)", "redraw count uses normalized multiplier");
assertIncludes(redrawRunner, "await executeRedrawCommand({", "redraw frontend delegates success execution");
assertIncludes(redrawExecutor, 'editMode: "inpaint"', "redraw API edit mode");
assertIncludes(redrawExecutor, 'lockUnmaskedPixels = redrawProcessMode === "auto"', "redraw pixel lock flag");
assertIncludes(redrawExecutor, "lockUnmaskedPixels,", "redraw request sends selected pixel lock mode");
assertIncludes(redrawExecutor, "pixelLockSourceImageUrl", "redraw pixel lock source payload");
assertIncludes(redrawExecutor, "preserveDimensions: true", "redraw model image size preservation");
assertIncludes(redrawOperation, 'composeMode: "pixel_locked"', "redraw pixel lock metadata");
assertIncludes(redrawRunner, "resultBaseNode", "redraw creates a result node");
assertIncludes(redrawRunner, "buildRedrawCommandResultNodePosition({", "redraw result node placement delegates to executor");
assertIncludes(redrawExecutor, "buildRedrawCommandResultNodePosition", "redraw executor owns result node placement");
assertIncludes(redrawRunner, "addEdge(redrawEdge", "redraw result edge");
assertIncludes(redrawRunner, "REDRAW_SUCCESS_NOTICE_MESSAGE", "redraw result node notice");
assertIncludes(redrawRunner, "REDRAW_RUNNING_NOTICE_MESSAGE", "redraw running result node notice");
assertIncludes(redrawRunner, "buildRedrawCommandFailureHistoryPatch({", "redraw failure history patch delegates to executor");
assertIncludes(redrawExecutor, "nodeId: input.resultNodeId", "redraw failure history belongs to result node");
const redrawSubmitStart = nodeEventListeners.indexOf("const handleNodeImageRedrawSubmit = (event: Event) => {");
const redrawSubmitEnd = nodeEventListeners.indexOf("window.addEventListener(NODE_IMAGE_REDRAW_EXIT_EVENT", redrawSubmitStart);
assert(redrawSubmitStart > 0 && redrawSubmitEnd > redrawSubmitStart, "node event listener hook should have an isolated redraw submit handler");
const redrawSubmitSource = nodeEventListeners.slice(redrawSubmitStart, redrawSubmitEnd);
const redrawRunIndex = redrawSubmitSource.indexOf("void runImageRedraw({");
assert(redrawRunIndex > 0, "redraw submit should call runImageRedraw");
assert(
  !redrawSubmitSource.slice(0, redrawRunIndex).includes("setActiveRedrawNodeId"),
  "redraw submit should not close the redraw overlay before the operation completes"
);
assert(
  redrawSubmitSource.slice(redrawRunIndex).includes("setActiveRedrawNodeId"),
  "redraw submit should close the redraw overlay after successful completion"
);
assertIncludes(overlay, "/ rect.width) * frameSize.width", "zoom-aware pointer x mapping");
assertIncludes(overlay, "/ rect.height) * frameSize.height", "zoom-aware pointer y mapping");
assertIncludes(mask, "redrawBrushSliderValueToSize", "nonlinear brush slider mapping");
assertIncludes(mask, "REDRAW_BRUSH_SLIDER_CURVE", "brush slider curve");
assertIncludes(mask, "REDRAW_MASK_COLORS", "redraw mask color palette");
assertIncludes(overlay, "maskColor.rgb", "redraw preview color state");
assertIncludes(overlay, "processMode", "redraw process mode state");
assertIncludes(overlay, 'useState<RedrawProcessMode>("auto")', "redraw defaults to pixel-locked mode");
assertIncludes(overlay, "colorCanvasRef", "persistent per-stroke color preview canvas");
assertIncludes(overlay, "RedrawMaskSnapshot", "mask undo stores color snapshots");
assertIncludes(read("src/components/workflow/redraw/ImageRedrawToolbar.tsx"), "PaintBucket", "redraw color selector icon");
assertIncludes(promptBar, "RedrawProcessMode", "redraw process mode type");
assertIncludes(promptBar, "normalizeRedrawImageMultiplier", "redraw prompt bar normalizes unsupported count labels");
assertIncludes(promptBar, "自动", "redraw auto mode option");
assertIncludes(promptBar, "手动", "redraw manual mode option");
assertIncludes(promptBar, "onProcessModeChange", "redraw process mode change handler");
assertIncludes(promptBar, "useApiSettingsModelOptions", "redraw uses the shared image model options");
assertIncludes(promptBar, "providerId: option.providerId", "redraw model selection keeps provider routing");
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
assertIncludes(imageRoute, "buildReferenceImageEditPrompt", "reference-image redraw prompt");
assertIncludes(imageRoute, "generateImageWithChat({", "non-GPT redraw uses reference-image protocol");
assertIncludes(imageRoute, "maskDataUrl: undefined", "non-GPT redraw omits unsupported provider mask field");
assertIncludes(imageRoute, "imageUrls: [...input.imageUrls, input.referenceMaskGuideDataUrl || input.maskDataUrl]", "non-GPT redraw includes the painted-area mask guide");
assertIncludes(imageRoute, "magenta area is the selected editable area", "non-GPT redraw explains the mask guide to the provider");
assertIncludes(imageRoute, "createReferenceMaskGuideDataUrl", "non-GPT redraw creates a visible mask guide");
assertIncludes(imageRoute, "composeInpaintResult", "pixel-locked composite helper");
assertIncludes(imageRoute, "applyPixelLockedComposite", "pixel-locked image edit branch");
assertIncludes(imageRoute, "applyRedrawProcessMetadata", "redraw process mode route metadata");
assertIncludes(imageRoute, 'body.redrawProcessMode === "manual"', "manual redraw route branch");
assertIncludes(imageRoute, "manual_raw_edit", "manual redraw should skip provider/composite mask pipeline");
assertIncludes(imageRoute, "lockUnmaskedPixels", "pixel-locked route flag");
assertIncludes(imageRoute, "transparent_is_editable", "OpenAI mask semantics for compositing");
assertNotIncludes(imageRoute, "当前模型暂不支持局部重绘", "redraw should not pre-block non-GPT image models");
assertIncludes(comfly, 'formData.append("mask"', "provider mask form data");
assertIncludes(read("src/lib/ai/image-composite.ts"), 'composeMode: "pixel_locked"', "pixel-locked composite metadata");

console.log("Image redraw verification passed.");
