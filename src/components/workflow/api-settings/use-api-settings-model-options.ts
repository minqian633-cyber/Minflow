"use client";

import { useEffect, useMemo, useState } from "react";
import {
  hasApiSettingsProviderCredentialValue,
  normalizeApiSettingsProviderCredentials,
  type ApiSettingsProviderCredentials,
} from "@/lib/api-settings-credentials";
import type { ApiSettingsTab } from "@/lib/api-settings-defaults";
import { resolveImageGenerationProfile, type ImageGenerationProfileId } from "@/lib/api-settings-image-profiles";
import { normalizeApiSettingsProviders, type ApiSettingsProvider } from "@/lib/api-settings-providers";
import { readApiSettingsForWorkspace } from "./api-settings-client";

export type WorkflowApiModelOption = {
  providerId?: string;
  providerName?: string;
  model: string;
  label: string;
  capability: ApiSettingsTab;
  imageProfileId?: ImageGenerationProfileId;
  supportsImageQuality?: boolean;
};

export type WorkflowApiModelOptions = {
  imageModels: WorkflowApiModelOption[];
  textModels: WorkflowApiModelOption[];
  loaded: boolean;
};

const fallbackImageModels = ["gpt-image-2", "nano banana pro", "nano banana 2"];
const fallbackTextModels = ["全能语言模型G3", "Gemini 3.1 Pro", "品牌文案模型", "短视频脚本模型"];

function createFallbackOptions(capability: ApiSettingsTab): WorkflowApiModelOption[] {
  const models = capability === "image" ? fallbackImageModels : capability === "chat" ? fallbackTextModels : [];
  return models.map((model) => {
    const imageProfile = capability === "image" ? resolveImageGenerationProfile({ model }) : undefined;
    return {
      model,
      label: model,
      capability,
      ...(imageProfile
        ? {
            imageProfileId: imageProfile.id,
            supportsImageQuality: imageProfile.supportsQuality,
          }
        : {}),
    };
  });
}

function isUsableCanvasProvider(provider: ApiSettingsProvider, capability: ApiSettingsTab, credentials: ApiSettingsProviderCredentials) {
  if (provider.enabled === false || provider.id === "minflow") return false;
  if (capability !== "video" && (provider.protocol === "runninghub" || provider.protocol === "jimeng")) return false;
  if (!hasApiSettingsProviderCredentialValue(credentials[provider.id])) return false;
  return provider.modelGroups[capability].length > 0;
}

function createProviderOptions(
  providers: ApiSettingsProvider[],
  capability: ApiSettingsTab,
  credentials: ApiSettingsProviderCredentials
): WorkflowApiModelOption[] {
  return providers.filter((provider) => isUsableCanvasProvider(provider, capability, credentials)).flatMap((provider) =>
    provider.modelGroups[capability].map((model) => {
      const imageProfileId = capability === "image" ? provider.imageModelProfiles[model] : undefined;
      const imageProfile = capability === "image" ? resolveImageGenerationProfile({ model, protocol: provider.protocol, profileId: imageProfileId }) : undefined;
      return {
        providerId: provider.id,
        providerName: provider.name,
        model,
        label: model,
        capability,
        ...(imageProfile
          ? {
              imageProfileId: imageProfile.id,
              supportsImageQuality: imageProfile.supportsQuality,
            }
          : {}),
      };
    })
  );
}

export function createConfiguredApiModelOptions(value: unknown) {
  const source = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const providers = normalizeApiSettingsProviders(source.providers);
  const providerCredentials = normalizeApiSettingsProviderCredentials(
    source.providerCredentials,
    providers.map((provider) => provider.id)
  );
  const imageModels = createProviderOptions(providers, "image", providerCredentials);
  const textModels = createProviderOptions(providers, "chat", providerCredentials);

  return { imageModels, textModels };
}

function createOptionsFromSettings(value: unknown) {
  const { imageModels, textModels } = createConfiguredApiModelOptions(value);
  return {
    imageModels: imageModels.length ? imageModels : createFallbackOptions("image"),
    textModels: textModels.length ? textModels : createFallbackOptions("chat"),
  };
}

export function useApiSettingsModelOptions() {
  const [options, setOptions] = useState<WorkflowApiModelOptions>(() => ({
    imageModels: createFallbackOptions("image"),
    textModels: createFallbackOptions("chat"),
    loaded: false,
  }));

  useEffect(() => {
    let cancelled = false;

    const loadOptions = async () => {
      try {
        const payload = await readApiSettingsForWorkspace();
        if (!cancelled && payload.settings) {
          setOptions({ ...createOptionsFromSettings(payload.settings), loaded: true });
        }
      } catch {
        // Model options are best-effort; the prompt bar keeps its local fallback list.
        if (!cancelled) setOptions((current) => ({ ...current, loaded: true }));
      }
    };

    void loadOptions();

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("studio-api");
      channel.onmessage = (event) => {
        if (event.data?.type === "providers-changed") void loadOptions();
      };
    } catch {
      channel = null;
    }

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "providers-changed") void loadOptions();
    };
    window.addEventListener("message", onMessage);

    return () => {
      cancelled = true;
      channel?.close();
      window.removeEventListener("message", onMessage);
    };
  }, []);

  return useMemo(() => options, [options]);
}
