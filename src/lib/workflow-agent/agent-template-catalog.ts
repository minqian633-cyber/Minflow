import { validateTemplateInputs } from "./agent-template-validation";
import type {
  AgentCanvasContext,
  AgentCanvasNodeSummary,
  AgentPatch,
  AgentRunStep,
  AgentToolCall,
  WorkflowAgentPlan,
  WorkflowAgentTemplate,
  WorkflowAgentTemplateId,
  WorkflowAgentTemplateParams,
} from "./agent-types";

const TEMPLATE_PLAN_SOURCE = "template" as const;
const MAX_TEMPLATE_VARIANT_COUNT = 5;
const DEFAULT_HERO_IMAGE_COUNT = 3;
const DEFAULT_IMAGE_VARIANT_COUNT = 3;
const DEFAULT_ECOMMERCE_DIRECTION_COUNT = 3;
const CHINESE_NUMBER_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
};
const DIRECTION_LABELS = ["A", "B", "C", "D", "E"] as const;

function createId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeMessage(message: string) {
  return message.toLowerCase().replace(/\s+/g, "");
}

function sanitizeText(value: unknown, maxLength = 120) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

function sanitizeInlinePhrase(value: unknown, maxLength = 120) {
  const text = sanitizeText(value, maxLength);
  return text?.replace(/[。！？.!?,，、；;：:]+$/u, "");
}

function sanitizeBoolean(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off"].includes(normalized)) return false;
  }
  return undefined;
}

function sanitizeVariantCount(value: unknown, fallback: number) {
  const numericValue =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  if (Number.isFinite(numericValue)) {
    return Math.min(MAX_TEMPLATE_VARIANT_COUNT, Math.max(1, Math.round(numericValue)));
  }
  return fallback;
}

function parseVariantCountFromMessage(message: string) {
  const match = message.match(/(\d+)\s*个(?:视觉方向|方向|变体|主图方向)/);
  if (match) {
    return sanitizeVariantCount(Number(match[1]), DEFAULT_IMAGE_VARIANT_COUNT);
  }

  const chineseMatch = message.match(/([一二两三四五])\s*个(?:视觉方向|方向|变体|主图方向)/);
  if (chineseMatch) {
    return CHINESE_NUMBER_MAP[chineseMatch[1]];
  }

  return undefined;
}

function detectVisualStyle(message: string) {
  const commonStyles = [
    "高级科技感",
    "科技感",
    "极简",
    "电影感",
    "未来感",
    "轻奢",
    "质感",
    "编辑感",
    "高级",
    "商业感",
    "电商感",
    "赛博朋克",
  ];

  for (const style of commonStyles) {
    if (message.includes(style)) {
      return style;
    }
  }
  return undefined;
}

function extractHeroParamsFromMessage(message: string): WorkflowAgentTemplateParams {
  const params: WorkflowAgentTemplateParams = {};
  const variantCount = parseVariantCountFromMessage(message);
  if (variantCount) {
    params.variantCount = variantCount;
  }

  const visualStyle = detectVisualStyle(message);
  if (visualStyle) {
    params.visualStyle = visualStyle;
  }

  if (message.includes("作品集")) {
    params.siteGoal = "突出个人作品与项目经验";
  } else if (message.includes("接单")) {
    params.siteGoal = "提升咨询与合作转化";
  } else if (message.includes("求职")) {
    params.siteGoal = "突出履历亮点与专业能力";
  }

  if (message.includes("克制")) {
    params.tone = "克制专业";
  } else if (message.includes("大胆")) {
    params.tone = "大胆鲜明";
  }

  return params;
}

function extractImageVariationParamsFromMessage(message: string): WorkflowAgentTemplateParams {
  const params: WorkflowAgentTemplateParams = {};
  const variantCount = parseVariantCountFromMessage(message);
  if (variantCount) {
    params.variantCount = variantCount;
  }

  const visualStyle = detectVisualStyle(message);
  if (visualStyle) {
    params.variationStyle = visualStyle;
  }

  if (message.includes("不反推") || message.includes("不要反推") || message.includes("跳过反推")) {
    params.shouldRunVisualReverse = false;
  }
  if (message.includes("不生成") || message.includes("不要生成") || message.includes("只搭流程")) {
    params.shouldRunImageGeneration = false;
  }

  return params;
}

function extractEcommerceParamsFromMessage(message: string): WorkflowAgentTemplateParams {
  const params: WorkflowAgentTemplateParams = {};
  const variantCount = parseVariantCountFromMessage(message);
  if (variantCount) {
    params.variantCount = variantCount;
  }

  const productTypeMatch =
    message.match(/帮我做一个(.+?)产品的电商主图流程/) ??
    message.match(/帮我搭一个(.+?)产品的电商主图流程/) ??
    message.match(/(.+?)产品.*电商主图/);
  const productType = sanitizeText(productTypeMatch?.[1], 60);
  if (productType) {
    params.productType = productType;
  }

  const sellingPointsMatch = message.match(/(?:突出|强调)(.+)$/);
  const sellingPoints = sanitizeInlinePhrase(sellingPointsMatch?.[1], 120);
  if (sellingPoints) {
    params.sellingPoints = sellingPoints;
  }

  const visualStyle = detectVisualStyle(message);
  if (visualStyle) {
    params.visualStyle = visualStyle;
  }

  return params;
}

