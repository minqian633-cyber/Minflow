import { NextResponse } from "next/server";
import {
  testAndSaveCodexSidecarIndependentConnection,
  toPublicCodexSidecarSettings,
} from "@/lib/codex-sidecar/codex-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};

function jsonResponse(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      ...noStoreHeaders,
      ...init?.headers,
    },
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { settings, result } = await testAndSaveCodexSidecarIndependentConnection({
      baseUrl: body.baseUrl,
      apiKey: body.apiKey,
      model: body.model,
    });

    return jsonResponse({
      result,
      settings: toPublicCodexSidecarSettings(settings),
    });
  } catch {
    return jsonResponse(
      {
        result: {
          ok: false,
          status: "unknown_error",
          message: "连接测试失败，请稍后重试。",
        },
      },
      { status: 500 }
    );
  }
}
