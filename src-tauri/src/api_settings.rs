use crate::storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;

// API settings commands expose only redacted status. They must never return
// the saved API key strings to the React UI.
const SAVED_CREDENTIAL_VALUE: &str = "__minflow_saved_provider_credential__";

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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApiSettingsWriteInput {
    pub settings: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApiSettingsReadResult {
    pub settings: Value,
    pub diagnostic: Option<DesktopApiSettingsDiagnostic>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApiSettingsWriteResult {
    pub settings: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApiSettingsDiagnostic {
    pub code: String,
    pub message: String,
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

fn normalize_base_url(value: Option<&Value>) -> String {
    let mut value = text_field(value);
    while value.ends_with('/') {
        value.pop();
    }
    if value.to_lowercase().ends_with("/v1") {
        value.truncate(value.len().saturating_sub(3));
    }
    value
}

fn object_value() -> serde_json::Map<String, Value> {
    serde_json::Map::new()
}

fn object_ref(value: Option<&Value>) -> Option<&serde_json::Map<String, Value>> {
    value.and_then(Value::as_object)
}

fn credential_flags(value: Option<&Value>) -> CredentialFlags {
    CredentialFlags {
        has_api_key: has_text(value.and_then(|item| item.get("apiKey"))),
        has_wallet_api_key: has_text(value.and_then(|item| item.get("walletApiKey"))),
        has_access_key_id: has_text(value.and_then(|item| item.get("accessKeyId"))),
        has_secret_access_key: has_text(value.and_then(|item| item.get("secretAccessKey"))),
    }
}

fn credential_value_for_write(
    incoming: Option<&Value>,
    existing: Option<&Value>,
    key: &str,
) -> String {
    let incoming_value = text_field(incoming.and_then(|value| value.get(key)));
    if incoming_value == SAVED_CREDENTIAL_VALUE {
        text_field(existing.and_then(|value| value.get(key)))
    } else {
        incoming_value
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
        "updatedAt": ""
    })
}

fn normalized_model(value: Option<&Value>) -> Value {
    json!({
        "enabled": value
            .and_then(|item| item.get("enabled"))
            .and_then(Value::as_bool)
            .unwrap_or(true),
        "modelId": text_field(value.and_then(|item| item.get("modelId"))),
        "baseUrl": normalize_base_url(value.and_then(|item| item.get("baseUrl"))),
        "apiKey": text_field(value.and_then(|item| item.get("apiKey"))),
    })
}

fn normalize_models(value: Option<&Value>, existing: Option<&Value>) -> Value {
    let source = object_ref(value);
    let existing_source = object_ref(existing);
    let mut models = object_value();

    for tab in ["chat", "image", "video"] {
        let tab_source = source
            .and_then(|item| item.get(tab))
            .and_then(Value::as_object);
        let existing_tab_source = existing_source
            .and_then(|item| item.get(tab))
            .and_then(Value::as_object);
        let mut tab_models = object_value();

        if let Some(tab_source) = tab_source {
            for (model_config_id, raw_model) in tab_source {
                let model_config_id = model_config_id.trim();
                if model_config_id.is_empty() {
                    continue;
                }

                let existing_model = existing_tab_source.and_then(|item| item.get(model_config_id));
                let mut model = normalized_model(Some(raw_model));
                if let Some(model_object) = model.as_object_mut() {
                    let api_key =
                        credential_value_for_write(Some(raw_model), existing_model, "apiKey");
                    model_object.insert("apiKey".to_string(), Value::String(api_key));
                }
                tab_models.insert(model_config_id.to_string(), model);
            }
        }

        models.insert(tab.to_string(), Value::Object(tab_models));
    }

    Value::Object(models)
}

fn normalize_selected_model_ids(value: Option<&Value>) -> Value {
    json!({
        "chat": text_field(value.and_then(|item| item.get("chat"))),
        "image": text_field(value.and_then(|item| item.get("image"))),
        "video": text_field(value.and_then(|item| item.get("video"))),
    })
}

fn normalize_provider_credential(
    incoming: Option<&Value>,
    existing: Option<&Value>,
) -> Option<Value> {
    let credential = json!({
        "apiKey": credential_value_for_write(incoming, existing, "apiKey"),
        "walletApiKey": credential_value_for_write(incoming, existing, "walletApiKey"),
        "accessKeyId": credential_value_for_write(incoming, existing, "accessKeyId"),
        "secretAccessKey": credential_value_for_write(incoming, existing, "secretAccessKey"),
    });
    let flags = credential_flags(Some(&credential));
    if has_any_credential(&flags) {
        Some(credential)
    } else {
        None
    }
}

fn normalize_provider_credentials(value: Option<&Value>, existing: Option<&Value>) -> Value {
    let source = object_ref(value);
    let existing_source = object_ref(existing);
    let mut credentials = object_value();

    if let Some(source) = source {
        for (provider_id, credential) in source {
            let provider_id = provider_id.trim();
            if provider_id.is_empty() {
                continue;
            }

            let existing_credential = existing_source.and_then(|item| item.get(provider_id));
            if let Some(next_credential) =
                normalize_provider_credential(Some(credential), existing_credential)
            {
                credentials.insert(provider_id.to_string(), next_credential);
            }
        }
    }

    Value::Object(credentials)
}

fn normalize_settings_for_write(incoming: Value, existing: Option<&Value>) -> Value {
    let source = incoming.as_object();
    let existing_source = existing.and_then(Value::as_object);
    let global = source.and_then(|item| item.get("global"));
    let existing_global = existing_source.and_then(|item| item.get("global"));
    let global_api_key = credential_value_for_write(global, existing_global, "apiKey");

    json!({
        "version": 1,
        "global": {
            "baseUrl": normalize_base_url(global.and_then(|item| item.get("baseUrl"))),
            "apiKey": global_api_key,
        },
        "selectedModelIds": normalize_selected_model_ids(source.and_then(|item| item.get("selectedModelIds"))),
        "models": normalize_models(
            source.and_then(|item| item.get("models")),
            existing_source.and_then(|item| item.get("models")),
        ),
        "providers": source
            .and_then(|item| item.get("providers"))
            .cloned()
            .filter(Value::is_array)
            .unwrap_or_else(|| json!([])),
        "providerCredentials": normalize_provider_credentials(
            source.and_then(|item| item.get("providerCredentials")),
            existing_source.and_then(|item| item.get("providerCredentials")),
        ),
        "updatedAt": storage::now_stamp(),
    })
}

fn create_public_settings(settings: &Value) -> Value {
    let mut public_settings = settings.clone();

    if let Some(global) = public_settings
        .get_mut("global")
        .and_then(Value::as_object_mut)
    {
        let has_api_key = global
            .get("apiKey")
            .and_then(Value::as_str)
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false);
        global.insert(
            "apiKey".to_string(),
            Value::String(if has_api_key {
                SAVED_CREDENTIAL_VALUE.to_string()
            } else {
                String::new()
            }),
        );
    }

    if let Some(models) = public_settings
        .get_mut("models")
        .and_then(Value::as_object_mut)
    {
        for tab_models in models.values_mut() {
            let Some(tab_models) = tab_models.as_object_mut() else {
                continue;
            };

            for model in tab_models.values_mut() {
                let Some(model) = model.as_object_mut() else {
                    continue;
                };
                let has_api_key = model
                    .get("apiKey")
                    .and_then(Value::as_str)
                    .map(|value| !value.trim().is_empty())
                    .unwrap_or(false);
                model.insert(
                    "apiKey".to_string(),
                    Value::String(if has_api_key {
                        SAVED_CREDENTIAL_VALUE.to_string()
                    } else {
                        String::new()
                    }),
                );
            }
        }
    }

    if let Some(provider_credentials) = public_settings
        .get_mut("providerCredentials")
        .and_then(Value::as_object_mut)
    {
        let mut public_credentials = object_value();
        for (provider_id, credential) in provider_credentials.iter() {
            let flags = credential_flags(Some(credential));
            if !has_any_credential(&flags) {
                continue;
            }
            public_credentials.insert(
                provider_id.clone(),
                json!({
                    "apiKey": if flags.has_api_key { SAVED_CREDENTIAL_VALUE } else { "" },
                    "walletApiKey": if flags.has_wallet_api_key { SAVED_CREDENTIAL_VALUE } else { "" },
                    "accessKeyId": if flags.has_access_key_id { SAVED_CREDENTIAL_VALUE } else { "" },
                    "secretAccessKey": if flags.has_secret_access_key { SAVED_CREDENTIAL_VALUE } else { "" },
                }),
            );
        }
        *provider_credentials = public_credentials;
    }

    public_settings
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

fn read_settings() -> Result<(Value, Option<DesktopApiSettingsDiagnostic>), String> {
    let path = settings_file_path()?;

    match storage::read_json_file(&path) {
        Ok(Some(value)) => Ok((value, None)),
        Ok(None) => Ok((
            empty_settings(),
            Some(DesktopApiSettingsDiagnostic {
                code: "missing".to_string(),
                message: "API settings file does not exist yet.".to_string(),
            }),
        )),
        Err(error) => Ok((
            empty_settings(),
            Some(DesktopApiSettingsDiagnostic {
                code: "read_error".to_string(),
                message: error,
            }),
        )),
    }
}

#[tauri::command]
pub fn read_desktop_api_settings_status() -> Result<DesktopApiSettingsStatus, String> {
    read_status()
}

#[tauri::command]
pub fn read_desktop_api_settings() -> Result<DesktopApiSettingsReadResult, String> {
    let (settings, diagnostic) = read_settings()?;
    let updated_at = text_field(settings.get("updatedAt"));
    let mut public_settings = create_public_settings(&normalize_settings_for_write(settings, None));
    if let Some(settings_object) = public_settings.as_object_mut() {
        settings_object.insert("updatedAt".to_string(), Value::String(updated_at));
    }
    Ok(DesktopApiSettingsReadResult {
        settings: public_settings,
        diagnostic,
    })
}

#[tauri::command]
pub fn write_desktop_api_settings(
    input: DesktopApiSettingsWriteInput,
) -> Result<DesktopApiSettingsWriteResult, String> {
    let path = settings_file_path()?;
    let existing = storage::read_json_file(&path).ok().flatten();
    let settings = normalize_settings_for_write(input.settings, existing.as_ref());

    storage::write_json_file(&path, &settings)?;

    Ok(DesktopApiSettingsWriteResult {
        settings: create_public_settings(&settings),
    })
}

#[tauri::command]
pub fn ensure_desktop_api_settings_file() -> Result<DesktopApiSettingsStatus, String> {
    let path = settings_file_path()?;

    if !path.exists() {
        storage::write_json_file(&path, &empty_settings())?;
    }

    read_status()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::ffi::OsString;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::Mutex;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-api-settings-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let appdata = env::var_os("APPDATA");
            let localappdata = env::var_os("LOCALAPPDATA");

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated APPDATA root");
            env::set_var("APPDATA", &root);
            env::remove_var("LOCALAPPDATA");

            Self {
                root,
                appdata,
                localappdata,
            }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            match &self.appdata {
                Some(value) => env::set_var("APPDATA", value),
                None => env::remove_var("APPDATA"),
            }
            match &self.localappdata {
                Some(value) => env::set_var("LOCALAPPDATA", value),
                None => env::remove_var("LOCALAPPDATA"),
            }
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn string_at(value: &Value, pointer: &str) -> String {
        value
            .pointer(pointer)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string()
    }

    fn provider_fixture() -> Value {
        json!({
            "id": "custom-provider-1",
            "name": "Custom Provider 1",
            "mark": "C1",
            "enabled": true,
            "primary": false,
            "baseUrl": "https://provider.example.com/v1",
            "protocol": "openai",
            "keyLabel": "API Key",
            "tags": ["Custom"],
            "capabilities": ["chat", "image"],
            "modelGroups": {
                "chat": ["custom-chat-model"],
                "image": ["custom-image-model"],
                "video": []
            },
            "modelProtocols": {},
            "loras": [],
            "runningHub": {
                "apps": [],
                "workflows": []
            },
            "volcengine": {
                "projectName": "",
                "region": ""
            },
            "jimeng": {
                "localSession": false
            },
            "source": "custom"
        })
    }

    #[test]
    fn read_write_commands_redact_and_preserve_saved_credentials() {
        let _lock = ENV_LOCK.lock().expect("lock isolated APPDATA mutation");
        let _env = EnvGuard::new("roundtrip");

        let first = json!({
            "version": 1,
            "global": {
                "baseUrl": "https://api.example.com/v1///",
                "apiKey": "first-global-secret"
            },
            "selectedModelIds": {
                "chat": "customChat",
                "image": "",
                "video": ""
            },
            "models": {
                "chat": {
                    "customChat": {
                        "enabled": true,
                        "modelId": "custom-chat-model",
                        "baseUrl": "https://model.example.com/v1/",
                        "apiKey": "first-model-secret"
                    }
                },
                "image": {},
                "video": {}
            },
            "providers": [provider_fixture()],
            "providerCredentials": {
                "custom-provider-1": {
                    "apiKey": "first-provider-secret",
                    "walletApiKey": "first-wallet-secret",
                    "accessKeyId": "first-access-secret",
                    "secretAccessKey": "first-secret-access-secret"
                }
            },
            "updatedAt": ""
        });

        let first_result =
            write_desktop_api_settings(DesktopApiSettingsWriteInput { settings: first })
                .expect("write first settings");
        let first_public = first_result.settings.to_string();

        assert_eq!(
            string_at(&first_result.settings, "/global/apiKey"),
            SAVED_CREDENTIAL_VALUE
        );
        assert_eq!(
            string_at(&first_result.settings, "/models/chat/customChat/apiKey"),
            SAVED_CREDENTIAL_VALUE
        );
        assert_eq!(
            string_at(
                &first_result.settings,
                "/providerCredentials/custom-provider-1/apiKey"
            ),
            SAVED_CREDENTIAL_VALUE
        );
        assert!(!first_public.contains("first-global-secret"));
        assert!(!first_public.contains("first-model-secret"));
        assert!(!first_public.contains("first-provider-secret"));

        let persisted = storage::read_json_file(&settings_file_path().expect("settings path"))
            .expect("read persisted settings")
            .expect("settings should exist");
        assert_eq!(
            string_at(&persisted, "/global/baseUrl"),
            "https://api.example.com"
        );
        assert_eq!(
            string_at(&persisted, "/global/apiKey"),
            "first-global-secret"
        );
        assert_eq!(
            string_at(&persisted, "/models/chat/customChat/baseUrl"),
            "https://model.example.com"
        );
        assert_eq!(
            string_at(&persisted, "/models/chat/customChat/apiKey"),
            "first-model-secret"
        );

        let second = json!({
            "version": 1,
            "global": {
                "baseUrl": "https://api.changed.example.com/v1",
                "apiKey": SAVED_CREDENTIAL_VALUE
            },
            "selectedModelIds": {
                "chat": "customChat",
                "image": "",
                "video": ""
            },
            "models": {
                "chat": {
                    "customChat": {
                        "enabled": false,
                        "modelId": "custom-chat-model-2",
                        "baseUrl": "https://model.changed.example.com/v1",
                        "apiKey": SAVED_CREDENTIAL_VALUE
                    }
                },
                "image": {},
                "video": {}
            },
            "providers": [provider_fixture()],
            "providerCredentials": {
                "custom-provider-1": {
                    "apiKey": SAVED_CREDENTIAL_VALUE,
                    "walletApiKey": "second-wallet-secret",
                    "accessKeyId": SAVED_CREDENTIAL_VALUE,
                    "secretAccessKey": ""
                }
            },
            "updatedAt": ""
        });

        let second_result =
            write_desktop_api_settings(DesktopApiSettingsWriteInput { settings: second })
                .expect("write placeholder-preserving settings");
        let second_public = second_result.settings.to_string();
        assert!(!second_public.contains("first-global-secret"));
        assert!(!second_public.contains("first-model-secret"));
        assert!(!second_public.contains("first-provider-secret"));
        assert!(!second_public.contains("second-wallet-secret"));

        let persisted_after_placeholder_write =
            storage::read_json_file(&settings_file_path().expect("settings path"))
                .expect("read updated persisted settings")
                .expect("settings should exist after second write");
        let persisted_updated_at = string_at(&persisted_after_placeholder_write, "/updatedAt");

        assert_eq!(
            string_at(&persisted_after_placeholder_write, "/global/apiKey"),
            "first-global-secret"
        );
        assert_eq!(
            string_at(
                &persisted_after_placeholder_write,
                "/models/chat/customChat/apiKey"
            ),
            "first-model-secret"
        );
        assert_eq!(
            string_at(
                &persisted_after_placeholder_write,
                "/providerCredentials/custom-provider-1/apiKey"
            ),
            "first-provider-secret"
        );
        assert_eq!(
            string_at(
                &persisted_after_placeholder_write,
                "/providerCredentials/custom-provider-1/walletApiKey"
            ),
            "second-wallet-secret"
        );
        assert_eq!(
            string_at(
                &persisted_after_placeholder_write,
                "/providerCredentials/custom-provider-1/accessKeyId"
            ),
            "first-access-secret"
        );
        assert_eq!(
            string_at(
                &persisted_after_placeholder_write,
                "/providerCredentials/custom-provider-1/secretAccessKey"
            ),
            ""
        );
        assert!(!persisted_updated_at.is_empty());

        let read_result = read_desktop_api_settings().expect("read public settings");
        let read_public = read_result.settings.to_string();
        assert!(read_result.diagnostic.is_none());
        assert_eq!(
            string_at(&read_result.settings, "/global/apiKey"),
            SAVED_CREDENTIAL_VALUE
        );
        assert_eq!(
            string_at(&read_result.settings, "/models/chat/customChat/apiKey"),
            SAVED_CREDENTIAL_VALUE
        );
        assert_eq!(
            string_at(
                &read_result.settings,
                "/providerCredentials/custom-provider-1/walletApiKey"
            ),
            SAVED_CREDENTIAL_VALUE
        );
        assert_eq!(
            string_at(&read_result.settings, "/updatedAt"),
            persisted_updated_at
        );
        assert!(!read_public.contains("first-global-secret"));
        assert!(!read_public.contains("first-model-secret"));
        assert!(!read_public.contains("first-provider-secret"));
        assert!(!read_public.contains("second-wallet-secret"));

        let status = read_desktop_api_settings_status().expect("read status");
        assert!(status.exists);
        assert!(status.global.has_base_url);
        assert!(status.global.has_api_key);
        assert_eq!(status.model_credential_count, 1);
        assert_eq!(status.provider_credential_count, 1);
    }

    #[test]
    fn missing_settings_read_returns_empty_public_payload() {
        let _lock = ENV_LOCK.lock().expect("lock isolated APPDATA mutation");
        let _env = EnvGuard::new("missing");

        let result = read_desktop_api_settings().expect("read missing settings");

        assert_eq!(
            result.diagnostic.as_ref().map(|item| item.code.as_str()),
            Some("missing")
        );
        assert_eq!(string_at(&result.settings, "/global/apiKey"), "");
        assert_eq!(string_at(&result.settings, "/updatedAt"), "");
        assert!(
            !settings_file_path().expect("settings path").exists(),
            "read should not create the settings file"
        );
    }
}