export function extractWorkflowAgentTemplateParamsFromMessage(
  templateId: WorkflowAgentTemplateId,
  message: string
) {
  if (templateId === "personal_website_hero_flow") {
    return extractHeroParamsFromMessage(message);
  }
  if (templateId === "image_variant_exploration_flow") {
    return extractImageVariationParamsFromMessage(message);
  }
  return extractEcommerceParamsFromMessage(message);
}

export function sanitizeWorkflowAgentTemplateParams(
  templateId: WorkflowAgentTemplateId,
  rawParams?: WorkflowAgentTemplateParams | null
) {
  const params = rawParams ?? {};

  if (templateId === "personal_website_hero_flow") {
    return {
      siteGoal: sanitizeText(params.siteGoal, 120) ?? "突出个人品牌定位与专业能力",
      tone: sanitizeText(params.tone, 60) ?? "专业克制",
      visualStyle: sanitizeText(params.visualStyle, 80) ?? "现代高级科技感",
      variantCount: sanitizeVariantCount(params.variantCount, DEFAULT_HERO_IMAGE_COUNT),
    } satisfies WorkflowAgentTemplateParams;
  }

  if (templateId === "image_variant_exploration_flow") {
    return {
      variantCount: sanitizeVariantCount(params.variantCount, DEFAULT_IMAGE_VARIANT_COUNT),
      variationStyle: sanitizeText(params.variationStyle, 80) ?? "在构图、光线和氛围上做方向探索",
      shouldRunVisualReverse: sanitizeBoolean(params.shouldRunVisualReverse) ?? true,
      shouldRunImageGeneration: sanitizeBoolean(params.shouldRunImageGeneration) ?? true,
    } satisfies WorkflowAgentTemplateParams;
  }

  return {
    productType: sanitizeText(params.productType, 80) ?? "电商商品",
    sellingPoints: sanitizeInlinePhrase(params.sellingPoints, 160) ?? "梳理核心卖点、购买理由与使用场景",
    visualStyle: sanitizeText(params.visualStyle, 80) ?? "高转化、主体突出、平台友好",
    variantCount: sanitizeVariantCount(params.variantCount, DEFAULT_ECOMMERCE_DIRECTION_COUNT),
  } satisfies WorkflowAgentTemplateParams;
}

function makePlanStep(
  kind: WorkflowAgentPlan["steps"][number]["kind"],
  title: string,
  detail?: string,
  status: WorkflowAgentPlan["steps"][number]["status"] = "completed"
) {
  return { kind, title, detail, status };
}

function makeExecutionStep(input: {
  stepId: string;
  kind: AgentRunStep["kind"];
  title: string;
  detail?: string;
  status?: AgentRunStep["status"];
  actionType?: AgentRunStep["actionType"];
  dependsOn?: string[];
  patches?: AgentPatch[];
  toolCalls?: AgentToolCall[];
  input?: Record<string, unknown>;
}) {
  return {
    id: input.stepId,
    stepId: input.stepId,
    kind: input.kind,
    title: input.title,
    detail: input.detail,
    description: input.detail,
    status: input.status ?? "pending",
    actionType: input.actionType,
    dependsOn: input.dependsOn,
    patches: input.patches,
    toolCalls: input.toolCalls,
    input: input.input,
  } satisfies AgentRunStep;
}

function getNodeByPreference(
  context: AgentCanvasContext,
  predicate?: (node: AgentCanvasNodeSummary) => boolean
) {
  const preferredIds = [context.focusedNodeId, ...context.selectedNodeIds].filter(
    (id): id is string => Boolean(id)
  );
  const preferredNodes = preferredIds
    .map((id) => context.nodes.find((node) => node.id === id))
    .filter((node): node is AgentCanvasNodeSummary => Boolean(node));

  if (!predicate) return preferredNodes[0] ?? null;
  return preferredNodes.find(predicate) ?? context.nodes.find(predicate) ?? null;
}

function buildNodePosition(
  context: AgentCanvasContext,
  fallbackOffsetX = 80,
  fallbackOffsetY = 80,
  anchorNodeId?: string
) {
  const anchorNode = anchorNodeId
    ? context.nodes.find((node) => node.id === anchorNodeId) ?? null
    : getNodeByPreference(context);
  if (anchorNode) {
    return {
      x: anchorNode.position.x + fallbackOffsetX,
      y: anchorNode.position.y + fallbackOffsetY,
    };
  }

  return {
    x: context.viewport.x + 120,
    y: context.viewport.y + 120,
  };
}

