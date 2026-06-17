use crate::storage;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::PathBuf;

// API settings commands expose only redacted status. They must never return
// the saved API key strings to the React UI.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialFlags {
    pub has_api_key: bool,
    pub has_wallet_api_key: bool,
    pub has_access_key_id: bool,
    pub has_secret_access_key: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSettingsStatus {
    pub has_base_url: bool,
    pub has_api_key: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCredentialStatus {
    pub provider_id: String,
    pub credential: CredentialFlags,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApiSettingsStatus {
    pub file_path: String,
    pub exists: bool,
    pub updated_at: String,
    pub global: GlobalSettingsStatus,
    pub model_credential_count: usize,
    pub provider_credential_count: usize,
    pub provider_credentials: Vec<ProviderCredentialStatus>,
    pub diagnostic: Option<String>,
}

fn settings_file_path() -> Result<PathBuf, String> {
    let dir = storage::child_dir(storage::SETTINGS_DIR_NAME)?;
    storage::safe_file_path(&dir, "api-settings.json")
}

fn text_field(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn has_text(value: Option<&Value>) -> bool {
    !text_field(value).is_empty()
}

fn credential_flags(value: Option<&Value>) -> CredentialFlags {
    CredentialFlags {
        has_api_key: has_text(value.and_then(|item| item.get("apiKey"))),
        has_wallet_api_key: has_text(value.and_then(|item| item.get("walletApiKey"))),
        has_access_key_id: has_text(value.and_then(|item| item.get("accessKeyId"))),
        has_secret_access_key: has_text(value.and_then(|item| item.get("secretAccessKey"))),
    }
}

fn has_any_credential(flags: &CredentialFlags) -> bool {
    flags.has_api_key
        || flags.has_wallet_api_key
        || flags.has_access_key_id
        || flags.has_secret_access_key
}

fn empty_settings() -> Value {
    json!({
        "version": 1,
        "global": {
            "baseUrl": "",
            "apiKey": ""
        },
        "selectedModelIds": {
            "chat": "",
            "image": "",
            "video": ""
        },
        "models": {
            "chat": {},
            "image": {},
            "video": {}
        },
        "providers": [],
        "providerCredentials": {},
        "updatedAt": storage::now_stamp()
    })
}

fn status_from_settings(
    path: PathBuf,
    exists: bool,
    value: Option<Value>,
    diagnostic: Option<String>,
) -> DesktopApiSettingsStatus {
    let source = value.as_ref();
    let global = source.and_then(|item| item.get("global"));
    let mut model_credential_count = 0;
    let mut provider_credentials = Vec::new();

    if let Some(models) = source
        .and_then(|item| item.get("models"))
        .and_then(Value::as_object)
    {
        for tab in models.values() {
            let Some(tab_models) = tab.as_object() else {
                continue;
            };

            for model in tab_models.values() {
                if has_text(model.get("apiKey")) {
                    model_credential_count += 1;
                }
            }
        }
    }

    if let Some(credentials) = source
        .and_then(|item| item.get("providerCredentials"))
        .and_then(Value::as_object)
    {
        for (provider_id, credential) in credentials {
            let flags = credential_flags(Some(credential));
            if has_any_credential(&flags) {
                provider_credentials.push(ProviderCredentialStatus {
                    provider_id: provider_id.clone(),
                    credential: flags,
                });
            }
        }
    }

    DesktopApiSettingsStatus {
        file_path: path.display().to_string(),
        exists,
        updated_at: text_field(source.and_then(|item| item.get("updatedAt"))),
        global: GlobalSettingsStatus {
            has_base_url: has_text(global.and_then(|item| item.get("baseUrl"))),
            has_api_key: has_text(global.and_then(|item| item.get("apiKey"))),
        },
        provider_credential_count: provider_credentials.len(),
        model_credential_count,
        provider_credentials,
        diagnostic,
    }
}

fn read_status() -> Result<DesktopApiSettingsStatus, String> {
    let path = settings_file_path()?;

    match storage::read_json_file(&path) {
        Ok(Some(value)) => Ok(status_from_settings(path, true, Some(value), None)),
        Ok(None) => Ok(status_from_settings(
            path,
            false,
            None,
            Some("API settings file does not exist yet.".to_string()),
        )),
        Err(error) => Ok(status_from_settings(path, true, None, Some(error))),
    }
}

#[tauri::command]
pub fn read_desktop_api_settings_status() -> Result<DesktopApiSettingsStatus, String> {
    read_status()
}

#[tauri::command]
pub fn ensure_desktop_api_settings_file() -> Result<DesktopApiSettingsStatus, String> {
    let path = settings_file_path()?;

    if !path.exists() {
        storage::write_json_file(&path, &empty_settings())?;
    }

    read_status()
}
