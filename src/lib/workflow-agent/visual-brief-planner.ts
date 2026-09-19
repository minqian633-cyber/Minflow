import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import {
  clampVisualBriefPrompt,
  parseVisualBriefPlan,
} from "./visual-brief-schemas";
import type {
  VisualBriefPlan,
  VisualBriefReferenceImage,
  VisualBriefReferenceRole,
  VisualBriefReferenceRolePlan,
} from "./visual-brief-types";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";

type PlanVisualBriefInput = {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  referenceImages: VisualBriefReferenceImage[];
};

const VISUAL_BRIEF_SYSTEM_PROMPT = [
  "你是 Minflow 无限画布中的 Visual Brief Planner。",
  "你的任务不是聊天建议，也不是出图，而是把用户的自然语言图像需求和多张参考图转成可执行的图像生成 brief。",
  "必须判断每张参考图的角色：product_reference、layout_reference、scene_reference、style_reference、position_marker_reference、edit_target。",
  "必须优先保护产品主体：如果某张图是产品参考，finalImagePrompt 必须写清它是唯一产品外观参考，保留造型、比例、材质、颜色和关键结构，不要重新设计产品。",
  "如果其他参考图只用于构图、场景或风格，必须写清不要参考其中的产品外观。",
  "模糊表达要自动补全成具体约束，尤其是电商白底图、上方留白、竖版海报、主体居中/下移、景深虚化、去文字/去标注、添加道具和指定位置。",
  "当用户说“不要文字”“不要标注”“去文字”或“去标注”时，默认指不要额外文案、数字、尺寸线、说明文字、标注、箭头和水印；除非用户明确要求去掉产品 logo、品牌名或包装文字，否则必须保留产品本身的 logo、品牌名、包装文字和原有图案。",
  "如果看到红圈、箭头、手绘标注或位置说明，优先判定为 position_marker_reference，并在 finalImagePrompt 写清标注是精确位置参考，不是普通风格参考。",
  "只输出 JSON，不要 markdown，不要解释。",
  "JSON schema:",
  JSON.stringify(
    {
      intent: "generate_image | layout_transfer | scene_transfer | style_transfer | add_elements | remove_elements",
      referenceRoles: [
        {
          imageId: "图1",
          nodeId: "node-id",
          order: 0,
          role: "product_reference",
          roleDescription: "产品主体参考，严格保留产品外观。",
          mustPreserve: ["shape", "material", "color", "proportion", "key structure"],
          mustNotCopy: [],
        },
      ],
      mustPreserve: [],
      mustChange: [],
      compositionRequirements: [],
      sceneRequirements: [],
      styleRequirements: [],
      negativeConstraints: [],
      finalImagePrompt: "最终发送给图像生成模型的完整中文 prompt。",
    },
    null,
    2
  ),
].join("\n");

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("VisualBriefPlanner returned an empty response.");

  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("VisualBriefPlanner did not return valid JSON.");
    }
    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/\s+/g, "");
}

function detectRoleFromMessage(message: string, label: string, order: number): VisualBriefReferenceRole {
  const normalized = normalizeText(message);
  const indexLabel = `图${order}`;
  const candidates = [label, indexLabel].filter(Boolean);
  const mentions = (words: string[]) =>
    candidates.some((candidate) => words.some((word) => normalized.includes(`${candidate}${word}`) || normalized.includes(`${word}${candidate}`)));

  if (mentions(["产品", "商品", "主体", "白底图"])) return "product_reference";
  if (mentions(["标注", "红圈", "箭头", "位置", "画线", "圈出"])) return "position_marker_reference";
  if (mentions(["构图", "摆放", "布局", "排版", "角度", "镜头"])) return "layout_reference";
  if (mentions(["场景", "背景", "环境", "空间", "台面", "浴室"])) return "scene_reference";
  if (mentions(["风格", "效果", "质感", "色调", "光影", "氛围"])) return "style_reference";
  if (mentions(["目标", "原图", "修改", "这张图"])) return "edit_target";
  return order === 1 ? "product_reference" : "style_reference";
}

function roleDescription(role: VisualBriefReferenceRole, label: string) {
  if (role === "product_reference") return `${label} 是产品主体参考，严格保留产品外观、结构、材质、颜色和比例。`;
  if (role === "layout_reference") return `${label} 是构图、摆放和镜头角度参考，只参考布局，不参考其中产品造型。`;
  if (role === "scene_reference") return `${label} 是场景和环境参考，只参考空间、背景和道具关系，不替换主体产品。`;
  if (role === "style_reference") return `${label} 是整体风格参考，只参考色调、光影、氛围和质感。`;
  if (role === "position_marker_reference") return `${label} 是精确位置标注参考，红圈、箭头或标注位置不是普通风格参考。`;
  return `${label} 是当前需要修改或延展的目标图。`;
}

