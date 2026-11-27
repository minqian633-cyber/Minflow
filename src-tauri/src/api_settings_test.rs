use crate::storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;

const SAVED_CREDENTIAL_VALUE: &str = "__minflow_saved_provider_credential__";
const TEST_TIMEOUT_MS: u64 = 45_000;
const TEST_CHAT_MAX_TOKENS: u32 = 8;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApiSettingsTestInput {
    pub tab: String,
    pub model_config_id: String,
}

#[derive(Debug, Serialize)]
pub struct DesktopApiSettingsTestResult {
    pub ok: bool,
    pub status: String,
    pub message: String,
}

#[derive(Debug)]
struct ResolvedModelConfig {
    base_url: String,
    api_key: String,
    model_id: String,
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

fn secret_field(value: Option<&Value>) -> String {
    let value = text_field(value);
    if value == SAVED_CREDENTIAL_VALUE {
        String::new()
    } else {
        value
    }
}

fn normalize_base_url(value: &str) -> String {
    let mut value = value.trim().trim_end_matches('/').to_string();
    if value.to_lowercase().ends_with("/v1") {
        value.truncate(value.len().saturating_sub(3));
    }
    value
}

fn build_endpoint(base_url: &str, path: &str) -> String {
    let separator = if path.starts_with('/') { "" } else { "/" };
    format!("{base_url}{separator}{path}")
}

fn uses_max_completion_tokens(model_id: &str) -> bool {
    model_id.trim().to_lowercase().starts_with("gpt-5")
}

fn chat_probe_payload(model_id: &str) -> Value {
    let mut payload = json!({
        "model": model_id,
        "messages": [{ "role": "user", "content": "ping" }],
    });
    if let Some(payload) = payload.as_object_mut() {
        if uses_max_completion_tokens(model_id) {
            payload.insert(
                "max_completion_tokens".to_string(),
                json!(TEST_CHAT_MAX_TOKENS),
            );
        } else {
            payload.insert("max_tokens".to_string(), json!(TEST_CHAT_MAX_TOKENS));
        }
    }

    payload
}

fn default_model_id(tab: &str, model_config_id: &str) -> String {
    match (tab, model_config_id) {
        ("chat", "chat-gemini-3-1-pro") => "gemini-3.1-pro".to_string(),
        ("chat", "chat-gpt-5-4") => "gpt-5.4".to_string(),
        ("chat", "chat-gpt-5-5") => "gpt-5.5".to_string(),
        ("image", "image-gpt-image-2") => "gpt-image-2".to_string(),
        ("image", "image-nano-banana-pro") => "nano banana pro".to_string(),
        ("image", "image-nano-banana-2") => "nano banana 2".to_string(),
        _ => String::new(),
    }
}

fn is_api_settings_tab(value: &str) -> bool {
    value == "chat" || value == "image" || value == "video"
}

fn result(ok: bool, status: &str, message: &str) -> DesktopApiSettingsTestResult {
    DesktopApiSettingsTestResult {
        ok,
        status: status.to_string(),
        message: message.to_string(),
    }
}

fn map_upstream_failure(status: u16, fallback: &str) -> DesktopApiSettingsTestResult {
    if status == 401 || status == 403 {
        return result(false, "unauthorized", "API Key 无效或没有权限。");
    }

    if status == 404 {
        return result(false, "model_not_found", "模型不存在或当前通道不可用。");
    }

    result(
        false,
        fallback,
        "连接测试失败，请检查 API 地址、Key 和模型 ID。",
    )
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

fn resolve_model_config(settings: &Value, tab: &str, model_config_id: &str) -> ResolvedModelConfig {
    let model = settings
        .get("models")
        .and_then(|models| models.get(tab))
        .and_then(|models| models.get(model_config_id));
    let global = settings.get("global");
    let model_base_url =
        normalize_base_url(&text_field(model.and_then(|item| item.get("baseUrl"))));
    let global_base_url =
        normalize_base_url(&text_field(global.and_then(|item| item.get("baseUrl"))));
    let env_base_url =
        normalize_base_url(&std::env::var("COMFLY_API_BASE_URL").unwrap_or_default());
    let model_api_key = secret_field(model.and_then(|item| item.get("apiKey")));
    let global_api_key = secret_field(global.and_then(|item| item.get("apiKey")));
    let env_api_key = std::env::var("COMFLY_API_KEY")
        .unwrap_or_default()
        .trim()
        .to_string();
    let model_id = text_field(model.and_then(|item| item.get("modelId")));

    ResolvedModelConfig {
        base_url: if !model_base_url.is_empty() {
            model_base_url
        } else if !global_base_url.is_empty() {
            global_base_url
        } else {
            env_base_url
        },
        api_key: if !model_api_key.is_empty() {
            model_api_key
        } else if !global_api_key.is_empty() {
            global_api_key
        } else {
            env_api_key
        },
        model_id: if model_id.is_empty() {
            default_model_id(tab, model_config_id)
        } else {
            model_id
        },
    }
}

fn http_client() -> Result<reqwest::blocking::Client, DesktopApiSettingsTestResult> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(TEST_TIMEOUT_MS))
        .build()
        .map_err(|_| result(false, "network_error", "桌面端网络客户端初始化失败。"))
}

