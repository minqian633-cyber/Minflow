import { readFileSync, existsSync } from "node:fs";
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

const types = read("src/lib/workflow-agent/visual-brief-types.ts");
const schemas = read("src/lib/workflow-agent/visual-brief-schemas.ts");
const planner = read("src/lib/workflow-agent/visual-brief-planner.ts");
const correction = read("src/lib/workflow-agent/visual-brief-correction.ts");
const agentTypes = read("src/lib/workflow-agent/agent-types.ts");
const agentSchemas = read("src/lib/workflow-agent/agent-schemas.ts");
const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const patches = read("src/components/workflow/agent/apply-agent-patches.ts");
const hook = read("src/components/workflow/agent/use-workflow-agent.ts");
const taskResolver = read("src/components/workflow/agent/visual-brief-task-resolver.ts");
const visualTaskIr = read("src/lib/workflow-agent/visual-task-ir.ts");
const visualTaskIrBuilder = read("src/lib/workflow-agent/visual-task-ir-builder.ts");
const visualCorrectionSchemas = read("src/lib/workflow-agent/visual-correction-schemas.ts");
const visualCorrectionInterpreter = read("src/lib/workflow-agent/visual-correction-interpreter.ts");
const visualIntentTypes = read("src/lib/workflow-agent/visual-intent-types.ts");
const visualIntentSchemas = read("src/lib/workflow-agent/visual-intent-schemas.ts");
const visualIntentRouter = read("src/lib/workflow-agent/visual-intent-router.ts");
const composer = read("src/components/workflow/agent/agent-composer.tsx");
const settingsPopover = read("src/components/workflow/agent/agent-image-settings-popover.tsx");
const canvas = read("src/components/workflow/WorkflowCanvas.tsx");
const agentChatStore = read("src/lib/canvas-project-agent-chat-store.ts");
const workflowTypes = read("src/components/workflow/workflow-types.ts");
const imageRoute = read("src/app/api/ai/image/route.ts");
const comfly = read("src/lib/comfly.ts");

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
assertIncludes(planner, "runReasoning", "vision planner");

assertIncludes(agentTypes, "visual_brief_generate", "agent intent");
assertIncludes(agentTypes, "visualBriefReferenceImages", "agent request options");
assertIncludes(agentTypes, "visualBriefPlannerMessage", "visual brief correction planner message option");
assertIncludes(agentTypes, "visualBriefCorrection", "visual brief feedback correction option");
assertIncludes(agentTypes, "visual_brief_correction", "visual brief correction intent");
assertIncludes(agentTypes, "VisualBriefTaskRef", "visual brief task ref type");
assertIncludes(agentTypes, "visual_brief_continuation", "visual brief continuation task intent");
assertIncludes(agentTypes, "visualBriefTaskRefs?: VisualBriefTaskRef[]", "agent message task refs metadata");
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
assertIncludes(hook, "...visualBriefInput.imageGenerationSettings", "visual brief requested count settings override");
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
assertIncludes(visualTaskIr, "Correction objective", "correction prompt starts from localized objective");
assertIncludes(visualTaskIr, "Text policy", "correction prompt has dedicated text policy section");
assertIncludes(visualTaskIr, "userRequestedNoText", "text policy distinguishes explicit no-text requests");
assertIncludes(visualTaskIr, "Image reference guidance", "prompt compiler uses natural image guidance heading");
assertIncludes(visualTaskIr, "Use this image as the only source for product appearance", "compiler translates product reference role");
assertIncludes(visualTaskIr, "Do not copy product appearance from it", "compiler translates non-product reference role guard");
assertIncludes(visualTaskIrBuilder, "buildVisualTaskIRFromVisualIntent", "visual intent task ir builder");
assertIncludes(visualTaskIrBuilder, "VisualIntentDecision", "visual intent builder consumes structured decision");
assertIncludes(visualTaskIrBuilder, "isExplicitNoTextRequest", "visual intent builder reuses no-text policy");
assertIncludes(visualTaskIrBuilder, "isReferenceTextCopyRequest", "visual intent builder distinguishes reference text copy");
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
const referenceFormatterBody = extractFunctionBody(visualTaskIr, "formatReferenceRole");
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
assertNotIncludes(referenceFormatterBody, "${ref.role}", "prompt compiler must translate role enums into natural visual language");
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
assertIncludes(orchestrator, "const clarificationQuestion = decision.requiresClarification?.question?.trim()", "dispatcher only reads meaningful clarification question");
assertIncludes(orchestrator, "!clarificationQuestion && routedReferenceImages.length > 0 && looksLikeVisualModificationRequest", "ask clarify no-op can fall back to controlled regenerate");
assertNotIncludes(orchestrator, "decision.executionMode === \"ask_clarify\" || decision.requiresClarification", "requiresClarification alone must not force ask clarify");
assertNotIncludes(orchestrator, "Visual Intent Router 暂时无法稳定判断这个图片需求：${clampText(error.message", "router must not expose internal zod error");
assertIncludes(composer, "AgentImageSettingsPopover", "agent settings UI");
assertIncludes(settingsPopover, "DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS", "agent settings defaults");
assertIncludes(settingsPopover, "gpt-image-2", "agent settings model option");
assertIncludes(hook, "label: `图${index + 1}`", "stable reference labels");
assertIncludes(hook, "order: index + 1", "stable reference order");

assertIncludes(canvas, "resolveModelImageUrl,", "canvas passes resolver to agent");
assertIncludes(canvas, "visualBrief: currentTargetNode.data.visualBrief", "visual brief metadata copied to extra generated nodes");
assertIncludes(canvas, "generatedNodeIds,", "canvas returns generated node ids for task ledger completion");
assertIncludes(workflowTypes, "visualBrief?: WorkflowVisualBriefMetadata", "workflow node metadata type");
assertIncludes(comfly, "quality: input.quality || \"high\"", "chat image generation quality passthrough");
assertIncludes(imageRoute, "fillMissingGeneratedImages", "image count fallback");
assertIncludes(imageRoute, "runImageGenerationRequest", "shared image generation request path");

console.log("Visual Brief Agent verification passed.");
