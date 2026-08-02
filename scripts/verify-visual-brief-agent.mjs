import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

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

function extractFunctionBody(source, functionName) {
  const marker = `function ${functionName}`;
  const start = source.indexOf(marker);
  if (start === -1) {
    throw new Error(`Missing function: ${functionName}`);
  }

  const firstBrace = source.indexOf("{", start);
  if (firstBrace === -1) {
    throw new Error(`Missing function body: ${functionName}`);
  }

  let depth = 0;
  for (let index = firstBrace; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(firstBrace + 1, index);
      }
    }
  }

  throw new Error(`Unterminated function body: ${functionName}`);
}

function countOccurrences(source, needle) {
  return source.split(needle).length - 1;
}

function loadVisualTaskIrRuntime() {
  const source = read("src/lib/workflow-agent/visual-task-ir.ts");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  const sandbox = {
    module: cjsModule,
    exports: cjsModule.exports,
    require: (id) => {
      if (id === "./visual-brief-schemas") {
        return { clampVisualBriefPrompt: (value) => String(value).slice(0, 8000) };
      }
      return {};
    },
  };
  vm.runInNewContext(output, sandbox, { filename: "visual-task-ir.ts" });
  return cjsModule.exports;
}

function loadTsRuntime(relativePath, requireMap = {}) {
  const source = read(relativePath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  const sandbox = {
    module: cjsModule,
    exports: cjsModule.exports,
    require: (id) => {
      if (id in requireMap) return requireMap[id];
      return require(id);
    },
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

const types = read("src/lib/workflow-agent/visual-brief-types.ts");
const schemas = read("src/lib/workflow-agent/visual-brief-schemas.ts");
const planner = read("src/lib/workflow-agent/visual-brief-planner.ts");
const correction = read("src/lib/workflow-agent/visual-brief-correction.ts");
const agentTypes = read("src/lib/workflow-agent/agent-types.ts");
const agentSchemas = read("src/lib/workflow-agent/agent-schemas.ts");
const agentNodeAdapters = read("src/lib/workflow-agent/agent-node-adapters.ts");
const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const patches = read("src/components/workflow/agent/apply-agent-patches.ts");
const hook = read("src/components/workflow/agent/use-workflow-agent.ts");
const workflowImageSource = read("src/components/workflow/workflow-image-source.ts");
const taskResolver = read("src/components/workflow/agent/visual-brief-task-resolver.ts");
const visualTaskIr = read("src/lib/workflow-agent/visual-task-ir.ts");
const visualTaskIrBuilder = read("src/lib/workflow-agent/visual-task-ir-builder.ts");
const visualCorrectionSchemas = read("src/lib/workflow-agent/visual-correction-schemas.ts");
const visualCorrectionInterpreter = read("src/lib/workflow-agent/visual-correction-interpreter.ts");
const visualIntentTypes = read("src/lib/workflow-agent/visual-intent-types.ts");
const visualIntentSchemas = read("src/lib/workflow-agent/visual-intent-schemas.ts");
const visualIntentRouter = read("src/lib/workflow-agent/visual-intent-router.ts");
const visualTaskContextPack = read("src/lib/workflow-agent/visual-task-context-pack.ts");
const visualTaskPlanSchemas = read("src/lib/workflow-agent/visual-task-plan-schemas.ts");
const visualTaskPlanner = read("src/lib/workflow-agent/visual-task-planner.ts");
const finalImagePromptValidator = read("src/lib/workflow-agent/final-image-prompt-validator.ts");
const visualTaskGateway = read("src/lib/workflow-agent/visual-task-gateway.ts");
const visualTaskSwitchingPolicy = read("src/lib/workflow-agent/visual-task-switching-policy.ts");
const visualAgentTurnSchemas = read("src/lib/workflow-agent/visual-agent-turn-schemas.ts");
const visualAgentTurnPlanner = read("src/lib/workflow-agent/visual-agent-turn-planner.ts");
const visualTextToImageSchemas = read("src/lib/workflow-agent/visual-text-to-image-schemas.ts");
const visualTextToImagePlanner = read("src/lib/workflow-agent/visual-text-to-image-planner.ts");
const semanticTurnSchemas = read("src/lib/workflow-agent/agent-semantic-turn-schemas.ts");
const semanticTurnPlanner = read("src/lib/workflow-agent/agent-semantic-turn-planner.ts");
const imageQuestionPlanner = read("src/lib/workflow-agent/image-question-planner.ts");
const normalChatPlanner = read("src/lib/workflow-agent/normal-chat-planner.ts");
const workflowAgentRunRoute = read("src/app/api/workflow-agent/run/route.ts");
const composer = read("src/components/workflow/agent/agent-composer.tsx");
const settingsPopover = read("src/components/workflow/agent/agent-image-settings-popover.tsx");
const canvas = read("src/components/workflow/WorkflowCanvas.tsx");
const imageGenerationRunner = read("src/components/workflow/canvas-operations/use-image-generation-runner.ts");
const agentChatStore = read("src/lib/canvas-project-agent-chat-store.ts");
const workflowTypes = read("src/components/workflow/workflow-types.ts");
const imageRoute = read("src/app/api/ai/image/route.ts");
const comfly = read("src/lib/comfly.ts");
const agentsRules = read("AGENTS.md");

[
  "product_reference",
  "layout_reference",
  "scene_reference",
  "style_reference",
  "position_marker_reference",
  "edit_target",
].forEach((role) => assertIncludes(types, role, "visual brief role type"));

assertIncludes(schemas, "finalImagePrompt", "visual brief schema");
assertIncludes(schemas, "must not be a blob", "blob URL guard");
assertIncludes(schemas, "clampVisualBriefPrompt", "prompt truncation helper");

assertIncludes(planner, "唯一产品外观参考", "product protection prompt");
assertIncludes(planner, "不要重新设计产品", "product protection prompt");
assertIncludes(planner, "默认只禁止额外文案", "no-extra-text branding preservation rule");
assertIncludes(planner, "产品本身的 logo、品牌名、包装文字和原有图案", "brand text preservation rule");
assertIncludes(planner, "position_marker_reference", "marker role prompt");
assertIncludes(planner, "runWorkflowAgentReasoning", "vision planner");

assertIncludes(agentTypes, "visual_brief_generate", "agent intent");
assertIncludes(agentTypes, "visualBriefReferenceImages", "agent request options");
assertIncludes(agentTypes, "visualBriefPlannerMessage", "visual brief correction planner message option");
assertIncludes(agentTypes, "visualBriefCorrection", "visual brief feedback correction option");
assertIncludes(agentTypes, "visual_brief_correction", "visual brief correction intent");
assertIncludes(agentTypes, "VisualBriefTaskRef", "visual brief task ref type");
assertIncludes(agentTypes, "visual_brief_continuation", "visual brief continuation task intent");
assertIncludes(agentTypes, "visualBriefTaskRefs?: VisualBriefTaskRef[]", "agent message task refs metadata");
assertIncludes(agentTypes, "ImageQuestionContext", "agent message image question context type");
assertIncludes(agentTypes, "imageQuestionContext?: ImageQuestionContext", "agent message image question continuation metadata");
assertIncludes(agentTypes, "VisualAgentGenerationPlanRef", "agent message visual agent generation plan ref type");
assertIncludes(agentTypes, "visualAgentGenerationPlan?: VisualAgentGenerationPlanRef", "agent message visual agent generation metadata");
assertIncludes(agentTypes, "visualBriefTask?: WorkflowAgentVisualBriefTaskInput", "visual brief task request option");
assertIncludes(agentTypes, "visualBrief?: WorkflowVisualBriefMetadata", "create_node patch metadata");
assertIncludes(agentTypes, "AgentImageGenerationSettings", "agent image settings type");
assertIncludes(agentTypes, "imageGenerationSettings?: AgentImageGenerationSettings", "agent image settings option");
assertIncludes(agentTypes, "generatedNodeIds?: string[]", "tool result generated node ids");

assertIncludes(agentSchemas, "visualBriefReferenceImageSchema", "request schema");
assertIncludes(agentSchemas, "workflowVisualBriefMetadataSchema", "patch metadata schema");
assertIncludes(agentSchemas, "agentImageGenerationSettingsSchema", "agent image settings schema");
assertIncludes(agentSchemas, "visualBriefPlannerMessage", "visual brief correction planner message schema");
assertIncludes(agentSchemas, "visualBriefCorrection", "visual brief correction request schema");
assertIncludes(agentSchemas, "visualBriefTaskRefSchema", "visual brief task ref message schema");
assertIncludes(agentSchemas, "imageQuestionContextSchema", "image question continuation message schema");
assertIncludes(agentSchemas, "visualAgentGenerationPlanSchema", "visual agent generation message schema");
assertIncludes(agentSchemas, "workflowAgentVisualBriefTaskInputSchema", "visual brief task input schema");

assertIncludes(orchestrator, "planVisualBrief", "orchestrator planner branch");
assertIncludes(orchestrator, "buildVisualBriefCorrectionGeneratePlan", "orchestrator correction branch");
assertIncludes(orchestrator, "getVisualBriefCorrectionTarget", "correction target validation");
assertIncludes(orchestrator, "getVisualBriefCorrectionReferenceImages", "correction source reference validation");
assertIncludes(orchestrator, "targetNode.kind !== \"image\"", "correction image-node guard");
assertIncludes(orchestrator, "targetNode.visualBrief?.finalImagePrompt", "correction visual brief guard");
assertIncludes(orchestrator, "if (targetNode && correctionReferenceImages)", "correction fallback when target or visualBrief is missing");
assertIncludes(orchestrator, "nodeId !== input.targetNodeId", "correction does not reference failed target node");
assertIncludes(orchestrator, "run_image_generation", "existing image tool call");
assertIncludes(orchestrator, "imageGenerationSettings: input.options?.imageGenerationSettings", "visual brief image settings passthrough");
assertIncludes(orchestrator, "input.imageGenerationSettings ?? input.targetNode.imageGenerationSettings", "correction inherits previous image settings");
assertIncludes(orchestrator, "input.options?.visualBriefPlannerMessage ?? input.message", "visual brief correction planner message usage");
assertIncludes(orchestrator, "Visual Brief 出图", "new node title");
assertIncludes(orchestrator, "Visual Brief 修正版", "correction node title");
assertIncludes(orchestrator, "correctionOf: input.targetNode.id", "correction metadata target");
assertIncludes(orchestrator, "baseFinalImagePrompt: baseVisualBrief.finalImagePrompt", "correction metadata base prompt");
assertIncludes(orchestrator, "taskId: input.visualBriefTask.taskId", "visual brief task id node metadata");
assertIncludes(orchestrator, "parentTaskId: input.visualBriefTask.parentTaskId", "visual brief parent task metadata");
assertIncludes(orchestrator, "buildVisualIntentRoutedPlan", "visual intent router dispatcher");
assertIncludes(orchestrator, "routeVisualIntent", "gpt visual intent router call");
assertIncludes(orchestrator, "visual_brief_controlled_regenerate", "controlled regenerate execution mode");
assertIncludes(visualTaskIrBuilder, "useMaskEdit: false", "local edit converted to regenerate without mask");
assertIncludes(visualTaskIrBuilder, "useInPlaceEdit: false", "local edit converted to regenerate without in-place edit");
assertIncludes(visualTaskIrBuilder, "overwriteExistingNode: false", "local edit converted to new image node");
assertIncludes(orchestrator, "return null", "normal chat can fall through to normal planner");
assertIncludes(orchestrator, "buildVisualBriefGeneratePlan", "visual intent executes existing VisualBrief chain");
assertIncludes(orchestrator, "这属于图片相关请求，但这次没有被安全转换成 VisualBrief 出图链路", "visual planner guard hides internal schema errors");

assertIncludes(patches, "visualBrief: patch.node.visualBrief", "metadata write");
assertIncludes(patches, "applyImageGenerationSettings", "image settings write");

assertIncludes(hook, "resolveModelImageUrl", "frontend model-readable image resolver");
assertIncludes(hook, "const imageGenerationSettings =", "agent settings request payload");
assertIncludes(hook, "isVisualBriefCorrectionRequest", "visual brief correction detection");
assertIncludes(hook, "collectVisualBriefTaskRefs", "visual brief task refs extracted from agent messages");
assertIncludes(hook, "resolveVisualBriefTaskTarget", "visual brief task target resolver usage");
assertIncludes(hook, "buildAssistantVisualBriefTaskRefs", "assistant message task refs creation");
assertIncludes(hook, "updateVisualBriefTaskRefsForToolOutcome", "task refs completed after tool run");
assertIncludes(hook, "hasNewReferenceImages", "new references prefer fresh visual brief");
assertIncludes(hook, "visualBriefCorrection", "frontend correction request option");
assertIncludes(hook, "visualBriefTask", "frontend visual brief task request option");
assertIncludes(hook, "clarifyingQuestion", "ambiguous task clarification");
assertIncludes(hook, "getImageGenerationSettingsFromNode", "correction image settings inheritance");
assertIncludes(hook, "isVisualBriefContinuationRequest", "visual brief continuation detection");
assertIncludes(hook, "getRequestedVisualBriefMultiplier", "visual brief requested count parsing");
assertIncludes(hook, "buildVisualBriefContinuationPlannerMessage", "visual brief continuation planner message");
assertIncludes(hook, "mergeAgentImageGenerationSettings", "agent image settings merge helper");
assertIncludes(hook, "contextSettings: visualBriefInput.imageGenerationSettings", "visual brief requested count settings passthrough");
assertIncludes(hook, "merged.model = composerModel", "agent composer image model overrides inherited context model");
assertIncludes(composer, "imageGenerationSettings,", "agent composer submits image generation settings");
assertIncludes(composer, "useApiSettingsModelOptions", "agent composer reads API panel image model options");
assertIncludes(
  composer,
  "updateImageGenerationSettings((current) => ({ ...current, model: option.model, providerId: option.providerId }))",
  "agent composer image model selector updates provider-aware settings"
);
assertIncludes(hook, "sourceReferenceNodeIds", "visual brief correction original references");
assertIncludes(hook, "nodeId !== targetResolution.targetNodeId", "frontend excludes task target from references");
assertIncludes(visualTaskIr, "VisualTaskIR", "visual task ir type");
assertIncludes(visualTaskIr, "compileFinalImagePromptFromVisualTaskIR", "visual task ir prompt compiler");
assertIncludes(visualTaskIr, "targetRefs", "visual task ir target refs");
assertIncludes(visualTaskIr, "changeInstructions", "visual task ir change instructions");
assertIncludes(visualTaskIr, "preserveInstructions", "visual task ir preserve instructions");
assertIncludes(visualTaskIr, "materialInstructions", "visual task ir material instructions");
assertIncludes(visualTaskIr, "compositionInstructions", "visual task ir composition instructions");
assertIncludes(visualTaskIr, "styleInstructions", "visual task ir style instructions");
assertIncludes(visualTaskIr, "lightingInstructions", "visual task ir lighting instructions");
assertIncludes(visualTaskIr, "negativeInstructions", "visual task ir negative instructions");
assertIncludes(visualTaskIr, "correctionDelta", "visual task ir correction delta");
assertIncludes(visualTaskIr, "textPolicy", "visual task ir text policy");
assertIncludes(visualTaskIr, "executionPolicy", "visual task ir execution policy");
assertIncludes(visualTaskIr, "internalExecutionNotes", "visual task ir internal execution notes");
assertIncludes(visualTaskIr, "compileCorrectionFinalImagePrompt", "visual task ir correction prompt template");
assertIncludes(visualTaskIr, "primary_visual_anchor", "visual task ir primary anchor priority");
assertIncludes(visualTaskIr, "identity_reference", "visual task ir identity reference priority");
assertIncludes(visualTaskIr, "compactInstructionList", "prompt compiler compacts instruction lists");
assertIncludes(visualTaskIr, "summarizeReferenceScope", "prompt compiler summarizes reference scope");
assertIncludes(visualTaskIr, "summarizeProductIdentity", "prompt compiler summarizes product identity");
assertIncludes(visualTaskIr, "formatCompactTextPolicy", "prompt compiler compacts text policy");
assertIncludes(visualTaskIr, "formatCompactNegatives", "prompt compiler limits negative constraints");
assertIncludes(visualTaskIr, "Use ${primaryAnchor.label} as the base image", "continuation prompt uses current image as base");
assertIncludes(visualTaskIr, "Generate a new premium ecommerce visual image", "new visual task uses compact natural opening");
assertIncludes(visualTaskIr, "only product appearance reference", "compiler preserves product identity without role enums");
assertIncludes(visualTaskIr, "userRequestedNoText", "text policy distinguishes explicit no-text requests");
assertNotIncludes(visualTaskIr, "Required changes:", "compact prompt compiler should not output debug-style section titles");
assertNotIncludes(visualTaskIr, "Must preserve:", "compact prompt compiler should not output debug-style preserve sections");
assertNotIncludes(visualTaskIr, "Image reference guidance:", "compact prompt compiler should not output report-style reference heading");
assertNotIncludes(visualTaskIr, "Negative constraints:", "compact prompt compiler should not output debug-style negative sections");
assertIncludes(visualTaskIrBuilder, "buildVisualTaskIRFromVisualIntent", "visual intent task ir builder");
assertIncludes(visualTaskIrBuilder, "VisualIntentDecision", "visual intent builder consumes structured decision");
assertIncludes(visualTaskIrBuilder, "isExplicitNoTextRequest", "visual intent builder reuses no-text policy");
assertIncludes(visualTaskIrBuilder, "isReferenceTextCopyRequest", "visual intent builder distinguishes reference text copy");
assertIncludes(visualTaskIrBuilder, "hasCurrentImageAnchorSignal", "visual intent builder detects current image anchor wording");
assertIncludes(visualTaskIrBuilder, "primary_visual_anchor", "visual intent builder marks current image as primary visual anchor");
assertIncludes(visualTaskIrBuilder, "hasPrimaryVisualAnchor", "visual intent builder scopes brief fields when current image is primary");
assertIncludes(visualTaskIrBuilder, "avoidArrowsAndAnnotations: hasAnnotationAvoidanceSignal", "text policy no longer blocks annotations by default");
assertNotIncludes(visualTaskIrBuilder, "avoidArrowsAndAnnotations: true", "text policy should not forbid annotations by default");
assertIncludes(visualTaskIrBuilder, "Do not copy product appearance, shape, or identity", "visual intent builder protects product appearance");
assertIncludes(visualTaskIrBuilder, "executionPolicy", "visual intent builder keeps execution policy structured");
assertIncludes(visualCorrectionSchemas, "VisualCorrectionIntent", "visual correction intent schema type");
assertIncludes(visualCorrectionSchemas, "isExplicitNoTextRequest", "explicit no-text detection");
assertIncludes(visualCorrectionSchemas, "isReferenceTextCopyRequest", "reference text copy detection");
assertIncludes(visualCorrectionSchemas, "inferVisualCorrectionTextPolicy", "text policy inference");
assertIncludes(visualCorrectionSchemas, "parseVisualCorrectionIntent", "visual correction intent parser");
assertIncludes(visualCorrectionSchemas, "createFallbackVisualCorrectionIntent", "visual correction fallback");
assertIncludes(visualCorrectionSchemas, "不要复制参考图文字", "Chinese reference text copy rule");
assertIncludes(visualCorrectionSchemas, "不要任何文字", "Chinese explicit no-text rule");
assertIncludes(visualCorrectionSchemas, "remove all text", "English explicit no-text rule");
assertIncludes(visualCorrectionInterpreter, "GPT-5.5 Visual Correction Semantic Interpreter", "visual correction interpreter prompt");
assertIncludes(visualCorrectionInterpreter, "must not output patches, tool calls, free steps, or finalImagePrompt", "interpreter cannot execute");
assertIncludes(visualCorrectionInterpreter, "Do not output finalImagePrompt", "interpreter user message blocks final prompt output");
assertIncludes(visualCorrectionInterpreter, "compactBaseVisualBrief", "interpreter uses structured brief summary");
assertNotIncludes(visualCorrectionInterpreter, "finalImagePrompt:", "interpreter must not feed full previous prompt as a named field");
assertIncludes(correction, "buildVisualTaskIRFromCorrection", "visual brief correction builds visual task ir");
assertIncludes(correction, "await interpretVisualCorrectionFeedback", "visual brief correction uses GPT semantic interpreter");
assertIncludes(correction, "compileFinalImagePromptFromVisualTaskIR", "visual brief correction uses clean prompt compiler");
assertIncludes(correction, "correctionDelta", "visual brief correction merges correction delta into visual task ir");
assertIncludes(correction, "textPolicy: correctionIntent.textPolicy", "visual brief correction preserves text policy");
assertIncludes(correction, "deltaInstructions", "visual brief correction uses structured delta instructions");
assertNotIncludes(correction, "baseVisualBrief.finalImagePrompt", "visual brief correction must not inherit the full previous prompt");
assertNotIncludes(correction, "上一轮 finalImagePrompt", "visual brief correction must not paste previous prompt label");
assertNotIncludes(correction, "这是基于上一轮", "visual brief correction must not paste backend correction wording");
assertNotIncludes(correction, "不要编辑上一轮生成失败", "visual brief correction must not paste failed-output backend wording");
assertNotIncludes(correction, "不要把上一轮成品图作为 reference image", "visual brief correction must not paste reference backend wording");
assertNotIncludes(correction, "必须继续使用上一轮保存的原始参考图", "visual brief correction must not paste source-reference backend wording");
const compilerBody = extractFunctionBody(visualTaskIr, "compileFinalImagePromptFromVisualTaskIR");
const visualIntentBriefBody = extractFunctionBody(orchestrator, "buildVisualIntentBriefMessage");
assertNotIncludes(compilerBody, "internalExecutionNotes", "prompt compiler must not read internal execution notes");
assertNotIncludes(compilerBody, "executionPolicy", "prompt compiler must not write execution policy into final prompt");
assertNotIncludes(compilerBody, "taskId", "prompt compiler must not write task ids");
assertNotIncludes(compilerBody, "parentTaskId", "prompt compiler must not write parent task ids");
assertNotIncludes(compilerBody, "router", "prompt compiler must not write router details");
assertNotIncludes(compilerBody, "orchestrator", "prompt compiler must not write orchestrator details");
assertNotIncludes(compilerBody, "dispatcher", "prompt compiler must not write dispatcher details");
assertNotIncludes(compilerBody, "Planner", "prompt compiler must not write planner details");
assertNotIncludes(compilerBody, "schema", "prompt compiler must not write schema details");
assertNotIncludes(compilerBody, "Zod", "prompt compiler must not write zod details");
assertNotIncludes(compilerBody, "run_image_generation", "prompt compiler must not write tool names");
assertNotIncludes(visualTaskIr, "${ref.role}", "prompt compiler must translate role enums into natural visual language");

const { compileFinalImagePromptFromVisualTaskIR } = loadVisualTaskIrRuntime();
const styleReferencePrompt = compileFinalImagePromptFromVisualTaskIR({
  taskMode: "new_generation",
  targetRefs: [
    { label: "Image 1", role: "product_reference", priority: "identity_reference" },
    { label: "Image 2", role: "style_reference", priority: "style_reference" },
  ],
  changeInstructions: ["Generate a new ecommerce visual image with Image 1 product unchanged and Image 2 outdoor commute poster style."],
  preserveInstructions: [
    "Image 1 is the only product appearance source.",
    "Preserve product shape, proportion, material, color, and key structures from Image 1.",
    "Do not redesign the product.",
  ],
  materialInstructions: [],
  compositionInstructions: ["Use Image 2 outdoor blue sky, person holding a phone, commute atmosphere, and vertical ecommerce poster feeling."],
  styleInstructions: ["Bright natural light and clean outdoor lifestyle poster style."],
  lightingInstructions: [],
  negativeInstructions: ["Do not copy product appearance from Image 2.", "Do not redesign the product."],
  textPolicy: {
    allowPosterText: true,
    preserveExistingPosterTextStyle: true,
    doNotCopyReferenceText: true,
    avoidGarbledText: true,
    userRequestedNoText: false,
  },
  executionPolicy: {
    createNewImageNode: true,
    overwriteExistingNode: false,
    useMaskEdit: false,
    useInPlaceEdit: false,
  },
  internalExecutionNotes: ["not for prompt"],
});
assertIncludes(styleReferencePrompt, "Image 1", "style reference prompt keeps Image 1 product anchor");
assertIncludes(styleReferencePrompt, "only product appearance reference", "style reference prompt keeps single product source");
assertIncludes(styleReferencePrompt, "Image 2", "style reference prompt keeps Image 2 style source");
assertIncludes(styleReferencePrompt, "outdoor blue sky", "style reference prompt keeps outdoor style cues");
assertIncludes(styleReferencePrompt, "ecommerce", "style reference prompt keeps ecommerce visual target");
assertIncludes(styleReferencePrompt, "Clean ecommerce headline", "style reference generation can still allow clean ecommerce copy");
assertNotIncludes(styleReferencePrompt, "product_reference", "style reference prompt should not expose role enums");
assertNotIncludes(styleReferencePrompt, "style_reference", "style reference prompt should not expose role enums");
assertNotIncludes(styleReferencePrompt.toLowerCase(), "no text", "style reference prompt should not default to no-text mode");
assertNotIncludes(styleReferencePrompt, "无说明文字", "style reference prompt should not forbid poster copy by default");
if (countOccurrences(styleReferencePrompt, "only product appearance reference") > 1) {
  throw new Error("style reference prompt repeats product anchor too many times");
}

const currentImagePrompt = compileFinalImagePromptFromVisualTaskIR({
  taskMode: "continuation",
  targetRefs: [
    { label: "current image", role: "edit_target", priority: "primary_visual_anchor" },
    { label: "Image 1", role: "product_reference", priority: "identity_reference" },
  ],
  changeInstructions: ["Only add visible airflow from the fan outlet toward the model's face; keep everything else unchanged."],
  preserveInstructions: [
    "Keep the current image composition, model, product position, hand pose, outdoor blue sky background, natural lighting, poster text layout, and ecommerce quality unchanged.",
    "Keep the pink portable fan identity, transparent fan cover, black front panel, buttons, digital display, side loop, and pink fabric strap.",
  ],
  materialInstructions: [],
  compositionInstructions: [],
  styleInstructions: [],
  lightingInstructions: [],
  negativeInstructions: [
    "Do not obscure the product front panel, buttons, digital display, strap connection point, or model face.",
    "Do not make the airflow look like smoke, fire, water, steam, or dust.",
  ],
  textPolicy: {
    allowPosterText: true,
    preserveExistingPosterTextStyle: true,
    doNotCopyReferenceText: true,
    avoidGarbledText: true,
    userRequestedNoText: false,
  },
  executionPolicy: {
    createNewImageNode: true,
    overwriteExistingNode: false,
    useMaskEdit: false,
    useInPlaceEdit: false,
  },
  internalExecutionNotes: ["not for prompt"],
});
assertIncludes(currentImagePrompt, "current image", "continuation prompt uses current image as primary anchor");
assertIncludes(currentImagePrompt, "Only add visible airflow", "continuation prompt keeps latest delta first");
assertIncludes(currentImagePrompt, "keep everything else unchanged", "continuation prompt preserves current image");
assertIncludes(currentImagePrompt, "model's face", "continuation prompt keeps airflow direction");
assertIncludes(currentImagePrompt, "Preserve existing title", "current image delta preserves existing poster text");
assertIncludes(currentImagePrompt, "do not add, delete, rewrite, or change existing text", "current image delta does not allow automatic copy edits");
assertNotIncludes(currentImagePrompt, "Clean ecommerce headline", "current image delta should not allow new ecommerce copy");
assertNotIncludes(currentImagePrompt, "product_reference", "continuation prompt should not expose role enums");
assertNotIncludes(currentImagePrompt.toLowerCase(), "no text", "continuation prompt should not add no-text unless requested");
if (countOccurrences(currentImagePrompt, "pink portable fan") > 1) {
  throw new Error("continuation prompt repeats product identity too many times");
}

const noTextPrompt = compileFinalImagePromptFromVisualTaskIR({
  taskMode: "new_generation",
  targetRefs: [{ label: "Image 1", role: "product_reference", priority: "identity_reference" }],
  changeInstructions: ["Create a no-text product poster."],
  preserveInstructions: ["Image 1 is the only product appearance source."],
  materialInstructions: [],
  compositionInstructions: [],
  styleInstructions: [],
  lightingInstructions: [],
  negativeInstructions: [],
  textPolicy: {
    userRequestedNoText: true,
  },
  executionPolicy: {
    createNewImageNode: true,
    overwriteExistingNode: false,
    useMaskEdit: false,
    useInPlaceEdit: false,
  },
  internalExecutionNotes: [],
});
assertIncludes(noTextPrompt.toLowerCase(), "no text", "explicit no-text request should allow no-text prompt wording");

const backendPromptTerms = [
  "VisualTaskGateway",
  "VisualTaskPlanner",
  "VisualBrief",
  "VisualIntent",
  "VisualTaskIR",
  "run_image_generation",
  "toolCall",
  "patch",
  "schema",
  "Zod",
  "executionMode",
  "orchestrator",
  "Gateway",
  "Planner",
  "validator",
  "route contract",
  "fallbackRoute",
  "diagnostic",
];
for (const prompt of [styleReferencePrompt, currentImagePrompt, noTextPrompt]) {
  for (const term of backendPromptTerms) {
    assertNotIncludes(prompt, term, `finalImagePrompt should not include backend term ${term}`);
  }
}

assertNotIncludes(visualIntentBriefBody, "GPT-5.5 Visual Intent Router", "visual intent planner message should not include router prose");
assertNotIncludes(visualIntentBriefBody, "run_image_generation", "visual intent planner message should not include tool names");
assertNotIncludes(visualIntentBriefBody, "执行方式约束", "visual intent planner message should not include execution policy prose");
assertNotIncludes(visualIntentBriefBody, "执行模式", "visual intent planner message should not include execution mode prose");
assertNotIncludes(visualIntentBriefBody, "controlled regenerate", "visual intent planner message should not include execution mode labels");
assertNotIncludes(visualIntentBriefBody, "in-place edit", "visual intent planner message should not include unsupported edit details");
assertNotIncludes(visualIntentBriefBody, "mask", "visual intent planner message should not include mask details");
assertIncludes(types, "VisualBriefCorrectionMetadata", "visual brief correction metadata type");
assertIncludes(types, "correction?: VisualBriefCorrectionMetadata", "visual brief metadata correction field");
assertIncludes(types, "internalExecutionNotes?: string[]", "visual brief correction internal notes metadata type");
assertIncludes(types, "taskId?: string", "visual brief metadata task id");
assertIncludes(types, "parentTaskId?: string", "visual brief metadata parent task id");
assertIncludes(schemas, "visualBriefCorrectionMetadataSchema", "visual brief correction metadata schema");
assertIncludes(schemas, "internalExecutionNotes", "visual brief correction internal notes schema");
assertIncludes(schemas, "parentTaskId", "visual brief metadata parent task schema");
assertIncludes(taskResolver, "resolveVisualBriefTaskTarget", "visual brief task resolver");
assertIncludes(taskResolver, "new_visual_brief", "resolver new visual brief mode");
assertIncludes(taskResolver, "task_continuation", "resolver continuation mode");
assertIncludes(taskResolver, "task_correction", "resolver correction mode");
assertIncludes(taskResolver, "ask_clarify", "resolver clarify mode");
assertIncludes(taskResolver, "input.hasNewReferenceImages && (!hasPreviousSignal || hasCurrentReferenceSignal)", "new references create new task by default");
assertIncludes(taskResolver, "explicitlyUsesCurrentReferenceImages", "current reference group signal");
assertIncludes(taskResolver, "current referenced images were explicitly named as the target group", "current reference group overrides previous wording");
assertIncludes(taskResolver, "hasSelectedSignal && selectedTarget", "selection only wins when explicitly targeted");
assertIncludes(taskResolver, "latest VisualBriefTaskRef in agent conversation order", "latest taskRef priority");
assertIncludes(taskResolver, "fallbackVisualBriefNodes.length > 1", "legacy multiple node ambiguity guard");
assertIncludes(taskResolver, "collectVisualBriefTaskRefs", "task refs extracted from messages");
assertIncludes(agentChatStore, "sanitizeVisualBriefTaskRef", "agent chat task ref persistence sanitizer");
assertIncludes(agentChatStore, "visualBriefTaskRefs", "agent chat preserves task refs");
assertIncludes(hook, "buildNewVisualBriefPlannerMessage", "current reference group uses recent requirement context");
assertIncludes(hook, "最近用户需求上下文", "previous requirement context is added to planner message");
assertIncludes(visualIntentTypes, "VisualIntentDecision", "visual intent decision type");
assertIncludes(visualIntentTypes, "visual_element_replace", "visual element replace intent");
assertIncludes(visualIntentTypes, "visual_brief_controlled_regenerate", "controlled regenerate type");
assertIncludes(visualIntentTypes, "material_reference", "material reference target role");
assertIncludes(visualIntentSchemas, "visualIntentDecisionSchema", "visual intent decision schema");
assertIncludes(visualIntentSchemas, "executionMode", "visual intent execution mode schema");
assertIncludes(visualIntentSchemas, "normalizeVisualIntentDecisionInput", "visual intent raw decision normalization");
assertIncludes(visualIntentSchemas, "NOOP_CLARIFICATION_QUESTIONS", "visual intent no-op clarification list");
assertIncludes(visualIntentSchemas, "delete normalized.requiresClarification", "non-clarify empty requiresClarification is removed");
assertIncludes(visualIntentSchemas, "intent === \"ask_clarify\" || executionMode === \"ask_clarify\"", "ask clarify fallback normalization");
assertIncludes(visualIntentSchemas, "normalizeConfidence", "visual intent confidence fallback");
assertIncludes(visualIntentSchemas, "normalizeStringArray", "visual intent instruction array cleanup");
assertIncludes(visualIntentSchemas, "isNoopClarificationQuestion", "visual intent no-op clarification detection");
assertIncludes(visualIntentSchemas, "noclarificationneeded", "visual intent English no-op clarification detection");
assertIncludes(visualIntentSchemas, "meaningfulClarificationQuestion", "visual intent meaningful clarification guard");
assertIncludes(visualIntentRouter, "GPT-5.5 Visual Intent Router", "visual intent router prompt");
assertIncludes(visualIntentRouter, "你不是执行器，不是 Planner", "router cannot execute");
assertIncludes(visualIntentRouter, "不能输出自由步骤，不能输出 patch，不能输出 tool call", "router output restrictions");
assertIncludes(visualIntentRouter, "局部修改不是 unsupported，应该转换为 visual_brief_controlled_regenerate", "local edit conversion rule");
assertIncludes(visualIntentRouter, "normal_chat", "ordinary chat can avoid VisualBrief");
assertIncludes(visualIntentRouter, "parseVisualIntentDecision", "router schema validation");
assertIncludes(visualTaskGateway, "支持什么", "normal chat gateway support phrase");
assertIncludes(visualTaskGateway, "支持哪些功能", "normal chat gateway function support phrase");
assertIncludes(visualTaskGateway, "怎么使用", "normal chat gateway usage phrase");
assertIncludes(visualTaskGateway, "这个功能", "normal chat gateway feature inquiry phrase");
assertIncludes(orchestrator, "looksLikeVisualModificationRequest", "router validation failure visual fallback guard");
assertIncludes(orchestrator, "buildVisualIntentRouterFallbackBriefMessage", "router validation failure controlled regenerate prompt");
assertIncludes(orchestrator, "buildVisualTaskIRFromVisualIntent", "visual intent routed path builds visual task ir");
assertIncludes(orchestrator, "compileFinalImagePromptFromVisualTaskIR(visualTaskIR)", "visual intent routed path compiles clean final prompt");
assertIncludes(orchestrator, "finalImagePromptOverride", "visual intent routed path overrides planner final prompt");
assertIncludes(orchestrator, "visual_intent_router_rejected", "router validation failure is logged");
assertIncludes(orchestrator, "visual_intent_router_fallback_rejected", "router fallback failure is logged");
assertIncludes(orchestrator, "我没能稳定识别这次图片修改需求", "router user-facing validation fallback");
assertIncludes(orchestrator, "Analyze this visual request from the available reference images", "router fallback planner message is visual-only");
assertIncludes(orchestrator, "fallbackReferenceImages.length > 0 && looksLikeVisualModificationRequest", "router fallback only with image context and visual intent");
assertIncludes(orchestrator, "buildGatewayNormalChatPlan", "normal chat uses dedicated ordinary planner helper");
assertIncludes(
  orchestrator,
  "return await buildGatewayNormalChatPlan(input, visualBriefReferenceImages, visualTaskContextPack, visualTaskGatewayDecision)",
  "normal chat should short-circuit before visual fallback"
);
assertIncludes(orchestrator, "const clarificationQuestion = decision.requiresClarification?.question?.trim()", "dispatcher only reads meaningful clarification question");
assertIncludes(orchestrator, "!clarificationQuestion && routedReferenceImages.length > 0 && looksLikeVisualModificationRequest", "ask clarify no-op can fall back to controlled regenerate");
assertNotIncludes(orchestrator, "decision.executionMode === \"ask_clarify\" || decision.requiresClarification", "requiresClarification alone must not force ask clarify");
assertNotIncludes(orchestrator, "Visual Intent Router 暂时无法稳定判断这个图片需求：${clampText(error.message", "router must not expose internal zod error");
assertIncludes(visualTaskContextPack, "VisualTaskContextPack", "visual task context pack type");
assertIncludes(visualTaskContextPack, "currentImageCandidates", "visual task context current image candidates");
assertIncludes(visualTaskContextPack, "recent_generated", "visual task context recent generated source");
assertIncludes(visualTaskContextPack, "finalImagePromptSummary", "visual task context prompt summary");
assertIncludes(visualTaskContextPack, "VISUAL_TASK_CONTEXT_MAX_IMAGE_URL_LENGTH = 8 * 1024 * 1024", "visual task context accepts model-readable data URLs");
assertIncludes(visualTaskContextPack, "ImageQuestionStableSourceDiagnostics", "visual task context carries safe image-question stable source diagnostics");
assertIncludes(visualTaskContextPack, "imageQuestionStableSource", "visual task context can report image-question stable source preparation");
assertNotIncludes(visualTaskContextPack, "max(20000)", "visual task context imageUrl should not reject normal data URLs");
assertNotIncludes(visualTaskContextPack, "finalImagePrompt: string", "visual task context must not carry full prompt as required field");
assertIncludes(agentTypes, "visualTaskContextPack?: VisualTaskContextPack", "agent request carries visual task context pack");
assertIncludes(agentSchemas, "visualTaskContextPackSchema", "agent schema validates visual task context pack");
assertIncludes(agentSchemas, "\"node\"", "agent schema accepts node-level readable image URLs");
assertIncludes(workflowAgentRunRoute, "error instanceof ZodError", "workflow agent route sanitizes schema validation errors");
assertIncludes(workflowAgentRunRoute, "Agent 请求参数校验失败", "workflow agent route returns user-friendly schema validation errors");
assertIncludes(hook, "buildVisualTaskContextPack", "frontend builds visual task context pack");
assertIncludes(hook, "decideTaskContextPolicy", "frontend computes task switching context policy");
assertIncludes(hook, "pruneVisualTaskContextPackForSwitching", "frontend prunes sticky visual context before routing");
assertIncludes(hook, "hasVisualTaskContextPackSourceReferences", "frontend detects historical source reference context");
assertIncludes(hook, "decideVisualTaskRoute", "frontend previews gateway route before reference validation");
assertIncludes(
  hook,
  "shouldSkipVisualBriefReferenceResolutionForRoute",
  "frontend skips reference validation for routes that do not need VisualBrief references"
);
assertIncludes(
  hook,
  "shouldSendVisualExecutionOptionsForRoute",
  "frontend withholds generation-only options from normal chat and image questions"
);
assertIncludes(hook, "hasRecentSuccessfulImageQuestionContext", "frontend detects image question continuation context");
assertIncludes(hook, "imageQuestionContext", "frontend carries image question continuation metadata in conversation");
assertIncludes(hook, "visualAgentGenerationPlan", "frontend carries visual agent generation metadata in conversation");
assertIncludes(hook, "runAgentToolCallsSequentially", "frontend runs multiple image generation tool calls serially");
assertNotIncludes(hook, "runParallelImageGenerationToolCalls", "frontend image generation batch runner");
assertIncludes(hook, "image_question_to_generation", "frontend keeps analysis-to-generation path separate from normal image questions");
assertIncludes(hook, "isCurrentImageDeltaRequest", "frontend detects current image delta requests before source reference fallback");
assertIncludes(hook, "currentImageDeltaReferenceNodes", "current image delta keeps current image references");
assertIncludes(hook, "resolveNodeModelReadableImageUrl", "frontend resolves model-readable image URLs for context candidates");
assertIncludes(hook, "ensureWorkflowImageStableSourceUrl", "frontend can stabilize selected/current image sources for image questions");
assertIncludes(hook, "applyWorkflowImageStableSourceToNode", "frontend patches stabilized image source back into node context");
assertIncludes(hook, "shouldPrepareImageQuestionStableSource", "frontend gates image-question stable source preparation");
assertIncludes(hook, "prepareImageQuestionStableSourceContext", "frontend prepares stable selected/current image URLs for image questions");
assertIncludes(hook, "withImageQuestionStableSourceDiagnostics", "frontend attaches safe stable-source diagnostics");
assertIncludes(hook, "source: \"selected_node\"", "selected images enter visual task context");
assertIncludes(hook, "source: \"recent_generated\"", "recent generated images enter visual task context");
assertIncludes(hook, "currentImageCandidates", "current image candidates are sent to the orchestrator");
assertIncludes(workflowImageSource, "ensureWorkflowImageStableSourceUrl", "workflow image source exposes stable source resolver");
assertIncludes(workflowImageSource, "STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT", "stable source resolver uses project upload endpoint");
assertIncludes(agentNodeAdapters, "getImageUrlFromNodeData", "agent node adapter resolves readable URLs from node data");
assertIncludes(agentNodeAdapters, "source: \"node\"", "agent node adapter marks node-level image URL fallback");
assertIncludes(agentNodeAdapters, "[\"visualBrief\", \"resultImageUrl\"]", "agent node adapter checks visual brief result URL fallback");
const frontendRequestAssembly = hook.slice(
  hook.indexOf("let nodesForRequest = config.nodes"),
  hook.indexOf("const response = await fetch")
);
if (
  frontendRequestAssembly.indexOf("let rawVisualTaskContextPack = await buildVisualTaskContextPack") >
  frontendRequestAssembly.indexOf("let taskSwitchingDecision = decideTaskContextPolicy")
) {
  throw new Error("frontend should build raw visual task context before deciding task switching policy");
}
if (
  frontendRequestAssembly.indexOf("let taskSwitchingDecision = decideTaskContextPolicy") >
  frontendRequestAssembly.indexOf("let visualTaskContextPack = pruneVisualTaskContextPackForSwitching")
) {
  throw new Error("frontend should decide task switching policy before pruning visual task context");
}
if (
  frontendRequestAssembly.indexOf("let visualTaskContextPack = pruneVisualTaskContextPackForSwitching") >
  frontendRequestAssembly.indexOf("let visualTaskGatewayPreview = decideVisualTaskRoute")
) {
  throw new Error("frontend should prune visual task context before previewing the gateway route");
}
if (
  frontendRequestAssembly.indexOf("let visualTaskGatewayPreview = decideVisualTaskRoute") >
  frontendRequestAssembly.indexOf("shouldPrepareImageQuestionStableSource")
) {
  throw new Error("frontend should preview image-question route before stable source preparation");
}
if (
  frontendRequestAssembly.indexOf("shouldPrepareImageQuestionStableSource") >
  frontendRequestAssembly.indexOf("prepareImageQuestionStableSourceContext")
) {
  throw new Error("frontend should gate stable source preparation before attempting it");
}
if (
  frontendRequestAssembly.indexOf("withImageQuestionStableSourceDiagnostics") >
  frontendRequestAssembly.indexOf("const canvasContext = collectAgentCanvasContext")
) {
  throw new Error("frontend should attach stable image diagnostics before collecting final request context");
}
if (
  frontendRequestAssembly.indexOf("let visualTaskGatewayPreview = decideVisualTaskRoute") >
  frontendRequestAssembly.indexOf("const visualBriefInput")
) {
  throw new Error("frontend should preview gateway route before resolving VisualBrief reference images");
}
if (
  frontendRequestAssembly.indexOf("shouldSkipVisualBriefReferenceResolutionForRoute(visualTaskGatewayPreview, taskSwitchingDecision)") >
  frontendRequestAssembly.indexOf("await buildVisualBriefReferenceImages")
) {
  throw new Error("frontend should skip VisualBrief reference resolution before it can throw for normal chat/image questions");
}
assertIncludes(visualTaskPlanSchemas, "current_image_delta", "visual task plan supports current image delta");
assertIncludes(visualTaskPlanSchemas, "forbiddenExecutionKeys", "visual task plan forbids execution fields");
assertIncludes(visualTaskPlanSchemas, "current_image_delta requires a baseImage", "current image delta requires base image");
assertIncludes(visualTaskPlanSchemas, "userRequestedNoText", "visual task plan text policy");
assertIncludes(visualTaskPlanSchemas, "normalizeVisualTaskPlanReference", "visual task plan normalizes planner reference objects");
assertIncludes(visualTaskPlanSchemas, "raw.base_image", "visual task plan accepts equivalent base image fields");
assertIncludes(visualTaskPlanner, "planVisualTaskWithGPT", "gpt visual task planner function");
assertIncludes(visualTaskPlanner, "image_url", "gpt visual task planner sends image_url blocks");
assertIncludes(visualTaskPlanner, "Do not output patches, toolCalls, steps", "gpt visual task planner execution restriction");
assertIncludes(visualTaskPlanner, "current_image_delta", "gpt visual task planner current image delta guidance");
assertIncludes(finalImagePromptValidator, "validateFinalImagePromptForImageGeneration", "final prompt validator function");
assertIncludes(finalImagePromptValidator, "current_image_delta prompt must mention the current/base image", "final prompt validator current image guard");
assertIncludes(finalImagePromptValidator, "forbids text even though the user did not request", "final prompt validator no-text guard");
assertIncludes(visualTaskGateway, "VisualTaskRoute", "visual task gateway route type");
assertIncludes(visualTaskGateway, "VisualTaskGatewayDecision", "visual task gateway decision type");
assertIncludes(visualTaskGateway, "VisualTaskRouteDiagnostic", "visual task gateway diagnostic type");
assertIncludes(visualTaskGateway, "VisualTaskRuntimeDiagnostic", "visual task runtime diagnostic type");
assertIncludes(visualTaskGateway, "promptCleanlinessStatus", "visual task runtime diagnostic prompt cleanliness field");
assertIncludes(visualTaskGateway, "decideVisualTaskRoute", "visual task gateway pure decision function");
assertIncludes(visualTaskGateway, "decideTaskContextPolicy", "visual task gateway uses task switching policy");
assertIncludes(visualTaskGateway, "isExplicitNewTextToImageDecision", "visual task gateway can override ambient context for new text-to-image");
assertIncludes(visualTaskGateway, "taskSwitchingExplicitIntent", "visual task gateway diagnostic records task switching intent");
assertIncludes(visualTaskGateway, "ignoredHistoricalVisualContext", "visual task gateway diagnostic records ignored historical context");
assertIncludes(visualTaskSwitchingPolicy, "VisualTaskSwitchingDecision", "task switching policy decision type");
assertIncludes(visualTaskSwitchingPolicy, "shouldIgnoreHistoricalVisualContext", "task switching policy can ignore visual history");
assertIncludes(visualTaskSwitchingPolicy, "isExplicitNewTextToImageDecision", "task switching policy exposes new text-to-image guard");
assertIncludes(visualTaskSwitchingPolicy, "\"image_question_to_generation\"", "task switching policy has image question continuation intent");
assertIncludes(visualTaskSwitchingPolicy, "hasImageQuestionContext", "task switching policy only enables analysis continuation with context");
assertIncludes(visualTaskSwitchingPolicy, "hasImageQuestionContinuationIntent", "task switching policy detects analysis-to-generation wording");
assertNotIncludes(visualTaskGateway, "\"拿着\"", "gateway reference intent should not treat holding as an implicit reference image relation");
assertIncludes(visualTaskGateway, "\"image_question\"", "visual task gateway image question route");
assertIncludes(visualTaskGateway, "hasImageQuestionIntent", "visual task gateway detects image question intent");
assertIncludes(visualTaskGateway, "\"text_to_image\"", "visual task gateway text-to-image route");
assertIncludes(visualTaskGateway, "\"reference_image_generation\"", "visual task gateway reference image route");
assertIncludes(visualTaskGateway, "imageQuestionContinuationUsed", "visual task gateway diagnostics include image question continuation");
assertIncludes(visualTaskGateway, "The current message explicitly asks to regenerate from the previous image analysis.", "visual task gateway routes analysis continuation");
assertIncludes(visualTaskGateway, "VisualAgentTurnPlannerDryRunDiagnostic", "visual task gateway exposes turn planner dry-run diagnostic");
assertIncludes(visualTaskGateway, "turnPlannerReplyType", "visual task runtime diagnostic records turn planner reply type");
assertIncludes(visualTaskGateway, "turnPlannerDisagreesWithGateway", "visual task runtime diagnostic compares turn planner and gateway");
assertIncludes(visualTaskGateway, "\"current_image_delta\"", "visual task gateway current image delta route");
assertIncludes(visualTaskGateway, "effectiveCurrentImageCandidateCount", "visual task gateway can route selected images as current-image candidates");
assertIncludes(visualTaskGateway, "The message asks to edit the current image, but no current image candidate is available.", "visual task gateway clarifies missing current image delta anchor");
assertIncludes(visualTextToImageSchemas, "TextToImagePlan", "isolated text-to-image plan type");
assertIncludes(visualTextToImageSchemas, "route: \"text_to_image\"", "isolated text-to-image route literal");
assertIncludes(visualTextToImageSchemas, "forbiddenPlanKeys", "text-to-image schema forbids execution/image fields");
assertIncludes(visualTextToImageSchemas, "validateTextToImagePlan", "text-to-image validator");
assertIncludes(visualTextToImageSchemas, "Use Image 1", "text-to-image prompt validator forbids Image 1");
assertIncludes(visualTextToImageSchemas, "reference image", "text-to-image prompt validator forbids references");
assertIncludes(visualTextToImageSchemas, "current image", "text-to-image prompt validator forbids current image semantics");
assertIncludes(visualTextToImagePlanner, "planTextToImage", "isolated text-to-image planner");
assertIncludes(visualTextToImagePlanner, "There are no reference images", "text-to-image planner receives no images");
assertIncludes(visualTextToImagePlanner, "Do not output patches, toolCalls, steps", "text-to-image planner cannot execute");
assertIncludes(visualTextToImagePlanner, "no images are available in this route", "text-to-image planner blocks image context");
assertIncludes(visualAgentTurnSchemas, "VisualAgentTurnPlan", "visual agent turn plan type");
assertIncludes(visualAgentTurnSchemas, "answer_only", "visual agent turn plan answer-only reply type");
assertIncludes(visualAgentTurnSchemas, "generate_images", "visual agent turn plan generation reply type");
assertIncludes(visualAgentTurnSchemas, "same_type_as_previous", "visual agent turn plan same-type mode");
assertIncludes(visualAgentTurnSchemas, "VISUAL_AGENT_TURN_MAX_GENERATION_COUNT", "visual agent turn plan caps generation count");
assertIncludes(visualAgentTurnSchemas, "forbiddenPlanKeys", "visual agent turn plan forbids execution keys");
assertIncludes(visualAgentTurnSchemas, "data:image", "visual agent turn plan forbids raw data urls");
assertIncludes(visualAgentTurnPlanner, "planVisualAgentTurn", "visual agent turn planner helper");
assertIncludes(visualAgentTurnPlanner, "runWorkflowAgentReasoning", "visual agent turn planner uses reasoning runtime");
assertIncludes(visualAgentTurnPlanner, "only return the turn plan", "visual agent turn planner only returns a plan");
assertIncludes(visualAgentTurnPlanner, "requiresCanvasExecution to true", "turn planner marks image generation as canvas execution");
assertIncludes(visualAgentTurnPlanner, "this product, this item, this poster", "turn planner treats product analysis as image analysis when images exist");
assertIncludes(visualAgentTurnPlanner, "knowledgeEnabled: false", "visual agent turn planner keeps knowledge disabled");
assertIncludes(visualAgentTurnPlanner, "Safe turn context JSON", "visual agent turn planner uses safe context summary");
assertIncludes(imageQuestionPlanner, "planImageQuestion", "image question planner helper");
assertIncludes(imageQuestionPlanner, "image_url", "image question planner sends image_url blocks");
assertIncludes(imageQuestionPlanner, "runReasoningReceivedImageUrl", "image question planner records image_url delivery");
assertIncludes(imageQuestionPlanner, "primaryImage", "image question planner exposes safe primary image identity");
assertIncludes(imageQuestionPlanner, "normalizeAssistantDisplayText", "image question planner preserves readable answer layout");
assertIncludes(imageQuestionPlanner, "lower.startsWith(\"data:image/\")", "image question planner rejects raw data URLs and requires stable sources");
assertIncludes(imageQuestionPlanner, "classifyImageQuestionImageUrlKind", "image question planner classifies safe URL kinds");
assertIncludes(imageQuestionPlanner, "\"/api/asset-media/\"", "image question planner accepts stable asset media routes");
assertIncludes(imageQuestionPlanner, "\"/api/history-media/\"", "image question planner accepts stable history media routes");
assertIncludes(imageQuestionPlanner, "\"/minflow-assets/\"", "image question planner accepts stable minflow asset routes");
assertIncludes(imageQuestionPlanner, "requestOrigin", "image question planner normalizes safe relative URLs with request origin");
assertIncludes(imageQuestionPlanner, "prepareImageQuestionImagesForReasoning", "image question planner prepares provider-readable image inputs");
assertIncludes(imageQuestionPlanner, "readAssetMediaFile", "image question transport reads asset media server-side");
assertIncludes(imageQuestionPlanner, "readHistoryMediaFile", "image question transport reads history media server-side");
assertIncludes(imageQuestionPlanner, "server_data_url", "image question transport converts local media to server data URL payloads");
assertIncludes(imageQuestionPlanner, "provider_image_payload", "image question transport marks provider-ready image payloads safely");
assertIncludes(imageQuestionPlanner, "MAX_IMAGE_QUESTION_TRANSPORT_BYTES", "image question transport has image size guard");
assertIncludes(imageQuestionPlanner, "selectImageQuestionImages", "image question planner centralizes image input selection");
assertIncludes(imageQuestionPlanner, "getImageQuestionImageKeys", "image question planner dedupes repeated image inputs");
assertIncludes(imageQuestionPlanner, "imageQuestionProviderPayloadCount", "image question planner records provider image payload count");
assertIncludes(imageQuestionPlanner, "imageQuestionDroppedDuplicateCount", "image question planner records dropped duplicate count");
assertIncludes(imageQuestionPlanner, "imageQuestionSingleImageDefaultApplied", "image question planner records default single-image policy");
assertIncludes(imageQuestionPlanner, "imageQuestionMultiImageRequested", "image question planner records explicit multi-image intent");
assertIncludes(orchestrator, "imageQuestionImageUrlKinds", "image question runtime diagnostics record safe URL kinds");
assertIncludes(orchestrator, "imageQuestionTransportAttempted", "image question runtime diagnostics record transport attempts");
assertIncludes(orchestrator, "imageQuestionTransportOutputKinds", "image question runtime diagnostics record transport output kinds");
assertIncludes(orchestrator, "imageQuestionProviderPayloadCount", "image question runtime diagnostics record provider payload count");
assertIncludes(visualTaskGateway, "imageQuestionSingleImageDefaultApplied", "gateway diagnostics include image-question single-image policy");
assertIncludes(imageQuestionPlanner, "compact plain-text formatting", "image question prompt asks GPT for compact readable formatting");
assertIncludes(imageQuestionPlanner, "horizontal rules like ---", "image question prompt blocks spacious markdown dividers");
assertIncludes(imageQuestionPlanner, "visual Q&A only", "image question planner is not an execution route");
assertIncludes(imageQuestionPlanner, "Do not create, edit, regenerate, or request image generation", "image question planner blocks generation");
assertIncludes(orchestrator, "planVisualTaskWithGPT", "orchestrator calls GPT visual task planner");
assertIncludes(orchestrator, "validateFinalImagePromptForImageGeneration", "orchestrator validates GPT final prompt");
assertIncludes(orchestrator, "plan.taskType !== \"current_image_delta\"", "gated execution only for current image delta");
assertIncludes(orchestrator, "plan.confidence < 0.65", "gated execution confidence threshold");
assertIncludes(orchestrator, "finalImagePromptOverride: plan.finalImagePrompt", "gated execution uses validated GPT final prompt");
assertIncludes(orchestrator, "decideVisualTaskRoute", "orchestrator computes visual task gateway dry-run route");
assertIncludes(orchestrator, "visual_task_gateway_decision", "orchestrator logs visual task gateway diagnostics");
assertIncludes(orchestrator, "planVisualAgentTurn", "orchestrator runs chat-first turn planner dry-run");
assertIncludes(orchestrator, "visual_agent_turn_planner_diagnostic", "orchestrator logs turn planner diagnostic");
assertIncludes(orchestrator, "visual_agent_brain_answer_only_first_response", "chat-first brain can answer before tool execution");
assertIncludes(orchestrator, "visual_agent_brain_image_analysis_first_response", "chat-first brain can route image analysis before gateway execution");
assertIncludes(orchestrator, "coerceExplicitGenerationTurnPlan", "orchestrator coerces explicit generation requests into canvas execution");
assertIncludes(orchestrator, "hasExplicitImageGenerationExecutionIntent", "orchestrator detects explicit image generation execution intent");
assertIncludes(orchestrator, "sanitizeTurnPlannerPlanForTaskSwitching", "orchestrator cleans turn planner historical context for new tasks");
assertIncludes(orchestrator, "shouldAllowPreviousImageAnalysisForTurnGeneration", "orchestrator only allows previous image analysis for explicit continuations");
assertIncludes(orchestrator, "hasPreviousAnalysisGenerationIntent", "orchestrator recognizes explicit analysis-to-generation continuation wording");
assertIncludes(orchestrator, "Do not require the original analyzed image as an image reference", "analysis-based generation does not automatically bind the analyzed image");
assertIncludes(orchestrator, "buildVisualAgentTurnGenerateImagesPlan", "orchestrator can execute turn planner image generation plans");
assertIncludes(orchestrator, "visual_agent_turn_generate_images_executor_started", "turn planner executor has runtime diagnostic");
assertIncludes(orchestrator, "visualAgentGenerationPlan", "turn planner executor writes assistant generation metadata");
assertIncludes(orchestrator, "knowledgeEnabled: false", "turn planner dry-run keeps knowledge disabled");
assertIncludes(agentsRules, "GPT 对话优先，Agent 只是 GPT 的手和画布工具，不是规则机器人。", "project rules lock GPT-first agent direction");
assertIncludes(agentsRules, "Gateway、规则和校验层只能做安全兜底", "project rules demote gateway/rules to safety fallback");
assertIncludes(orchestrator, "getGatewayRuntimeDiagnosticFields", "runtime diagnostics include turn planner dry-run fields");
assertIncludes(orchestrator, "canRunGatewayTextToImage", "orchestrator has consolidated text-to-image route guard");
assertIncludes(orchestrator, "input.decision.route === \"text_to_image\"", "gateway only takes over isolated text-to-image route");
assertIncludes(orchestrator, "allowsAmbientContextOverride", "text-to-image guard can ignore ambient visual context for explicit new tasks");
assertIncludes(orchestrator, "canRunGatewayCorrection", "orchestrator has consolidated correction route guard");
assertIncludes(orchestrator, "buildGatewayClarificationPlan", "orchestrator has gateway clarification boundary");
assertIncludes(orchestrator, "input.referenceImages.length === 0", "text-to-image gate requires no reference images");
assertIncludes(orchestrator, "(!input.hasVisualTaskContextImages || allowsAmbientContextOverride)", "text-to-image gate can ignore ambient visual task context images");
assertIncludes(orchestrator, "(input.selectedImageCount === 0 || allowsAmbientContextOverride)", "text-to-image gate can ignore selected image context");
assertIncludes(orchestrator, "buildTextToImageGeneratePlan", "orchestrator creates isolated text-to-image image node plan");
assertIncludes(orchestrator, "planTextToImage", "orchestrator calls isolated text-to-image planner");
assertIncludes(orchestrator, "validateTextToImagePlan", "orchestrator validates isolated text-to-image prompt");
assertIncludes(orchestrator, "planImageQuestion", "orchestrator calls image question planner");
assertIncludes(orchestrator, "withAssistantMessageContent", "orchestrator separates full assistant message from short plan summary");
assertIncludes(orchestrator, "buildGatewayImageQuestionPlan", "orchestrator has image question route wrapper");
assertIncludes(orchestrator, "buildImageQuestionContext", "orchestrator stores safe image question continuation metadata");
assertIncludes(orchestrator, "getRecentSuccessfulImageQuestionContext", "orchestrator can find previous successful image question context");
assertIncludes(orchestrator, "resolveImageQuestionContinuationReferenceImage", "orchestrator resolves previous analyzed image for continuation");
assertIncludes(orchestrator, "buildImageQuestionContinuationPlannerMessage", "orchestrator builds analysis-to-generation planner message");
assertIncludes(orchestrator, "image_question_continuation", "orchestrator has image question continuation diagnostics");
assertIncludes(orchestrator, "visual_image_question_planner_started", "image question route has private planner start diagnostic");
assertIncludes(orchestrator, "visual_image_question_planner_succeeded", "image question route has private planner success diagnostic");
assertIncludes(orchestrator, "visual_image_question_planner_failed", "image question route has private planner failure diagnostic");
assertIncludes(orchestrator, "imageQuestionHasReadableImage", "image question records readable image diagnostic");
assertIncludes(orchestrator, "runReasoningReceivedImageUrl", "image question records reasoning image_url delivery diagnostic");
assertIncludes(orchestrator, "getImageQuestionStableSourceRuntimeDiagnosticFields", "image question records stable-source preparation diagnostics");
assertIncludes(visualTaskGateway, "imageQuestionStableSourceAttempted", "runtime diagnostic tracks image-question stable source attempts");
assertIncludes(visualTaskGateway, "imageQuestionReadableImageCount", "runtime diagnostic tracks image-question readable image count");
assertIncludes(orchestrator, "imageQuestionContinuationUsed", "image question continuation runtime diagnostic");
assertIncludes(orchestrator, "visual_text_to_image_planner_failed", "text-to-image planner has private failure log");
assertIncludes(orchestrator, "GPT 没能稳定整理出可执行的文生图提示词", "text-to-image failure uses friendly user message");
assertIncludes(orchestrator, "canRunGatewayReferenceImageGeneration", "orchestrator has narrow gateway guard for reference image generation");
assertIncludes(orchestrator, "buildGatewayReferenceImageGenerationPlan", "orchestrator has gateway reference image generation wrapper");
assertIncludes(orchestrator, "visual_reference_image_generation_route_selected", "reference image route has private route diagnostic");
assertIncludes(orchestrator, "visual_reference_image_generation_planner_started", "reference image route has private planner start diagnostic");
assertIncludes(orchestrator, "visual_reference_image_generation_planner_succeeded", "reference image route has private planner success diagnostic");
assertIncludes(orchestrator, "visual_reference_image_generation_planner_failed", "reference image route has private planner failure diagnostic");
assertIncludes(orchestrator, "canRunGatewayCurrentImageDelta", "orchestrator has narrow gateway guard for current image delta");
assertIncludes(orchestrator, "buildGatewayCurrentImageDeltaPlan", "orchestrator has gateway current image delta wrapper");
assertIncludes(orchestrator, "normalizeCurrentImageDeltaContextPack", "orchestrator promotes selected images into current delta candidates");
assertIncludes(orchestrator, "forceCurrentImageDeltaPlanBase", "orchestrator forces selected/current image as current delta base");
assertIncludes(orchestrator, "buildDeterministicCurrentImageDeltaPlan", "orchestrator can recover current delta planner parse failures");
assertIncludes(orchestrator, "visual_current_image_delta_route_selected", "current image delta route has private route diagnostic");
assertIncludes(orchestrator, "visual_current_image_delta_planner_started", "current image delta route has private planner start diagnostic");
assertIncludes(orchestrator, "visual_current_image_delta_planner_succeeded", "current image delta route has private planner success diagnostic");
assertIncludes(orchestrator, "visual_current_image_delta_planner_failed", "current image delta route has private planner failure diagnostic");
assertIncludes(orchestrator, "ROUTE_PROMPT_INTERNAL_TERMS", "orchestrator has shared route prompt cleanliness terms");
assertIncludes(orchestrator, "logVisualTaskRuntimeDiagnostic", "orchestrator logs visual task runtime diagnostics");
assertIncludes(orchestrator, "visual_task_route_runtime_diagnostic", "orchestrator runtime diagnostic event");
assertIncludes(orchestrator, "planCreatesImageNode", "runtime diagnostic records image node creation");
assertIncludes(orchestrator, "planCallsRunImageGeneration", "runtime diagnostic records run_image_generation usage");
assertIncludes(orchestrator, "getPlanPromptCleanlinessStatus", "runtime diagnostic checks prompt cleanliness");
assertIncludes(orchestrator, "executedRoute: \"text_to_image\"", "text-to-image runtime diagnostic records executed route");
assertIncludes(orchestrator, "executedRoute: \"reference_image_generation\"", "reference image runtime diagnostic records executed route");
assertIncludes(orchestrator, "executedRoute: \"current_image_delta\"", "current image delta runtime diagnostic records executed route");
assertIncludes(orchestrator, "executedRoute: \"image_question\"", "image question runtime diagnostic records executed route");
assertIncludes(orchestrator, "executedRoute: \"correction\"", "correction runtime diagnostic records executed route");
assertIncludes(orchestrator, "executedRoute: \"clarification_needed\"", "clarification runtime diagnostic records executed route");
assertIncludes(orchestrator, "executedRoute: \"normal_chat\"", "normal chat runtime diagnostic records executed route");
assertIncludes(orchestrator, "plannerUsed: \"text_to_image_planner\"", "text-to-image runtime diagnostic records planner");
assertIncludes(orchestrator, "plannerUsed: \"image_question_planner\"", "image question runtime diagnostic records planner");
assertIncludes(orchestrator, "plannerUsed: \"visual_intent_router\"", "reference runtime diagnostic records visual intent planner");
assertIncludes(orchestrator, "plannerUsed: \"gated_visual_task_planner\"", "current delta runtime diagnostic records gated planner");
assertIncludes(orchestrator, "plannerUsed: \"visual_correction_interpreter\"", "correction runtime diagnostic records interpreter");
assertIncludes(orchestrator, "plannerUsed: \"gateway_clarification\"", "clarification runtime diagnostic records planner");
assertIncludes(orchestrator, "plannerUsed: \"normal_chat_answer\"", "normal chat runtime diagnostic records direct answer planner");
assertNotIncludes(orchestrator, "switch (visualTaskGatewayDecision.route", "visual task gateway must not take over every route yet");
const runtimeDiagnosticStart = visualTaskGateway.indexOf("export type VisualTaskRuntimeDiagnostic");
const runtimeDiagnosticEnd = visualTaskGateway.indexOf("export type VisualTaskGatewayDecision", runtimeDiagnosticStart);
if (runtimeDiagnosticStart === -1 || runtimeDiagnosticEnd === -1) {
  throw new Error("Missing VisualTaskRuntimeDiagnostic type region");
}
const runtimeDiagnosticBody = visualTaskGateway.slice(runtimeDiagnosticStart, runtimeDiagnosticEnd);
["imageUrl?:", "imageUrl:", "dataUrl", "finalImagePrompt", "rawSchema", "rawZod", "apiKey"].forEach((forbidden) => {
  assertNotIncludes(runtimeDiagnosticBody, forbidden, `runtime diagnostic type must not store ${forbidden}`);
});
const runtimeDiagnosticLoggerBody = extractFunctionBody(orchestrator, "logVisualTaskRuntimeDiagnostic");
assertIncludes(runtimeDiagnosticLoggerBody, "logPlannerEvent", "runtime diagnostic should use private planner log");
assertNotIncludes(runtimeDiagnosticLoggerBody, "buildResponse", "runtime diagnostic must not build user visible messages");
assertNotIncludes(runtimeDiagnosticLoggerBody, "finalImagePrompt", "runtime diagnostic logger must not touch final image prompt");
if (orchestrator.indexOf("const gatedVisualTaskPlan = await buildGatedVisualTaskPlannerPlan") > orchestrator.indexOf("const decision = await routeVisualIntent")) {
  throw new Error("GPT VisualTaskPlanner gated execution should run before Visual Intent Router can fallback to source references");
}
if (
  orchestrator.indexOf("await buildGatewayCurrentImageDeltaPlan") >
  orchestrator.indexOf("canRunGatewayReferenceImageGeneration({")
) {
  throw new Error("Gateway current image delta execution should run before reference image route execution");
}
if (
  orchestrator.indexOf("visualTaskGatewayDecision.route === \"image_question\"") >
  orchestrator.indexOf("if (visualTaskGatewayDecision.route === \"normal_chat\")")
) {
  throw new Error("Image question guard should run before normal chat so visual questions cannot be swallowed.");
}
if (
  orchestrator.indexOf("visualTaskGatewayDecision.route === \"image_question\"") >
  orchestrator.indexOf("if (visualTaskGatewayDecision.route === \"clarification_needed\")")
) {
  throw new Error("Image question route should stop before visual clarification fallback.");
}
const currentDeltaRouteStart = orchestrator.indexOf("async function buildGatewayCurrentImageDeltaPlan");
const currentDeltaRouteEnd = orchestrator.indexOf("function canRunGatewayReferenceImageGeneration", currentDeltaRouteStart);
if (currentDeltaRouteStart === -1 || currentDeltaRouteEnd === -1) {
  throw new Error("Missing gateway current image delta function region");
}
const currentDeltaRouteBody = orchestrator.slice(currentDeltaRouteStart, currentDeltaRouteEnd);
assertIncludes(currentDeltaRouteBody, "buildGatedVisualTaskPlannerPlan", "current image delta route reuses gated VisualTaskPlanner path");
assertIncludes(currentDeltaRouteBody, "buildGatedVisualTaskPlannerPlanWithDiagnostics", "current image delta route uses diagnostic planner result");
assertIncludes(currentDeltaRouteBody, "failureCategory", "current image delta route records categorized failures");
assertNotIncludes(currentDeltaRouteBody, "planTextToImage", "current image delta route must not use text-to-image planner");
assertNotIncludes(currentDeltaRouteBody, "buildGatewayReferenceImageGenerationPlan", "current image delta route must not call reference route execution");
assertNotIncludes(currentDeltaRouteBody, "buildVisualIntentRoutedPlan", "current image delta route must not fall through to reference VisualIntentRouter chain");
[
  "missing_base_image",
  "empty_image_url",
  "unsupported_image_url",
  "oversized_data_url",
  "planner_schema_failed",
  "prompt_validator_rejected",
  "image_payload_missing_base",
  "unknown_current_delta_failure",
].forEach((category) => {
  assertIncludes(orchestrator, category, `current image delta categorizes ${category}`);
});
assertIncludes(orchestrator, "selectCurrentImageDeltaBaseCandidate", "current delta selects a usable base candidate before planning");
assertIncludes(orchestrator, "ensureCurrentImageDeltaBaseReferenceImage", "current delta forces current image into generation references");
assertIncludes(orchestrator, "buildEffectiveCurrentImageDeltaCandidates", "current delta builds effective selected/current candidates");
const textToImageGuardStart = orchestrator.indexOf("function canRunGatewayTextToImage");
const textToImageGuardEnd = orchestrator.indexOf("function canRunGatewayCorrection", textToImageGuardStart);
if (textToImageGuardStart === -1 || textToImageGuardEnd === -1) {
  throw new Error("Missing gateway text-to-image guard function region");
}
const textToImageGuardBody = orchestrator.slice(textToImageGuardStart, textToImageGuardEnd);
assertIncludes(textToImageGuardBody, "input.decision.route === \"text_to_image\"", "text-to-image guard checks gateway route");
assertIncludes(textToImageGuardBody, "input.referenceImages.length === 0", "text-to-image guard rejects reference images");
assertIncludes(textToImageGuardBody, "allowsAmbientContextOverride", "text-to-image guard supports explicit new task override");
assertIncludes(textToImageGuardBody, "(!input.hasVisualTaskContextImages || allowsAmbientContextOverride)", "text-to-image guard ignores ambient visual context only for explicit new tasks");
assertIncludes(textToImageGuardBody, "(input.selectedImageCount === 0 || allowsAmbientContextOverride)", "text-to-image guard ignores selected image only for explicit new tasks");
const referenceRouteStart = orchestrator.indexOf("async function buildGatewayReferenceImageGenerationPlan");
const referenceRouteEnd = orchestrator.indexOf("function buildVisualBriefSummary", referenceRouteStart);
if (referenceRouteStart === -1 || referenceRouteEnd === -1) {
  throw new Error("Missing gateway reference image generation function region");
}
const referenceRouteBody = orchestrator.slice(referenceRouteStart, referenceRouteEnd);
assertIncludes(referenceRouteBody, "buildVisualIntentRoutedPlan", "reference route reuses VisualIntentRouter chain");
assertIncludes(referenceRouteBody, "planVisualBrief", "reference route has same-route VisualBrief fallback");
assertIncludes(referenceRouteBody, "buildVisualBriefGeneratePlan", "reference route reuses VisualBrief image generation builder");
assertIncludes(referenceRouteBody, "compileFinalImagePromptFromVisualTaskIR", "reference route still compiles prompt through VisualTaskIR fallback");
assertIncludes(referenceRouteBody, "visualTaskContextPack: undefined", "reference route does not pass current-image context into VisualIntent chain");
assertNotIncludes(referenceRouteBody, "planTextToImage", "reference route must not use text-to-image planner");
assertNotIncludes(referenceRouteBody, "validateTextToImagePlan", "reference route must not use text-to-image validator");
assertNotIncludes(referenceRouteBody, "looksLikeVisualModificationRequest", "reference route must not depend on keyword visual modification fallback");
const runBody = extractFunctionBody(orchestrator, "runWorkflowAgentOrchestrator");
const normalChatHelperBody = extractFunctionBody(orchestrator, "buildGatewayNormalChatPlan");
const imageQuestionHelperBody = extractFunctionBody(orchestrator, "buildGatewayImageQuestionPlan");
if (runBody.indexOf("const semanticTurnResult = await planSemanticTurn") > runBody.indexOf("let visualTaskGatewayDecision = decideVisualTaskRoute")) {
  throw new Error("Semantic turn brain must run before old visual gateway fallback");
}
if (runBody.indexOf("if (semanticTakeover.applied && semanticTakeover.route)") > runBody.indexOf("let visualTaskGatewayDecision = decideVisualTaskRoute")) {
  throw new Error("Semantic takeover must short-circuit before old visual gateway fallback");
}
if (runBody.indexOf("if (canRunGatewayCorrection") > runBody.indexOf("if (visualTaskGatewayDecision.route === \"clarification_needed\")")) {
  throw new Error("Correction route must be handled before gateway clarification fallback");
}
if (runBody.indexOf("if (visualTaskGatewayDecision.route === \"clarification_needed\")") > runBody.indexOf("canRunGatewayCurrentImageDelta")) {
  throw new Error("Gateway clarification fallback should stop before current/reference route execution");
}
assertIncludes(normalChatHelperBody, "planNormalChatAnswer", "normal chat helper uses direct answer planner");
assertIncludes(normalChatHelperBody, "plannerUsed: \"normal_chat_answer\"", "normal chat runtime diagnostic records direct answer planner");
assertIncludes(normalChatHelperBody, "createdImageNode: false", "normal chat helper must not create image nodes");
assertIncludes(normalChatHelperBody, "calledRunImageGeneration: false", "normal chat helper must not call run_image_generation");
assertIncludes(normalChatHelperBody, "actions: []", "normal chat plan must not require executable actions");
assertIncludes(normalChatHelperBody, "toolCalls: []", "normal chat plan must not call tools");
assertIncludes(normalChatHelperBody, "summary: clampText(normalChatAnswer.answer, 400)", "normal chat summary must fit WorkflowAgentPlan schema");
assertIncludes(normalChatHelperBody, "普通聊天暂时无法生成回答", "normal chat helper has friendly fallback");
assertNotIncludes(normalChatHelperBody, "planWorkflowAgentWithLlm", "normal chat helper must not use executable workflow planner");
assertNotIncludes(normalChatHelperBody, "compilePlannerDraft", "normal chat helper must not compile executable planner drafts");
assertNotIncludes(normalChatHelperBody, "resolveTemplatePlanFromPlannerDraft", "normal chat helper must not compile template action plans");
assertNotIncludes(normalChatHelperBody, "Executable intents must include", "normal chat helper must not expose executable-action schema failures");
assertNotIncludes(normalChatHelperBody, "imageGenerationSettings", "normal chat helper must ignore image generation settings");
assertNotIncludes(normalChatHelperBody, "这属于图片相关请求，但这次没有被安全转换成 VisualBrief 出图链路", "normal chat helper must not use visual fallback copy");
assertNotIncludes(normalChatHelperBody, "VisualBrief", "normal chat helper must not expose visual fallback phrasing");

assertIncludes(normalChatPlanner, "planNormalChatAnswer", "normal chat planner exports direct answer helper");
assertIncludes(normalChatPlanner, "runWorkflowAgentReasoning", "normal chat planner reuses reasoning runtime");
assertIncludes(normalChatPlanner, "normalizeAssistantDisplayText", "normal chat planner preserves readable answer layout");
assertIncludes(normalChatPlanner, "compact plain-text formatting", "normal chat prompt asks GPT for compact readable formatting");
assertIncludes(normalChatPlanner, "horizontal rules like ---", "normal chat prompt blocks spacious markdown dividers");
assertIncludes(normalChatPlanner, "actions", "normal chat planner forbids executable actions in prompt");
assertIncludes(normalChatPlanner, "fallbackNormalChatAnswer", "normal chat planner has deterministic fallback");
assertIncludes(normalChatPlanner, "tryParseJsonAnswer", "normal chat planner accepts JSON model output");
assertNotIncludes(normalChatPlanner, "image_url", "normal chat planner must not send image URLs");
assertNotIncludes(normalChatPlanner, "imageGenerationSettings", "normal chat planner must not include generation settings");
assertNotIncludes(normalChatPlanner, "aspectRatio", "normal chat planner must not include ratio settings");
assertIncludes(normalChatPlanner, "finalImagePrompt", "normal chat planner explicitly forbids image prompts");
assertIncludes(normalChatPlanner, "run_image_generation", "normal chat planner explicitly forbids image generation internals");

assertIncludes(semanticTurnSchemas, "AgentSemanticTurnPlan", "semantic turn schema exports plan type");
assertIncludes(semanticTurnSchemas, "userGoalType", "semantic turn schema includes user goal type");
assertIncludes(semanticTurnSchemas, "executionIntent", "semantic turn schema includes execution intent");
assertIncludes(semanticTurnSchemas, "requiresCanvasExecution", "semantic turn schema includes canvas execution flag");
assertIncludes(semanticTurnSchemas, "ignoreAmbientImages", "semantic turn schema includes ambient image policy");
assertIncludes(semanticTurnSchemas, "createAgentSemanticTurnFallbackPlan", "semantic turn schema has fail-open fallback");
assertIncludes(semanticTurnSchemas, "recoveredByNormalizer", "semantic turn schema records normalizer recovery");
assertIncludes(semanticTurnSchemas, "rawShape", "semantic turn schema records raw shape diagnostics");
assertIncludes(semanticTurnSchemas, "schemaIssueCodes", "semantic turn schema records safe schema issue codes");
assertIncludes(semanticTurnSchemas, "run_image_generation", "semantic turn schema forbids internal tool terms");
assertIncludes(semanticTurnSchemas, "apiKey", "semantic turn schema forbids key leakage");
assertIncludes(semanticTurnPlanner, "You are the Minflow semantic agent turn brain.", "semantic turn planner uses semantic brain system prompt");
assertIncludes(semanticTurnPlanner, "real goal, not explicit tool words", "semantic turn planner prioritizes semantic intent");
assertIncludes(semanticTurnPlanner, "does not need to say", "semantic turn planner does not require explicit canvas commands");
assertIncludes(semanticTurnPlanner, "ignoreAmbientImages=true", "semantic turn planner protects fresh text-to-image from ambient images");
assertIncludes(semanticTurnPlanner, "web failure must not block normal answer", "semantic turn planner keeps web fail-open");
assertIncludes(semanticTurnPlanner, "runWorkflowAgentReasoning", "semantic turn planner reuses reasoning runtime");
assertIncludes(orchestrator, "planSemanticTurn", "orchestrator runs semantic turn brain dry-run");
assertIncludes(orchestrator, "semantic_turn_brain_diagnostic", "orchestrator logs semantic dry-run diagnostic");
assertIncludes(orchestrator, "semanticTurnDryRunDiagnostic", "orchestrator stores semantic diagnostic on gateway decision");
assertIncludes(orchestrator, "semanticDisagreesWithGateway", "orchestrator records semantic/gateway disagreement");
assertIncludes(orchestrator, "SEMANTIC_TAKEOVER_CONFIDENCE_THRESHOLD = 0.75", "semantic takeover uses confidence threshold");
assertIncludes(orchestrator, "evaluateSemanticTakeover", "orchestrator evaluates Phase 1B semantic takeover allowlist");
assertIncludes(orchestrator, "semanticTakeover.applied && semanticTakeover.route", "semantic takeover is gated before old routes");
assertIncludes(orchestrator, "stripAmbientVisualContextForSemanticChat", "semantic normal/prompt takeover strips ambient visual context");
assertIncludes(orchestrator, "return buildGatewayTextToImageResponse(input, semanticGatewayDecision)", "semantic text-to-image takeover reuses existing chain");
assertIncludes(orchestrator, "buildSemanticTakeoverGatewayDecision", "semantic takeover builds safe diagnostic decision");
assertIncludes(visualTaskGateway, "VisualAgentSemanticTurnDryRunDiagnostic", "visual task runtime diagnostic has semantic dry-run type");
assertIncludes(visualTaskGateway, "semanticUserGoalType", "runtime diagnostic records semantic user goal");
assertIncludes(visualTaskGateway, "semanticExecutionIntent", "runtime diagnostic records semantic execution intent");
assertIncludes(visualTaskGateway, "semanticIgnoreAmbientImages", "runtime diagnostic records ambient image policy");
assertIncludes(visualTaskGateway, "semanticTakeoverApplied", "runtime diagnostic records semantic takeover application");
assertIncludes(visualTaskGateway, "semanticTakeoverSkippedReason", "runtime diagnostic records semantic takeover skip reason");
assertIncludes(visualTaskGateway, "semanticSchemaIssueCodes", "runtime diagnostic records semantic schema issue codes");
assertIncludes(visualTaskGateway, "semanticRawShape", "runtime diagnostic records semantic raw shape");
assertIncludes(visualTaskGateway, "semanticRecoveredByNormalizer", "runtime diagnostic records semantic normalizer recovery");
assertIncludes(visualTaskGateway, "semanticCurrentDeltaBaseImageAvailable", "runtime diagnostic records semantic current-delta base availability");
assertIncludes(visualTaskGateway, "semanticCurrentDeltaFailureReason", "runtime diagnostic records semantic current-delta guard failures");
assertIncludes(visualTaskGateway, "semanticCurrentDeltaContextAllowedReason", "runtime diagnostic records semantic current-delta context allowance");
assertIncludes(visualTaskGateway, "semanticImageQuestionTakeoverApplied", "runtime diagnostic records semantic image-question takeover");
assertIncludes(visualTaskGateway, "semanticImageQuestionTakeoverAllowedReason", "runtime diagnostic records semantic image-question allowance");
assertIncludes(visualTaskGateway, "semanticImageQuestionHasUsableImageContext", "runtime diagnostic records semantic image-question context guard");
assertIncludes(visualTaskGateway, "semanticImageQuestionExecutedRoute", "runtime diagnostic records semantic image-question executed route");
const semanticTakeoverBody = extractFunctionBody(orchestrator, "evaluateSemanticTakeover");
assertIncludes(semanticTakeoverBody, "plan.userGoalType === \"normal_answer\"", "Phase 1B takeover includes normal answer");
assertIncludes(semanticTakeoverBody, "plan.userGoalType === \"prompt_text\"", "Phase 1B takeover includes prompt text");
assertIncludes(semanticTakeoverBody, "plan.userGoalType === \"image_result\"", "Phase 1B takeover includes fresh image result");
assertIncludes(semanticTakeoverBody, "plan.executionIntent !== \"text_to_image\"", "Phase 1B image takeover is text-to-image only");
assertIncludes(semanticTakeoverBody, "plan.userGoalType === \"image_edit_result\"", "Phase 1C.1 takeover includes current image edit goal");
assertIncludes(semanticTakeoverBody, "plan.executionIntent !== \"current_image_delta\"", "Phase 1C.1 current image edit is current-delta only");
assertIncludes(semanticTakeoverBody, "selectCurrentImageDeltaBaseCandidate", "Phase 1C.1 current-delta takeover requires a readable base image");
assertIncludes(semanticTakeoverBody, "reference_context_conflict", "Phase 1C.1 current-delta takeover rejects reference-generation-like context");
assertIncludes(semanticTakeoverBody, "destructive_overwrite_intent", "Phase 1C.1 current-delta takeover rejects destructive overwrite intent");
assertIncludes(semanticTakeoverBody, "plan.userGoalType === \"image_analysis\"", "Phase 1C.3 takeover includes image analysis");
assertIncludes(semanticTakeoverBody, "plan.executionIntent !== \"image_question\"", "Phase 1C.3 image analysis takeover is image-question only");
assertIncludes(semanticTakeoverBody, "getUsableImageQuestionContext", "Phase 1C.3 image-question takeover requires usable image context");
assertIncludes(semanticTakeoverBody, "non_generative_image_question", "Phase 1C.3 image-question can allow canvas context without generation");
assertIncludes(semanticTakeoverBody, "hasCurrentImageEditLikeIntent", "Phase 1C.3 image-question takeover rejects current-delta-like requests");
assertIncludes(semanticTakeoverBody, "hasReferenceCompositionIntent", "Phase 1C.3 image-question takeover rejects reference composition requests");
assertIncludes(semanticTakeoverBody, "plan.contextPolicy.useMessageImages", "Phase 1C.1 current-delta guard accepts message image context");
assertIncludes(semanticTakeoverBody, "message_image_context_allowed", "Phase 1C.1 current-delta diagnostic records message image context allowance");
assertNotIncludes(semanticTakeoverBody, "\"reference_image_generation\"", "Phase 1B takeover must not include reference generation");
assertNotIncludes(semanticTakeoverBody, "\"crop_image\"", "Phase 1B takeover must not include crop");
assertNotIncludes(semanticTakeoverBody, "\"outpaint_image\"", "Phase 1B takeover must not include outpaint");
assertIncludes(orchestrator, "isImageQuestionRoute", "semantic image-question route is handled as a non-generative route");
assertIncludes(
  orchestrator,
  "shouldRunImageGeneration: input.route !== \"normal_chat\" && !isImageQuestionRoute",
  "semantic image-question takeover must not schedule image generation"
);
assertIncludes(
  orchestrator,
  "shouldUseSelectedOrCurrentImage: isCurrentDeltaRoute || isImageQuestionRoute",
  "semantic image-question takeover may use selected/current image context"
);
assertNotIncludes(visualTaskGateway, "改成夜晚", "Phase 1C.1 must not patch gateway current-delta keyword list");
assertNotIncludes(visualTaskSwitchingPolicy, "改成夜晚", "Phase 1C.1 must not patch task-switching current-delta keyword list");

let mockNormalChatContent = "";
const { planNormalChatAnswer } = loadTsRuntime("src/lib/workflow-agent/normal-chat-planner.ts", {
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async () => ({ content: mockNormalChatContent }),
  },
});
mockNormalChatContent = "我可以帮你普通聊天、看图分析、生成图片、根据参考图生成新图，也可以基于当前图做局部调整。";
const plainNormalChatAnswer = await planNormalChatAnswer({
  userMessage: "这个功能现在支持什么？",
  model: "mock-reasoning",
});
if (plainNormalChatAnswer.route !== "normal_chat" || !plainNormalChatAnswer.answer.includes("普通聊天")) {
  throw new Error("Normal chat planner should accept plain text model output");
}
mockNormalChatContent = ["I can help with:", "", "1. Image analysis", "2. Image generation"].join("\n");
const multilineNormalChatAnswer = await planNormalChatAnswer({
  userMessage: "What can you do?",
  model: "mock-reasoning",
});
if (!multilineNormalChatAnswer.answer.includes("\n1. Image analysis\n2. Image generation")) {
  throw new Error("Normal chat planner should preserve readable line breaks and lists");
}
mockNormalChatContent = ["---", "", "## Overview", "", "This stays readable.", "", "### 1. Main point", "", "> Keep it compact."].join("\n");
const compactNormalChatAnswer = await planNormalChatAnswer({
  userMessage: "Please format this.",
  model: "mock-reasoning",
});
if (
  compactNormalChatAnswer.answer.includes("---") ||
  compactNormalChatAnswer.answer.includes("##") ||
  compactNormalChatAnswer.answer.includes("\n\n\n") ||
  !compactNormalChatAnswer.answer.includes("Overview:\nThis stays readable.") ||
  !compactNormalChatAnswer.answer.includes("1. Main point:\n- Keep it compact.")
) {
  throw new Error("Normal chat planner should compact markdown-heavy model output");
}
mockNormalChatContent = JSON.stringify({ answer: "我可以帮你普通聊天、看图分析和生成图片。" });
const jsonNormalChatAnswer = await planNormalChatAnswer({
  userMessage: "你能做什么？",
  model: "mock-reasoning",
});
if (jsonNormalChatAnswer.route !== "normal_chat" || !jsonNormalChatAnswer.answer.includes("看图分析")) {
  throw new Error("Normal chat planner should parse JSON answer output");
}
mockNormalChatContent = "";
const emptyNormalChatAnswer = await planNormalChatAnswer({
  userMessage: "你能做什么？",
  model: "mock-reasoning",
});
if (emptyNormalChatAnswer.route !== "normal_chat" || emptyNormalChatAnswer.answer.trim().length === 0) {
  throw new Error("Normal chat planner should return deterministic fallback for empty output");
}
assertNotIncludes(
  emptyNormalChatAnswer.answer,
  "这次普通回答没有稳定返回",
  "empty normal chat fallback should still be a useful answer"
);

const semanticSchemasRuntime = loadTsRuntime("src/lib/workflow-agent/agent-semantic-turn-schemas.ts", {
  zod: require("zod"),
});
let mockSemanticPlan = null;
const semanticPlannerRuntime = loadTsRuntime("src/lib/workflow-agent/agent-semantic-turn-planner.ts", {
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async () => ({
      content: typeof mockSemanticPlan === "string" ? mockSemanticPlan : JSON.stringify(mockSemanticPlan),
    }),
  },
  "./agent-semantic-turn-schemas": semanticSchemasRuntime,
});

function semanticPlan(overrides) {
  return {
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
    contextPolicy: {
      useMessageImages: false,
      useSelectedImage: false,
      useCurrentImage: false,
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImage: false,
      ignoreAmbientImages: true,
      reason: "The user wants a normal answer.",
    },
    assistantReply: "我先理解你的目标。",
    intentSummary: "Normal answer.",
    confidence: 0.9,
    needsClarification: false,
    ...overrides,
    contextPolicy: {
      useMessageImages: false,
      useSelectedImage: false,
      useCurrentImage: false,
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImage: false,
      ignoreAmbientImages: true,
      reason: "Semantic context policy.",
      ...(overrides.contextPolicy ?? {}),
    },
  };
}

async function assertSemanticCase(label, input, plan, expected) {
  mockSemanticPlan = plan;
  const result = await semanticPlannerRuntime.planSemanticTurn({
    userMessage: input.message,
    canvasContext: input.canvasContext,
    visualTaskContextPack: input.visualTaskContextPack,
    conversation: input.conversation,
    model: "mock-reasoning",
  });
  const actual = result.plan;
  for (const [key, value] of Object.entries(expected)) {
    const actualValue = key.startsWith("contextPolicy.")
      ? actual.contextPolicy[key.slice("contextPolicy.".length)]
      : actual[key];
    if (actualValue !== value) {
      throw new Error(`${label}: expected ${key}=${value}, got ${actualValue}`);
    }
  }
}

async function assertMalformedSemanticCase(label, input, content, expected) {
  mockSemanticPlan = content;
  const result = await semanticPlannerRuntime.planSemanticTurn({
    userMessage: input.message,
    canvasContext: input.canvasContext,
    visualTaskContextPack: input.visualTaskContextPack,
    conversation: input.conversation,
    model: "mock-reasoning",
  });
  if (result.failureReason) {
    throw new Error(`${label}: expected recovered semantic output, got ${result.failureReason}`);
  }
  if (result.recoveredByNormalizer !== true) {
    throw new Error(`${label}: expected normalizer recovery`);
  }
  if (!Array.isArray(result.schemaIssueCodes) || result.schemaIssueCodes.length === 0) {
    throw new Error(`${label}: expected safe schema issue codes`);
  }
  const actual = result.plan;
  for (const [key, value] of Object.entries(expected)) {
    const actualValue = key.startsWith("contextPolicy.")
      ? actual.contextPolicy[key.slice("contextPolicy.".length)]
      : actual[key];
    if (actualValue !== value) {
      throw new Error(`${label}: expected ${key}=${value}, got ${actualValue}`);
    }
  }
}

const selectedImageCanvasContext = {
  selectedNodeIds: ["selected-image"],
  selectedEdgeIds: [],
  focusedNodeId: "selected-image",
  viewport: { x: 0, y: 0, zoom: 1 },
  nodes: [
    {
      id: "selected-image",
      kind: "image",
      title: "Selected image",
      eyebrow: "",
      status: "success",
      position: { x: 0, y: 0 },
      prompt: "",
      model: "",
      referenceCount: 0,
      references: [],
    },
  ],
  edges: [],
};
const selectedImageContextPack = {
  messageImages: [],
  selectedImages: [
    {
      imageId: "selected-image",
      nodeId: "selected-image",
      label: "Selected image",
      source: "selected_node",
      imageUrl: "https://mock.local/selected-image.png",
      reason: "Selected image.",
    },
  ],
  currentImageCandidates: [],
  recentVisualBriefTasks: [],
};
const previousAnalysisConversation = [
  {
    id: "assistant-analysis",
    role: "assistant",
    content: "这张图可以优化主体层级。",
    createdAt: "2026-01-01T00:00:00.000Z",
    imageQuestionContext: {
      type: "image_question",
      status: "success",
      hasReadableImage: true,
      answerSummary: "Main subject can be clearer.",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  },
];

await assertSemanticCase(
  "semantic lion image",
  { message: "我需要一张狮子的图片" },
  semanticPlan({
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    contextPolicy: { ignoreAmbientImages: true },
    intentSummary: "User wants a new lion image.",
  }),
  {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    "contextPolicy.ignoreAmbientImages": true,
  }
);

await assertSemanticCase(
  "semantic lion avatar",
  { message: "来个狮子头像" },
  semanticPlan({
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    intentSummary: "User wants a new lion avatar.",
  }),
  {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
  }
);

await assertSemanticCase(
  "semantic lion prompt text",
  { message: "帮我写一个狮子图片提示词" },
  semanticPlan({
    userGoalType: "prompt_text",
    executionIntent: "none",
    requiresCanvasExecution: false,
    intentSummary: "User wants prompt text only.",
  }),
  {
    userGoalType: "prompt_text",
    executionIntent: "none",
    requiresCanvasExecution: false,
  }
);

await assertSemanticCase(
  "semantic lion normal answer",
  { message: "狮子是什么动物？" },
  semanticPlan({
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
    intentSummary: "User asks a factual explanation.",
  }),
  {
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
  }
);

await assertSemanticCase(
  "semantic selected image ignored for fresh lion image",
  {
    message: "我需要一张狮子的图片",
    canvasContext: selectedImageCanvasContext,
    visualTaskContextPack: selectedImageContextPack,
  },
  semanticPlan({
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    contextPolicy: { ignoreAmbientImages: true, useSelectedImage: false },
    intentSummary: "Fresh text-to-image should ignore selected images.",
  }),
  {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    "contextPolicy.ignoreAmbientImages": true,
    "contextPolicy.useSelectedImage": false,
  }
);

await assertSemanticCase(
  "semantic selected image analysis",
  {
    message: "分析下这张图",
    canvasContext: selectedImageCanvasContext,
    visualTaskContextPack: selectedImageContextPack,
  },
  semanticPlan({
    userGoalType: "image_analysis",
    executionIntent: "image_question",
    requiresCanvasExecution: false,
    contextPolicy: { ignoreAmbientImages: false, useSelectedImage: true },
    intentSummary: "User asks to analyze the selected image.",
  }),
  {
    userGoalType: "image_analysis",
    executionIntent: "image_question",
    requiresCanvasExecution: false,
    "contextPolicy.useSelectedImage": true,
  }
);

await assertSemanticCase(
  "semantic selected image night edit",
  {
    message: "把这张图改成夜晚",
    canvasContext: selectedImageCanvasContext,
    visualTaskContextPack: selectedImageContextPack,
  },
  semanticPlan({
    userGoalType: "image_edit_result",
    executionIntent: "current_image_delta",
    requiresCanvasExecution: true,
    contextPolicy: { ignoreAmbientImages: false, useSelectedImage: true },
    intentSummary: "User wants to edit the selected image into night.",
  }),
  {
    userGoalType: "image_edit_result",
    executionIntent: "current_image_delta",
    requiresCanvasExecution: true,
    "contextPolicy.useSelectedImage": true,
  }
);

await assertSemanticCase(
  "semantic previous analysis regeneration",
  {
    message: "根据刚才分析重新生成一版",
    conversation: previousAnalysisConversation,
  },
  semanticPlan({
    userGoalType: "image_result",
    executionIntent: "reference_image_generation",
    requiresCanvasExecution: true,
    contextPolicy: { usePreviousImageAnalysis: true, ignoreAmbientImages: false },
    intentSummary: "User wants a new image from previous image analysis.",
  }),
  {
    userGoalType: "image_result",
    executionIntent: "reference_image_generation",
    requiresCanvasExecution: true,
    "contextPolicy.usePreviousImageAnalysis": true,
  }
);

await assertSemanticCase(
  "semantic realtime stock",
  { message: "现在英伟达股价多少？" },
  semanticPlan({
    userGoalType: "realtime_answer",
    executionIntent: "web_assisted_chat",
    requiresCanvasExecution: false,
    intentSummary: "User asks for a realtime stock price.",
  }),
  {
    userGoalType: "realtime_answer",
    executionIntent: "web_assisted_chat",
    requiresCanvasExecution: false,
  }
);

await assertSemanticCase(
  "semantic capability question",
  { message: "这个功能现在支持什么？" },
  semanticPlan({
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
    intentSummary: "User asks about current feature capabilities.",
  }),
  {
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
  }
);

await assertMalformedSemanticCase(
  "semantic malformed fenced lion image",
  { message: "I need a lion image" },
  "```json\n" +
    JSON.stringify({
      userGoalType: "image_generation",
      executionIntent: "image_generation",
      requiresCanvasExecution: "true",
      contextPolicy: {
        useMessageImages: "false",
        useSelectedImage: "false",
        useCurrentImage: "false",
        usePreviousImageAnalysis: false,
        usePreviousGeneratedImage: false,
        ignoreAmbientImages: "true",
        reason: "Fresh image request.",
      },
      assistantReply: "I will prepare a new image.",
      intentSummary: "Fresh lion image.",
      confidence: "0.92",
      needsClarification: "false",
    }) +
    "\n```",
  {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    "contextPolicy.ignoreAmbientImages": true,
    "contextPolicy.useSelectedImage": false,
    "contextPolicy.useCurrentImage": false,
    confidence: 0.92,
  }
);

await assertMalformedSemanticCase(
  "semantic malformed selected image ignored",
  {
    message: "I need a lion image",
    canvasContext: selectedImageCanvasContext,
    visualTaskContextPack: selectedImageContextPack,
  },
  {
    userGoalType: "image_generation",
    executionIntent: "create_image",
    requiresCanvasExecution: "true",
    contextPolicy: {
      useMessageImages: false,
      useSelectedImage: "false",
      useCurrentImage: "false",
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImage: false,
      ignoreAmbientImages: "true",
    },
    assistantReply: "I will create a new lion image.",
    intentSummary: "Fresh image should ignore ambient image.",
    confidence: "0.91",
    needsClarification: false,
  },
  {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
    "contextPolicy.ignoreAmbientImages": true,
    "contextPolicy.useSelectedImage": false,
    "contextPolicy.useCurrentImage": false,
  }
);

await assertMalformedSemanticCase(
  "semantic malformed lion avatar",
  { message: "Lion avatar please" },
  {
    userGoalType: "image",
    executionIntent: "text2image",
    requiresCanvasExecution: true,
    contextPolicy: {
      useMessageImages: false,
      useSelectedImage: false,
      useCurrentImage: false,
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImage: false,
      ignoreAmbientImages: true,
      reason: "Fresh avatar image.",
    },
    assistantReply: "I will create a lion avatar.",
    intentSummary: "Lion avatar image.",
    confidence: "0.89",
    needsClarification: false,
  },
  {
    userGoalType: "image_result",
    executionIntent: "text_to_image",
    requiresCanvasExecution: true,
  }
);

await assertMalformedSemanticCase(
  "semantic malformed prompt text",
  { message: "Write a lion image prompt" },
  {
    userGoalType: "prompt_generation",
    executionIntent: "no_canvas",
    requiresCanvasExecution: "false",
    assistantReply: "I can write the prompt.",
    intentSummary: "Prompt writing only.",
    confidence: "0.9",
    needsClarification: "false",
  },
  {
    userGoalType: "prompt_text",
    executionIntent: "none",
    requiresCanvasExecution: false,
    "contextPolicy.ignoreAmbientImages": true,
  }
);

await assertMalformedSemanticCase(
  "semantic malformed normal answer",
  { message: "What animal is a lion?" },
  {
    userGoalType: "normal_chat",
    executionIntent: "none",
    requiresCanvasExecution: "false",
    contextPolicy: {
      useMessageImages: "false",
      useSelectedImage: "false",
      useCurrentImage: "false",
      usePreviousImageAnalysis: "false",
      usePreviousGeneratedImage: "false",
      ignoreAmbientImages: "true",
      reason: "Normal factual answer.",
    },
    assistantReply: "I can answer normally.",
    intentSummary: "Normal answer.",
    confidence: "0.88",
    needsClarification: "false",
  },
  {
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
  }
);

mockSemanticPlan = "not valid semantic JSON";
const invalidSemanticResult = await semanticPlannerRuntime.planSemanticTurn({
  userMessage: "I need a lion image",
  model: "mock-reasoning",
});
if (
  !invalidSemanticResult.failureReason ||
  invalidSemanticResult.plan.requiresCanvasExecution !== false ||
  invalidSemanticResult.plan.executionIntent !== "none" ||
  invalidSemanticResult.recoveredByNormalizer === true
) {
  throw new Error("Semantic turn planner should fail open for unrecoverable malformed output");
}

mockSemanticPlan = {
  userGoalType: "image_result",
  executionIntent: "text_to_image",
  requiresCanvasExecution: true,
  contextPolicy: {
    useMessageImages: false,
    useSelectedImage: false,
    useCurrentImage: false,
    usePreviousImageAnalysis: false,
    usePreviousGeneratedImage: false,
    ignoreAmbientImages: true,
    reason: "unsafe VisualTaskIR leak",
  },
  assistantReply: "run_image_generation",
  intentSummary: "unsafe",
  confidence: 0.9,
  needsClarification: false,
};
const unsafeSemanticResult = await semanticPlannerRuntime.planSemanticTurn({
  userMessage: "我需要一张狮子的图片",
  model: "mock-reasoning",
});
if (
  unsafeSemanticResult.plan.requiresCanvasExecution !== false ||
  unsafeSemanticResult.plan.executionIntent !== "none" ||
  !unsafeSemanticResult.failureReason
) {
  throw new Error("Semantic turn planner should fail open when model output contains internal terms");
}

assertIncludes(imageQuestionHelperBody, "planImageQuestion", "image question helper uses image question planner");
assertIncludes(imageQuestionHelperBody, "createdImageNode: false", "image question helper must not create image nodes");
assertIncludes(imageQuestionHelperBody, "calledRunImageGeneration: false", "image question helper must not call run_image_generation");
assertNotIncludes(imageQuestionHelperBody, "planTextToImage", "image question helper must not use text-to-image planner");
assertNotIncludes(imageQuestionHelperBody, "buildGatewayReferenceImageGenerationPlan", "image question helper must not call reference route execution");
assertNotIncludes(imageQuestionHelperBody, "buildGatewayCurrentImageDeltaPlan", "image question helper must not call current delta execution");
assertNotIncludes(imageQuestionHelperBody, "buildVisualIntentRoutedPlan", "image question helper must not enter VisualIntent execution");

const visualTaskSwitchingPolicyRuntime = loadTsRuntime("src/lib/workflow-agent/visual-task-switching-policy.ts");
const { decideVisualTaskRoute } = loadTsRuntime("src/lib/workflow-agent/visual-task-gateway.ts", {
  "./visual-task-switching-policy": visualTaskSwitchingPolicyRuntime,
});
const { parseTextToImagePlan, validateTextToImagePlan } = loadTsRuntime("src/lib/workflow-agent/visual-text-to-image-schemas.ts", {
  zod: require("zod"),
});
const { parseVisualTaskPlan } = loadTsRuntime("src/lib/workflow-agent/visual-task-plan-schemas.ts", {
  zod: require("zod"),
});
const { parseVisualAgentTurnPlan } = loadTsRuntime("src/lib/workflow-agent/visual-agent-turn-schemas.ts", {
  zod: require("zod"),
});
const { visualTaskContextPackSchema } = loadTsRuntime("src/lib/workflow-agent/visual-task-context-pack.ts", {
  zod: require("zod"),
});
const { resolveAgentUsableImage } = loadTsRuntime("src/lib/workflow-agent/agent-node-adapters.ts");

const nodeDataImageUrlResult = resolveAgentUsableImage({
  id: "node-data-image",
  data: {
    kind: "image",
    title: "Node data image",
    params: {},
    outputs: [],
    artifacts: [],
    history: [],
    imageUrl: "https://example.com/node-data-image.png",
  },
});
if (nodeDataImageUrlResult?.source !== "node" || nodeDataImageUrlResult.imageUrl !== "https://example.com/node-data-image.png") {
  throw new Error("Agent node adapter should resolve readable selected image URL from node.data.imageUrl");
}

const validTurnPlan = parseVisualAgentTurnPlan({
  replyType: "generate_images",
  assistantReply: "我会规划三张同类型图片。",
  intentSummary: "Generate same-type images from previous analysis.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousImageAnalysis: true,
    usePreviousGeneratedImages: false,
    useRecentVisualBrief: false,
    reason: "The user explicitly asks to generate from previous analysis.",
  },
  generation: {
    count: 3,
    mode: "same_type_as_previous",
    variantStrategy: "same_direction_variants",
    prompts: [
      {
        title: "方案 1",
        finalImagePrompt: "Create a polished same-type image based on the previous analysis.",
        referenceNodeIds: ["current"],
      },
    ],
  },
  confidence: 0.86,
  needsClarification: false,
  requiresCanvasExecution: true,
});
if (validTurnPlan.generation?.count !== 3 || validTurnPlan.contextUsage.usePreviousImageAnalysis !== true) {
  throw new Error("VisualAgentTurnPlan should parse previous-analysis generation intent");
}

let rejectedUnsafeTurnPlan = false;
try {
  parseVisualAgentTurnPlan({
    replyType: "generate_images",
    assistantReply: "unsafe",
    intentSummary: "unsafe",
    contextUsage: {
      useMessageImages: false,
      useSelectedImage: false,
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImages: false,
      useRecentVisualBrief: false,
      reason: "unsafe",
    },
    generation: {
      count: 1,
      mode: "new_images",
      prompts: [
        {
          title: "unsafe",
          finalImagePrompt: "run_image_generation with https://example.com/raw.png",
          referenceNodeIds: [],
        },
      ],
    },
    confidence: 0.9,
    needsClarification: false,
    requiresCanvasExecution: true,
  });
} catch {
  rejectedUnsafeTurnPlan = true;
}
if (!rejectedUnsafeTurnPlan) {
  throw new Error("VisualAgentTurnPlan should reject unsafe tool/url output");
}

function assertGatewayRoute(decision, expectedRoute, label) {
  if (decision.route !== expectedRoute) {
    throw new Error(`${label}: expected ${expectedRoute}, got ${decision.route}`);
  }
}

function assertGatewayDiagnosticSafe(decision, label) {
  const serialized = JSON.stringify(decision.diagnostic ?? {});
  if (serialized.includes("imageUrl") || serialized.includes("data:image") || serialized.includes("https://example.com")) {
    throw new Error(`${label}: gateway diagnostic should not include image URL data`);
  }
}

const textToImageRoute = decideVisualTaskRoute({
  userMessage: "紫色风扇，室外，女人手持风扇，生成图像",
});
assertGatewayRoute(textToImageRoute, "text_to_image", "text-to-image gateway route");
if (
  !textToImageRoute.shouldRunImageGeneration ||
  !textToImageRoute.allowsNoReferenceImages ||
  textToImageRoute.requiresImages ||
  textToImageRoute.shouldUseReferenceImages ||
  textToImageRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("text-to-image route should allow generation without reference images");
}
assertGatewayDiagnosticSafe(textToImageRoute, "text-to-image gateway route");

const textToImageWithSelectedRoute = decideVisualTaskRoute({
  userMessage: "生成一个手上拿着扇子的女人。",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
      },
    ],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "Selected current image.",
      },
    ],
    recentVisualBriefTasks: [
      {
        taskId: "task_previous",
        primaryGeneratedNodeId: "current",
        generatedNodeIds: ["current"],
        sourceReferenceNodeIds: ["source"],
      },
    ],
  },
});
assertGatewayRoute(textToImageWithSelectedRoute, "text_to_image", "new text-to-image overrides selected context");
if (
  textToImageWithSelectedRoute.shouldUseSelectedOrCurrentImage ||
  textToImageWithSelectedRoute.shouldUseReferenceImages ||
  textToImageWithSelectedRoute.requiresImages ||
  textToImageWithSelectedRoute.diagnostic?.ignoredHistoricalVisualContext !== true ||
  textToImageWithSelectedRoute.diagnostic?.isNewTask !== true
) {
  throw new Error("new text-to-image should ignore selected/current/recent image context");
}
assertGatewayDiagnosticSafe(textToImageWithSelectedRoute, "new text-to-image with selected image route");