function createTemplatePreviewSummary(
  templateId: WorkflowAgentTemplateId,
  rawParams?: WorkflowAgentTemplateParams | null
) {
  const params = sanitizeWorkflowAgentTemplateParams(templateId, rawParams);
  if (templateId === "personal_website_hero_flow") {
    const imageCount = params.variantCount ?? DEFAULT_HERO_IMAGE_COUNT;
    return `将创建 2 个 text 节点和 ${imageCount} 个 image 视觉方向节点，围绕“${params.visualStyle}”风格完成 Hero 创作流程。`;
  }
  if (templateId === "image_variant_exploration_flow") {
    const variantCount = params.variantCount ?? DEFAULT_IMAGE_VARIANT_COUNT;
    const toolSummary = [
      params.shouldRunVisualReverse ? "视觉反推" : null,
      params.shouldRunImageGeneration ? "图片生成" : null,
    ]
      .filter(Boolean)
      .join("和");
    return `将创建 1 个反推 text 节点和 ${variantCount} 个 image 变体节点，并${toolSummary ? `尝试调用${toolSummary}` : "只搭建变体流程结构"}。`;
  }

  const directionCount = params.variantCount ?? DEFAULT_ECOMMERCE_DIRECTION_COUNT;
  return `将创建 2 个 text 节点和 ${directionCount} 个电商主图方向节点，围绕“${params.productType}”和“${params.sellingPoints}”展开。`;
}

function createTemplateSummary(
  templateId: WorkflowAgentTemplateId,
  rawParams?: WorkflowAgentTemplateParams | null
) {
  const params = sanitizeWorkflowAgentTemplateParams(templateId, rawParams);
  if (templateId === "personal_website_hero_flow") {
    return `已搭建个人网站 Hero 创作流程，包含 2 个文案节点与 ${params.variantCount ?? DEFAULT_HERO_IMAGE_COUNT} 个视觉方向节点。`;
  }
  if (templateId === "image_variant_exploration_flow") {
    return `会先基于当前选中的图片反推出提示词，再创建 ${params.variantCount ?? DEFAULT_IMAGE_VARIANT_COUNT} 个图片变体节点。`;
  }
  return `已搭建电商主图创作流程，围绕 ${params.productType ?? "商品"} 生成卖点、主图 prompt 和 ${params.variantCount ?? DEFAULT_ECOMMERCE_DIRECTION_COUNT} 个方向节点。`;
}

function buildTemplateValidationFailurePlan(template: WorkflowAgentTemplate, detail: string): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    templateId: template.templateId,
    templateName: template.name,
    intent: "reject_request",
    summary: detail,
    previewSummary: detail,
    recommendedNextActions: template.recommendedNextActions,
    steps: [
      makePlanStep("analysis", "校验模板输入", `检查模板 ${template.name} 的选区和输入条件。`),
      makePlanStep("error", "模板暂时不能执行", detail, "failed"),
    ],
    actions: [{ type: "refuse", message: detail }],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
    estimatedNodeCount: 0,
    estimatedToolCallCount: 0,
  };
}

function createTemplate(
  input: WorkflowAgentTemplate
): WorkflowAgentTemplate {
  return input;
}