function createReferenceRoleFromImage(image: VisualBriefReferenceImage, role: VisualBriefReferenceRole): VisualBriefReferenceRolePlan {
  return {
    imageId: image.label || `图${image.order}`,
    nodeId: image.nodeId,
    order: image.order,
    role,
    roleDescription: roleDescription(role, image.label || `图${image.order}`),
    mustPreserve:
      role === "product_reference"
        ? ["产品造型", "产品比例", "产品材质", "产品颜色", "关键结构", "logo 或产品图案"]
        : [],
    mustNotCopy:
      role === "layout_reference" || role === "scene_reference" || role === "style_reference"
        ? ["不要复制该参考图中的产品外观", "不要把该图的产品造型套到主体产品上"]
        : [],
  };
}

function buildRolePromptLines(referenceRoles: VisualBriefReferenceRolePlan[]) {
  return referenceRoles.map((role) => {
    const preserve = role.mustPreserve.length ? ` 必须保留：${role.mustPreserve.join("、")}。` : "";
    const mustNotCopy = role.mustNotCopy.length ? ` 禁止：${role.mustNotCopy.join("、")}。` : "";
    return `- ${role.imageId}：${role.roleDescription}${preserve}${mustNotCopy}`;
  });
}

function hasProductReference(referenceRoles: VisualBriefReferenceRolePlan[]) {
  return referenceRoles.some((role) => role.role === "product_reference");
}

function appendUnique(items: string[], value: string) {
  return items.includes(value) ? items : [...items, value];
}

function userRequestsNoExtraText(message: string) {
  const normalized = normalizeText(message);
  return [
    "不要文字",
    "不要文本",
    "不要文案",
    "不要标注",
    "不要标签",
    "去文字",
    "去文本",
    "去文案",
    "去标注",
    "去标签",
    "无文字",
    "无文本",
    "无标注",
    "无标签",
  ].some((keyword) => normalized.includes(keyword));
}

function userExplicitlyRequestsProductTextRemoval(message: string) {
  const normalized = normalizeText(message);
  const removeWords = ["去掉", "去除", "移除", "删除", "抹掉", "不要", "不显示"];
  const productTextWords = [
    "logo",
    "品牌",
    "商标",
    "包装文字",
    "包装文案",
    "产品文字",
    "产品文案",
    "产品上的文字",
    "产品本身文字",
    "产品图案",
    "正面文字",
  ];

  return removeWords.some((removeWord) =>
    productTextWords.some(
      (productTextWord) =>
        normalized.includes(`${removeWord}${productTextWord}`) ||
        normalized.includes(`${productTextWord}${removeWord}`)
    )
  );
}

function buildNoExtraTextProtectionText(userMessage: string, referenceRoles: VisualBriefReferenceRolePlan[]) {
  if (!hasProductReference(referenceRoles)) return "";
  if (!userRequestsNoExtraText(userMessage) || userExplicitlyRequestsProductTextRemoval(userMessage)) return "";

  return "用户说“不要文字/不要标注”时，默认只禁止额外文案、数字、尺寸线、说明文字、标注、箭头和水印；除非用户明确要求去掉，否则必须保留产品本身的 logo、品牌名、包装文字和原有图案。";
}

function buildProductProtectionText(referenceRoles: VisualBriefReferenceRolePlan[]) {
  const product = referenceRoles.find((role) => role.role === "product_reference");
  if (!product) return "";

  const otherRefs = referenceRoles
    .filter((role) => role.order !== product.order)
    .map((role) => role.imageId)
    .join("、");
  return [
    `${product.imageId}作为唯一产品外观参考，必须保留产品造型、比例、材质、颜色、关键结构和 logo 或产品图案。`,
    otherRefs ? `${otherRefs}只参考其对应的构图、场景、风格或位置说明，不参考其中的产品外观。` : "",
    "不要重新设计产品，不要改变产品结构，不要把其他参考图里的产品造型套到主体产品上。",
  ]
    .filter(Boolean)
    .join("\n");
}

function ensurePromptContainsReferenceRoles(plan: VisualBriefPlan, userMessage: string) {
  const roleBlock = ["参考图角色分工：", ...buildRolePromptLines(plan.referenceRoles)].join("\n");
  const productProtection = buildProductProtectionText(plan.referenceRoles);
  const noExtraTextProtection = buildNoExtraTextProtectionText(userMessage, plan.referenceRoles);
  const existingPrompt = plan.finalImagePrompt.trim();
  const needsRoleBlock = !existingPrompt.includes("参考图角色");
  const needsProductProtection =
    hasProductReference(plan.referenceRoles) &&
    (!existingPrompt.includes("唯一产品外观参考") || !existingPrompt.includes("不要重新设计产品"));
  const needsNoExtraTextProtection =
    Boolean(noExtraTextProtection) && !existingPrompt.includes("默认只禁止额外文案");

  const sections = [
    needsRoleBlock ? roleBlock : "",
    needsProductProtection ? productProtection : "",
    needsNoExtraTextProtection ? noExtraTextProtection : "",
    existingPrompt,
  ].filter((section) => section.trim().length > 0);
  const mustPreserve = noExtraTextProtection
    ? appendUnique(plan.mustPreserve, "产品本身的 logo、品牌名、包装文字和原有图案")
    : plan.mustPreserve;
  const negativeConstraints = noExtraTextProtection
    ? appendUnique(plan.negativeConstraints, "不要添加额外文案、数字、尺寸线、说明文字、标注、箭头或水印")
    : plan.negativeConstraints;

  return {
    ...plan,
    mustPreserve,
    negativeConstraints,
    finalImagePrompt: clampVisualBriefPrompt(sections.join("\n\n")),
  };
}

