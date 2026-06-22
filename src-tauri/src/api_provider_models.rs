use crate::storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;

// Desktop model fetching is intentionally server-side in Rust: saved provider
// credentials are resolved here and the React UI only receives model metadata.
const SAVED_CREDENTIAL_VALUE: &str = "__minflow_saved_provider_credential__";
const PROVIDER_REQUEST_TIMEOUT_MS: u64 = 18_000;
const VOLCENGINE_DEFAULT_VIDEO_MODELS: [&str; 2] =
    ["seedance-2-0-pro-250528", "seedance-2-0-lite-t2v-250428"];
const JIMENG_DEFAULT_IMAGE_MODELS: [&str; 5] = ["5.0", "4.6", "4.5", "4.1", "4.0"];
const JIMENG_DEFAULT_VIDEO_MODELS: [&str; 2] = ["seedance2.0fast_vip", "seedance2.0_vip"];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProviderModelsInput {
    pub provider_id: String,
    pub provider: Value,
    pub credential: Value,
}

#[derive(Debug, Serialize)]
pub struct DesktopProviderModelsResult {
    pub ok: bool,
    pub status: u16,
    pub protocol: String,
    pub message: String,
    pub total: usize,
    #[serde(rename = "image_models")]
    pub image_models: Vec<String>,
    #[serde(rename = "chat_models")]
    pub chat_models: Vec<String>,
    #[serde(rename = "video_models")]
    pub video_models: Vec<String>,
    pub all: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct DesktopProviderVerifyResult {
    pub ok: bool,
    pub status: u16,
    pub protocol: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_count: Option<usize>,
    #[serde(rename = "image_models", skip_serializing_if = "Option::is_none")]
    pub image_models: Option<Vec<String>>,
    #[serde(rename = "chat_models", skip_serializing_if = "Option::is_none")]
    pub chat_models: Option<Vec<String>>,
    #[serde(rename = "video_models", skip_serializing_if = "Option::is_none")]
    pub video_models: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub all: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Default)]
struct ProviderCredential {
    api_key: String,
    wallet_api_key: String,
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

fn normalize_base_url(value: &str) -> String {
    let mut value = value.trim().trim_end_matches('/').to_string();
    if value.to_lowercase().ends_with("/v1") {
        value.truncate(value.len().saturating_sub(3));
    }
    value
}

fn strip_auth_scheme(value: &str, scheme: &str) -> String {
    let trimmed = value.trim();
    let prefix = format!("{scheme} ");
    if trimmed
        .get(..prefix.len())
        .map(|candidate| candidate.eq_ignore_ascii_case(&prefix))
        .unwrap_or(false)
    {
        trimmed[prefix.len()..].trim().to_string()
    } else {
        trimmed.to_string()
    }
}

fn bearer_auth_value(value: &str) -> String {
    let token = strip_auth_scheme(value, "Bearer");
    if token.is_empty() {
        String::new()
    } else {
        format!("Bearer {token}")
    }
}

fn safe_protocol(value: Option<&Value>) -> &'static str {
    match text_field(value).to_lowercase().as_str() {
        "gemini" => "gemini",
        "grsai_nano_banana" => "grsai_nano_banana",
        "apimart" => "apimart",
        "runninghub" => "runninghub",
        "volcengine" => "volcengine",
        "jimeng" => "jimeng",
        _ => "openai",
    }
}

fn unique_sorted(values: Vec<String>) -> Vec<String> {
    let mut values = values
        .into_iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>();
    values.sort();
    values.dedup();
    values
}

fn classify_upstream_model(model_id: &str) -> &'static str {
    let id = model_id.to_lowercase();
    let video_keys = [
        "veo", "sora", "wan2", "wanx", "seedance", "kling", "hailuo", "video", "t2v-", "i2v-",
        "s2v",
    ];
    if video_keys.iter().any(|key| id.contains(key)) {
        return "video";
    }

    let image_keys = [
        "banana",
        "image",
        "dalle",
        "dall-e",
        "imagen",
        "flux",
        "stable",
        "sdxl",
        "midjourney",
        "nano-banana",
        "ideogram",
        "z-image",
        "qwen-image",
        "klein",
        "seedream",
        "text-to-image",
        "image-to-image",
    ];
    if image_keys.iter().any(|key| id.contains(key)) {
        return "image";
    }

    "chat"
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            unique_sorted(
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(ToString::to_string)
                    .collect(),
            )
        })
        .unwrap_or_default()
}

