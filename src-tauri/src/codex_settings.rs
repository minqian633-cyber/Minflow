use crate::storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;

const SETTINGS_FILE_NAME: &str = "codex-sidecar-settings.json";
const DEFAULT_RUNTIME_MODEL: &str = "gpt-5.6-sol";
const DEFAULT_INDEPENDENT_MODEL: &str = "gpt-5.5";
const INDEPENDENT_PROVIDER_ID: &str = "minflow_independent";
const INDEPENDENT_API_KEY_ENV: &str = "MINFLOW_CODEX_API_KEY";
const TEST_TIMEOUT_MS: u64 = 10_000;

#[derive(Clone, Debug)]
struct CodexRuntimeSettings {
    model: String,
    reasoning_effort: String,
    service_tier: String,
}

#[derive(Clone, Debug)]
struct CodexIndependentSettings {
    base_url: String,
    api_key: String,
    model: String,
    test: Option<CodexConnectionTestResult>,
}

#[derive(Clone, Debug)]
struct CodexSettingsFile {
    mode: String,
    runtime: CodexRuntimeSettings,
    independent: CodexIndependentSettings,
    updated_at: String,
}

#[derive(Clone, Debug)]
pub(crate) struct CodexRuntimeConfig {
    pub mode: String,
    pub model: String,
    pub reasoning_effort: String,
    pub service_tier: String,
    pub env: Vec<(String, String)>,
    pub args: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexConnectionTestResult {
    pub ok: bool,
    pub status: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tested_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fingerprint: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexRuntimeSettingsPatch {
    pub model: Option<String>,
    pub reasoning_effort: Option<String>,
    pub service_tier: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexIndependentSettingsPatch {
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    pub model: Option<String>,
    pub clear_api_key: Option<bool>,
    pub test: Option<CodexConnectionTestResult>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDesktopCodexSidecarSettingsInput {
    pub mode: Option<String>,
    pub runtime: Option<CodexRuntimeSettingsPatch>,
    pub independent: Option<CodexIndependentSettingsPatch>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestDesktopCodexSidecarConnectionInput {
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexRuntimePublicSettings {
    pub model: String,
    pub reasoning_effort: String,
    pub service_tier: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexIndependentPublicSettings {
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub masked_api_key: String,
    pub test: Option<CodexConnectionTestResult>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarPublicSettings {
    pub mode: String,
    pub runtime: CodexRuntimePublicSettings,
    pub independent: CodexIndependentPublicSettings,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarSettingsResult {
    pub settings: CodexSidecarPublicSettings,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarConnectionTestOutput {
    pub result: CodexConnectionTestResult,
    pub settings: CodexSidecarPublicSettings,
}

fn settings_file_path() -> Result<PathBuf, String> {
    let dir = storage::child_dir(storage::SETTINGS_DIR_NAME)?;
    storage::safe_file_path(&dir, SETTINGS_FILE_NAME)
}

fn now_iso() -> String {
    storage::now_stamp()
}

fn text_field(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn trim_string(value: Option<&str>) -> String {
    value.unwrap_or("").trim().to_string()
}

fn normalize_model(value: Option<&str>) -> String {
    let model = trim_string(value);
    if model.is_empty() {
        DEFAULT_INDEPENDENT_MODEL.to_string()
    } else {
        model
    }
}

fn is_codex_mode(value: &str) -> bool {
    value == "default" || value == "independent"
}

fn is_reasoning_effort(value: &str) -> bool {
    matches!(value, "low" | "medium" | "high" | "xhigh" | "max" | "ultra")
}

fn is_model_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 128 && !value.chars().any(char::is_control)
}

fn is_service_tier(value: &str) -> bool {
    !value.is_empty() && value.len() <= 64 && !value.chars().any(char::is_control)
}

fn create_default_runtime() -> CodexRuntimeSettings {
    CodexRuntimeSettings {
        model: DEFAULT_RUNTIME_MODEL.to_string(),
        reasoning_effort: "low".to_string(),
        service_tier: "standard".to_string(),
    }
}

fn create_empty_settings() -> CodexSettingsFile {
    CodexSettingsFile {
        mode: "default".to_string(),
        runtime: create_default_runtime(),
        independent: CodexIndependentSettings {
            base_url: String::new(),
            api_key: String::new(),
            model: DEFAULT_INDEPENDENT_MODEL.to_string(),
            test: None,
        },
        updated_at: String::new(),
    }
}

fn normalize_codex_api_base_url(value: Option<&str>) -> String {
    let mut url = trim_string(value);
    while url.ends_with('/') {
        url.pop();
    }

    for suffix in ["/responses", "/models", "/chat/completions"] {
        let lower = url.to_ascii_lowercase();
        if lower.ends_with(suffix) {
            let next_len = url.len().saturating_sub(suffix.len());
            url.truncate(next_len);
            while url.ends_with('/') {
                url.pop();
            }
        }
    }

    if url.is_empty() {
        String::new()
    } else if url.to_ascii_lowercase().ends_with("/v1") {
        url
    } else {
        format!("{url}/v1")
    }
}

fn normalize_test(value: Option<&Value>) -> Option<CodexConnectionTestResult> {
    let value = value?;
    let status = text_field(value.get("status"));
    let message = text_field(value.get("message"));
    if message.is_empty() {
        return None;
    }
    let ok = value.get("ok").and_then(Value::as_bool).unwrap_or(false);
    let safe_status = match status.as_str() {
        "success" | "missing_config" | "unauthorized" | "model_not_found" | "timeout"
        | "network_error" | "unsupported" | "unknown_error" => status,
        _ if ok => "success".to_string(),
        _ => "unknown_error".to_string(),
    };

    Some(CodexConnectionTestResult {
        ok,
        status: safe_status,
        message,
        tested_at: text_field(value.get("testedAt")).into_non_empty(),
        fingerprint: text_field(value.get("fingerprint")).into_non_empty(),
    })
}

trait IntoNonEmptyString {
    fn into_non_empty(self) -> Option<String>;
}

impl IntoNonEmptyString for String {
    fn into_non_empty(self) -> Option<String> {
        if self.is_empty() {
            None
        } else {
            Some(self)
        }
    }
}

fn normalize_settings(value: Option<Value>) -> CodexSettingsFile {
    let empty = create_empty_settings();
    let source = value.as_ref().and_then(Value::as_object);
    let runtime = source
        .and_then(|item| item.get("runtime"))
        .and_then(Value::as_object);
    let independent = source
        .and_then(|item| item.get("independent"))
        .and_then(Value::as_object);
    let mode = text_field(source.and_then(|item| item.get("mode")));
    let runtime_model = text_field(runtime.and_then(|item| item.get("model")));
    let reasoning_effort = text_field(runtime.and_then(|item| item.get("reasoningEffort")));
    let service_tier = text_field(runtime.and_then(|item| item.get("serviceTier")));
    let independent_model = text_field(independent.and_then(|item| item.get("model")));

    CodexSettingsFile {
        mode: if is_codex_mode(&mode) {
            mode
        } else {
            empty.mode
        },
        runtime: CodexRuntimeSettings {
            model: if is_model_id(&runtime_model) {
                runtime_model
            } else {
                empty.runtime.model
            },
            reasoning_effort: if is_reasoning_effort(&reasoning_effort) {
                reasoning_effort
            } else {
                empty.runtime.reasoning_effort
            },
            service_tier: if is_service_tier(&service_tier) {
                service_tier
            } else {
                empty.runtime.service_tier
            },
        },
        independent: CodexIndependentSettings {
            base_url: normalize_codex_api_base_url(
                independent
                    .and_then(|item| item.get("baseUrl"))
                    .and_then(Value::as_str),
            ),
            api_key: text_field(independent.and_then(|item| item.get("apiKey"))),
            model: normalize_model(Some(&independent_model)),
            test: normalize_test(independent.and_then(|item| item.get("test"))),
        },
        updated_at: text_field(source.and_then(|item| item.get("updatedAt"))),
    }
}

fn settings_to_json(settings: &CodexSettingsFile) -> Value {
    json!({
        "version": 1,
        "mode": settings.mode,
        "runtime": {
            "model": settings.runtime.model,
            "reasoningEffort": settings.runtime.reasoning_effort,
            "serviceTier": settings.runtime.service_tier
        },
        "independent": {
            "baseUrl": settings.independent.base_url,
            "apiKey": settings.independent.api_key,
            "model": settings.independent.model,
            "test": settings.independent.test
        },
        "updatedAt": settings.updated_at
    })
}

fn read_settings_file() -> CodexSettingsFile {
    let Ok(path) = settings_file_path() else {
        return create_empty_settings();
    };
    normalize_settings(storage::read_json_file(&path).ok().flatten())
}

fn write_settings_file(settings: &CodexSettingsFile) -> Result<CodexSettingsFile, String> {
    let mut next = settings.clone();
    next.updated_at = now_iso();
    let path = settings_file_path()?;
    storage::write_json_file(&path, &settings_to_json(&next))?;
    Ok(next)
}

fn mask_api_key(api_key: &str) -> String {
    let chars = api_key.chars().collect::<Vec<_>>();
    if api_key.is_empty() {
        String::new()
    } else if chars.len() <= 8 {
        "saved".to_string()
    } else {
        let start = chars.iter().take(4).collect::<String>();
        let end = chars
            .iter()
            .skip(chars.len().saturating_sub(4))
            .collect::<String>();
        format!("{start}...{end}")
    }
}

fn to_public_settings(settings: CodexSettingsFile) -> CodexSidecarPublicSettings {
    CodexSidecarPublicSettings {
        mode: settings.mode,
        runtime: CodexRuntimePublicSettings {
            model: settings.runtime.model,
            reasoning_effort: settings.runtime.reasoning_effort,
            service_tier: settings.runtime.service_tier,
        },
        independent: CodexIndependentPublicSettings {
            base_url: settings.independent.base_url,
            model: settings.independent.model,
            has_api_key: !settings.independent.api_key.is_empty(),
            masked_api_key: mask_api_key(&settings.independent.api_key),
            test: settings.independent.test,
        },
        updated_at: settings.updated_at,
    }
}

fn settings_fingerprint(input: &CodexIndependentSettings) -> String {
    if input.base_url.is_empty() || input.api_key.is_empty() || input.model.is_empty() {
        return String::new();
    }

    let combined = format!("{}\n{}\n{}", input.base_url, input.model, input.api_key);
    let mut hash = 0xcbf29ce484222325_u64;
    for byte in combined.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn quote_toml_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_string())
}

fn build_codex_config_args(settings: &CodexIndependentSettings) -> Vec<String> {
    vec![
        "-c".to_string(),
        format!(
            "model_provider={}",
            quote_toml_string(INDEPENDENT_PROVIDER_ID)
        ),
        "-c".to_string(),
        format!("model={}", quote_toml_string(&settings.model)),
        "-c".to_string(),
        format!(
            "model_providers.{}.name={}",
            INDEPENDENT_PROVIDER_ID,
            quote_toml_string("Minflow Independent API")
        ),
        "-c".to_string(),
        format!(
            "model_providers.{}.base_url={}",
            INDEPENDENT_PROVIDER_ID,
            quote_toml_string(&settings.base_url)
        ),
        "-c".to_string(),
        format!(
            "model_providers.{}.env_key={}",
            INDEPENDENT_PROVIDER_ID,
            quote_toml_string(INDEPENDENT_API_KEY_ENV)
        ),
        "-c".to_string(),
        format!(
            "model_providers.{}.wire_api={}",
            INDEPENDENT_PROVIDER_ID,
            quote_toml_string("responses")
        ),
    ]
}

pub(crate) fn active_codex_runtime_config() -> Result<CodexRuntimeConfig, String> {
    let settings = read_settings_file();
    if settings.mode != "independent" {
        return Ok(CodexRuntimeConfig {
            mode: "default".to_string(),
            model: settings.runtime.model,
            reasoning_effort: settings.runtime.reasoning_effort,
            service_tier: settings.runtime.service_tier,
            env: Vec::new(),
            args: Vec::new(),
        });
    }

    let fingerprint = settings_fingerprint(&settings.independent);
    if settings.independent.base_url.is_empty()
        || settings.independent.api_key.is_empty()
        || settings.independent.model.is_empty()
    {
        return Err(
            "Independent Codex mode is missing API base URL, API key, or model.".to_string(),
        );
    }
    if !settings
        .independent
        .test
        .as_ref()
        .is_some_and(|test| test.ok && test.fingerprint.as_deref() == Some(fingerprint.as_str()))
    {
        return Err(
            "Independent Codex mode must pass connection test before reconnecting.".to_string(),
        );
    }

    let codex_home = storage::app_data_root()?
        .join("codex-sidecar")
        .join("independent-codex-home");
    std::fs::create_dir_all(&codex_home)
        .map_err(|err| format!("Unable to create independent Codex home: {err}"))?;

    Ok(CodexRuntimeConfig {
        mode: "independent".to_string(),
        model: settings.independent.model.clone(),
        reasoning_effort: settings.runtime.reasoning_effort,
        service_tier: settings.runtime.service_tier,
        env: vec![
            (
                "CODEX_HOME".to_string(),
                codex_home.to_string_lossy().to_string(),
            ),
            (
                INDEPENDENT_API_KEY_ENV.to_string(),
                settings.independent.api_key.clone(),
            ),
        ],
        args: build_codex_config_args(&settings.independent),
    })
}

fn result(
    ok: bool,
    status: &str,
    message: &str,
    tested_at: Option<String>,
    fingerprint: Option<String>,
) -> CodexConnectionTestResult {
    CodexConnectionTestResult {
        ok,
        status: status.to_string(),
        message: message.to_string(),
        tested_at,
        fingerprint,
    }
}

fn map_response_failure(
    status: u16,
    tested_at: String,
    fingerprint: Option<String>,
) -> CodexConnectionTestResult {
    if status == 401 || status == 403 {
        return result(
            false,
            "unauthorized",
            "API key is invalid or unauthorized.",
            Some(tested_at),
            fingerprint,
        );
    }
    if status == 404 {
        return result(
            false,
            "model_not_found",
            "Endpoint or model was not found.",
            Some(tested_at),
            fingerprint,
        );
    }
    result(
        false,
        "unknown_error",
        "Connection test failed. Check API base URL, key, and model.",
        Some(tested_at),
        fingerprint,
    )
}

fn build_endpoint(base_url: &str, path_name: &str) -> String {
    if path_name.starts_with('/') {
        format!("{base_url}{path_name}")
    } else {
        format!("{base_url}/{path_name}")
    }
}

fn http_client() -> Result<reqwest::blocking::Client, CodexConnectionTestResult> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(TEST_TIMEOUT_MS))
        .build()
        .map_err(|_| {
            result(
                false,
                "network_error",
                "Desktop network client could not be initialized.",
                Some(now_iso()),
                None,
            )
        })
}

fn test_connection(settings: &CodexIndependentSettings) -> CodexConnectionTestResult {
    let tested_at = now_iso();
    let fingerprint = settings_fingerprint(settings).into_non_empty();
    if settings.base_url.is_empty() || settings.api_key.is_empty() || settings.model.is_empty() {
        return result(
            false,
            "missing_config",
            "Missing API base URL, API key, or model.",
            Some(tested_at),
            fingerprint,
        );
    }

    let Ok(client) = http_client() else {
        return result(
            false,
            "network_error",
            "Desktop network client could not be initialized.",
            Some(tested_at),
            fingerprint,
        );
    };
    let response = client
        .post(build_endpoint(&settings.base_url, "/responses"))
        .header(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {}", settings.api_key),
        )
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::to_string(&json!({
                "model": settings.model,
                "input": "ping",
                "max_output_tokens": 1
            }))
            .unwrap_or_else(|_| "{}".to_string()),
        )
        .send();

    match response {
        Ok(response) if response.status().is_success() => result(
            true,
            "success",
            "Connection successful.",
            Some(tested_at),
            fingerprint,
        ),
        Ok(response) => map_response_failure(response.status().as_u16(), tested_at, fingerprint),
        Err(error) if error.is_timeout() => result(
            false,
            "timeout",
            "Connection timed out. Check API base URL or network.",
            Some(tested_at),
            fingerprint,
        ),
        Err(_) => result(
            false,
            "network_error",
            "Could not connect to the API base URL.",
            Some(tested_at),
            fingerprint,
        ),
    }
}

fn apply_settings_patch(
    input: WriteDesktopCodexSidecarSettingsInput,
) -> Result<CodexSettingsFile, String> {
    let current = read_settings_file();
    let mut next = current.clone();

    if let Some(mode) = input.mode.map(|value| value.trim().to_string()) {
        if is_codex_mode(&mode) {
            next.mode = mode;
        }
    }

    if let Some(runtime) = input.runtime {
        if let Some(model) = runtime.model.map(|value| value.trim().to_string()) {
            if is_model_id(&model) {
                next.runtime.model = model;
            }
        }
        if let Some(reasoning_effort) = runtime
            .reasoning_effort
            .map(|value| value.trim().to_string())
        {
            if is_reasoning_effort(&reasoning_effort) {
                next.runtime.reasoning_effort = reasoning_effort;
            }
        }
        if let Some(service_tier) = runtime.service_tier.map(|value| value.trim().to_string()) {
            if is_service_tier(&service_tier) {
                next.runtime.service_tier = service_tier;
            }
        }
    }

    if let Some(independent) = input.independent {
        let previous_fingerprint = settings_fingerprint(&current.independent);

        if let Some(base_url) = independent.base_url {
            next.independent.base_url = normalize_codex_api_base_url(Some(&base_url));
        }
        if let Some(model) = independent.model {
            next.independent.model = normalize_model(Some(&model));
        }
        if independent.clear_api_key == Some(true) {
            next.independent.api_key.clear();
        }
        if let Some(api_key) = independent.api_key.map(|value| value.trim().to_string()) {
            if !api_key.is_empty() {
                next.independent.api_key = api_key;
            }
        }
        if let Some(test) = independent.test {
            next.independent.test = Some(test);
        } else if settings_fingerprint(&next.independent) != previous_fingerprint {
            next.independent.test = None;
        }
    }

    write_settings_file(&next)
}

#[tauri::command]
pub fn read_desktop_codex_sidecar_settings() -> Result<CodexSidecarSettingsResult, String> {
    Ok(CodexSidecarSettingsResult {
        settings: to_public_settings(read_settings_file()),
    })
}

#[tauri::command]
pub fn write_desktop_codex_sidecar_settings(
    input: WriteDesktopCodexSidecarSettingsInput,
) -> Result<CodexSidecarSettingsResult, String> {
    Ok(CodexSidecarSettingsResult {
        settings: to_public_settings(apply_settings_patch(input)?),
    })
}

#[tauri::command]
pub fn test_desktop_codex_sidecar_independent_connection(
    input: TestDesktopCodexSidecarConnectionInput,
) -> Result<CodexSidecarConnectionTestOutput, String> {
    let current = read_settings_file();
    let mut independent = current.independent.clone();
    let incoming_api_key = input
        .api_key
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    if let Some(base_url) = input.base_url {
        independent.base_url = normalize_codex_api_base_url(Some(&base_url));
    }
    if let Some(model) = input.model {
        independent.model = normalize_model(Some(&model));
    }
    if !incoming_api_key.is_empty() {
        independent.api_key = incoming_api_key.clone();
    }

    let result = test_connection(&independent);
    let settings = apply_settings_patch(WriteDesktopCodexSidecarSettingsInput {
        mode: None,
        runtime: None,
        independent: Some(CodexIndependentSettingsPatch {
            base_url: Some(independent.base_url),
            api_key: incoming_api_key.into_non_empty(),
            model: Some(independent.model),
            clear_api_key: None,
            test: Some(result.clone()),
        }),
    })?;

    Ok(CodexSidecarConnectionTestOutput {
        result,
        settings: to_public_settings(settings),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::ffi::OsString;
    use std::fs;

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-codex-settings-{name}-{}-{}",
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

    #[test]
    fn writes_redacted_public_settings_and_preserves_key_on_runtime_update() {
        let _env = EnvGuard::new("write-redacted");

        let settings = apply_settings_patch(WriteDesktopCodexSidecarSettingsInput {
            mode: Some("independent".to_string()),
            runtime: Some(CodexRuntimeSettingsPatch {
                model: Some("gpt-5.6-sol".to_string()),
                reasoning_effort: Some("ultra".to_string()),
                service_tier: Some("priority".to_string()),
            }),
            independent: Some(CodexIndependentSettingsPatch {
                base_url: Some("https://example.test/v1/responses".to_string()),
                api_key: Some("sk-test-secret-value".to_string()),
                model: Some("gpt-5.5".to_string()),
                clear_api_key: None,
                test: None,
            }),
        })
        .expect("write settings");

        let public = to_public_settings(settings);
        assert_eq!(public.mode, "independent");
        assert_eq!(public.independent.base_url, "https://example.test/v1");
        assert!(public.independent.has_api_key);
        assert_eq!(public.independent.masked_api_key, "sk-t...alue");
        assert_eq!(public.runtime.model, "gpt-5.6-sol");
        assert_eq!(public.runtime.reasoning_effort, "ultra");

        let updated = apply_settings_patch(WriteDesktopCodexSidecarSettingsInput {
            mode: None,
            runtime: Some(CodexRuntimeSettingsPatch {
                model: Some("gpt-5.6-terra".to_string()),
                reasoning_effort: Some("max".to_string()),
                service_tier: None,
            }),
            independent: None,
        })
        .expect("update runtime");
        assert_eq!(updated.independent.api_key, "sk-test-secret-value");
        assert_eq!(updated.runtime.model, "gpt-5.6-terra");
        assert_eq!(updated.runtime.reasoning_effort, "max");
    }

    #[test]
    fn missing_config_test_saves_redacted_failure_without_key_leak() {
        let _env = EnvGuard::new("missing-config");

        let output = test_desktop_codex_sidecar_independent_connection(
            TestDesktopCodexSidecarConnectionInput {
                base_url: Some("https://example.test".to_string()),
                api_key: None,
                model: Some("gpt-5.5".to_string()),
            },
        )
        .expect("test missing config");

        assert!(!output.result.ok);
        assert_eq!(output.result.status, "missing_config");
        assert!(!output.settings.independent.has_api_key);
    }
}