function completeReferenceRoles(plan: VisualBriefPlan, referenceImages: VisualBriefReferenceImage[], userMessage: string) {
  const rolesByNodeId = new Map(plan.referenceRoles.map((role) => [role.nodeId, role]));
  const referenceRoles = referenceImages.map((image) => {
    const existing = rolesByNodeId.get(image.nodeId);
    if (existing) {
      return {
        ...existing,
        imageId: existing.imageId || image.label || `图${image.order}`,
        order: image.order,
        nodeId: image.nodeId,
      };
    }
    return createReferenceRoleFromImage(image, detectRoleFromMessage(userMessage, image.label, image.order));
  });

  return {
    ...plan,
    referenceRoles,
  };
}

function buildFallbackVisualBriefPlan(input: PlanVisualBriefInput): VisualBriefPlan {
  const referenceRoles = input.referenceImages.map((image) =>
    createReferenceRoleFromImage(image, detectRoleFromMessage(input.userMessage, image.label, image.order))
  );
  const productProtection = buildProductProtectionText(referenceRoles);
  const markerText = referenceRoles.some((role) => role.role === "position_marker_reference")
    ? "标注位置是精确位置参考，不是普通风格参考；新增或移动元素必须贴近用户标注的位置、边缘和透视关系。"
    : "";
  const finalImagePrompt = clampVisualBriefPrompt(
    [
      "请根据以下参考图角色生成一张新的电商视觉图。",
      ...buildRolePromptLines(referenceRoles),
      productProtection,
      markerText,
      `用户需求：${input.userMessage}`,
      buildNoExtraTextProtectionText(input.userMessage, referenceRoles),
      "画面中不要出现无关文字、数字、水印、尺寸线或标注，除非用户明确要求保留。",
    ]
      .filter(Boolean)
      .join("\n")
  );

  return {
    intent: "generate_image",
    referenceRoles,
    mustPreserve: hasProductReference(referenceRoles)
      ? ["产品造型", "产品比例", "产品材质", "产品颜色", "关键结构"]
      : [],
    mustChange: [],
    compositionRequirements: [],
    sceneRequirements: [],
    styleRequirements: [],
    negativeConstraints: ["不要重新设计产品", "不要添加无关文字、数字、水印、尺寸线或标注"],
    finalImagePrompt,
  };
}

function normalizePlanForReferences(plan: VisualBriefPlan, input: PlanVisualBriefInput) {
  return ensurePromptContainsReferenceRoles(completeReferenceRoles(plan, input.referenceImages, input.userMessage), input.userMessage);
}

function getVisionReasoningModel() {
  return undefined;
}

export async function planVisualBrief(input: PlanVisualBriefInput): Promise<VisualBriefPlan> {
  if (input.referenceImages.length === 0) {
    throw new Error("VisualBriefPlanner requires at least one reference image.");
  }

  const referenceList = input.referenceImages
    .map((image) => `- ${image.label || `图${image.order + 1}`}：nodeId=${image.nodeId}，order=${image.order}`)
    .join("\n");
  const result = await runWorkflowAgentReasoning({
    reasoningRunner: input.reasoningRunner,
    model: getVisionReasoningModel(),
    messages: [
      {
        role: "system",
        content: VISUAL_BRIEF_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              "用户需求：",
              input.userMessage,
              "",
              "参考图顺序如下，必须严格保持 order 和 label：",
              referenceList,
              "",
              "请输出结构化 VisualBriefPlan JSON，并确保 finalImagePrompt 可直接发送给图像生成模型。",
            ].join("\n"),
          },
          ...input.referenceImages.flatMap((image) => [
          {
            type: "text" as const,
            text: `${image.label || `图${image.order}`}，nodeId=${image.nodeId}，order=${image.order}`,
          },
            {
              type: "image_url" as const,
              image_url: {
                url: image.imageUrl,
              },
            },
          ]),
        ],
      },
    ],
  });

  try {
    return normalizePlanForReferences(parseVisualBriefPlan(extractJsonObject(result.content)), input);
  } catch {
    return normalizePlanForReferences(buildFallbackVisualBriefPlan(input), input);
  }
}
