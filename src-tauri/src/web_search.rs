use crate::ai_reason::{endpoint, resolve_default_chat_runtime_config};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const WEB_SEARCH_PROVIDER_NAME: &str = "comfly_responses_web_search";
const DEFAULT_WEB_SEARCH_TIMEOUT_MS: u64 = 20_000;
const DEFAULT_CIRCUIT_BREAKER_THRESHOLD: u32 = 2;
const DEFAULT_CIRCUIT_BREAKER_MS: u64 = 300_000;
const MAX_QUERY_CHARS: usize = 2_000;
const MAX_USER_MESSAGE_CHARS: usize = 12_000;
const MAX_CONVERSATION_MESSAGES: usize = 6;
const MAX_CONVERSATION_MESSAGE_CHARS: usize = 600;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWebSearchConversationMessage {
    role: String,
    content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWebSearchInput {
    query: String,
    user_message: String,
    conversation: Option<Vec<DesktopWebSearchConversationMessage>>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWebSearchSource {
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    snippet: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    domain: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWebSearchResult {
    ok: bool,
    provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    answer: Option<String>,
    sources: Vec<DesktopWebSearchSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    search_tool_used: Option<bool>,
    attempted_provider_call: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    failure_category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    user_message: Option<String>,
}

#[derive(Default)]
struct ProviderHealth {
    consecutive_timeouts: u32,
    circuit_open_until_ms: u128,
}

static PROVIDER_HEALTH: OnceLock<Mutex<ProviderHealth>> = OnceLock::new();

fn provider_health() -> &'static Mutex<ProviderHealth> {
    PROVIDER_HEALTH.get_or_init(|| Mutex::new(ProviderHealth::default()))
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn positive_env_u64(name: &str, fallback: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|value| value.trim().parse::<u64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(fallback)
}

fn circuit_is_open() -> bool {
    let health = provider_health()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    health.circuit_open_until_ms > now_ms()
}

fn record_provider_success() {
    let mut health = provider_health()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    health.consecutive_timeouts = 0;
    health.circuit_open_until_ms = 0;
}

fn record_provider_timeout() {
    let threshold = positive_env_u64(
        "MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_THRESHOLD",
        DEFAULT_CIRCUIT_BREAKER_THRESHOLD.into(),
    ) as u32;
    let circuit_ms = positive_env_u64(
        "MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_MS",
        DEFAULT_CIRCUIT_BREAKER_MS,
    );
    let mut health = provider_health()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    health.consecutive_timeouts = health.consecutive_timeouts.saturating_add(1);
    if health.consecutive_timeouts >= threshold {
        health.circuit_open_until_ms = now_ms().saturating_add(circuit_ms.into());
    }
}

#[cfg(test)]
fn reset_provider_health() {
    record_provider_success();
}

fn clamp_text(value: &str, max_chars: usize) -> String {
    value.trim().chars().take(max_chars).collect()
}

fn success(
    answer: String,
    sources: Vec<DesktopWebSearchSource>,
    search_tool_used: bool,
) -> DesktopWebSearchResult {
    DesktopWebSearchResult {
        ok: true,
        provider: WEB_SEARCH_PROVIDER_NAME.to_string(),
        answer: Some(answer),
        sources,
        search_tool_used: Some(search_tool_used),
        attempted_provider_call: true,
        failure_category: None,
        user_message: None,
    }
}

fn failure(
    category: &str,
    user_message: &str,
    attempted_provider_call: bool,
) -> DesktopWebSearchResult {
    DesktopWebSearchResult {
        ok: false,
        provider: WEB_SEARCH_PROVIDER_NAME.to_string(),
        answer: None,
        sources: Vec::new(),
        search_tool_used: Some(false),
        attempted_provider_call,
        failure_category: Some(category.to_string()),
        user_message: Some(user_message.to_string()),
    }
}

fn normalize_domain(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| parsed.host_str().map(ToString::to_string))
        .map(|domain| domain.strip_prefix("www.").unwrap_or(&domain).to_string())
}

fn optional_text(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

fn push_source(target: &mut Vec<DesktopWebSearchSource>, source: DesktopWebSearchSource) {
    let Some(url) = source
        .url
        .as_deref()
        .map(str::trim)
        .filter(|url| !url.is_empty())
    else {
        return;
    };
    if target.iter().any(|item| item.url.as_deref() == Some(url)) {
        return;
    }

    target.push(DesktopWebSearchSource {
        title: source
            .title
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty()),
        url: Some(url.to_string()),
        snippet: source
            .snippet
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty()),
        domain: source
            .domain
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .or_else(|| normalize_domain(url)),
    });
}

fn collect_text_parts(node: &Value, target: &mut Vec<String>) {
    let Some(object) = node.as_object() else {
        return;
    };

    for key in ["output_text", "text"] {
        if let Some(text) = optional_text(object.get(key)) {
            target.push(text);
        }
    }
    for key in ["content", "message"] {
        if let Some(items) = object.get(key).and_then(Value::as_array) {
            for item in items {
                collect_text_parts(item, target);
            }
        }
    }
}

fn collect_sources(node: &Value, target: &mut Vec<DesktopWebSearchSource>) {
    let Some(object) = node.as_object() else {
        return;
    };

    for key in ["sources", "results", "content"] {
        if let Some(items) = object.get(key).and_then(Value::as_array) {
            for item in items {
                collect_sources(item, target);
            }
        }
    }

    if let Some(annotations) = object.get("annotations").and_then(Value::as_array) {
        for annotation in annotations {
            let annotation_type = optional_text(annotation.get("type")).unwrap_or_default();
            if !matches!(
                annotation_type.as_str(),
                "url_citation" | "source" | "citation"
            ) {
                continue;
            }
            let Some(url) = optional_text(annotation.get("url")) else {
                continue;
            };
            push_source(
                target,
                DesktopWebSearchSource {
                    title: optional_text(annotation.get("title")),
                    snippet: optional_text(annotation.get("snippet")),
                    domain: normalize_domain(&url),
                    url: Some(url),
                },
            );
        }
    }

    let direct_type = optional_text(object.get("type"));
    if let Some(url) = optional_text(object.get("url")) {
        if direct_type.is_none() || direct_type.as_deref() == Some("web_search_source") {
            push_source(
                target,
                DesktopWebSearchSource {
                    title: optional_text(object.get("title")),
                    snippet: optional_text(object.get("snippet")),
                    domain: optional_text(object.get("domain")).or_else(|| normalize_domain(&url)),
                    url: Some(url),
                },
            );
        }
    }
}

fn has_web_search_tool_use(node: &Value) -> bool {
    let Some(object) = node.as_object() else {
        return false;
    };
    if optional_text(object.get("type"))
        .is_some_and(|value| value.to_lowercase().contains("web_search"))
    {
        return true;
    }
    if object.get("web_search_call").is_some() {
        return true;
    }
    if ["sources", "results"].iter().any(|key| {
        object
            .get(*key)
            .and_then(Value::as_array)
            .is_some_and(|items| !items.is_empty())
    }) {
        return true;
    }
    if object
        .get("annotations")
        .and_then(Value::as_array)
        .is_some_and(|items| {
            items.iter().any(|item| {
                optional_text(item.get("type")).is_some_and(|value| {
                    matches!(value.as_str(), "url_citation" | "source" | "citation")
                        || value.contains("web_search")
                })
            })
        })
    {
        return true;
    }

    ["output", "content"].iter().any(|key| {
        object
            .get(*key)
            .and_then(Value::as_array)
            .is_some_and(|items| items.iter().any(has_web_search_tool_use))
    })
}

fn extract_response_text(payload: &Value) -> String {
    if let Some(text) = optional_text(payload.get("output_text")) {
        return text;
    }

    let mut parts = Vec::new();
    if let Some(output) = payload.get("output").and_then(Value::as_array) {
        for item in output {
            collect_text_parts(item, &mut parts);
        }
    }
    parts.join("\n").trim().to_string()
}

fn extract_sources(payload: &Value) -> Vec<DesktopWebSearchSource> {
    let mut sources = Vec::new();
    if let Some(items) = payload.get("sources").and_then(Value::as_array) {
        for item in items {
            collect_sources(item, &mut sources);
        }
    }
    if let Some(items) = payload.get("output").and_then(Value::as_array) {
        for item in items {
            collect_sources(item, &mut sources);
        }
    }
    if let Some(item) = payload.get("web_search_call") {
        collect_sources(item, &mut sources);
    }
    sources
}

fn looks_unsupported_web_search_error(status: u16, raw_text: &str) -> bool {
    let lowered = raw_text.to_lowercase();
    matches!(status, 404 | 405)
        || lowered.contains("web_search")
        || lowered.contains("unsupported")
        || lowered.contains("unknown parameter")
        || lowered.contains("not found")
        || lowered.contains("invalid tool")
        || lowered.contains("does not support")
}

fn map_http_failure(status: u16, raw_text: &str) -> &'static str {
    if looks_unsupported_web_search_error(status, raw_text) {
        "provider_unsupported"
    } else if matches!(status, 401 | 403) {
        "provider_auth_failed"
    } else if status == 429 {
        "provider_rate_limited"
    } else {
        "unknown"
    }
}