export const WORKFLOW_AGENT_TEMPLATES: WorkflowAgentTemplate[] = [
  createTemplate({
    templateId: "personal_website_hero_flow",
    name: "个人网站 Hero 创作流程",
    description: "围绕个人定位、Hero 文案与主视觉方向，快速搭建一个可继续扩写和出图的工作流。",
    shortDescription: "先搭个人定位和 Hero 文案，再铺出主视觉方向。",
    longDescription:
      "适合快速搭建个人品牌首页 Hero 的创作链路。模板会生成定位分析、文案候选，以及多个主视觉方向节点，方便后续继续写文案、出图和筛选。",
    category: "website",
    tags: ["hero", "portfolio", "branding", "website"],
    requiredSelection: "none",
    estimatedNodeCount: 5,
    estimatedToolCallCount: 0,
    defaultLayoutDirection: "horizontal",
    riskLevel: "low",
    recommendedNextActions: [
      "优化 Hero 文案",
      "生成更多主视觉变体",
      "对最喜欢的图片做视觉反推",
      "保存结果到资产库",
    ],
    defaultParams: {
      siteGoal: "突出个人品牌定位与专业能力",
      tone: "专业克制",
      visualStyle: "现代高级科技感",
      variantCount: DEFAULT_HERO_IMAGE_COUNT,
    },
    nodesPlan: [
      { kind: "text", title: "个人定位分析", description: "梳理受众、能力与个人品牌关键词。" },
      { kind: "text", title: "Hero 文案候选", description: "沉淀标题、副标题与 CTA 方向。" },
      { kind: "image", title: "Hero 主视觉生成", description: "生成首个主视觉方向。" },
      { kind: "image", title: "视觉变体 1", description: "延展第二个视觉方向。" },
      { kind: "image", title: "视觉变体 2", description: "延展第三个视觉方向。" },
    ],
    edgesPlan: [
      { source: "个人定位分析", target: "Hero 文案候选", description: "定位支持文案方向。" },
      { source: "Hero 文案候选", target: "Hero 主视觉生成", description: "文案指导主视觉。" },
    ],
    defaultPrompts: {
      positioning: "分析个人网站 Hero 的目标受众、核心能力、信任背书与差异化标签。",
      copy: "基于定位输出 5 组 Hero 标题、副标题和 CTA，保持专业、清晰、可落地。",
      heroImage: "生成适合个人网站 Hero 的主视觉方向，强调现代感、秩序感和高级完成度。",
      variant: "基于主视觉方向延展新的构图、氛围或光线变化，同时保持品牌一致性。",
    },
    optionalToolCalls: [],
    safetyRules: [
      "只创建当前工作流中的 text/image 节点。",
      "不引入网站 section/page object。",
      "所有引用和连线都通过现有 patch 输出。",
    ],
    suggestedPrompt: "帮我搭一个个人网站 Hero 创作流程",
    triggerPhrases: ["个人网站hero创作流程", "hero创作流程", "个人网站hero流程", "搭一个个人网站hero"],
    intent: "build_hero_flow",
  }),
  createTemplate({
    templateId: "image_variant_exploration_flow",
    name: "图生图变体探索流程",
    description: "围绕当前选中的真实图片节点，反推出提示词，再批量生成多个图片变体方向。",
    shortDescription: "反推提示词，再基于原图快速铺出多个变体方向。",
    longDescription:
      "适合拿已有图片继续探索。模板会校验当前选中的 image 节点是否真的有图片结果，然后创建反推 prompt 节点和多个变体 image 节点，并按配置决定是否继续执行视觉反推与图片生成。",
    category: "image",
    tags: ["image", "variation", "reverse prompt", "exploration"],
    requiredSelection: "image_node",
    requiresUsableImage: true,
    minSelectedNodes: 1,
    maxSelectedNodes: 1,
    validationMessage: "这个流程需要先选中一个已经有图片结果的 image 节点。请先上传图片、从资产库插入图片，或运行图片生成后再试。",
    estimatedNodeCount: 4,
    estimatedToolCallCount: 4,
    defaultLayoutDirection: "horizontal",
    riskLevel: "medium",
    recommendedNextActions: [
      "选择一个变体继续放大",
      "基于某个变体再生成 3 个方向",
      "把最好的结果保存到资产库",
      "对喜欢的变体继续做视觉反推",
    ],
    defaultParams: {
      variantCount: DEFAULT_IMAGE_VARIANT_COUNT,
      variationStyle: "在构图、光线和氛围上做方向探索",
      shouldRunVisualReverse: true,
      shouldRunImageGeneration: true,
    },
    nodesPlan: [
      { kind: "text", title: "视觉反推 prompt", description: "承接对当前图片的反推结果。" },
      { kind: "image", title: "图片变体 1", description: "生成第 1 个变体方向。" },
      { kind: "image", title: "图片变体 2", description: "生成第 2 个变体方向。" },
      { kind: "image", title: "图片变体 3", description: "生成第 3 个变体方向。" },
    ],
    edgesPlan: [
      { source: "原图", target: "视觉反推 prompt", description: "原图驱动视觉反推。" },
      { source: "视觉反推 prompt", target: "图片变体 1", description: "prompt 指导变体 1。" },
    ],
    defaultPrompts: {
      reversePrompt: "基于当前引用图片反推出适合后续生成的详细提示词。",
      variant: "基于原图与反推 prompt 继续做方向探索，保持主体一致，同时调整构图、光线与氛围。",
    },
    optionalToolCalls: ["run_visual_reverse", "run_image_generation"],
    safetyRules: [
      "必须先选中有真实图片结果的 image 节点。",
      "所有变体节点都要引用原图和反推 prompt。",
      "toolCall 失败时只显示错误，不绕过现有执行链路。",
    ],
    suggestedPrompt: "帮我做一个图生图变体探索流程",
    triggerPhrases: ["图生图变体探索流程", "变体探索流程", "基于当前图片做变体探索", "图片变体探索流程"],
    intent: "reverse_prompt_then_generate_variants",
  }),
  createTemplate({
    templateId: "ecommerce_main_image_flow",
    name: "电商主图创作流程",
    description: "围绕商品卖点提炼、主图 prompt 和多个主图方向，搭建一个可继续生成的电商工作流。",
    shortDescription: "先提炼卖点，再展开 A/B/C 主图方向。",
    longDescription:
      "适合电商主图的前期策划与方向铺设。模板会生成卖点提炼、主图 prompt，以及多个不同风格的主图方向节点，方便继续扩图和筛选。",
    category: "commerce",
    tags: ["commerce", "main image", "ecommerce", "product"],
    requiredSelection: "none",
    estimatedNodeCount: 5,
    estimatedToolCallCount: 0,
    defaultLayoutDirection: "horizontal",
    riskLevel: "low",
    recommendedNextActions: [
      "细化主图 prompt",
      "对其中一个方向继续出图",
      "补充更多卖点文案",
      "把通过的主图保存到资产库",
    ],
    defaultParams: {
      productType: "电商商品",
      sellingPoints: "突出核心卖点、购买理由和使用场景",
      visualStyle: "高转化、主体突出、平台友好",
      variantCount: DEFAULT_ECOMMERCE_DIRECTION_COUNT,
    },
    nodesPlan: [
      { kind: "text", title: "商品卖点提炼", description: "梳理商品卖点、人群和购买动机。" },
      { kind: "text", title: "主图 prompt", description: "沉淀适合主图生成的提示词。" },
      { kind: "image", title: "主图方向 A", description: "偏功能直给方向。" },
      { kind: "image", title: "主图方向 B", description: "偏品质氛围方向。" },
      { kind: "image", title: "主图方向 C", description: "偏转化导向方向。" },
    ],
    edgesPlan: [
      { source: "商品卖点提炼", target: "主图 prompt", description: "卖点收敛成 prompt。" },
      { source: "主图 prompt", target: "主图方向 A", description: "主图 prompt 驱动方向 A。" },
    ],
    defaultPrompts: {
      sellingPoints: "提炼商品卖点、购买理由、目标人群与使用场景，为主图创作做输入。",
      mainPrompt: "把商品卖点整理成适合电商主图生成的 prompt，强调主体、信息聚焦和转化。",
      directionA: "电商主图方向 A：功能直给，信息清晰，卖点突出。",
      directionB: "电商主图方向 B：品质氛围，强调材质、光线和高级感。",
      directionC: "电商主图方向 C：转化导向，强化利益点、场景感和购买冲动。",
    },
    optionalToolCalls: [],
    safetyRules: [
      "只创建当前工作流节点，不引入电商详情页 section。",
      "继续复用 text/image 节点体系和 reference 机制。",
      "所有方向节点统一引用主图 prompt 节点。",
    ],
    suggestedPrompt: "帮我搭一个电商主图创作流程",
    triggerPhrases: ["电商主图创作流程", "电商主图流程", "商品主图创作流程", "搭一个电商主图创作流程"],
    intent: "build_ecommerce_main_image_flow",
  }),
];