fn provider_model_group(provider: &Value, tab: &str) -> Vec<String> {
    string_list(
        provider
            .get("modelGroups")
            .and_then(|groups| groups.get(tab)),
    )
}

fn default_models(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_string()).collect()
}

fn parse_upstream_models(raw: &Value, protocol: &str) -> (Vec<String>, Vec<String>, Vec<String>) {
    let items = raw
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| raw.get("models").and_then(Value::as_array))
        .or_else(|| raw.get("list").and_then(Value::as_array));
    let all = unique_sorted(
        items
            .into_iter()
            .flatten()
            .filter_map(|item| {
                if let Some(value) = item.as_str() {
                    return Some(value.to_string());
                }

                let id = text_field(
                    item.get("id")
                        .or_else(|| item.get("name"))
                        .or_else(|| item.get("model")),
                );
                if id.is_empty() {
                    None
                } else if protocol == "gemini" && id.starts_with("models/") {
                    Some(id["models/".len()..].to_string())
                } else {
                    Some(id)
                }
            })
            .collect(),
    );

    let mut image_models = Vec::new();
    let mut chat_models = Vec::new();
    let mut video_models = Vec::new();

    for model_id in all {
        match classify_upstream_model(&model_id) {
            "image" => image_models.push(model_id),
            "video" => video_models.push(model_id),
            _ => chat_models.push(model_id),
        }
    }

    (
        unique_sorted(image_models),
        unique_sorted(chat_models),
        unique_sorted(video_models),
    )
}

fn models_url(base_url: &str, protocol: &str) -> String {
    let base = normalize_base_url(base_url);
    match protocol {
        "gemini" if base.ends_with("/v1beta") => format!("{base}/models"),
        "gemini" => format!("{base}/v1beta/models"),
        "volcengine" if base.ends_with("/api/v3") => format!("{base}/models"),
        "volcengine" => format!("{base}/api/v3/models"),
        "runninghub" => format!("{}/openapi/v2/models", base.trim_end_matches('/')),
        _ if base.ends_with("/v1") => format!("{base}/models"),
        _ => format!("{base}/v1/models"),
    }
}

fn looks_like_html(text: &str) -> bool {
    let sample = text.chars().take(500).collect::<String>().to_lowercase();
    sample.contains("<!doctype html") || sample.contains("<html")
}

fn make_result(
    ok: bool,
    status: u16,
    protocol: &str,
    message: String,
    image_models: Vec<String>,
    chat_models: Vec<String>,
    video_models: Vec<String>,
    all: Vec<String>,
) -> DesktopProviderModelsResult {
    let image_models = unique_sorted(image_models);
    let chat_models = unique_sorted(chat_models);
    let video_models = unique_sorted(video_models);
    let all = unique_sorted(if all.is_empty() {
        [
            image_models.clone(),
            chat_models.clone(),
            video_models.clone(),
        ]
        .concat()
    } else {
        all
    });
    DesktopProviderModelsResult {
        ok,
        status,
        protocol: protocol.to_string(),
        message: message.clone(),
        total: all.len(),
        image_models,
        chat_models,
        video_models,
        all,
        error: if ok { None } else { Some(message) },
    }
}