fn failure_message(category: &str) -> &'static str {
    match category {
        "provider_unsupported" => "当前中转 API 不支持联网搜索工具，已保持普通回答模式。",
        "provider_auth_failed" => "联网搜索鉴权失败，已保持普通回答模式。",
        "provider_rate_limited" => "联网搜索请求过于频繁，已保持普通回答模式。",
        _ => "联网搜索服务暂时不可用，已保持普通回答模式。",
    }
}

fn build_provider_input(input: &DesktopWebSearchInput) -> Vec<Value> {
    let mut messages = Vec::new();
    for message in input
        .conversation
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .take(MAX_CONVERSATION_MESSAGES)
    {
        let role = message.role.trim();
        if !matches!(role, "user" | "assistant" | "system") {
            continue;
        }
        let content = clamp_text(&message.content, MAX_CONVERSATION_MESSAGE_CHARS);
        if content.is_empty() {
            continue;
        }
        messages.push(json!({ "role": role, "content": content }));
    }

    let user_content = [
        format!(
            "User question: {}",
            clamp_text(&input.user_message, MAX_USER_MESSAGE_CHARS)
        ),
        format!(
            "Search query: {}",
            clamp_text(&input.query, MAX_QUERY_CHARS)
        ),
        "Please use web search only if needed for current, external, or factual updates."
            .to_string(),
    ]
    .join("\n");
    messages.push(json!({ "role": "user", "content": user_content }));
    messages
}

