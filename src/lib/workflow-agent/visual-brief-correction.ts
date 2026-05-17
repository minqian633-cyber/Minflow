import { clampVisualBriefPrompt } from "./visual-brief-schemas";
import type { WorkflowVisualBriefMetadata } from "./visual-brief-types";

type BuildVisualBriefCorrectionPromptInput = {
  baseVisualBrief: WorkflowVisualBriefMetadata;
  userFeedback: string;
};

function normalizeFeedback(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function formatList(title: string, values: string[]) {
  if (values.length === 0) return "";
  return `${title}\n${values.map((value) => `- ${value}`).join("\n")}`;
}

function buildReferenceRoleSummary(baseVisualBrief: WorkflowVisualBriefMetadata) {
  if (baseVisualBrief.referenceRoles.length === 0) return "";

  return [
    "上一轮参考图角色分工必须继续保持：",
    ...baseVisualBrief.referenceRoles
      .slice()
      .sort((left, right) => left.order - right.order)
      .map((role) => `- 图${role.order}：${role.role}。${role.roleDescription}`),
  ].join("\n");
}

function buildFeedbackConstraints(userFeedback: string) {
  const normalized = normalizeFeedback(userFeedback);
  const constraints: string[] = [];

  if (
    ["产品变形", "造型变了", "杯子变了", "产品变了", "形状变了", "主体变形", "变形"].some((keyword) =>
      normalized.includes(keyword)
    )
  ) {
    constraints.push(
      "必须严格保持产品参考图中的原始产品造型、比例、材质、颜色和关键结构。",
      "不要重新设计产品，不要改变杯口、杯身、杯底、把手或无把手结构。",
      "其他参考图只参考构图、场景或风格，不参考其中的产品外观。"
    );
  }

  if (["背景不是纯白", "不够白", "纯白", "白底", "背景不白"].some((keyword) => normalized.includes(keyword))) {
    constraints.push(
      "背景必须是纯白色，不要米白、暖灰、渐变、生活方式场景、环境阴影、文字、数字、尺寸线或说明标注。",
      "除非用户明确要求，不要移除产品本身的 logo、品牌名、包装文字或原有图案。"
    );
  }

  if (["角度不像", "视角不像", "透视不像", "角度不对"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("更严格匹配布局/角度参考图的镜头角度、视角高度、透视关系和产品朝向。");
  }

  if (["摆放不像", "构图不像", "摆放不对", "构图不对", "位置关系不对"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("更严格匹配布局参考图的产品位置、数量关系、间距、前后层次和画面结构。");
  }

  if (["主体偏右", "偏右"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("修正主体位置，避免主体偏右，主体应更靠近画面中心或用户指定区域。");
  }

  if (["主体偏左", "偏左"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("修正主体位置，避免主体偏左，主体应更靠近画面中心或用户指定区域。");
  }

  if (["不居中", "没居中", "沒有居中"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("主体需要保持视觉居中，左右留白和画面重心要平衡。");
  }

  if (["上方留白不够", "顶部留白不够", "留白不够", "上面太满", "顶部太满"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("上方保留更大面积干净留白，约占画面 30%-40%，顶部不要放产品、手部、文字或杂物。");
  }

  if (["重新生成", "再来一版", "重做", "重新", "再做", "retry", "regenerate", "again"].some((keyword) => normalized.includes(keyword))) {
    constraints.push("基于上一轮 brief 重新生成一版，保持原始参考图和全部关键约束，不要沿用上一轮失败结果的错误。");
  }

  if (constraints.length === 0) {
    constraints.push("根据用户反馈补强上一轮 brief 中对应的约束，保持原始参考图和产品保护规则不变。");
  }

  return Array.from(new Set(constraints));
}

export function buildVisualBriefCorrectionPrompt(input: BuildVisualBriefCorrectionPromptInput) {
  const baseVisualBrief = input.baseVisualBrief;
  const feedbackConstraints = buildFeedbackConstraints(input.userFeedback);
  const roleSummary = buildReferenceRoleSummary(baseVisualBrief);
  const mustPreserve = formatList("上一轮 mustPreserve 必须继续保留：", baseVisualBrief.mustPreserve);
  const negativeConstraints = formatList("上一轮 negativeConstraints 必须继续遵守：", baseVisualBrief.negativeConstraints);
  const strengthenedPrompt = clampVisualBriefPrompt(
    [
      "这是基于上一轮 VisualBrief 的反馈修正版生成。请新建生成，不要编辑上一轮生成失败的成品图，也不要把上一轮成品图作为 reference image 或 edit_target。",
      "必须继续使用上一轮保存的原始参考图，按原始顺序理解图1、图2、图3等参考图角色。",
      roleSummary,
      "上一轮 finalImagePrompt：",
      baseVisualBrief.finalImagePrompt,
      mustPreserve,
      negativeConstraints,
      "本轮用户反馈：",
      input.userFeedback,
      "本次必须加强：",
      feedbackConstraints.map((constraint) => `- ${constraint}`).join("\n"),
    ]
      .filter(Boolean)
      .join("\n\n")
  );

  return {
    strengthenedPrompt,
    feedbackConstraints,
  };
}