fn error_result(protocol: &str, status: u16, message: &str) -> DesktopProviderModelsResult {
    make_result(
        false,
        status,
        protocol,
        message.to_string(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
    )
}

fn verify_result(
    ok: bool,
    status: u16,
    protocol: &str,
    message: String,
) -> DesktopProviderVerifyResult {
    DesktopProviderVerifyResult {
        ok,
        status,
        protocol: protocol.to_string(),
        message: message.clone(),
        model_count: None,
        image_models: None,
        chat_models: None,
        video_models: None,
        all: None,
        error: if ok { None } else { Some(message) },
    }
}

fn verify_result_from_models(result: DesktopProviderModelsResult) -> DesktopProviderVerifyResult {
    let message = if result.ok {
        format!("地址验证通过，找到 {} 个模型。", result.total)
    } else {
        result.message.clone()
    };
    DesktopProviderVerifyResult {
        ok: result.ok,
        status: result.status,
        protocol: result.protocol,
        message: message.clone(),
        model_count: Some(result.total),
        image_models: Some(result.image_models),
        chat_models: Some(result.chat_models),
        video_models: Some(result.video_models),
        all: Some(result.all),
        error: if result.ok { None } else { Some(message) },
    }
}

fn provider_id_for_input(input: &DesktopProviderModelsInput) -> String {
    let from_input = input.provider_id.trim();
    if !from_input.is_empty() {
        return from_input.to_string();
    }
    text_field(input.provider.get("id"))
}

fn credential_value_for_request(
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

fn resolve_provider_credential(
    provider_id: &str,
    incoming: &Value,
) -> Result<ProviderCredential, String> {
    let path = settings_file_path()?;
    let settings = storage::read_json_file(&path)
        .ok()
        .flatten()
        .unwrap_or_else(|| json!({}));
    let existing = settings
        .get("providerCredentials")
        .and_then(|credentials| credentials.get(provider_id));

    Ok(ProviderCredential {
        api_key: credential_value_for_request(Some(incoming), existing, "apiKey"),
        wallet_api_key: credential_value_for_request(Some(incoming), existing, "walletApiKey"),
    })
}

fn provider_request_api_key(provider_id: &str, credential: &ProviderCredential) -> String {
    if provider_id == "runninghub" {
        let api_key = credential.api_key.trim();
        if api_key.is_empty() {
            credential.wallet_api_key.trim().to_string()
        } else {
            api_key.to_string()
        }
    } else {
        credential.api_key.trim().to_string()
    }
}

fn add_auth_headers(
    request: reqwest::blocking::RequestBuilder,
    api_key: &str,
    protocol: &str,
) -> reqwest::blocking::RequestBuilder {
    let request = request.header(reqwest::header::ACCEPT, "application/json");
    match protocol {
        "gemini" => request.header("x-goog-api-key", api_key),
        "runninghub" => request.header(
            reqwest::header::AUTHORIZATION,
            strip_auth_scheme(api_key, "Bearer"),
        ),
        _ => request.header(reqwest::header::AUTHORIZATION, bearer_auth_value(api_key)),
    }
}

fn fetch_provider_models(input: DesktopProviderModelsInput) -> DesktopProviderModelsResult {
    let provider_id = provider_id_for_input(&input);
    let protocol = safe_protocol(input.provider.get("protocol"));

    if provider_id.is_empty() {
        return error_result(protocol, 400, "缺少 API 平台。");
    }

    if protocol == "jimeng" {
        let image_models = provider_model_group(&input.provider, "image");
        let video_models = provider_model_group(&input.provider, "video");
        return make_result(
            true,
            200,
            protocol,
            "即梦 CLI 属于本地登录能力，已返回当前模型列表。".to_string(),
            if image_models.is_empty() {
                default_models(&JIMENG_DEFAULT_IMAGE_MODELS)
            } else {
                image_models
            },
            Vec::new(),
            if video_models.is_empty() {
                default_models(&JIMENG_DEFAULT_VIDEO_MODELS)
            } else {
                video_models
            },
            Vec::new(),
        );
    }

    let base_url = normalize_base_url(&text_field(input.provider.get("baseUrl")));
    if base_url.is_empty() || !(base_url.starts_with("http://") || base_url.starts_with("https://"))
    {
        return error_result(protocol, 400, "请求地址必须以 http:// 或 https:// 开头。");
    }

    let credential = match resolve_provider_credential(&provider_id, &input.credential) {
        Ok(credential) => credential,
        Err(_) => return error_result(protocol, 400, "读取已保存 API 设置失败。"),
    };
    let api_key = provider_request_api_key(&provider_id, &credential);
    if api_key.is_empty() {
        return error_result(
            protocol,
            400,
            if protocol == "volcengine" {
                "请先保存方舟 API Key。"
            } else {
                "请先保存 API Key。"
            },
        );
    }

    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(PROVIDER_REQUEST_TIMEOUT_MS))
        .build()
    {
        Ok(client) => client,
        Err(_) => return error_result(protocol, 400, "桌面端网络客户端初始化失败。"),
    };

    let response = match add_auth_headers(
        client.get(models_url(&base_url, protocol)),
        &api_key,
        protocol,
    )
    .send()
    {
        Ok(response) => response,
        Err(_) => return error_result(protocol, 400, "上游模型列表请求失败。"),
    };
    let status = response.status().as_u16();
    let success = response.status().is_success();
    let text = match response.text() {
        Ok(text) => text,
        Err(_) => return error_result(protocol, status, "读取上游模型列表响应失败。"),
    };

    if (300..400).contains(&status) {
        return error_result(
            protocol,
            status,
            "模型列表接口发生跳转，请填写 API Base URL，不要填写网页登录地址。",
        );
    }

    if looks_like_html(&text) {
        return error_result(
            protocol,
            status,
            "模型列表接口返回网页 HTML，请检查请求地址是否为 API Base URL。",
        );
    }

    if !success {
        if protocol == "volcengine" {
            let video_models = provider_model_group(&input.provider, "video");
            return make_result(
                true,
                status,
                protocol,
                "方舟模型列表不可用，已使用默认 Seedance 视频模型。".to_string(),
                Vec::new(),
                Vec::new(),
                if video_models.is_empty() {
                    default_models(&VOLCENGINE_DEFAULT_VIDEO_MODELS)
                } else {
                    video_models
                },
                Vec::new(),
            );
        }

        return error_result(
            protocol,
            status,
            if status == 401 || status == 403 {
                "API Key 无效或没有权限。"
            } else {
                "上游模型列表请求失败。"
            },
        );
    }

    let raw = if text.trim().is_empty() {
        json!({})
    } else {
        match serde_json::from_str::<Value>(&text) {
            Ok(value) => value,
            Err(_) => return error_result(protocol, status, "模型列表接口返回了不可解析的 JSON。"),
        }
    };
    let (image_models, chat_models, video_models) = parse_upstream_models(&raw, protocol);

    if protocol == "volcengine"
        && image_models.is_empty()
        && chat_models.is_empty()
        && video_models.is_empty()
    {
        let provider_video_models = provider_model_group(&input.provider, "video");
        return make_result(
            true,
            status,
            protocol,
            "方舟模型列表未返回模型，已使用默认 Seedance 视频模型。".to_string(),
            Vec::new(),
            Vec::new(),
            if provider_video_models.is_empty() {
                default_models(&VOLCENGINE_DEFAULT_VIDEO_MODELS)
            } else {
                provider_video_models
            },
            Vec::new(),
        );
    }

    let total = image_models.len() + chat_models.len() + video_models.len();
    make_result(
        true,
        status,
        protocol,
        format!("已拉取 {total} 个模型。"),
        image_models,
        chat_models,
        video_models,
        Vec::new(),
    )
}

fn probe_provider_protocol(input: DesktopProviderModelsInput) -> DesktopProviderVerifyResult {
    let provider_id = provider_id_for_input(&input);
    let protocol = safe_protocol(input.provider.get("protocol"));

    if protocol != "apimart" {
        let result = fetch_provider_models(input);
        if result.ok {
            return verify_result(
                true,
                result.status,
                &result.protocol,
                format!("{} 协议可用。", result.protocol.to_uppercase()),
            );
        }
        return verify_result(false, result.status, &result.protocol, result.message);
    }

    if provider_id.is_empty() {
        return verify_result(false, 400, protocol, "缺少 API 平台。".to_string());
    }

    let base_url = normalize_base_url(&text_field(input.provider.get("baseUrl")));
    let credential = match resolve_provider_credential(&provider_id, &input.credential) {
        Ok(credential) => credential,
        Err(_) => {
            return verify_result(
                false,
                400,
                protocol,
                "读取已保存 API 设置失败。".to_string(),
            )
        }
    };
    let api_key = provider_request_api_key(&provider_id, &credential);
    if base_url.is_empty() || api_key.is_empty() {
        return verify_result(
            false,
            400,
            protocol,
            "请先填写请求地址并保存 API Key。".to_string(),
        );
    }

    let tasks_base = if base_url.ends_with("/v1") {
        base_url
    } else {
        format!("{base_url}/v1")
    };
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(PROVIDER_REQUEST_TIMEOUT_MS))
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return verify_result(
                false,
                400,
                protocol,
                "桌面端网络客户端初始化失败。".to_string(),
            )
        }
    };

    let response = match client
        .get(format!(
            "{tasks_base}/tasks/healthcheck_probe_do_not_submit"
        ))
        .header(reqwest::header::ACCEPT, "application/json")
        .header(reqwest::header::AUTHORIZATION, bearer_auth_value(&api_key))
        .send()
    {
        Ok(response) => response,
        Err(_) => {
            return verify_result(
                false,
                400,
                protocol,
                "未检测到 APIMart 异步任务端点。".to_string(),
            )
        }
    };
    let status = response.status().as_u16();

    if status == 400 {
        return verify_result(
            true,
            status,
            protocol,
            "APIMart 异步任务端点可用。".to_string(),
        );
    }

    verify_result(
        false,
        status,
        protocol,
        "未检测到 APIMart 异步任务端点。".to_string(),
    )
}

