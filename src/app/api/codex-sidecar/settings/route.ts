import { NextResponse } from "next/server";
import {
  readCodexSidecarSettingsFile,
  toPublicCodexSidecarSettings,
  updateCodexSidecarSettingsFile,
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

export async function GET() {
  const settings = await readCodexSidecarSettingsFile();
  return jsonResponse({ settings: toPublicCodexSidecarSettings(settings) });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const runtime = body.runtime && typeof body.runtime === "object" ? (body.runtime as Record<string, unknown>) : undefined;
    const independent = body.independent && typeof body.independent === "object" ? (body.independent as Record<string, unknown>) : undefined;
    const settings = await updateCodexSidecarSettingsFile({
      mode: body.mode,
      runtime: runtime
        ? {
            model: runtime.model,
            reasoningEffort: runtime.reasoningEffort,
            serviceTier: runtime.serviceTier,
          }
        : undefined,
      independent: independent
        ? {
            baseUrl: independent.baseUrl,
            apiKey: independent.apiKey,
            model: independent.model,
            clearApiKey: independent.clearApiKey,
          }
        : undefined,
    });

    return jsonResponse({ settings: toPublicCodexSidecarSettings(settings) });
  } catch {
    return jsonResponse({ error: "保存 Codex 连接设置失败。" }, { status: 500 });
  }
}