fn map_request_error(error: reqwest::Error) -> DesktopApiSettingsTestResult {
    if error.is_timeout() {
        return result(false, "timeout", "连接超时，请检查 API 地址或网络。");
    }

    result(
        false,
        "network_error",
        "无法连接到 API 地址，请检查网络或 Base URL。",
    )
}

fn test_chat_connection(input: &ResolvedModelConfig) -> DesktopApiSettingsTestResult {
    let Ok(client) = http_client() else {
        return result(false, "network_error", "桌面端网络客户端初始化失败。");
    };
    let response = client
        .post(build_endpoint(&input.base_url, "/v1/chat/completions"))
        .header(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {}", input.api_key),
        )
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::to_string(&chat_probe_payload(&input.model_id))
                .unwrap_or_else(|_| "{}".to_string()),
        )
        .send();

    match response {
        Ok(response) if response.status().is_success() => result(true, "success", "连接成功。"),
        Ok(response) => map_upstream_failure(response.status().as_u16(), "unknown_error"),
        Err(error) => map_request_error(error),
    }
}

fn parse_model_ids(value: &Value) -> Vec<String> {
    value
        .get("data")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.get("id").and_then(Value::as_str))
                .map(|item| item.trim().to_string())
                .filter(|item| !item.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn test_image_connection(input: &ResolvedModelConfig) -> DesktopApiSettingsTestResult {
    let Ok(client) = http_client() else {
        return result(false, "network_error", "桌面端网络客户端初始化失败。");
    };
    let response = client
        .get(build_endpoint(&input.base_url, "/v1/models"))
        .header(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {}", input.api_key),
        )
        .send();

    let response = match response {
        Ok(response) => response,
        Err(error) => return map_request_error(error),
    };
    let status = response.status().as_u16();

    if status == 404 || status == 405 {
        return result(
            false,
            "unsupported",
            "当前服务不支持轻量模型探测，请使用实际生图功能验证。",
        );
    }

    if !response.status().is_success() {
        return map_upstream_failure(status, "unsupported");
    }

    let text = response.text().unwrap_or_default();
    let payload = serde_json::from_str::<Value>(&text).unwrap_or_else(|_| json!({}));
    let model_ids = parse_model_ids(&payload);
    if !model_ids.is_empty() && !model_ids.iter().any(|item| item == &input.model_id) {
        return result(false, "model_not_found", "模型列表中没有找到当前模型 ID。");
    }

    result(true, "success", "连接成功。")
}

fn test_settings_connection(input: DesktopApiSettingsTestInput) -> DesktopApiSettingsTestResult {
    let tab = input.tab.trim();
    let model_config_id = input.model_config_id.trim();
    if !is_api_settings_tab(tab) || model_config_id.is_empty() {
        return result(false, "missing_config", "缺少模型类型或模型配置 ID。");
    }

    let settings = read_settings();
    let resolved = resolve_model_config(&settings, tab, model_config_id);
    if resolved.base_url.is_empty() || resolved.api_key.is_empty() || resolved.model_id.is_empty() {
        return result(
            false,
            "missing_config",
            "缺少 API 地址、API Key 或模型 ID。",
        );
    }

    if tab == "chat" {
        return test_chat_connection(&resolved);
    }

    if tab == "image" {
        return test_image_connection(&resolved);
    }

    result(false, "unsupported", "Video 模型连接测试暂未实现。")
}

pub fn test_desktop_api_settings_connection_blocking(
    input: DesktopApiSettingsTestInput,
) -> Result<DesktopApiSettingsTestResult, String> {
    Ok(test_settings_connection(input))
}

#[tauri::command]
pub async fn test_desktop_api_settings_connection(
    input: DesktopApiSettingsTestInput,
) -> Result<DesktopApiSettingsTestResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        test_desktop_api_settings_connection_blocking(input)
    })
    .await
    .map_err(|err| format!("Desktop API settings connection test task failed: {err}"))?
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
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-api-settings-test-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let appdata = env::var_os("APPDATA");
            let localappdata = env::var_os("LOCALAPPDATA");
            let comfly_base_url = env::var_os("COMFLY_API_BASE_URL");
            let comfly_api_key = env::var_os("COMFLY_API_KEY");

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated APPDATA root");
            env::set_var("APPDATA", &root);
            env::remove_var("LOCALAPPDATA");
            env::remove_var("COMFLY_API_BASE_URL");
            env::remove_var("COMFLY_API_KEY");

            Self {
                root,
                appdata,
                localappdata,
                comfly_base_url,
                comfly_api_key,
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
            let mut buffer = [0; 8192];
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
    fn chat_connection_posts_minimal_completion_request() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("chat-success");
        let (base_url, handle) = spawn_server(200, r#"{"id":"ok"}"#);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "chat-secret"
            },
            "models": {
                "chat": {
                    "chat-gpt-5-4": {
                        "enabled": true,
                        "modelId": "gpt-5.4",
                        "baseUrl": "",
                        "apiKey": ""
                    }
                },
                "image": {},
                "video": {}
            }
        }));

        let result = test_desktop_api_settings_connection_blocking(DesktopApiSettingsTestInput {
            tab: "chat".to_string(),
            model_config_id: "chat-gpt-5-4".to_string(),
        })
        .expect("test chat connection");
        let request = handle.join().expect("join chat server");

        assert!(result.ok);
        assert_eq!(result.status, "success");
        assert!(request.contains("POST /v1/chat/completions HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer chat-secret"));
        assert!(request.contains("\"model\":\"gpt-5.4\""));
        assert!(request.contains("\"max_completion_tokens\":8"));
        assert!(!request.contains("\"max_tokens\""));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("chat-secret"));
    }

    #[test]
    fn image_connection_reports_missing_model_from_model_list() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("image-missing-model");
        let (base_url, handle) = spawn_server(200, r#"{"data":[{"id":"other-image-model"}]}"#);
        write_settings(json!({
            "global": {
                "baseUrl": "",
                "apiKey": ""
            },
            "models": {
                "chat": {},
                "image": {
                    "image-gpt-image-2": {
                        "enabled": true,
                        "modelId": "gpt-image-2",
                        "baseUrl": base_url,
                        "apiKey": "image-secret"
                    }
                },
                "video": {}
            }
        }));

        let result = test_desktop_api_settings_connection_blocking(DesktopApiSettingsTestInput {
            tab: "image".to_string(),
            model_config_id: "image-gpt-image-2".to_string(),
        })
        .expect("test image connection");
        let request = handle.join().expect("join image server");

        assert!(!result.ok);
        assert_eq!(result.status, "model_not_found");
        assert!(request.contains("GET /v1/models HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer image-secret"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("image-secret"));
    }

    #[test]
    fn missing_config_does_not_contact_network() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("missing-config");
        write_settings(json!({}));

        let result = test_desktop_api_settings_connection_blocking(DesktopApiSettingsTestInput {
            tab: "chat".to_string(),
            model_config_id: "chat-gpt-5-4".to_string(),
        })
        .expect("test missing config");

        assert!(!result.ok);
        assert_eq!(result.status, "missing_config");
    }

    #[test]
    fn video_connection_test_matches_web_unsupported_behavior() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("video-unsupported");
        write_settings(json!({
            "global": {
                "baseUrl": "https://api.example.com",
                "apiKey": "video-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {
                    "video-custom": {
                        "enabled": true,
                        "modelId": "video-model",
                        "baseUrl": "",
                        "apiKey": ""
                    }
                }
            }
        }));

        let result = test_desktop_api_settings_connection_blocking(DesktopApiSettingsTestInput {
            tab: "video".to_string(),
            model_config_id: "video-custom".to_string(),
        })
        .expect("test video connection");

        assert!(!result.ok);
        assert_eq!(result.status, "unsupported");
    }
}
