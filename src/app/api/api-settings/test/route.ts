import { NextResponse } from "next/server";
import { isApiSettingsTab } from "@/lib/api-settings-defaults";
import { readApiSettingsFile, resolveApiSettingsModelForTest } from "@/lib/api-settings-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ApiSettingsTestStatus =
  | "success"
  | "missing_config"
  | "unauthorized"
  | "model_not_found"
  | "timeout"
  | "network_error"
  | "unsupported"
  | "unknown_error";

type ApiSettingsTestResult = {
  ok: boolean;
  status: ApiSettingsTestStatus;
  message: string;
};

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};
const TEST_TIMEOUT_MS = 10_000;
const TEST_CHAT_MAX_TOKENS = 8;

function jsonResult(result: ApiSettingsTestResult, init?: ResponseInit) {
  return NextResponse.json(result, {
    ...init,
    headers: {
      ...noStoreHeaders,
      ...init?.headers,
    },
  });
}

function buildEndpoint(baseUrl: string, path: string) {
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

function usesMaxCompletionTokens(modelId: string) {
  return modelId.trim().toLowerCase().startsWith("gpt-5");
}

function buildChatProbePayload(input: { modelId: string }) {
  const payload: Record<string, unknown> = {
    model: input.modelId,
    messages: [{ role: "user", content: "ping" }],
  };
  if (usesMaxCompletionTokens(input.modelId)) {
    payload.max_completion_tokens = TEST_CHAT_MAX_TOKENS;
  } else {
    payload.max_tokens = TEST_CHAT_MAX_TOKENS;
  }

  return payload;
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function mapUpstreamFailure(status: number, fallback: ApiSettingsTestStatus = "unknown_error"): ApiSettingsTestResult {
  if (status === 401 || status === 403) {
    return { ok: false, status: "unauthorized", message: "API Key 无效或没有权限。" };
  }

  if (status === 404) {
    return { ok: false, status: "model_not_found", message: "模型不存在或当前通道不可用。" };
  }

  return { ok: false, status: fallback, message: "连接测试失败，请检查 API 地址、Key 和模型 ID。" };
}

async function fetchWithTimeout(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function testChatConnection(input: { baseUrl: string; apiKey: string; modelId: string }): Promise<ApiSettingsTestResult> {
  try {
    const response = await fetchWithTimeout(buildEndpoint(input.baseUrl, "/v1/chat/completions"), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildChatProbePayload({ modelId: input.modelId })),
    });

    if (response.ok) {
      return { ok: true, status: "success", message: "连接成功。" };
    }

    return mapUpstreamFailure(response.status);
  } catch (error) {
    if (isAbortError(error)) {
      return { ok: false, status: "timeout", message: "连接超时，请检查 API 地址或网络。" };
    }

    return { ok: false, status: "network_error", message: "无法连接到 API 地址，请检查网络或 Base URL。" };
  }
}

async function testImageConnection(input: { baseUrl: string; apiKey: string; modelId: string }): Promise<ApiSettingsTestResult> {
  try {
    const response = await fetchWithTimeout(buildEndpoint(input.baseUrl, "/v1/models"), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
      },
    });

    if (response.status === 404 || response.status === 405) {
      return { ok: false, status: "unsupported", message: "当前服务不支持轻量模型探测，请使用实际生图功能验证。" };
    }

    if (!response.ok) {
      return mapUpstreamFailure(response.status, "unsupported");
    }

    const payload = (await response.json().catch(() => null)) as { data?: Array<{ id?: unknown }> } | null;
    const modelIds = Array.isArray(payload?.data)
      ? payload.data.flatMap((item) => (typeof item.id === "string" ? [item.id] : []))
      : [];

    if (modelIds.length > 0 && !modelIds.includes(input.modelId)) {
      return { ok: false, status: "model_not_found", message: "模型列表中没有找到当前模型 ID。" };
    }

    return { ok: true, status: "success", message: "连接成功。" };
  } catch (error) {
    if (isAbortError(error)) {
      return { ok: false, status: "timeout", message: "连接超时，请检查 API 地址或网络。" };
    }

    return { ok: false, status: "network_error", message: "无法连接到 API 地址，请检查网络或 Base URL。" };
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const tab = body.tab;
    const modelConfigId = typeof body.modelConfigId === "string" ? body.modelConfigId.trim() : "";

    if (!isApiSettingsTab(tab) || !modelConfigId) {
      return jsonResult(
        { ok: false, status: "missing_config", message: "缺少模型类型或模型配置 ID。" },
        { status: 400 }
      );
    }

    const { settings } = await readApiSettingsFile();
    const resolved = resolveApiSettingsModelForTest({ settings, tab, modelConfigId });

    if (!resolved.baseUrl || !resolved.apiKey || !resolved.modelId) {
      return jsonResult({
        ok: false,
        status: "missing_config",
        message: "缺少 API 地址、API Key 或模型 ID。",
      });
    }

    if (tab === "chat") {
      return jsonResult(await testChatConnection(resolved));
    }

    if (tab === "image") {
      return jsonResult(await testImageConnection(resolved));
    }

    return jsonResult({
      ok: false,
      status: "unsupported",
      message: "Video 模型连接测试暂未实现。",
    });
  } catch {
    return jsonResult(
      { ok: false, status: "unknown_error", message: "连接测试失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