export function getWorkflowAgentTemplates() {
  return WORKFLOW_AGENT_TEMPLATES;
}

export function getWorkflowAgentTemplate(templateId: WorkflowAgentTemplateId) {
  return WORKFLOW_AGENT_TEMPLATES.find((template) => template.templateId === templateId) ?? null;
}

export function getWorkflowAgentTemplateSelectionHint(template: WorkflowAgentTemplate) {
  if (template.requiredSelection === "image_node") {
    return template.requiresUsableImage ? "需要选中已有图片的 image 节点" : "需要选中 image 节点";
  }
  if (template.requiredSelection === "text_node") {
    return "需要选中 text 节点";
  }
  if (template.requiredSelection === "any_node") {
    return "需要选中节点";
  }
  return "无需预先选择节点";
}

export function getWorkflowAgentTemplatePreviewSummary(
  templateId: WorkflowAgentTemplateId,
  params?: WorkflowAgentTemplateParams | null
) {
  return createTemplatePreviewSummary(templateId, params);
}

export function matchWorkflowAgentTemplate(message: string) {
  const normalized = normalizeMessage(message);
  return (
    WORKFLOW_AGENT_TEMPLATES.find((template) =>
      template.triggerPhrases.some((phrase) => normalized.includes(normalizeMessage(phrase)))
    ) ?? null
  );
}

