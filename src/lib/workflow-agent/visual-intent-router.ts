import { getComflyConfig, runReasoning } from "@/lib/comfly";
import { parseVisualIntentDecision } from "./visual-intent-schemas";
import type {
  RouteVisualIntentInput,
  VisualIntentContextPack,
  VisualIntentDecision,
} from "./visual-intent-types";

const VISUAL_INTENT_ROUTER_SYSTEM_PROMPT = [
  "你是 Minflow Agent 的 GPT-5.5 Visual Intent Router。",
  "你只负责理解用户是否在提出图片相关需求，并把意图分派为固定 JSON。",
  "你不是执行器，不是 Planner，不能输出自由步骤，不能输出 patch，不能输出 tool call，不能安排多次工具调用。",
  "如果请求涉及图片修改、图片参考、图1/图2、上一张、选中图、视觉风格、材质、构图、元素替换、背景调整，一律优先归为 visual。",
  "当前系统没有真正的 in-place image edit，也没有 mask 局部编辑。局部修改不是 unsupported，应该转换为 visual_brief_controlled_regenerate，除非缺少必要图片引用。",
  "如果用户说“只改托盘/改背景/换材质/把 A 换成 B”，理解为受控重生成：新建一张 image 节点，保留不变内容，只改变指定元素。",
  "如果是普通聊天、非视觉任务或项目问题，输出 normal_chat 或 normal_planner，不要误判为 VisualBrief。",
  "如果图1/图2指代不清楚，或必须知道哪张图但上下文没有对应图片，返回 ask_clarify。",
  "输出 JSON only，不要 markdown，不要解释。",
  "JSON schema:",
  JSON.stringify(
    {
      domain: "visual | canvas | chat | project | ambiguous | unsupported",
      intent:
        "visual_new | visual_regenerate | visual_controlled_regenerate | visual_element_replace | visual_element_adjustment | visual_style_reference | visual_layout_reference | canvas_node_operation | normal_chat | ask_clarify | unsupported",
      executionMode:
        "visual_brief_generate | visual_brief_regenerate | visual_brief_controlled_regenerate | canvas_operation | normal_planner | normal_chat | ask_clarify | unsupported",
      targetRefs: [
        {
          label: "图1",
          nodeId: "optional-node-id",
          attachmentId: "optional-attachment-id",
          role:
            "edit_target | product_reference | style_reference | layout_reference | material_reference | previous_result | selected_target | unknown",
          reason: "short reason",
        },
      ],
      changeInstructions: ["what should change"],
      preserveInstructions: ["what must stay unchanged"],
      materialInstructions: ["material/color constraints"],
      negativeInstructions: ["what must not happen"],
      requiresClarification: {
        question: "clarifying question",
        reason: "why clarification is needed",
      },
      confidence: 0.9,
      reason: "short routing reason",
    },
    null,
    2
  ),
].join("\n");

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("VisualIntentRouter returned an empty response.");

  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("VisualIntentRouter did not return valid JSON.");
    }
    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

function getVisualIntentReasoningModel() {
  return process.env.COMFLY_VISUAL_INTENT_MODEL?.trim() || getComflyConfig().reasoningModel;
}

function compactContextPack(contextPack: VisualIntentContextPack) {
  return {
    ...contextPack,
    recentVisualBriefTasks: contextPack.recentVisualBriefTasks.slice(-5).map((task) => ({
      taskId: task.taskId,
      intent: task.intent,
      status: task.status,
      originalUserMessage: task.originalUserMessage.slice(0, 800),
      finalImagePrompt: task.finalImagePrompt?.slice(0, 800),
      sourceReferenceNodeIds: task.sourceReferenceNodeIds,
      generatedNodeIds: task.generatedNodeIds,
      primaryGeneratedNodeId: task.primaryGeneratedNodeId,
      createdAt: task.createdAt,
    })),
    recentAgentMessages: contextPack.recentAgentMessages.slice(-8).map((message) => ({
      ...message,
      summary: message.summary?.slice(0, 500),
      taskRefs: message.taskRefs?.slice(-2),
    })),
  };
}

function normalizeVisualIntentDecision(decision: VisualIntentDecision): VisualIntentDecision {
  if (decision.intent === "visual_element_replace" || decision.intent === "visual_element_adjustment") {
    return {
      ...decision,
      domain: "visual",
      executionMode: "visual_brief_controlled_regenerate",
    };
  }

  return decision;
}

export async function routeVisualIntent(input: RouteVisualIntentInput): Promise<VisualIntentDecision> {
  const result = await runReasoning({
    model: getVisualIntentReasoningModel(),
    messages: [
      {
        role: "system",
        content: VISUAL_INTENT_ROUTER_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              "User message:",
              input.userMessage,
              "",
              "Context pack JSON:",
              JSON.stringify(compactContextPack(input.contextPack), null, 2),
              "",
              "Current message image order:",
              input.referenceImages
                .map((image) => `${image.label}: nodeId=${image.nodeId}, order=${image.order}`)
                .join("\n") || "No message images.",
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

  return normalizeVisualIntentDecision(parseVisualIntentDecision(extractJsonObject(result.content)));
}