const validTextToImagePlan = parseTextToImagePlan({
  route: "text_to_image",
  userIntentSummary: "Create a purple handheld fan image outdoors.",
  finalImagePrompt:
    "Create a premium lifestyle product image of a purple handheld fan outdoors, held by a woman in natural daylight, with a clean modern ecommerce photography style.",
  negativeConstraints: ["avoid blurry product details", "avoid fake brand logos"],
  userVisibleSummary: "Create a purple fan lifestyle image.",
  confidence: 0.9,
});
if (validTextToImagePlan.route !== "text_to_image") {
  throw new Error("valid text-to-image plan should keep text_to_image route");
}
if (!validateTextToImagePlan(validTextToImagePlan).ok) {
  throw new Error("valid text-to-image plan should pass isolated validator");
}
[
  {
    label: "text-to-image schema rejects execution steps",
    value: {
      route: "text_to_image",
      userIntentSummary: "Create an image.",
      finalImagePrompt: "Create a purple fan product image.",
      negativeConstraints: [],
      userVisibleSummary: "Create image.",
      confidence: 0.9,
      steps: [],
    },
  },
  {
    label: "text-to-image schema rejects image references",
    value: {
      route: "text_to_image",
      userIntentSummary: "Create an image.",
      finalImagePrompt: "Use Image 1 as the base image and preserve current image layout.",
      negativeConstraints: [],
      userVisibleSummary: "Create image.",
      confidence: 0.9,
    },
  },
  {
    label: "text-to-image schema rejects refusal wording",
    value: {
      route: "text_to_image",
      userIntentSummary: "Create an image.",
      finalImagePrompt: "I cannot generate images. Please provide a reference image.",
      negativeConstraints: [],
      userVisibleSummary: "Create image.",
      confidence: 0.9,
    },
  },
].forEach((caseItem) => {
  let rejected = false;
  try {
    parseTextToImagePlan(caseItem.value);
  } catch {
    rejected = true;
  }
  if (!rejected) {
    throw new Error(caseItem.label);
  }
});