fn run_web_search(input: DesktopWebSearchInput) -> DesktopWebSearchResult {
    if clamp_text(&input.query, MAX_QUERY_CHARS).is_empty() {
        return failure(
            "unknown",
            "联网搜索请求缺少查询内容，已保持普通回答模式。",
            false,
        );
    }
    if circuit_is_open() {
        return failure(
            "provider_circuit_open",
            "联网搜索暂时不可用。上次搜索超时较多，请稍后再试。",
            false,
        );
    }

    let runtime_config = match resolve_default_chat_runtime_config() {
        Ok(config) => config,
        Err(_) => {
            return failure(
                "provider_not_configured",
                "当前中转 API 未配置完成，暂时无法联网搜索。",
                false,
            )
        }
    };
    let timeout_ms = positive_env_u64(
        "MINFLOW_WEB_SEARCH_TIMEOUT_MS",
        DEFAULT_WEB_SEARCH_TIMEOUT_MS,
    );
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build()
    {
        Ok(client) => client,
        Err(_) => return failure("unknown", failure_message("unknown"), false),
    };
    let instructions = [
        "你是 Minflow Agent 的联网问答助手。",
        "优先使用联网结果回答。",
        "如果用户问题不需要联网，请不要强行搜索。",
        "用中文简洁回答，并在有来源时保留可点击的引用链接。",
    ]
    .join("\n");
    let payload = json!({
        "model": runtime_config.model_id,
        "tool_choice": "auto",
        "instructions": instructions,
        "input": build_provider_input(&input),
        "tools": [{ "type": "web_search_preview" }],
        "include": ["web_search_call.action.sources"],
    });

    let response = match client
        .post(endpoint(&runtime_config.base_url, "/v1/responses"))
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
            if error.is_timeout() {
                record_provider_timeout();
                return failure(
                    "provider_timeout",
                    "联网搜索超时，已保持普通回答模式。",
                    true,
                );
            }
            return failure("unknown", failure_message("unknown"), true);
        }
    };
    let status = response.status().as_u16();
    let is_success = response.status().is_success();
    let raw_text = match response.text() {
        Ok(text) => text,
        Err(_) => {
            return failure(
                "provider_bad_response",
                "联网搜索结果解析失败，已保持普通回答模式。",
                true,
            )
        }
    };

    if !is_success {
        let category = map_http_failure(status, &raw_text);
        return failure(category, failure_message(category), true);
    }
    let response_payload: Value = match serde_json::from_str(&raw_text) {
        Ok(payload) => payload,
        Err(_) => {
            return failure(
                "provider_bad_response",
                "联网搜索结果解析失败，已保持普通回答模式。",
                true,
            )
        }
    };
    let answer = extract_response_text(&response_payload);
    if answer.is_empty() {
        return failure(
            "provider_bad_response",
            "联网搜索没有返回可用内容，已保持普通回答模式。",
            true,
        );
    }
    let sources = extract_sources(&response_payload);
    let search_tool_used = !sources.is_empty() || has_web_search_tool_use(&response_payload);
    record_provider_success();
    success(answer, sources, search_tool_used)
}

pub fn run_desktop_web_search_blocking(
    input: DesktopWebSearchInput,
) -> Result<DesktopWebSearchResult, String> {
    Ok(run_web_search(input))
}