function buildHeroTemplatePlan(
  template: WorkflowAgentTemplate,
  context: AgentCanvasContext,
  rawParams?: WorkflowAgentTemplateParams | null
) {
  const params = sanitizeWorkflowAgentTemplateParams(template.templateId, rawParams);
  const imageCount = params.variantCount ?? DEFAULT_HERO_IMAGE_COUNT;
  const basePosition = buildNodePosition(context, 0, 0);
  const positioningNodeId = createId("agent_text");
  const copyNodeId = createId("agent_text");
  const imageNodeIds = Array.from({ length: imageCount }, () => createId("agent_image"));
  const patches: AgentPatch[] = [
    {
      op: "create_node",
      nodeId: positioningNodeId,
      nodeKind: "text",
      position: { x: basePosition.x, y: basePosition.y },
      node: {
        title: "个人定位分析",
        eyebrow: "文本",
        prompt: `围绕“${params.siteGoal}”梳理个人定位、受众、能力标签与信任背书，语气保持${params.tone}。`,
        mode: "script",
        status: "ready",
      },
    },
    {
      op: "create_node",
      nodeId: copyNodeId,
      nodeKind: "text",
      position: { x: basePosition.x + 320, y: basePosition.y },
      node: {
        title: "Hero 文案候选",
        eyebrow: "文本",
        prompt: `基于个人定位输出 Hero 标题、副标题与 CTA，网站目标是“${params.siteGoal}”，语气为“${params.tone}”。`,
        mode: "script",
        status: "ready",
      },
    },
    {
      op: "create_edge",
      sourceNodeId: positioningNodeId,
      targetNodeId: copyNodeId,
    },
    {
      op: "add_node_reference",
      nodeId: copyNodeId,
      sourceNodeId: positioningNodeId,
    },
  ];

  const heroImageColumnX = basePosition.x + 700;
  imageNodeIds.forEach((nodeId, index) => {
    const title = index === 0 ? "Hero 主视觉生成" : `视觉变体 ${index}`;
    const prompt =
      index === 0
        ? `基于 Hero 文案生成主视觉方向，视觉风格为“${params.visualStyle}”，保持高级感、留白和可叠加标题的可用性。`
        : `在“${params.visualStyle}”基础上延展第 ${index + 1} 个视觉方向，继续探索构图、光线或氛围变化。`;

    patches.push(
      {
        op: "create_node",
        nodeId,
        nodeKind: "image",
        position: {
          x: heroImageColumnX,
          y: basePosition.y - 80 + index * 180,
        },
        node: {
          title,
          eyebrow: "图片",
          prompt,
          mode: "generate",
          model: "gpt-image-2",
          status: "ready",
        },
      },
      {
        op: "create_edge",
        sourceNodeId: copyNodeId,
        targetNodeId: nodeId,
      },
      {
        op: "add_node_reference",
        nodeId,
        sourceNodeId: copyNodeId,
      }
    );
  });

  return {
    source: TEMPLATE_PLAN_SOURCE,
    templateId: template.templateId,
    templateName: template.name,
    templateParams: params,
    intent: template.intent,
    summary: createTemplateSummary(template.templateId, params),
    previewSummary: createTemplatePreviewSummary(template.templateId, params),
    recommendedNextActions: template.recommendedNextActions,
    estimatedNodeCount: 2 + imageCount,
    estimatedToolCallCount: 0,
    steps: [
      makePlanStep("analysis", "识别 Hero 场景", `围绕“${params.siteGoal}”与“${params.visualStyle}”构建个人网站 Hero 工作流。`),
      makePlanStep("planning", "规划文案与视觉节点", `会创建 2 个 text 节点和 ${imageCount} 个 image 方向节点。`),
      makePlanStep("patch", "生成画布补丁", "创建节点、连线和 reference，方便后续继续写文案和出图。"),
    ],
    actions: [],
    patches,
    toolCalls: [],
    requiresConfirmation: false,
  } satisfies WorkflowAgentPlan;
}