const referenceImageRoute = decideVisualTaskRoute({
  userMessage: "让图2的女人拿着图1的产品",
  visualBriefReferenceImages: [
    { nodeId: "product", order: 1, label: "图1", imageUrl: "https://example.com/product.png" },
    { nodeId: "person", order: 2, label: "图2", imageUrl: "https://example.com/person.png" },
  ],
});
assertGatewayRoute(referenceImageRoute, "reference_image_generation", "reference image gateway route");
if (
  !referenceImageRoute.shouldRunImageGeneration ||
  !referenceImageRoute.requiresImages ||
  !referenceImageRoute.shouldUseReferenceImages ||
  referenceImageRoute.allowsNoReferenceImages ||
  referenceImageRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("reference image route should require and use reference images only");
}
assertGatewayDiagnosticSafe(referenceImageRoute, "reference image gateway route");

const imageQuestionContinuationRoute = decideVisualTaskRoute({
  userMessage: "根据上面分析的图帮我重新生成一张图片",
  hasImageQuestionContext: true,
});
assertGatewayRoute(imageQuestionContinuationRoute, "reference_image_generation", "image question continuation gateway route");
if (
  imageQuestionContinuationRoute.taskSwitchingDecision?.explicitIntent !== "image_question_to_generation" ||
  !imageQuestionContinuationRoute.shouldRunImageGeneration ||
  !imageQuestionContinuationRoute.requiresImages ||
  !imageQuestionContinuationRoute.shouldUseReferenceImages ||
  imageQuestionContinuationRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("image question continuation should route to reference generation without selected-image anchoring");
}
assertGatewayDiagnosticSafe(imageQuestionContinuationRoute, "image question continuation gateway route");

