import { NextResponse } from "next/server";
import {
  probeApiSettingsProviderProtocol,
  resolveProviderCredentialForRequest,
} from "@/lib/api-settings-provider-runtime";
import { normalizeApiSettingsProviders, type ApiSettingsProvider } from "@/lib/api-settings-providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};

function readProviderFromBody(body: Record<string, unknown>): ApiSettingsProvider | null {
  const rawProvider = body.provider;
  const rawProviderId =
    typeof body.providerId === "string"
      ? body.providerId.trim()
      : typeof rawProvider === "object" && rawProvider !== null && "id" in rawProvider && typeof rawProvider.id === "string"
        ? rawProvider.id.trim()
        : "";
  if (!rawProviderId) return null;

  return normalizeApiSettingsProviders([rawProvider]).find((provider) => provider.id === rawProviderId) ?? null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const provider = readProviderFromBody(body);
    if (!provider) {
      return NextResponse.json({ ok: false, message: "缺少 API 平台。" }, { status: 400, headers: noStoreHeaders });
    }

    const credential = await resolveProviderCredentialForRequest({
      providerId: provider.id,
      credential:
        typeof body.credential === "object" && body.credential !== null
          ? (body.credential as Record<string, string>)
          : undefined,
    });
    const result = await probeApiSettingsProviderProtocol({ provider, credential });
    return NextResponse.json(result, { status: result.ok ? 200 : 400, headers: noStoreHeaders });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "验证协议失败。" },
      { status: 400, headers: noStoreHeaders }
    );
  }
}
