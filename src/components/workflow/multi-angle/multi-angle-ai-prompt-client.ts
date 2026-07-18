import {
  runAiReasonForWorkflow,
  type AiReasonClientResult,
  type AiReasonRequestInput,
} from "../ai-runtime/ai-reason-client";
import {
  buildMultiAngleAiPromptTask,
  parseMultiAngleAiPromptResponse,
  type MultiAngleAiPromptTask,
} from "./multi-angle-ai-prompt";
import type { MultiAngleCameraStateInput, MultiAnglePresetId } from "./multi-angle-types";

type MultiAngleAiReasonRequest = (
  input: AiReasonRequestInput
) => Promise<AiReasonClientResult>;

export type MultiAngleAiPromptClientInput = {
  sourceImageUrl: string;
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
  userPrompt?: string;
  model: string;
  providerId?: string;
  modelConfigId?: string;
  mock?: boolean;
};

export type MultiAngleAiPromptClientOptions = {
  requestReason?: MultiAngleAiReasonRequest;
  resolveSourceImageUrl?: (sourceImageUrl: string) => Promise<string>;
};

export type MultiAngleAiPromptClientResult = {
  aiPrompt: string;
  basisKey: string;
  task: MultiAngleAiPromptTask;
};

function normalizeRequiredString(value: unknown, errorMessage: string) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new Error(errorMessage);
  return normalized;
}

function normalizeOptionalString(value: unknown) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || undefined;
}

function readReasonResponseText(result: AiReasonClientResult) {
  if (typeof result.payload.text === "string" && result.payload.text.trim()) {
    return result.payload.text;
  }
  if (typeof result.payload.content === "string" && result.payload.content.trim()) {
    return result.payload.content;
  }
  return "";
}

export async function requestMultiAngleAiPrompt(
  input: MultiAngleAiPromptClientInput,
  options: MultiAngleAiPromptClientOptions = {}
): Promise<MultiAngleAiPromptClientResult> {
  const originalSourceImageUrl = normalizeRequiredString(
    input.sourceImageUrl,
    "AI 提示词生成缺少原图。"
  );
  const sourceImageUrl = options.resolveSourceImageUrl
    ? await options.resolveSourceImageUrl(originalSourceImageUrl)
    : originalSourceImageUrl;
  if (sourceImageUrl.startsWith("blob:")) {
    throw new Error("原图尚未完成可用化，请稍后再试。");
  }

  const model = normalizeRequiredString(input.model, "请选择可用的 Chat 模型。");
  const providerId = normalizeOptionalString(input.providerId);
  const modelConfigId = normalizeOptionalString(input.modelConfigId);
  const task = buildMultiAngleAiPromptTask({
    sourceImageUrl,
    camera: input.camera,
    presetId: input.presetId,
    userPrompt: input.userPrompt,
  });
  const requestReason = options.requestReason ?? runAiReasonForWorkflow;
  const response = await requestReason({
    task: task.task,
    prompt: task.prompt,
    imageUrls: [task.sourceImageUrl],
    model,
    ...(providerId ? { providerId } : {}),
    ...(modelConfigId ? { modelConfigId } : {}),
    ...(input.mock === true ? { mock: true } : {}),
  });

  if (!response.ok) {
    throw new Error("AI 提示词生成失败，请稍后重试。");
  }

  const aiPrompt = parseMultiAngleAiPromptResponse(readReasonResponseText(response));
  if (!aiPrompt) {
    throw new Error("AI 没有返回可用的最终提示词。");
  }

  return {
    aiPrompt,
    basisKey: task.basisKey,
    task,
  };
}