const missingImageQuestionContinuationRoute = decideVisualTaskRoute({
  userMessage: "根据上面分析重新生成一张图片",
  hasImageQuestionContext: false,
});
assertGatewayRoute(missingImageQuestionContinuationRoute, "clarification_needed", "missing image question continuation route");
if (missingImageQuestionContinuationRoute.shouldRunImageGeneration) {
  throw new Error("missing image question continuation context should not generate");
}

const referenceProductStyleRoute = decideVisualTaskRoute({
  userMessage: "Use image1 product and image2 style to create a premium ecommerce poster",
  visualBriefReferenceImages: [
    { nodeId: "product", order: 1, label: "Image 1", imageUrl: "https://example.com/product.png" },
    { nodeId: "style", order: 2, label: "Image 2", imageUrl: "https://example.com/style.png" },
  ],
});
assertGatewayRoute(referenceProductStyleRoute, "reference_image_generation", "reference image product and style route");
if (
  !referenceProductStyleRoute.shouldRunImageGeneration ||
  !referenceProductStyleRoute.requiresImages ||
  !referenceProductStyleRoute.shouldUseReferenceImages ||
  referenceProductStyleRoute.allowsNoReferenceImages ||
  referenceProductStyleRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("reference product and style route should use reference images without current image anchoring");
}

