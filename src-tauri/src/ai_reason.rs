use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;

use crate::storage;

const REASON_REQUEST_TIMEOUT_MS: u64 = 180_000;
const REASON_MAX_COMPLETION_TOKENS: u32 = 2048;
const MAX_REASON_IMAGE_URL_CHARS: usize = 12 * 1024 * 1024;
const MAX_REASON_IMAGE_URLS_TOTAL_CHARS: usize = 24 * 1024 * 1024;
const MULTI_ANGLE_PROMPT_TASK: &str = "multi_angle_prompt";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAiReasonInput {
    pub task: Option<String>,
    pub prompt: Option<String>,
    pub image_urls: Option<Vec<String>>,
    pub messages: Option<Value>,
    pub model: Option<String>,
    pub provider_id: Option<String>,
    pub model_config_id: Option<String>,
    pub mock: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAiReasonError {
    pub code: String,
    pub message: String,
    pub source: String,
    pub retryable: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAiReasonResult {
    pub ok: bool,
    pub text: String,
    pub content: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<DesktopAiReasonError>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct RuntimeConfig {
    pub(crate) model_id: String,
    pub(crate) base_url: String,
    pub(crate) api_key: String,
}

fn settings_file_path() -> Result<PathBuf, String> {
    storage::preferred_settings_file_path()
}

fn text_field(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn normalize_base_url(value: &str) -> String {
    let mut value = value.trim().trim_end_matches('/').to_string();
    if value.to_lowercase().ends_with("/v1") {
        value.truncate(value.len().saturating_sub(3));
    }
    value
}

fn read_settings() -> Value {
    let Ok(path) = settings_file_path() else {
        return json!({});
    };

    storage::read_json_file(&path)
        .ok()
        .flatten()
        .unwrap_or_else(|| json!({}))
}

fn default_model_id(model_config_id: &str) -> String {
    match model_config_id {
        "chat-gemini-3-1-pro" => "gemini-3.1-pro".to_string(),
        "chat-gpt-5-4" => "gpt-5.4".to_string(),
        "chat-gpt-5-5" => "gpt-5.5".to_string(),
        _ => String::new(),
    }
}

fn default_model_by_requested_model(
    requested_model_id: &str,
) -> Option<(&'static str, &'static str)> {
    let requested = requested_model_id.trim().to_lowercase();
    match requested.as_str() {
        "chat-gemini-3-1-pro" | "gemini 3.1 pro" | "gemini-3.1-pro" => {
            Some(("chat-gemini-3-1-pro", "gemini-3.1-pro"))
        }
        "chat-gpt-5-4" | "gpt 5.4" | "gpt-5.4" => Some(("chat-gpt-5-4", "gpt-5.4")),
        "chat-gpt-5-5" | "gpt 5.5" | "gpt-5.5" => Some(("chat-gpt-5-5", "gpt-5.5")),
        _ => None,
    }
}

fn chat_model(settings: &Value, model_config_id: &str) -> Option<Value> {
    settings
        .get("models")
        .and_then(|models| models.get("chat"))
        .and_then(|models| models.get(model_config_id))
        .cloned()
}

fn has_known_chat_model(settings: &Value, model_config_id: &str) -> bool {
    !default_model_id(model_config_id).is_empty() || chat_model(settings, model_config_id).is_some()
}

fn selected_model_config_id(settings: &Value) -> String {
    text_field(
        settings
            .get("selectedModelIds")
            .and_then(|selected| selected.get("chat")),
    )
}

fn select_chat_model(
    settings: &Value,
    model_config_id: Option<&str>,
    requested_model_id: Option<&str>,
) -> Result<(Option<String>, Option<Value>, String), String> {
    if let Some(model_config_id) = model_config_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        if !has_known_chat_model(settings, model_config_id) {
            return Err("找不到当前模型配置。".to_string());
        }
        return Ok((
            Some(model_config_id.to_string()),
            chat_model(settings, model_config_id),
            default_model_id(model_config_id),
        ));
    }

    let requested_model_id = requested_model_id.unwrap_or("").trim();
    if let Some((matched_id, default_model_id)) =
        default_model_by_requested_model(requested_model_id)
    {
        return Ok((
            Some(matched_id.to_string()),
            chat_model(settings, matched_id),
            default_model_id.to_string(),
        ));
    }

    let selected_model_id = selected_model_config_id(settings);
    if !selected_model_id.is_empty() && has_known_chat_model(settings, &selected_model_id) {
        return Ok((
            Some(selected_model_id.clone()),
            chat_model(settings, &selected_model_id),
            requested_model_id.to_string(),
        ));
    }

    Ok((
        Some("chat-gemini-3-1-pro".to_string()),
        chat_model(settings, "chat-gemini-3-1-pro"),
        if requested_model_id.is_empty() {
            "gemini-3.1-pro".to_string()
        } else {
            requested_model_id.to_string()
        },
    ))
}

fn provider_api_key(settings: &Value, provider_id: &str) -> String {
    let credential = settings
        .get("providerCredentials")
        .and_then(|credentials| credentials.get(provider_id));
    let api_key = text_field(credential.and_then(|value| value.get("apiKey")));
    if provider_id == "runninghub" && api_key.is_empty() {
        text_field(credential.and_then(|value| value.get("walletApiKey")))
    } else {
        api_key
    }
}

fn resolve_provider_runtime_config(
    settings: &Value,
    provider_id: &str,
    requested_model_id: Option<&str>,
) -> Option<Result<RuntimeConfig, String>> {
    let provider_id = provider_id.trim();
    if provider_id.is_empty() {
        return None;
    }

    let provider = settings
        .get("providers")
        .and_then(Value::as_array)
        .and_then(|providers| {
            providers.iter().find(|provider| {
                text_field(provider.get("id")) == provider_id
                    && provider
                        .get("enabled")
                        .and_then(Value::as_bool)
                        .unwrap_or(true)
            })
        });
    let Some(provider) = provider else {
        return Some(Err("找不到当前 API 平台。".to_string()));
    };

    let model_id = requested_model_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            provider
                .get("modelGroups")
                .and_then(|groups| groups.get("chat"))
                .and_then(Value::as_array)
                .and_then(|items| items.first())
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string()
        });
    let base_url = normalize_base_url(&text_field(provider.get("baseUrl")));
    let api_key = provider_api_key(settings, provider_id);
    if model_id.is_empty() || base_url.is_empty() || api_key.is_empty() {
        return Some(Err(
            "当前 API 平台缺少 API 地址、API Key 或模型 ID。".to_string()
        ));
    }

    Some(Ok(RuntimeConfig {
        model_id,
        base_url,
        api_key,
    }))
}

fn resolve_settings_runtime_config(input: &DesktopAiReasonInput) -> Result<RuntimeConfig, String> {
    let settings = read_settings();
    if let Some(provider_result) = input.provider_id.as_deref().and_then(|provider_id| {
        resolve_provider_runtime_config(&settings, provider_id, input.model.as_deref())
    }) {
        return provider_result;
    }

    let (_model_config_id, stored_model, default_model_id) = select_chat_model(
        &settings,
        input.model_config_id.as_deref(),
        input.model.as_deref(),
    )?;
    let global = settings.get("global");
    let model_base_url = normalize_base_url(&text_field(
        stored_model.as_ref().and_then(|item| item.get("baseUrl")),
    ));
    let model_api_key = text_field(stored_model.as_ref().and_then(|item| item.get("apiKey")));
    let model_id = text_field(stored_model.as_ref().and_then(|item| item.get("modelId")));
    let global_base_url =
        normalize_base_url(&text_field(global.and_then(|item| item.get("baseUrl"))));
    let global_api_key = text_field(global.and_then(|item| item.get("apiKey")));
    let env_base_url =
        normalize_base_url(&std::env::var("COMFLY_API_BASE_URL").unwrap_or_default());
    let env_api_key = std::env::var("COMFLY_API_KEY")
        .unwrap_or_default()
        .trim()
        .to_string();
    let env_model_id = std::env::var("COMFLY_REASONING_MODEL")
        .unwrap_or_else(|_| "gpt-5.5".to_string())
        .trim()
        .to_string();

    let resolved_model_id = if !model_id.is_empty() {
        model_id
    } else if !default_model_id.is_empty() {
        default_model_id
    } else {
        env_model_id
    };
    let base_url = if !model_base_url.is_empty() {
        model_base_url.clone()
    } else if !global_base_url.is_empty() {
        global_base_url.clone()
    } else {
        env_base_url
    };
    let api_key = if !model_api_key.is_empty() {
        model_api_key.clone()
    } else if !global_api_key.is_empty() {
        global_api_key.clone()
    } else {
        env_api_key
    };

    if base_url.is_empty() || api_key.is_empty() || resolved_model_id.is_empty() {
        return Err("缺少 API 地址、API Key 或模型 ID。".to_string());
    }

    Ok(RuntimeConfig {
        model_id: resolved_model_id,
        base_url,
        api_key,
    })
}

pub(crate) fn resolve_default_chat_runtime_config() -> Result<RuntimeConfig, String> {
    resolve_settings_runtime_config(&DesktopAiReasonInput {
        task: None,
        prompt: None,
        image_urls: None,
        messages: None,
        model: None,
        provider_id: None,
        model_config_id: None,
        mock: None,
    })
}

pub(crate) fn endpoint(base_url: &str, path: &str) -> String {
    let base = normalize_base_url(base_url);
    let path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    format!("{base}{path}")
}

fn uses_max_completion_tokens(model_id: &str) -> bool {
    model_id.trim().to_lowercase().starts_with("gpt-5")
}

fn apply_reasoning_token_limit(payload: &mut Value, model_id: &str) {
    if !uses_max_completion_tokens(model_id) {
        return;
    }

    if let Some(payload) = payload.as_object_mut() {
        payload.insert(
            "max_completion_tokens".to_string(),
            json!(REASON_MAX_COMPLETION_TOKENS),
        );
    }
}

fn success(text: String, source: &str) -> DesktopAiReasonResult {
    DesktopAiReasonResult {
        ok: true,
        text: text.clone(),
        content: text,
        source: source.to_string(),
        error: None,
        error_message: None,
    }
}

fn failure(code: &str, source: &str, message: String, retryable: bool) -> DesktopAiReasonResult {
    DesktopAiReasonResult {
        ok: false,
        text: String::new(),
        content: String::new(),
        source: "desktop".to_string(),
        error: Some(DesktopAiReasonError {
            code: code.to_string(),
            message: message.clone(),
            source: source.to_string(),
            retryable,
        }),
        error_message: Some(format!(
            "{code}: {message} ({source}, {})",
            if retryable {
                "retryable"
            } else {
                "non-retryable"
            }
        )),
    }
}

fn validate_image_urls(image_urls: &[String]) -> Result<(), String> {
    let mut total = 0usize;
    for image_url in image_urls {
        let length = image_url.len();
        if length > MAX_REASON_IMAGE_URL_CHARS {
            return Err("Image input is too large for visual reasoning.".to_string());
        }
        total = total.saturating_add(length);
        if total > MAX_REASON_IMAGE_URLS_TOTAL_CHARS {
            return Err("Image inputs are too large for visual reasoning.".to_string());
        }
    }

    Ok(())
}

fn is_multi_angle_prompt_task(input: &DesktopAiReasonInput) -> bool {
    input.task.as_deref().map(str::trim) == Some(MULTI_ANGLE_PROMPT_TASK)
}

fn validate_multi_angle_prompt_input(input: &DesktopAiReasonInput) -> Result<(), String> {
    if !is_multi_angle_prompt_task(input) {
        return Ok(());
    }

    let has_prompt = input
        .prompt
        .as_deref()
        .map(str::trim)
        .is_some_and(|value| !value.is_empty());
    let has_image = input
        .image_urls
        .as_ref()
        .is_some_and(|urls| urls.iter().any(|url| !url.trim().is_empty()));
    if !has_prompt || !has_image {
        return Err(
            "Multi-angle prompt generation requires both a prompt and a source image.".to_string(),
        );
    }

    Ok(())
}

fn request_messages(input: &DesktopAiReasonInput) -> Result<Vec<Value>, String> {
    if !is_multi_angle_prompt_task(input) {
        if let Some(messages) = input
            .messages
            .as_ref()
            .and_then(Value::as_array)
            .filter(|messages| !messages.is_empty())
        {
            return Ok(messages.to_vec());
        }
    }

    let image_urls = input.image_urls.clone().unwrap_or_default();
    validate_image_urls(&image_urls)?;
    let prompt = input.prompt.as_deref().unwrap_or("").trim().to_string();
    if image_urls.is_empty() {
        return Ok(vec![json!({
            "role": "user",
            "content": prompt,
        })]);
    }

    let mut content = vec![json!({
        "type": "text",
        "text": prompt,
    })];
    for image_url in image_urls {
        content.push(json!({
            "type": "image_url",
            "image_url": {
                "url": image_url,
            },
        }));
    }

    Ok(vec![json!({
        "role": "user",
        "content": content,
    })])
}

fn extract_error_message(payload: &Value) -> String {
    if let Some(message) = payload
        .get("error")
        .and_then(|error| error.get("message"))
        .and_then(Value::as_str)
    {
        return message.to_string();
    }
    if let Some(message) = payload.get("error").and_then(Value::as_str) {
        return message.to_string();
    }
    if let Some(message) = payload.get("message").and_then(Value::as_str) {
        return message.to_string();
    }

    "Reasoning provider request failed.".to_string()
}

fn is_retryable_status(status: u16) -> bool {
    matches!(status, 408 | 409 | 425 | 429 | 500 | 502 | 503 | 504)
}

fn parse_reason_text(payload: &Value) -> Option<(String, &'static str)> {
    let content = payload
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"));

    if let Some(text) = content.and_then(Value::as_str) {
        let text = text.trim().to_string();
        if !text.is_empty() {
            return Some((text, "choices[0].message.content:string"));
        }
    }

    if let Some(parts) = content.and_then(Value::as_array) {
        let text = parts
            .iter()
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_string();
        if !text.is_empty() {
            return Some((text, "choices[0].message.content:array"));
        }
    }

    None
}

fn run_reasoning(input: DesktopAiReasonInput) -> DesktopAiReasonResult {
    if let Err(message) = validate_multi_angle_prompt_input(&input) {
        return failure("invalid_request", "request", message, false);
    }

    if input.mock.unwrap_or(false) {
        let text = if is_multi_angle_prompt_task(&input) {
            json!({
                "finalPrompt": "Render the same coherent scene from the selected camera position with consistent identity, geometry, perspective, parallax, lighting, and newly visible surfaces."
            })
            .to_string()
        } else {
            "A cinematic premium technology poster prompt with soft lighting, refined composition, futuristic product focus, elegant typography space, and high-end visual atmosphere.".to_string()
        };
        return success(text, "mock");
    }

    let runtime_config = match resolve_settings_runtime_config(&input) {
        Ok(config) => config,
        Err(message) => return failure("missing_config", "settings", message, false),
    };
    let messages = match request_messages(&input) {
        Ok(messages) => messages,
        Err(message) => return failure("invalid_image_input", "request", message, false),
    };
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(REASON_REQUEST_TIMEOUT_MS))
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return failure(
                "network_error",
                "internal",
                "Desktop network client initialization failed.".to_string(),
                true,
            )
        }
    };
    let mut payload = json!({
        "model": runtime_config.model_id,
        "messages": messages,
    });
    apply_reasoning_token_limit(&mut payload, &runtime_config.model_id);
    let url = endpoint(&runtime_config.base_url, "/v1/chat/completions");

    let response = match client
        .post(url)
        .header(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {}", runtime_config.api_key),
        )
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(payload.to_string())
        .send()
    {
        Ok(response) => response,
        Err(error) => {
            return failure(
                if error.is_timeout() {
                    "timeout"
                } else {
                    "upstream_request_failed"
                },
                "upstream",
                if error.is_timeout() {
                    "Reasoning provider request timed out.".to_string()
                } else {
                    "Reasoning provider request failed.".to_string()
                },
                true,
            )
        }
    };
    let status = response.status().as_u16();
    let is_success = response.status().is_success();
    let text = match response.text() {
        Ok(text) => text,
        Err(_) => {
            return failure(
                "upstream_response_parse_failed",
                "response_parse",
                "Reasoning provider response could not be read.".to_string(),
                true,
            )
        }
    };
    let payload: Value = match serde_json::from_str(&text) {
        Ok(payload) => payload,
        Err(_) => {
            return failure(
                "upstream_response_parse_failed",
                "response_parse",
                "Reasoning provider returned invalid JSON.".to_string(),
                true,
            )
        }
    };

    if !is_success {
        return failure(
            "upstream_request_failed",
            "upstream",
            extract_error_message(&payload),
            is_retryable_status(status),
        );
    }

    let Some((text, _parse_path)) = parse_reason_text(&payload) else {
        return failure(
            "upstream_response_parse_failed",
            "response_parse",
            "Reasoning provider returned no usable text.".to_string(),
            true,
        );
    };

    success(text, "comfly")
}