function buildImageVariationTemplatePlan(
  template: WorkflowAgentTemplate,
  context: AgentCanvasContext,
  validationImage: { nodeId: string; imageUrl?: string; artifactId?: string; source: string } | undefined,
  rawParams?: WorkflowAgentTemplateParams | null
) {
  const params = sanitizeWorkflowAgentTemplateParams(template.templateId, rawParams);
  const sourceNode = context.nodes.find((node) => node.id === validationImage?.nodeId) ?? getNodeByPreference(context, (node) => node.kind === "image");
  if (!sourceNode) {
    return buildTemplateValidationFailurePlan(template, "这个流程需要先选中一个 image 节点。");
  }

  const variantCount = params.variantCount ?? DEFAULT_IMAGE_VARIANT_COUNT;
  const reverseNodeId = createId("agent_text");
  const variantNodeIds = Array.from({ length: variantCount }, () => createId("agent_image"));
  const reversePromptStepId = createId("agent_step");
  const variantCreateStepId = createId("agent_step");
  const toolStepIds = variantNodeIds.map(() => createId("agent_step"));
  const reverseToolCall: AgentToolCall | null =
    params.shouldRunVisualReverse === false
      ? null
      : {
          id: createId("agent_tool"),
          name: "run_visual_reverse",
          arguments: { nodeId: reverseNodeId },
        };
  const reverseExecutionStepId = reverseToolCall ? createId("agent_step") : null;

  const reverseNodePatch: AgentPatch = {
    op: "create_node",
    nodeId: reverseNodeId,
    nodeKind: "text",
    position: {
      x: sourceNode.position.x + 340,
      y: sourceNode.position.y,
    },
    node: {
      title: "视觉反推 prompt",
      eyebrow: "文本",
      prompt:
        params.shouldRunVisualReverse === false
          ? `为当前图片整理一个可继续生成变体的 prompt，重点强调：${params.variationStyle}`
          : "等待视觉反推结果写回。",
      mode: "reverse-prompt",
      status: params.shouldRunVisualReverse === false ? "ready" : "running",
    },
  };

  const reverseLinkPatches: AgentPatch[] = [
    {
      op: "create_edge",
      sourceNodeId: sourceNode.id,
      targetNodeId: reverseNodeId,
    },
    {
      op: "add_node_reference",
      nodeId: reverseNodeId,
      sourceNodeId: sourceNode.id,
    },
  ];

  const variantPatches = variantNodeIds.flatMap((nodeId, index) => {
    const baseY = sourceNode.position.y - Math.floor((variantCount - 1) / 2) * 180;
    const title = `图片变体 ${index + 1}`;
    const prompt = `基于原图和反推 prompt 生成第 ${index + 1} 个变体方向，重点探索：${params.variationStyle}。`;

    return [
      {
        op: "create_node",
        nodeId,
        nodeKind: "image",
        position: {
          x: sourceNode.position.x + 720,
          y: baseY + index * 180,
        },
        node: {
          title,
          eyebrow: "图片",
          prompt,
          model: "gpt-image-2",
          mode: "generate",
          status: "ready",
        },
      } satisfies AgentPatch,
      {
        op: "create_edge",
        sourceNodeId: reverseNodeId,
        targetNodeId: nodeId,
      } satisfies AgentPatch,
      {
        op: "add_node_reference",
        nodeId,
        sourceNodeId: reverseNodeId,
      } satisfies AgentPatch,
      {
        op: "add_node_reference",
        nodeId,
        sourceNodeId: sourceNode.id,
      } satisfies AgentPatch,
    ];
  });

  const variantToolCalls: AgentToolCall[] =
    params.shouldRunImageGeneration === false
      ? []
      : variantNodeIds.map((nodeId) => ({
          id: createId("agent_tool"),
          name: "run_image_generation",
          arguments: { nodeId },
        }));

  const executionSteps: AgentRunStep[] = [
    makeExecutionStep({
      stepId: reversePromptStepId,
      kind: "patch",
      title: "创建反推 prompt 节点",
      detail: "在原图右侧创建承接视觉反推结果的 text 节点，并绑定原图 reference。",
      actionType: "patch",
      patches: [reverseNodePatch, ...reverseLinkPatches],
    }),
    ...(reverseToolCall
      ? [
          makeExecutionStep({
            stepId: reverseExecutionStepId ?? createId("agent_step"),
            kind: "tool_call",
            title: "执行视觉反推",
            detail: "调用现有视觉反推能力，把结果写回新的 text 节点。",
            actionType: "tool_call",
            dependsOn: [reversePromptStepId],
            toolCalls: [reverseToolCall],
          }),
        ]
      : []),
    makeExecutionStep({
      stepId: variantCreateStepId,
      kind: "patch",
      title: "创建图片变体节点",
      detail: `创建 ${variantCount} 个 image 变体节点，并同时引用原图和反推 prompt。`,
      actionType: "patch",
      dependsOn: reverseExecutionStepId ? [reversePromptStepId, reverseExecutionStepId] : [reversePromptStepId],
      patches: variantPatches,
    }),
  ];

  variantToolCalls.forEach((toolCall, index) => {
    executionSteps.push(
      makeExecutionStep({
        stepId: toolStepIds[index],
        kind: "tool_call",
        title: `生成图片变体 ${index + 1}`,
        detail: "调用现有图片生成能力，并把结果写回对应 image 节点。",
        actionType: "tool_call",
        dependsOn: [variantCreateStepId],
        toolCalls: [toolCall],
      })
    );
  });

  return {
    source: TEMPLATE_PLAN_SOURCE,
    templateId: template.templateId,
    templateName: template.name,
    templateParams: params,
    intent: template.intent,
    summary: createTemplateSummary(template.templateId, params),
    previewSummary: createTemplatePreviewSummary(template.templateId, params),
    recommendedNextActions: template.recommendedNextActions,
    estimatedNodeCount: 1 + variantCount,
    estimatedToolCallCount: (reverseToolCall ? 1 : 0) + variantToolCalls.length,
    steps: [
      makePlanStep("analysis", "确认图生图输入", `会基于当前原图继续做 ${variantCount} 个变体方向探索。`),
      makePlanStep("planning", "规划反推与变体链路", `先创建反推 prompt，再创建 ${variantCount} 个 image 变体节点。`),
      makePlanStep(
        "tool_call",
        "执行视觉反推与出图",
        [
          params.shouldRunVisualReverse ? "会尝试执行视觉反推" : "跳过视觉反推",
          params.shouldRunImageGeneration ? `会继续生成 ${variantCount} 张变体图` : "只搭建流程，不自动出图",
        ].join("，")
      ),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    executionSteps,
    requiresConfirmation: false,
  } satisfies WorkflowAgentPlan;
}

function buildEcommerceTemplatePlan(
  template: WorkflowAgentTemplate,
  context: AgentCanvasContext,
  rawParams?: WorkflowAgentTemplateParams | null
) {
  const params = sanitizeWorkflowAgentTemplateParams(template.templateId, rawParams);
  const directionCount = params.variantCount ?? DEFAULT_ECOMMERCE_DIRECTION_COUNT;
  const basePosition = buildNodePosition(context, 0, 0);
  const sellingPointNodeId = createId("agent_text");
  const mainPromptNodeId = createId("agent_text");
  const directionNodeIds = Array.from({ length: directionCount }, () => createId("agent_image"));

  const patches: AgentPatch[] = [
    {
      op: "create_node",
      nodeId: sellingPointNodeId,
      nodeKind: "text",
      position: { x: basePosition.x, y: basePosition.y },
      node: {
        title: "商品卖点提炼",
        eyebrow: "文本",
        prompt: `围绕“${params.productType}”梳理卖点、人群、购买理由与使用场景，重点突出：${params.sellingPoints}。`,
        mode: "script",
        status: "ready",
      },
    },
    {
      op: "create_node",
      nodeId: mainPromptNodeId,
      nodeKind: "text",
      position: { x: basePosition.x + 340, y: basePosition.y },
      node: {
        title: "主图 prompt",
        eyebrow: "文本",
        prompt: `把“${params.productType}”的卖点整理成适合电商主图生成的 prompt，视觉风格为“${params.visualStyle}”，重点突出：${params.sellingPoints}。`,
        mode: "script",
        status: "ready",
      },
    },
    {
      op: "create_edge",
      sourceNodeId: sellingPointNodeId,
      targetNodeId: mainPromptNodeId,
    },
    {
      op: "add_node_reference",
      nodeId: mainPromptNodeId,
      sourceNodeId: sellingPointNodeId,
    },
  ];

  const imageColumnX = basePosition.x + 720;
  directionNodeIds.forEach((nodeId, index) => {
    const label = DIRECTION_LABELS[index] ?? String(index + 1);
    patches.push(
      {
        op: "create_node",
        nodeId,
        nodeKind: "image",
        position: {
          x: imageColumnX,
          y: basePosition.y - 120 + index * 180,
        },
        node: {
          title: `主图方向 ${label}`,
          eyebrow: "图片",
          prompt: `为“${params.productType}”生成主图方向 ${label}，强调“${params.sellingPoints}”，整体风格为“${params.visualStyle}”。`,
          model: "gpt-image-2",
          mode: "generate",
          status: "ready",
        },
      },
      {
        op: "create_edge",
        sourceNodeId: mainPromptNodeId,
        targetNodeId: nodeId,
      },
      {
        op: "add_node_reference",
        nodeId,
        sourceNodeId: mainPromptNodeId,
      }
    );
  });

  return {
    source: TEMPLATE_PLAN_SOURCE,
    templateId: template.templateId,
    templateName: template.name,
    templateParams: params,
    intent: template.intent,
    summary: createTemplateSummary(template.templateId, params),
    previewSummary: createTemplatePreviewSummary(template.templateId, params),
    recommendedNextActions: template.recommendedNextActions,
    estimatedNodeCount: 2 + directionCount,
    estimatedToolCallCount: 0,
    steps: [
      makePlanStep("analysis", "识别电商主图目标", `围绕“${params.productType}”突出“${params.sellingPoints}”。`),
      makePlanStep("planning", "规划卖点与主图节点", `会创建 2 个 text 节点和 ${directionCount} 个主图方向节点。`),
      makePlanStep("patch", "生成主图流程结构", "创建卖点、prompt 与 A/B/C 主图方向节点，方便继续出图。"),
    ],
    actions: [],
    patches,
    toolCalls: [],
    requiresConfirmation: false,
  } satisfies WorkflowAgentPlan;
}

export function buildWorkflowAgentTemplatePlan(
  templateId: WorkflowAgentTemplateId,
  context: AgentCanvasContext,
  options?: {
    rawMessage?: string;
    params?: WorkflowAgentTemplateParams | null;
  }
): WorkflowAgentPlan | null {
  const template = getWorkflowAgentTemplate(templateId);
  if (!template) return null;

  const inferredParams = options?.rawMessage
    ? extractWorkflowAgentTemplateParamsFromMessage(templateId, options.rawMessage)
    : undefined;
  const mergedParams = {
    ...template.defaultParams,
    ...inferredParams,
    ...(options?.params ?? {}),
  } satisfies WorkflowAgentTemplateParams;
  const validation = validateTemplateInputs({
    template,
    canvasContext: context,
  });

  if (!validation.ok) {
    return buildTemplateValidationFailurePlan(template, validation.reason ?? "模板输入条件不满足。");
  }

  if (templateId === "personal_website_hero_flow") {
    return buildHeroTemplatePlan(template, context, mergedParams);
  }

  if (templateId === "image_variant_exploration_flow") {
    return buildImageVariationTemplatePlan(template, context, validation.usableImage, mergedParams);
  }

  return buildEcommerceTemplatePlan(template, context, mergedParams);
}