const referenceProductSceneRoute = decideVisualTaskRoute({
  userMessage: "Put image1 product into image2 scene",
  visualBriefReferenceImages: [
    { nodeId: "product", order: 1, label: "Image 1", imageUrl: "https://example.com/product.png" },
    { nodeId: "scene", order: 2, label: "Image 2", imageUrl: "https://example.com/scene.png" },
  ],
});
assertGatewayRoute(referenceProductSceneRoute, "reference_image_generation", "reference image product into scene route");
if (
  !referenceProductSceneRoute.shouldRunImageGeneration ||
  !referenceProductSceneRoute.requiresImages ||
  !referenceProductSceneRoute.shouldUseReferenceImages ||
  referenceProductSceneRoute.allowsNoReferenceImages ||
  referenceProductSceneRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("reference product into scene route should not fall through to text-to-image or current image delta");
}

const currentImageDeltaRoute = decideVisualTaskRoute({
  userMessage: "就在这版上加一点风吹到脸上的效果，别的都别动。",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Selected 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "selected current image",
      },
    ],
  },
});
assertGatewayRoute(currentImageDeltaRoute, "current_image_delta", "current image delta gateway route");
if (
  !currentImageDeltaRoute.shouldRunImageGeneration ||
  !currentImageDeltaRoute.requiresImages ||
  !currentImageDeltaRoute.shouldUseSelectedOrCurrentImage ||
  currentImageDeltaRoute.allowsNoReferenceImages ||
  currentImageDeltaRoute.shouldUseReferenceImages
) {
  throw new Error("current image delta route should anchor to selected/current image and avoid reference route");
}
assertGatewayDiagnosticSafe(currentImageDeltaRoute, "current image delta gateway route");

