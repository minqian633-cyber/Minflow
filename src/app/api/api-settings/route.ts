import { NextResponse } from "next/server";
import { readApiSettingsFile, writeApiSettingsFile } from "@/lib/api-settings-store";
import {
  API_SETTINGS_SAVED_CREDENTIAL_VALUE,
  createPublicApiSettingsProviderCredentials,
  isApiSettingsSavedCredentialValue,
  mergePublicApiSettingsProviderCredentialsForWrite,
  normalizeApiSettingsProviderCredentials,
} from "@/lib/api-settings-credentials";
import { normalizeApiSettingsProviders } from "@/lib/api-settings-providers";
import type { ApiSettingsFile } from "@/lib/api-settings-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};

function createPublicApiSettings(settings: Awaited<ReturnType<typeof readApiSettingsFile>>["settings"]) {
  return {
    ...settings,
    global: {
      ...settings.global,
      apiKey: settings.global.apiKey.trim() ? API_SETTINGS_SAVED_CREDENTIAL_VALUE : "",
    },
    models: Object.fromEntries(
      Object.entries(settings.models).map(([tab, models]) => [
        tab,
        Object.fromEntries(
          Object.entries(models).map(([modelId, model]) => [
            modelId,
            {
              ...model,
              apiKey: model.apiKey.trim() ? API_SETTINGS_SAVED_CREDENTIAL_VALUE : "",
            },
          ])
        ),
      ])
    ),
    providerCredentials: createPublicApiSettingsProviderCredentials(settings.providerCredentials),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergePublicLegacyApiKeysForWrite(incoming: Record<string, unknown>, existing: ApiSettingsFile): Record<string, unknown> {
  const global = isRecord(incoming.global) ? { ...incoming.global } : {};
  if (isApiSettingsSavedCredentialValue(typeof global.apiKey === "string" ? global.apiKey : undefined)) {
    global.apiKey = existing.global.apiKey;
  }

  const incomingModels = isRecord(incoming.models) ? incoming.models : {};
  const models = { ...incomingModels };
  for (const tab of ["chat", "image", "video"] as const) {
    const tabModels = isRecord(incomingModels[tab]) ? { ...incomingModels[tab] } : {};
    for (const [modelConfigId, rawModel] of Object.entries(tabModels)) {
      if (!isRecord(rawModel)) continue;
      const model = { ...rawModel };
      if (isApiSettingsSavedCredentialValue(typeof model.apiKey === "string" ? model.apiKey : undefined)) {
        model.apiKey = existing.models[tab][modelConfigId]?.apiKey ?? "";
      }
      tabModels[modelConfigId] = model;
    }
    models[tab] = tabModels;
  }

  return {
    ...incoming,
    global,
    models,
  };
}

export async function GET() {
  try {
    const result = await readApiSettingsFile();

    return NextResponse.json(
      {
        settings: createPublicApiSettings(result.settings),
        ...(result.diagnostic ? { diagnostic: result.diagnostic } : {}),
      },
      { headers: noStoreHeaders }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to read API settings." },
      { status: 500, headers: noStoreHeaders }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const incoming = body.settings ?? body;
    const current = await readApiSettingsFile();
    const incomingObject = typeof incoming === "object" && incoming !== null && !Array.isArray(incoming) ? (incoming as Record<string, unknown>) : {};
    const safeIncoming = mergePublicLegacyApiKeysForWrite(incomingObject, current.settings);
    const incomingProviders = normalizeApiSettingsProviders(
      safeIncoming.providers
    );
    const allowedProviderIds = incomingProviders.map((provider) => provider.id);
    const incomingCredentials = normalizeApiSettingsProviderCredentials(
      safeIncoming.providerCredentials,
      allowedProviderIds
    );
    const providerCredentials = mergePublicApiSettingsProviderCredentialsForWrite({
      incoming: incomingCredentials,
      existing: current.settings.providerCredentials,
      allowedProviderIds,
    });
    const settings = await writeApiSettingsFile({
      ...safeIncoming,
      providerCredentials,
    });

    return NextResponse.json({ settings: createPublicApiSettings(settings) }, { headers: noStoreHeaders });
  } catch {
    return NextResponse.json(
      { error: "Failed to save API settings." },
      { status: 400, headers: noStoreHeaders }
    );
  }
}