pub fn fetch_desktop_provider_models_blocking(
    input: DesktopProviderModelsInput,
) -> Result<DesktopProviderModelsResult, String> {
    Ok(fetch_provider_models(input))
}

#[tauri::command]
pub async fn fetch_desktop_provider_models(
    input: DesktopProviderModelsInput,
) -> Result<DesktopProviderModelsResult, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_desktop_provider_models_blocking(input))
        .await
        .map_err(|err| format!("Desktop provider model fetch task failed: {err}"))?
}

pub fn test_desktop_provider_connection_blocking(
    input: DesktopProviderModelsInput,
) -> Result<DesktopProviderVerifyResult, String> {
    Ok(verify_result_from_models(fetch_provider_models(input)))
}

#[tauri::command]
pub async fn test_desktop_provider_connection(
    input: DesktopProviderModelsInput,
) -> Result<DesktopProviderVerifyResult, String> {
    tauri::async_runtime::spawn_blocking(move || test_desktop_provider_connection_blocking(input))
        .await
        .map_err(|err| format!("Desktop provider connection test task failed: {err}"))?
}

pub fn probe_desktop_provider_protocol_blocking(
    input: DesktopProviderModelsInput,
) -> Result<DesktopProviderVerifyResult, String> {
    Ok(probe_provider_protocol(input))
}