const chineseCurrentImageDeltaRoute = decideVisualTaskRoute({
  userMessage: "这张图别改其他，只把背景换成夜晚。",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Selected 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
      },
    ],
    currentImageCandidates: [],
  },
});
assertGatewayRoute(chineseCurrentImageDeltaRoute, "current_image_delta", "Chinese current image delta route");
if (
  !chineseCurrentImageDeltaRoute.shouldUseSelectedOrCurrentImage ||
  chineseCurrentImageDeltaRoute.shouldUseReferenceImages ||
  chineseCurrentImageDeltaRoute.diagnostic?.usedSelectedImage !== true
) {
  throw new Error("Chinese current image delta should preserve selected image base behavior");
}

const currentImageDeltaWithSourceRefsRoute = decideVisualTaskRoute({
  userMessage: "就在这版上只加一点光效，其他都别动。",
  visualBriefReferenceImages: [
    { nodeId: "source-product", order: 1, label: "Image 1", imageUrl: "https://example.com/source-product.png" },
    { nodeId: "source-style", order: 2, label: "Image 2", imageUrl: "https://example.com/source-style.png" },
  ],
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Selected 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "selected current image",
      },
    ],
  },
});
assertGatewayRoute(
  currentImageDeltaWithSourceRefsRoute,
  "current_image_delta",
  "current image delta should beat source reference images"
);
if (
  !currentImageDeltaWithSourceRefsRoute.shouldRunImageGeneration ||
  !currentImageDeltaWithSourceRefsRoute.requiresImages ||
  !currentImageDeltaWithSourceRefsRoute.shouldUseSelectedOrCurrentImage ||
  currentImageDeltaWithSourceRefsRoute.shouldUseReferenceImages ||
  currentImageDeltaWithSourceRefsRoute.allowsNoReferenceImages
) {
  throw new Error("current image delta with source refs should keep current image as the base anchor");
}