pub fn run_desktop_ai_reason_blocking(
    input: DesktopAiReasonInput,
) -> Result<DesktopAiReasonResult, String> {
    Ok(run_reasoning(input))
}

#[tauri::command]
pub async fn run_desktop_ai_reason(
    input: DesktopAiReasonInput,
) -> Result<DesktopAiReasonResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_desktop_ai_reason_blocking(input))
        .await
        .map_err(|err| format!("Desktop reasoning task failed: {err}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::ffi::OsString;
    use std::fs;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::thread;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
        comfly_base_url: Option<OsString>,
        comfly_api_key: Option<OsString>,
        comfly_reasoning_model: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-ai-reason-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let appdata = env::var_os("APPDATA");
            let localappdata = env::var_os("LOCALAPPDATA");
            let comfly_base_url = env::var_os("COMFLY_API_BASE_URL");
            let comfly_api_key = env::var_os("COMFLY_API_KEY");
            let comfly_reasoning_model = env::var_os("COMFLY_REASONING_MODEL");

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated APPDATA root");
            env::set_var("APPDATA", &root);
            env::remove_var("LOCALAPPDATA");
            env::remove_var("COMFLY_API_BASE_URL");
            env::remove_var("COMFLY_API_KEY");
            env::remove_var("COMFLY_REASONING_MODEL");

            Self {
                root,
                appdata,
                localappdata,
                comfly_base_url,
                comfly_api_key,
                comfly_reasoning_model,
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
            match &self.comfly_base_url {
                Some(value) => env::set_var("COMFLY_API_BASE_URL", value),
                None => env::remove_var("COMFLY_API_BASE_URL"),
            }
            match &self.comfly_api_key {
                Some(value) => env::set_var("COMFLY_API_KEY", value),
                None => env::remove_var("COMFLY_API_KEY"),
            }
            match &self.comfly_reasoning_model {
                Some(value) => env::set_var("COMFLY_REASONING_MODEL", value),
                None => env::remove_var("COMFLY_REASONING_MODEL"),
            }
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn write_settings(value: Value) {
        let path = settings_file_path().expect("settings path");
        storage::write_json_file(&path, &value).expect("write settings");
    }

    fn spawn_server(status: u16, body: &'static str) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local test server");
        let address = listener.local_addr().expect("local test server address");
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept test request");
            let mut request_bytes = Vec::new();
            let mut buffer = [0; 16384];
            loop {
                let size = stream.read(&mut buffer).expect("read test request");
                if size == 0 {
                    break;
                }
                request_bytes.extend_from_slice(&buffer[..size]);

                let request_text = String::from_utf8_lossy(&request_bytes);
                let Some((headers, body)) = request_text.split_once("\r\n\r\n") else {
                    continue;
                };
                let content_length = headers.lines().find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    name.eq_ignore_ascii_case("content-length")
                        .then(|| value.trim().parse::<usize>().ok())
                        .flatten()
                });
                let has_chunked_body = headers.lines().any(|line| {
                    line.split_once(':')
                        .is_some_and(|(name, value)| {
                            name.eq_ignore_ascii_case("transfer-encoding")
                                && value.to_lowercase().contains("chunked")
                        })
                });
                if content_length.is_some_and(|length| body.len() >= length)
                    || (content_length.is_none() && !has_chunked_body)
                {
                    break;
                }
            }
            let request = String::from_utf8_lossy(&request_bytes).to_string();
            let response = format!(
                "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream
                .write_all(response.as_bytes())
                .expect("write test response");
            request
        });
        (format!("http://{address}"), handle)
    }

    #[test]
    fn mock_reasoning_returns_without_settings() {
        let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: None,
            prompt: Some("prompt".to_string()),
            image_urls: None,
            messages: None,
            model: None,
            provider_id: None,
            model_config_id: None,
            mock: Some(true),
        })
        .expect("mock reason result");

        assert!(result.ok);
        assert_eq!(result.source, "mock");
        assert!(result.content.contains("premium technology poster"));
    }

    #[test]
    fn posts_openai_chat_completion_with_saved_global_settings() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("global-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"choices":[{"message":{"content":"desktop reason result"}}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "reason-secret"
            },
            "selectedModelIds": {
                "chat": "chat-gpt-5-5"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: None,
            prompt: Some("Describe this image".to_string()),
            image_urls: Some(vec!["data:image/png;base64,abc".to_string()]),
            messages: None,
            model: Some("gpt-5.5".to_string()),
            provider_id: None,
            model_config_id: None,
            mock: None,
        })
        .expect("reason result");
        let request = handle.join().expect("join reason server");

        assert!(result.ok);
        assert_eq!(result.text, "desktop reason result");
        assert!(request.contains("POST /v1/chat/completions HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer reason-secret"));
        assert!(request.contains("\"model\":\"gpt-5.5\""));
        assert!(request.contains("\"max_completion_tokens\":2048"));
        assert!(request.contains("\"image_url\""));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("reason-secret"));
    }

    #[test]
    fn provider_settings_use_provider_credentials() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("provider-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"choices":[{"message":{"content":[{"type":"text","text":"provider result"}]}}]}"#,
        );
        write_settings(json!({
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
            "providers": [
                {
                    "id": "custom-provider",
                    "enabled": true,
                    "baseUrl": base_url,
                    "protocol": "openai",
                    "modelGroups": {
                        "chat": ["provider-chat-model"],
                        "image": [],
                        "video": []
                    }
                }
            ],
            "providerCredentials": {
                "custom-provider": {
                    "apiKey": "provider-secret"
                }
            }
        }));

        let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: None,
            prompt: Some("Describe".to_string()),
            image_urls: None,
            messages: None,
            model: None,
            provider_id: Some("custom-provider".to_string()),
            model_config_id: None,
            mock: None,
        })
        .expect("provider reason result");
        let request = handle.join().expect("join provider server");

        assert!(result.ok);
        assert_eq!(result.text, "provider result");
        assert!(request.contains("\"model\":\"provider-chat-model\""));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer provider-secret"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("provider-secret"));
    }

    #[test]
    fn multi_angle_prompt_uses_direct_prompt_and_requested_provider_model() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("multi-angle-prompt");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"choices":[{"message":{"content":"{\"finalPrompt\":\"desktop multi-angle prompt\"}"}}]}"#,
        );
        write_settings(json!({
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
            "providers": [
                {
                    "id": "multi-angle-provider",
                    "enabled": true,
                    "baseUrl": base_url,
                    "protocol": "openai",
                    "modelGroups": {
                        "chat": ["provider-default-model", "gpt-5.6"],
                        "image": [],
                        "video": []
                    }
                }
            ],
            "providerCredentials": {
                "multi-angle-provider": {
                    "apiKey": "multi-angle-secret"
                }
            }
        }));

        let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: Some(MULTI_ANGLE_PROMPT_TASK.to_string()),
            prompt: Some("MULTI_ANGLE_DIRECT_PROMPT".to_string()),
            image_urls: Some(vec!["data:image/png;base64,abc".to_string()]),
            messages: Some(json!([{
                "role": "user",
                "content": "CONFLICTING_MESSAGES_SHOULD_BE_IGNORED"
            }])),
            model: Some("gpt-5.6".to_string()),
            provider_id: Some("multi-angle-provider".to_string()),
            model_config_id: None,
            mock: None,
        })
        .expect("multi-angle reason result");
        let request = handle.join().expect("join multi-angle reason server");

        assert!(result.ok);
        assert_eq!(
            result.text,
            r#"{"finalPrompt":"desktop multi-angle prompt"}"#
        );
        assert!(request.contains("\"model\":\"gpt-5.6\""));
        assert!(request.contains("MULTI_ANGLE_DIRECT_PROMPT"));
        assert!(request.contains("\"image_url\""));
        assert!(!request.contains("CONFLICTING_MESSAGES_SHOULD_BE_IGNORED"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("multi-angle-secret"));
    }

    #[test]
    fn multi_angle_prompt_requires_prompt_and_source_image() {
        let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: Some(MULTI_ANGLE_PROMPT_TASK.to_string()),
            prompt: Some("prompt".to_string()),
            image_urls: None,
            messages: None,
            model: None,
            provider_id: None,
            model_config_id: None,
            mock: Some(true),
        })
        .expect("multi-angle validation result");

        assert!(!result.ok);
        assert_eq!(
            result.error.as_ref().expect("error payload").code,
            "invalid_request"
        );
    }

    #[test]
    fn missing_config_returns_public_failure() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("missing-config");
        write_settings(json!({}));

        let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: None,
            prompt: Some("Describe".to_string()),
            image_urls: None,
            messages: None,
            model: None,
            provider_id: None,
            model_config_id: None,
            mock: None,
        })
        .expect("missing config result");

        assert!(!result.ok);
        assert_eq!(
            result.error.as_ref().expect("error payload").code,
            "missing_config"
        );
    }
}