#[tauri::command]
pub async fn run_desktop_web_search(
    input: DesktopWebSearchInput,
) -> Result<DesktopWebSearchResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_desktop_web_search_blocking(input))
        .await
        .map_err(|err| format!("Desktop web search task failed: {err}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage;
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
        values: Vec<(&'static str, Option<OsString>)>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-web-search-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let names = [
                "APPDATA",
                "LOCALAPPDATA",
                "COMFLY_API_BASE_URL",
                "COMFLY_API_KEY",
                "COMFLY_REASONING_MODEL",
                "MINFLOW_WEB_SEARCH_TIMEOUT_MS",
                "MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_THRESHOLD",
                "MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_MS",
            ];
            let values = names
                .into_iter()
                .map(|name| (name, env::var_os(name)))
                .collect();

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated APPDATA root");
            env::set_var("APPDATA", &root);
            for name in names.into_iter().skip(1) {
                env::remove_var(name);
            }
            reset_provider_health();
            Self { root, values }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            for (name, value) in &self.values {
                match value {
                    Some(value) => env::set_var(name, value),
                    None => env::remove_var(name),
                }
            }
            reset_provider_health();
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn write_settings(value: Value) {
        let dir = storage::child_dir(storage::SETTINGS_DIR_NAME).expect("settings dir");
        let path = storage::safe_file_path(&dir, "api-settings.json").expect("settings path");
        storage::write_json_file(&path, &value).expect("write settings");
    }

    fn spawn_server(status: u16, body: &'static str) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local test server");
        let address = listener.local_addr().expect("local test server address");
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept test request");
            let mut request_bytes = Vec::new();
            let mut buffer = [0; 32768];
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

    fn input() -> DesktopWebSearchInput {
        DesktopWebSearchInput {
            query: "latest Minflow release".to_string(),
            user_message: "请搜索最新 Minflow 信息".to_string(),
            conversation: Some(vec![DesktopWebSearchConversationMessage {
                role: "user".to_string(),
                content: "前一轮问题".to_string(),
            }]),
        }
    }

    #[test]
    fn missing_config_returns_public_failure() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("missing-config");
        write_settings(json!({}));

        let result = run_desktop_web_search_blocking(input()).expect("web search result");
        assert!(!result.ok);
        assert_eq!(
            result.failure_category.as_deref(),
            Some("provider_not_configured")
        );
        assert!(!result.attempted_provider_call);
    }

    #[test]
    fn posts_responses_web_search_and_extracts_sources() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"output_text":"desktop web answer","output":[{"type":"web_search_call","sources":[{"type":"web_search_source","url":"https://example.com/news","title":"Example News"}]}]}"#,
        );
        write_settings(json!({
            "global": { "baseUrl": base_url, "apiKey": "web-secret" },
            "selectedModelIds": { "chat": "chat-gpt-5-5", "image": "", "video": "" },
            "models": { "chat": {}, "image": {}, "video": {} },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_web_search_blocking(input()).expect("web search result");
        let request = handle.join().expect("join web search server");
        assert!(result.ok);
        assert_eq!(result.answer.as_deref(), Some("desktop web answer"));
        assert_eq!(result.sources.len(), 1);
        assert_eq!(result.sources[0].domain.as_deref(), Some("example.com"));
        assert_eq!(result.search_tool_used, Some(true));
        assert!(request.contains("POST /v1/responses HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer web-secret"));
        assert!(request.contains("\"type\":\"web_search_preview\""));
        assert!(request.contains("\"model\":\"gpt-5.5\""));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("web-secret"));
    }

    #[test]
    fn unsupported_provider_maps_to_public_failure() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("unsupported");
        let (base_url, handle) = spawn_server(
            400,
            r#"{"error":{"message":"unsupported web_search tool"}}"#,
        );
        write_settings(json!({
            "global": { "baseUrl": base_url, "apiKey": "web-secret" },
            "selectedModelIds": { "chat": "chat-gpt-5-5", "image": "", "video": "" },
            "models": { "chat": {}, "image": {}, "video": {} },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_web_search_blocking(input()).expect("web search result");
        let _request = handle.join().expect("join web search server");
        assert!(!result.ok);
        assert_eq!(
            result.failure_category.as_deref(),
            Some("provider_unsupported")
        );
        assert!(result.attempted_provider_call);
    }

    #[test]
    fn timeout_threshold_opens_circuit() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("circuit");
        env::set_var("MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_THRESHOLD", "2");
        env::set_var("MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_MS", "1000");
        record_provider_timeout();
        assert!(!circuit_is_open());
        record_provider_timeout();
        assert!(circuit_is_open());
    }
}