const missingCurrentImageDeltaRoute = decideVisualTaskRoute({
  userMessage: "基于这张图，只新增一点光效，其他保持不变。",
});
assertGatewayRoute(missingCurrentImageDeltaRoute, "clarification_needed", "missing current image delta should clarify");
if (
  missingCurrentImageDeltaRoute.shouldRunImageGeneration ||
  missingCurrentImageDeltaRoute.allowsNoReferenceImages ||
  !missingCurrentImageDeltaRoute.requiresImages ||
  !missingCurrentImageDeltaRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("missing current image delta should not fall through to text-to-image or reference generation");
}

const correctionRoute = decideVisualTaskRoute({
  userMessage: "刚才那张太夸张了，风小一点，其他保持。",
  hasVisualBriefCorrection: true,
  visualBriefReferenceImages: [
    { nodeId: "source", order: 1, label: "图1", imageUrl: "https://example.com/source.png" },
  ],
});
assertGatewayRoute(correctionRoute, "correction", "correction gateway route");
if (!correctionRoute.shouldRunImageGeneration || !correctionRoute.requiresImages || !correctionRoute.shouldUseReferenceImages) {
  throw new Error("correction route should keep using correction reference images");
}
assertGatewayDiagnosticSafe(correctionRoute, "correction gateway route");