#[tauri::command]
pub async fn probe_desktop_provider_protocol(
    input: DesktopProviderModelsInput,
) -> Result<DesktopProviderVerifyResult, String> {
    tauri::async_runtime::spawn_blocking(move || probe_desktop_provider_protocol_blocking(input))
        .await
        .map_err(|err| format!("Desktop provider protocol probe task failed: {err}"))?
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
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-provider-models-{name}-{}-{}",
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

    fn provider_fixture(base_url: String, protocol: &str) -> Value {
        json!({
            "id": "custom-provider-1",
            "name": "Custom Provider 1",
            "baseUrl": base_url,
            "protocol": protocol,
            "modelGroups": {
                "chat": [],
                "image": [],
                "video": []
            }
        })
    }

    fn spawn_server(status: u16, body: &'static str) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local model server");
        let address = listener.local_addr().expect("local server address");
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept model request");
            let mut buffer = [0; 8192];
            let size = stream.read(&mut buffer).expect("read model request");
            let request = String::from_utf8_lossy(&buffer[..size]).to_string();
            let response = format!(
                "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream
                .write_all(response.as_bytes())
                .expect("write model response");
            request
        });
        (format!("http://{address}"), handle)
    }

    fn spawn_model_server(body: &'static str) -> (String, thread::JoinHandle<String>) {
        spawn_server(200, body)
    }

    #[test]
    fn fetch_models_resolves_saved_placeholder_inside_rust() {
        let _lock = ENV_LOCK.lock().expect("lock isolated APPDATA mutation");
        let _env = EnvGuard::new("saved-placeholder");
        let settings_path = settings_file_path().expect("settings path");
        storage::write_json_file(
            &settings_path,
            &json!({
                "providerCredentials": {
                    "custom-provider-1": {
                        "apiKey": "server-secret",
                        "walletApiKey": "",
                        "accessKeyId": "",
                        "secretAccessKey": ""
                    }
                }
            }),
        )
        .expect("write saved provider credential");
        let (base_url, handle) = spawn_model_server(
            r#"{"data":[{"id":"gpt-5.4"},{"id":"qwen-image-plus"},{"id":"seedance-video"}]}"#,
        );

        let result = fetch_desktop_provider_models_blocking(DesktopProviderModelsInput {
            provider_id: "custom-provider-1".to_string(),
            provider: provider_fixture(base_url, "openai"),
            credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
        })
        .expect("fetch provider models");
        let request = handle.join().expect("join model server");

        assert!(result.ok);
        assert_eq!(result.total, 3);
        assert_eq!(result.chat_models, vec!["gpt-5.4"]);
        assert_eq!(result.image_models, vec!["qwen-image-plus"]);
        assert_eq!(result.video_models, vec!["seedance-video"]);
        assert!(request.contains("GET /v1/models HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer server-secret"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("server-secret"));
    }

    #[test]
    fn fetch_models_returns_error_without_a_resolved_key() {
        let _lock = ENV_LOCK.lock().expect("lock isolated APPDATA mutation");
        let _env = EnvGuard::new("missing-key");

        let result = fetch_desktop_provider_models_blocking(DesktopProviderModelsInput {
            provider_id: "custom-provider-1".to_string(),
            provider: provider_fixture("https://provider.example.com".to_string(), "openai"),
            credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
        })
        .expect("fetch provider models");

        assert!(!result.ok);
        assert!(result.error.is_some());
        assert!(result.all.is_empty());
    }

    #[test]
    fn jimeng_models_do_not_require_network_or_key() {
        let result = fetch_desktop_provider_models_blocking(DesktopProviderModelsInput {
            provider_id: "jimeng-local".to_string(),
            provider: provider_fixture("".to_string(), "jimeng"),
            credential: json!({}),
        })
        .expect("fetch jimeng models");

        assert!(result.ok);
        assert_eq!(result.protocol, "jimeng");
        assert!(result.image_models.contains(&"5.0".to_string()));
        assert!(result.video_models.contains(&"seedance2.0_vip".to_string()));
    }

    #[test]
    fn provider_connection_test_reports_model_count_without_leaking_key() {
        let _lock = ENV_LOCK.lock().expect("lock isolated APPDATA mutation");
        let _env = EnvGuard::new("connection-test");
        let settings_path = settings_file_path().expect("settings path");
        storage::write_json_file(
            &settings_path,
            &json!({
                "providerCredentials": {
                    "custom-provider-1": {
                        "apiKey": "connection-secret",
                        "walletApiKey": "",
                        "accessKeyId": "",
                        "secretAccessKey": ""
                    }
                }
            }),
        )
        .expect("write saved provider credential");
        let (base_url, handle) =
            spawn_model_server(r#"{"data":[{"id":"gpt-5.4"},{"id":"qwen-image-plus"}]}"#);

        let result = test_desktop_provider_connection_blocking(DesktopProviderModelsInput {
            provider_id: "custom-provider-1".to_string(),
            provider: provider_fixture(base_url, "openai"),
            credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
        })
        .expect("test provider connection");
        let request = handle.join().expect("join model server");

        assert!(result.ok);
        assert_eq!(result.model_count, Some(2));
        assert!(result.message.contains("2"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer connection-secret"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("connection-secret"));
    }

    #[test]
    fn apimart_probe_uses_healthcheck_endpoint() {
        let _lock = ENV_LOCK.lock().expect("lock isolated APPDATA mutation");
        let _env = EnvGuard::new("apimart-probe");
        let settings_path = settings_file_path().expect("settings path");
        storage::write_json_file(
            &settings_path,
            &json!({
                "providerCredentials": {
                    "custom-provider-1": {
                        "apiKey": "apimart-secret",
                        "walletApiKey": "",
                        "accessKeyId": "",
                        "secretAccessKey": ""
                    }
                }
            }),
        )
        .expect("write saved provider credential");
        let (base_url, handle) = spawn_server(400, r#"{"error":"expected probe"}"#);

        let result = probe_desktop_provider_protocol_blocking(DesktopProviderModelsInput {
            provider_id: "custom-provider-1".to_string(),
            provider: provider_fixture(base_url, "apimart"),
            credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
        })
        .expect("probe provider protocol");
        let request = handle.join().expect("join probe server");

        assert!(result.ok);
        assert_eq!(result.protocol, "apimart");
        assert_eq!(result.status, 400);
        assert!(request.contains("GET /v1/tasks/healthcheck_probe_do_not_submit HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer apimart-secret"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("apimart-secret"));
    }
}
