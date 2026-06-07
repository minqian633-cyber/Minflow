export type ApiSettingsProviderCredential = {
  apiKey: string;
  walletApiKey: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export type ApiSettingsProviderCredentials = Record<string, ApiSettingsProviderCredential>;
export const API_SETTINGS_SAVED_CREDENTIAL_VALUE = "__minflow_saved_provider_credential__";

export function createEmptyApiSettingsProviderCredential(): ApiSettingsProviderCredential {
  return {
    apiKey: "",
    walletApiKey: "",
    accessKeyId: "",
    secretAccessKey: "",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function hasApiSettingsProviderCredentialValue(value: ApiSettingsProviderCredential | undefined) {
  if (!value) return false;
  return Boolean(value.apiKey.trim() || value.walletApiKey.trim() || value.accessKeyId.trim() || value.secretAccessKey.trim());
}

export function isApiSettingsSavedCredentialValue(value: string | undefined) {
  return value === API_SETTINGS_SAVED_CREDENTIAL_VALUE;
}

export function normalizeApiSettingsProviderCredential(value: unknown): ApiSettingsProviderCredential {
  const source = isRecord(value) ? value : {};
  return {
    apiKey: readString(source.apiKey),
    walletApiKey: readString(source.walletApiKey),
    accessKeyId: readString(source.accessKeyId),
    secretAccessKey: readString(source.secretAccessKey),
  };
}

export function normalizeApiSettingsProviderCredentials(value: unknown, allowedProviderIds?: string[]): ApiSettingsProviderCredentials {
  const source = isRecord(value) ? value : {};
  const allowedIds = allowedProviderIds ? new Set(allowedProviderIds) : null;
  const entries = Object.entries(source).flatMap(([providerId, credential]) => {
    const safeProviderId = providerId.trim();
    if (!safeProviderId || (allowedIds && !allowedIds.has(safeProviderId))) return [];
    const normalizedCredential = normalizeApiSettingsProviderCredential(credential);
    return hasApiSettingsProviderCredentialValue(normalizedCredential) ? ([[safeProviderId, normalizedCredential]] as const) : [];
  });

  return Object.fromEntries(entries);
}

export function createPublicApiSettingsProviderCredentials(credentials: ApiSettingsProviderCredentials): ApiSettingsProviderCredentials {
  return Object.fromEntries(
    Object.entries(credentials).flatMap(([providerId, credential]) => {
      if (!hasApiSettingsProviderCredentialValue(credential)) return [];

      return [
        [
          providerId,
          {
            apiKey: credential.apiKey.trim() ? API_SETTINGS_SAVED_CREDENTIAL_VALUE : "",
            walletApiKey: credential.walletApiKey.trim() ? API_SETTINGS_SAVED_CREDENTIAL_VALUE : "",
            accessKeyId: credential.accessKeyId.trim() ? API_SETTINGS_SAVED_CREDENTIAL_VALUE : "",
            secretAccessKey: credential.secretAccessKey.trim() ? API_SETTINGS_SAVED_CREDENTIAL_VALUE : "",
          },
        ],
      ] as const;
    })
  );
}

export function mergePublicApiSettingsProviderCredentialsForWrite(input: {
  incoming: ApiSettingsProviderCredentials;
  existing: ApiSettingsProviderCredentials;
  allowedProviderIds?: string[];
}) {
  const allowedIds = input.allowedProviderIds ? new Set(input.allowedProviderIds) : null;
  const merged: ApiSettingsProviderCredentials = {};

  for (const [providerId, incomingCredential] of Object.entries(input.incoming)) {
    if (allowedIds && !allowedIds.has(providerId)) continue;
    const existingCredential = input.existing[providerId] ?? createEmptyApiSettingsProviderCredential();
    const nextCredential: ApiSettingsProviderCredential = {
      apiKey: isApiSettingsSavedCredentialValue(incomingCredential.apiKey) ? existingCredential.apiKey : incomingCredential.apiKey,
      walletApiKey: isApiSettingsSavedCredentialValue(incomingCredential.walletApiKey) ? existingCredential.walletApiKey : incomingCredential.walletApiKey,
      accessKeyId: isApiSettingsSavedCredentialValue(incomingCredential.accessKeyId) ? existingCredential.accessKeyId : incomingCredential.accessKeyId,
      secretAccessKey: isApiSettingsSavedCredentialValue(incomingCredential.secretAccessKey)
        ? existingCredential.secretAccessKey
        : incomingCredential.secretAccessKey,
    };

    if (hasApiSettingsProviderCredentialValue(nextCredential)) {
      merged[providerId] = nextCredential;
    }
  }

  return merged;
}