const correctionWithCurrentCandidateRoute = decideVisualTaskRoute({
  userMessage: "刚才那张太夸张了，风小一点，其他保持。",
  hasVisualBriefCorrection: true,
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Selected 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "selected current image",
      },
    ],
  },
});
assertGatewayRoute(correctionWithCurrentCandidateRoute, "correction", "correction should beat current image delta");
if (
  !correctionWithCurrentCandidateRoute.shouldRunImageGeneration ||
  !correctionWithCurrentCandidateRoute.requiresImages ||
  !correctionWithCurrentCandidateRoute.shouldUseReferenceImages ||
  correctionWithCurrentCandidateRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("correction with current image candidate should stay in correction route");
}

const normalChatRoute = decideVisualTaskRoute({
  userMessage: "这个功能现在支持什么？",
});
assertGatewayRoute(normalChatRoute, "normal_chat", "normal chat gateway route");
if (normalChatRoute.shouldRunImageGeneration) {
  throw new Error("normal chat route should not run image generation");
}

const normalChatWithImageContextRoute = decideVisualTaskRoute({
  userMessage: "这个功能现在支持什么？",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "Selected current image.",
      },
    ],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "Selected current image.",
      },
    ],
  },
});
assertGatewayRoute(normalChatWithImageContextRoute, "normal_chat", "normal chat with image context gateway route");
if (normalChatWithImageContextRoute.shouldRunImageGeneration || normalChatWithImageContextRoute.shouldUseReferenceImages) {
  throw new Error("normal chat with image context should not trigger visual execution");
}

const imageQuestionWithSelectedImageRoute = decideVisualTaskRoute({
  userMessage: "这张图哪里不好？",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
      },
    ],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "Selected current image.",
      },
    ],
  },
});
assertGatewayRoute(imageQuestionWithSelectedImageRoute, "image_question", "image question with selected image route");
if (
  imageQuestionWithSelectedImageRoute.shouldRunImageGeneration ||
  !imageQuestionWithSelectedImageRoute.requiresImages ||
  imageQuestionWithSelectedImageRoute.allowsNoReferenceImages ||
  !imageQuestionWithSelectedImageRoute.shouldUseSelectedOrCurrentImage
) {
  throw new Error("image question should require selected/current image context without triggering generation");
}
assertGatewayDiagnosticSafe(imageQuestionWithSelectedImageRoute, "image question with selected image route");

const analyzeImageQuestionRoute = decideVisualTaskRoute({
  userMessage: "分析下这张图",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
      },
    ],
    currentImageCandidates: [
      {
        imageId: "node:current",
        nodeId: "current",
        label: "Image 1",
        imageUrl: "https://example.com/current.png",
        source: "selected_node",
        priority: 100,
        reason: "Selected current image.",
      },
    ],
  },
});
assertGatewayRoute(analyzeImageQuestionRoute, "image_question", "analyze this image question route");
if (
  analyzeImageQuestionRoute.diagnostic?.inputSummary.hasImageQuestionIntent !== true ||
  analyzeImageQuestionRoute.taskSwitchingDecision?.explicitIntent !== "image_question"
) {
  throw new Error("analyze this image should be handled as image_question by both policy and gateway");
}
assertGatewayDiagnosticSafe(analyzeImageQuestionRoute, "analyze this image question route");

const posterImageQuestionRoute = decideVisualTaskRoute({
  userMessage: "这张图适合做电商海报吗？",
  visualTaskContextPack: {
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:poster",
        nodeId: "poster",
        label: "Image 1",
        imageUrl: "https://example.com/poster.png",
        source: "selected_node",
      },
    ],
    currentImageCandidates: [],
  },
});
assertGatewayRoute(posterImageQuestionRoute, "image_question", "image question poster suitability route");
if (posterImageQuestionRoute.shouldRunImageGeneration) {
  throw new Error("poster image question should not trigger generation");
}

const missingImageQuestionRoute = decideVisualTaskRoute({
  userMessage: "这张图哪里不好？",
});
assertGatewayRoute(missingImageQuestionRoute, "clarification_needed", "image question without image should clarify");
if (
  missingImageQuestionRoute.shouldRunImageGeneration ||
  missingImageQuestionRoute.allowsNoReferenceImages ||
  !missingImageQuestionRoute.requiresImages ||
  missingImageQuestionRoute.fallbackRoute !== "image_question"
) {
  throw new Error("image question without image should request image context without falling through to generation");
}

const clarifyRoute = decideVisualTaskRoute({
  userMessage: "让图3拿着图1的产品",
  visualBriefReferenceImages: [
    { nodeId: "only-image", order: 1, label: "图1", imageUrl: "https://example.com/only.png" },
  ],
});
assertGatewayRoute(clarifyRoute, "clarification_needed", "clarification gateway route");
if (clarifyRoute.shouldRunImageGeneration || clarifyRoute.allowsNoReferenceImages) {
  throw new Error("clarification route should not run image generation or fall through to text-to-image");
}
assertGatewayDiagnosticSafe(clarifyRoute, "clarification gateway route");

visualTaskContextPackSchema.parse({
  userMessage: "Add airflow to the current image.",
  messageImages: [
    {
      imageId: "node:message",
      nodeId: "message",
      label: "Image 1",
      imageUrl: `data:image/png;base64,${"a".repeat(30000)}`,
      source: "message_chip",
      isUserAttached: true,
    },
  ],
  selectedImages: [],
  currentImageCandidates: [],
  recentVisualBriefTasks: [],
  capabilities: {
    canUseMaskEdit: false,
    canUseInPlaceEdit: false,
    overwritesExistingImage: false,
    executionMode: "controlled_regenerate_new_node",
  },
  imageQuestionStableSource: {
    attempted: true,
    succeeded: true,
    selectedImageCount: 1,
    readableImageCount: 1,
    contextHasImageUrl: true,
  },
});
const invalidCurrentDelta = parseVisualTaskPlan({
  value: {
    taskType: "current_image_delta",
    references: [],
    userIntentSummary: "Add airflow.",
    changeInstructions: ["Only add airflow."],
    preserveInstructions: ["Keep everything else."],
    textPolicy: { userRequestedNoText: false },
    finalImagePrompt: "Use the current image and only add airflow.",
    userVisibleSummary: "Add airflow.",
    confidence: 0.9,
  },
});
if (invalidCurrentDelta.taskType === "current_image_delta") {
  throw new Error("VisualTaskPlan schema should reject current_image_delta without baseImage");
}
const normalizedCurrentDeltaFromReference = parseVisualTaskPlan({
  value: {
    taskType: "current_image_delta",
    references: [
      {
        id: "node:current",
        nodeId: "current",
        label: "Selected 1",
        role: "edit_target",
        reason: "Planner used an equivalent base role.",
        extraPlannerNote: "This extra field should be ignored.",
      },
    ],
    userIntentSummary: "Add airflow.",
    changeInstructions: ["Only add airflow."],
    preserveInstructions: ["Keep everything else."],
    textPolicy: { userRequestedNoText: false },
    finalImagePrompt:
      "Use the current image as the base image. Only add airflow and keep everything else unchanged. Preserve existing text layout and do not add, delete, rewrite, or change existing text.",
    userVisibleSummary: "Add airflow.",
    confidence: 0.9,
    harmlessExtraField: "ignored",
  },
});
if (
  normalizedCurrentDeltaFromReference.taskType !== "current_image_delta" ||
  normalizedCurrentDeltaFromReference.baseImage?.nodeId !== "current"
) {
  throw new Error("VisualTaskPlan schema should derive current_image_delta baseImage from normalized base references");
}
const forbiddenPlan = parseVisualTaskPlan({
  value: {
    taskType: "current_image_delta",
    baseImage: { imageId: "node:a", reason: "selected" },
    references: [],
    userIntentSummary: "Add airflow.",
    changeInstructions: ["Only add airflow."],
    preserveInstructions: ["Keep everything else."],
    textPolicy: { userRequestedNoText: false },
    finalImagePrompt: "Use the current image and only add airflow; keep everything else unchanged.",
    userVisibleSummary: "Add airflow.",
    confidence: 0.9,
    steps: [],
  },
});
if (forbiddenPlan.taskType === "current_image_delta") {
  throw new Error("VisualTaskPlan schema should reject execution fields like steps");
}
const normalizedCurrentDeltaTextPolicy = parseVisualTaskPlan({
  value: {
    taskType: "current_image_delta",
    baseImage: { imageId: "node:current", reason: "selected current result" },
    references: [],
    userIntentSummary: "Add airflow.",
    changeInstructions: ["Only add airflow."],
    preserveInstructions: ["Keep everything else."],
    textPolicy: {
      preserveExistingText: false,
      allowPosterText: true,
      userRequestedNoText: false,
    },
    finalImagePrompt:
      "Use the current image as the base image. Only add airflow and keep everything else unchanged. Preserve existing text layout and do not add, delete, rewrite, or change existing text.",
    userVisibleSummary: "Add airflow.",
    confidence: 0.9,
  },
  contextPack: {
    userMessage: "就在这版上加一点风吹到脸上的效果，别的都别动。",
    messageImages: [],
    selectedImages: [],
    currentImageCandidates: [],
    recentVisualBriefTasks: [],
    capabilities: {
      canUseMaskEdit: false,
      canUseInPlaceEdit: false,
      overwritesExistingImage: false,
      executionMode: "controlled_regenerate_new_node",
    },
  },
});
if (
  normalizedCurrentDeltaTextPolicy.taskType !== "current_image_delta" ||
  !normalizedCurrentDeltaTextPolicy.textPolicy.preserveExistingText ||
  normalizedCurrentDeltaTextPolicy.textPolicy.allowPosterText
) {
  throw new Error("current_image_delta should preserve existing text and disable automatic poster copy unless text changes are explicit");
}
const { validateFinalImagePromptForImageGeneration } = loadTsRuntime("src/lib/workflow-agent/final-image-prompt-validator.ts");
const validCurrentDelta = {
  taskType: "current_image_delta",
  baseImage: { imageId: "node:current", nodeId: "current", reason: "selected current result" },
  references: [],
  userIntentSummary: "Add visible airflow.",
  changeInstructions: ["Only add visible airflow from the fan outlet toward the face."],
  preserveInstructions: ["Keep everything else unchanged."],
  textPolicy: {
    preserveExistingText: true,
    allowPosterText: true,
    doNotCopyReferenceText: true,
    avoidGarbledText: true,
    userRequestedNoText: false,
  },
  finalImagePrompt:
    "Use the current image as the base image. Only add visible airflow from the fan outlet toward the model face and keep everything else unchanged, including existing title, subtitle, poster copy, and text layout. Do not add, delete, rewrite, or change existing text.",
  userVisibleSummary: "Add airflow only.",
  confidence: 0.9,
};
const validContextPack = {
  userMessage: "基于这张图，只新增从风扇吹向人脸的可视化风效，其他保持不变。",
  messageImages: [],
  selectedImages: [],
  currentImageCandidates: [
    {
      imageId: "node:current",
      nodeId: "current",
      label: "Selected 1",
      imageUrl: "https://example.com/current.png",
      source: "selected_node",
      priority: 100,
      reason: "selected current result",
    },
  ],
  recentVisualBriefTasks: [],
  capabilities: {
    canUseMaskEdit: false,
    canUseInPlaceEdit: false,
    overwritesExistingImage: false,
    executionMode: "controlled_regenerate_new_node",
  },
};
const validPromptCheck = validateFinalImagePromptForImageGeneration({
  prompt: validCurrentDelta.finalImagePrompt,
  plan: validCurrentDelta,
  contextPack: validContextPack,
});
if (!validPromptCheck.ok) {
  throw new Error(`Valid current_image_delta prompt should pass validator: ${validPromptCheck.issues.join("; ")}`);
}
const noTextPromptCheck = validateFinalImagePromptForImageGeneration({
  prompt: "Use the current image as the base image. Only add airflow and keep everything else unchanged. no text.",
  plan: validCurrentDelta,
  contextPack: validContextPack,
});
if (noTextPromptCheck.ok) {
  throw new Error("Validator should reject no-text wording when userRequestedNoText is false");
}
const genericPosterCopyCheck = validateFinalImagePromptForImageGeneration({
  prompt:
    "Use the current image as the base image. Only add airflow and keep everything else unchanged, including existing title, subtitle, poster copy, and text layout. Do not add, delete, rewrite, or change existing text. Clean ecommerce headline, subtitle, or selling-point copy is allowed when it supports the poster design.",
  plan: validCurrentDelta,
  contextPack: validContextPack,
});
if (genericPosterCopyCheck.ok) {
  throw new Error("Validator should reject generic ecommerce copy permission wording for current_image_delta");
}
assertIncludes(composer, "AgentImageSettingsPopover", "agent settings UI");
assertIncludes(settingsPopover, "DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS", "agent settings defaults");
assertIncludes(settingsPopover, "gpt-image-2", "agent settings model option");
assertIncludes(settingsPopover, "nano banana pro", "agent settings nano banana pro model option");
assertIncludes(settingsPopover, "nano banana 2", "agent settings nano banana 2 model option");
assertIncludes(hook, "label: `图${index + 1}`", "stable reference labels");
assertIncludes(hook, "order: index + 1", "stable reference order");

assertIncludes(canvas, "resolveModelImageUrl,", "canvas passes resolver to agent");
assertIncludes(hook, "generatedNodeIds: [createNodePatch.nodeId]", "agent task ledger records generated node ids");
assertIncludes(
  imageGenerationRunner,
  "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
  "image node selected provider-aware model is sent to image API"
);
assertIncludes(canvas, "normalized === \"nano banana pro\"", "canvas image model resolver supports nano banana pro");
assertIncludes(canvas, "normalized === \"nano banana 2\"", "canvas image model resolver supports nano banana 2");
assertIncludes(workflowTypes, "visualBrief?: WorkflowVisualBriefMetadata", "workflow node metadata type");
assertIncludes(comfly, "function applyImageQualityPayloadField", "chat image generation gates optional quality");
assertNotIncludes(comfly, "quality: input.quality || \"high\"", "chat image generation should not force high quality");
assertIncludes(imageRoute, "fillMissingGeneratedImages", "image count fallback");
assertIncludes(imageRoute, "runImageGenerationRequest", "shared image generation request path");

console.log("Visual Brief Agent verification passed.");
