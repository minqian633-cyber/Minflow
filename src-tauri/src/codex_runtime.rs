use crate::{codex_settings, storage};
use base64::Engine as _;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageReader, Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Cursor, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const VERSION_TIMEOUT_MS: u64 = 6_000;
const RPC_INITIALIZE_TIMEOUT_MS: u64 = 15_000;
const RPC_THREAD_TIMEOUT_MS: u64 = 30_000;
const RPC_TURN_TIMEOUT_MS: u64 = 15_000;
const RPC_TURN_START_TIMEOUT_MS: u64 = 60_000;
const MAX_EVENT_BUFFER: usize = 500;
const IMAGE_PLACEHOLDER_SIZE: u32 = 320;
const MAX_REFERENCE_IMAGES: usize = 6;
const TARGET_REFERENCE_IMAGE_BYTES: usize = 12 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_BYTES: usize = 64 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_SOURCE_BYTES: usize = 128 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_DIMENSION: u32 = 2048;
const REFERENCE_JPEG_QUALITY_LEVELS: [u8; 5] = [90, 82, 74, 66, 58];
const MINFLOW_FINAL_IMAGE_MARKER: &str = "MINFLOW_FINAL_IMAGE";
const MINFLOW_API_IMAGE_REQUEST_MARKER: &str = "MINFLOW_API_IMAGE_REQUEST";
const WINDOWS_CODEX_EXECUTABLE_EXTENSIONS: [&str; 4] = [".cmd", ".exe", ".bat", ".com"];
#[cfg(windows)]
const WINDOWS_CREATE_NO_WINDOW: u32 = 0x08000000;

type RpcResult = Result<Value, String>;

#[derive(Debug)]
struct CommandOutput {
    code: i32,
    stdout: String,
    stderr: String,
}

#[derive(Debug)]
struct ResolvedCodexPath {
    path: String,
    search_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarInfo {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarSessionSnapshot {
    pub project_id: String,
    pub session_id: String,
    pub thread_id: String,
    pub status: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarEventEnvelope {
    pub id: u64,
    pub project_id: String,
    pub session_id: String,
    pub event: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartDesktopCodexSessionInput {
    pub project_id: String,
    pub session_id: String,
    pub thread_id: Option<String>,
    pub diagnostic_trace_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadDesktopCodexEventsInput {
    pub project_id: String,
    pub cursor: i64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexReferenceImageInput {
    pub id: Option<String>,
    pub label: Option<String>,
    pub data_url: Option<String>,
    pub image_url: Option<String>,
    pub media_ref: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendDesktopCodexMessageInput {
    pub project_id: String,
    pub session_id: String,
    pub message_id: Option<String>,
    pub text: String,
    pub reference_images: Option<Vec<CodexReferenceImageInput>>,
    pub anticipated_image_placeholder_id: Option<String>,
    pub image_execution_mode: Option<String>,
    pub image_delivery_mode: Option<String>,
    pub image_references_required: Option<bool>,
    pub diagnostic_trace_id: Option<String>,
    pub attachments: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartDesktopCodexSessionOutput {
    pub session: CodexSidecarSessionSnapshot,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadDesktopCodexEventsOutput {
    pub events: Vec<CodexSidecarEventEnvelope>,
    pub session: Option<CodexSidecarSessionSnapshot>,
    pub cursor: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexOkOutput {
    pub ok: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarServiceTierInfo {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarModelInfo {
    pub id: String,
    pub display_name: String,
    pub default_reasoning_effort: Option<String>,
    pub supported_reasoning_efforts: Vec<String>,
    pub service_tiers: Vec<CodexSidecarServiceTierInfo>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModelsOutput {
    pub models: Vec<CodexSidecarModelInfo>,
}

#[derive(Clone, Debug)]
struct PreparedReferenceImage {
    label: String,
    relative_path: String,
}

#[derive(Debug, Default)]
struct PreparedReferenceImages {
    images: Vec<PreparedReferenceImage>,
    errors: Vec<String>,
}

#[derive(Clone, Debug)]
struct RawIntermediateImage {
    saved_path: Option<String>,
    result: Option<String>,
    caption: Option<String>,
    placeholder_id: Option<String>,
    delivered: bool,
}

#[derive(Clone, Debug)]
struct GenerationByItem {
    placeholder_id: String,
    index: u32,
}

struct SessionState {
    pending: HashMap<u64, mpsc::Sender<RpcResult>>,
    next_rpc_id: u64,
    next_event_id: u64,
    events: Vec<CodexSidecarEventEnvelope>,
    agent_text_by_item: HashMap<String, String>,
    generation_by_item: HashMap<String, GenerationByItem>,
    raw_intermediate_images: Vec<RawIntermediateImage>,
    emitted_final_image_keys: HashSet<String>,
    anticipated_generation_placeholder_ids: VecDeque<String>,
    image_delivery_mode: String,
    active_image_execution_mode: String,
    active_diagnostic_trace_id: Option<String>,
    output_index: u32,
    status: String,
    thread_id: String,
    turn_in_flight: bool,
    current_turn_id: Option<String>,
    intentionally_stopped: bool,
}

impl SessionState {
    fn new() -> Self {
        Self {
            pending: HashMap::new(),
            next_rpc_id: 1,
            next_event_id: 1,
            events: Vec::new(),
            agent_text_by_item: HashMap::new(),
            generation_by_item: HashMap::new(),
            raw_intermediate_images: Vec::new(),
            emitted_final_image_keys: HashSet::new(),
            anticipated_generation_placeholder_ids: VecDeque::new(),
            image_delivery_mode: "final-marker".to_string(),
            active_image_execution_mode: "codex".to_string(),
            active_diagnostic_trace_id: None,
            output_index: 0,
            status: "starting".to_string(),
            thread_id: String::new(),
            turn_in_flight: false,
            current_turn_id: None,
            intentionally_stopped: false,
        }
    }
}

struct CodexSidecarSession {
    project_id: String,
    session_id: String,
    cwd: PathBuf,
    runtime_config: codex_settings::CodexRuntimeConfig,
    stdin: Arc<Mutex<ChildStdin>>,
    child: Arc<Mutex<Child>>,
    state: Arc<Mutex<SessionState>>,
}

fn env_value(name: &str) -> Option<String> {
    env::var_os(name).map(|value| value.to_string_lossy().to_string())
}

fn path_delimiter() -> &'static str {
    if cfg!(windows) {
        ";"
    } else {
        ":"
    }
}

fn add_path_entries(parts: &mut Vec<String>, value: Option<String>) {
    if let Some(value) = value {
        for item in value.split(path_delimiter()) {
            let item = item.trim();
            if !item.is_empty() && !parts.iter().any(|existing| existing == item) {
                parts.push(item.to_string());
            }
        }
    }
}

fn path_parts() -> Vec<String> {
    let mut parts = Vec::new();

    if cfg!(windows) {
        for root in [env_value("ProgramFiles"), env_value("ProgramFiles(x86)")]
            .into_iter()
            .flatten()
        {
            let node_path = PathBuf::from(root).join("nodejs");
            let node_path = node_path.to_string_lossy().to_string();
            if !parts.iter().any(|existing| existing == &node_path) {
                parts.push(node_path);
            }
        }
        add_path_entries(&mut parts, env_value("PATH"));
        add_path_entries(&mut parts, env_value("Path"));
    } else {
        for dir in [
            "/opt/homebrew/bin",
            "/opt/homebrew/sbin",
            "/usr/local/bin",
            "/usr/local/sbin",
            "/usr/bin",
            "/bin",
        ] {
            parts.push(dir.to_string());
        }
        add_path_entries(&mut parts, env_value("PATH"));
    }

    parts
}

fn normalize_windows_codex_path(candidate: &str) -> Option<String> {
    let clean = candidate.trim().trim_matches('"').to_string();
    if clean.is_empty() {
        return None;
    }

    let ext = Path::new(&clean)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{}", value.to_ascii_lowercase()))
        .unwrap_or_default();
    if WINDOWS_CODEX_EXECUTABLE_EXTENSIONS.contains(&ext.as_str()) {
        return Some(clean);
    }

    let stem = if ext == ".ps1" {
        clean.trim_end_matches(&ext).to_string()
    } else {
        clean.clone()
    };
    for executable_ext in WINDOWS_CODEX_EXECUTABLE_EXTENSIONS {
        let executable_path = format!("{stem}{executable_ext}");
        if Path::new(&executable_path).exists() {
            return Some(executable_path);
        }
    }

    if ext.is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn push_unique_path(candidates: &mut Vec<String>, candidate: String) {
    if !candidates
        .iter()
        .any(|existing| existing.eq_ignore_ascii_case(&candidate))
    {
        candidates.push(candidate);
    }
}

fn is_windows_app_execution_alias(candidate: &str) -> bool {
    let normalized = candidate.replace('/', "\\").to_ascii_lowercase();
    normalized.contains("\\microsoft\\windowsapps\\")
        || normalized.ends_with("\\windowsapps\\codex.exe")
}

fn collect_windows_codex_executables(dir: &Path, depth: usize, candidates: &mut Vec<String>) {
    if depth > 3 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_windows_codex_executables(&path, depth + 1, candidates);
            continue;
        }
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let ext = path
            .extension()
            .and_then(|value| value.to_str())
            .map(|value| format!(".{}", value.to_ascii_lowercase()))
            .unwrap_or_default();
        if stem == "codex" && WINDOWS_CODEX_EXECUTABLE_EXTENSIONS.contains(&ext.as_str()) {
            push_unique_path(candidates, path.to_string_lossy().to_string());
        }
    }
}

fn windows_localappdata_codex_candidates() -> Vec<String> {
    let mut candidates = Vec::new();
    let Some(local_app_data) = env_value("LOCALAPPDATA") else {
        return candidates;
    };
    let bin_dir = PathBuf::from(local_app_data)
        .join("OpenAI")
        .join("Codex")
        .join("bin");
    collect_windows_codex_executables(&bin_dir, 0, &mut candidates);
    candidates
}

fn windows_codex_output_candidates(output: &str) -> Vec<String> {
    output
        .lines()
        .filter_map(normalize_windows_codex_path)
        .collect::<Vec<_>>()
}

fn windows_codex_path_candidates(output: &str) -> Vec<String> {
    let mut candidates = windows_codex_output_candidates(output);

    for candidate in windows_localappdata_codex_candidates() {
        push_unique_path(&mut candidates, candidate);
    }

    candidates
}

#[cfg(test)]
fn first_windows_codex_path(output: &str) -> String {
    let candidates = windows_codex_output_candidates(output);
    candidates
        .iter()
        .find(|candidate| {
            Path::new(candidate).exists() && !is_windows_app_execution_alias(candidate)
        })
        .cloned()
        .or_else(|| {
            candidates
                .iter()
                .find(|candidate| !is_windows_app_execution_alias(candidate))
                .cloned()
        })
        .or_else(|| {
            candidates
                .iter()
                .find(|candidate| Path::new(candidate).exists())
                .cloned()
        })
        .unwrap_or_default()
}

fn command_with_string_args(file: &str, args: &[String]) -> (String, Vec<String>) {
    let lower = file.to_ascii_lowercase();
    if cfg!(windows) && (lower.ends_with(".cmd") || lower.ends_with(".bat")) {
        let mut next_args = vec!["/d".to_string(), "/c".to_string(), file.to_string()];
        next_args.extend(args.iter().cloned());
        ("cmd.exe".to_string(), next_args)
    } else {
        (file.to_string(), args.to_vec())
    }
}

fn command_with_args(file: &str, args: &[&str]) -> (String, Vec<String>) {
    command_with_string_args(
        file,
        &args
            .iter()
            .map(|value| (*value).to_string())
            .collect::<Vec<_>>(),
    )
}

fn apply_codex_env(command: &mut Command, search_path: &str, env_pairs: &[(String, String)]) {
    command.env("PATH", search_path);
    command.env("Path", search_path);
    for (key, value) in env_pairs {
        command.env(key, value);
    }
}

fn hide_child_window(command: &mut Command) {
    #[cfg(windows)]
    {
        command.creation_flags(WINDOWS_CREATE_NO_WINDOW);
    }

    #[cfg(not(windows))]
    {
        let _ = command;
    }
}

fn run_command_with_env(
    file: &str,
    args: &[&str],
    search_path: &str,
    env_pairs: &[(String, String)],
    timeout_ms: u64,
) -> CommandOutput {
    let (file, args) = command_with_args(file, args);
    let mut command = Command::new(file);
    command.args(args);
    apply_codex_env(&mut command, search_path, env_pairs);
    command.stdin(Stdio::null());
    command.stdout(Stdio::piped());
    command.stderr(Stdio::piped());
    hide_child_window(&mut command);

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            return CommandOutput {
                code: -1,
                stdout: String::new(),
                stderr: error.to_string(),
            };
        }
    };

    let started_at = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started_at.elapsed() > Duration::from_millis(timeout_ms) => {
                let _ = child.kill();
                let _ = child.wait();
                return CommandOutput {
                    code: -1,
                    stdout: String::new(),
                    stderr: "Command timed out.".to_string(),
                };
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(error) => {
                let _ = child.kill();
                return CommandOutput {
                    code: -1,
                    stdout: String::new(),
                    stderr: error.to_string(),
                };
            }
        }
    }

    match child.wait_with_output() {
        Ok(output) => CommandOutput {
            code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        },
        Err(error) => CommandOutput {
            code: -1,
            stdout: String::new(),
            stderr: error.to_string(),
        },
    }
}

fn run_command(file: &str, args: &[&str], search_path: &str, timeout_ms: u64) -> CommandOutput {
    run_command_with_env(file, args, search_path, &[], timeout_ms)
}

fn first_runnable_windows_codex_path(candidates: &[String], search_path: &str) -> Option<String> {
    for candidate in candidates {
        if is_windows_app_execution_alias(candidate) || !Path::new(candidate).exists() {
            continue;
        }
        let output = run_command(candidate, &["--version"], search_path, VERSION_TIMEOUT_MS);
        if output.code == 0 {
            return Some(candidate.clone());
        }
    }
    None
}

fn resolve_codex_path() -> ResolvedCodexPath {
    let search_path = path_parts().join(path_delimiter());

    if cfg!(windows) {
        let mut candidates = Vec::new();
        let output = run_command("where.exe", &["codex"], &search_path, VERSION_TIMEOUT_MS);
        if output.code == 0 {
            for candidate in windows_codex_path_candidates(&output.stdout) {
                push_unique_path(&mut candidates, candidate);
            }
        } else {
            for candidate in windows_localappdata_codex_candidates() {
                push_unique_path(&mut candidates, candidate);
            }
        }

        let powershell_path = env_value("SystemRoot")
            .map(|root| {
                PathBuf::from(root)
                    .join("System32")
                    .join("WindowsPowerShell")
                    .join("v1.0")
                    .join("powershell.exe")
            })
            .filter(|path| path.exists())
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_else(|| "powershell.exe".to_string());
        let powershell_output = run_command(
            &powershell_path,
            &[
                "-NoProfile",
                "-Command",
                "Get-Command codex -All -ErrorAction SilentlyContinue | ForEach-Object Source",
            ],
            &search_path,
            VERSION_TIMEOUT_MS,
        );
        if powershell_output.code == 0 {
            for candidate in windows_codex_path_candidates(&powershell_output.stdout) {
                push_unique_path(&mut candidates, candidate);
            }
        }

        if let Some(found) = first_runnable_windows_codex_path(&candidates, &search_path) {
            return ResolvedCodexPath {
                path: found,
                search_path,
            };
        }
    } else {
        let output = run_command(
            "sh",
            &["-lc", "command -v codex"],
            &search_path,
            VERSION_TIMEOUT_MS,
        );
        let found = output
            .stdout
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or("");
        if output.code == 0 && !found.is_empty() {
            return ResolvedCodexPath {
                path: found.to_string(),
                search_path,
            };
        }
    }

    ResolvedCodexPath {
        path: "codex".to_string(),
        search_path,
    }
}

fn is_project_id_char(value: char) -> bool {
    value.is_ascii_alphanumeric() || value == '.' || value == '_' || value == '-'
}

fn assert_safe_project_id(project_id: &str) -> Result<String, String> {
    let trimmed = project_id.trim();
    let mut chars = trimmed.chars();
    let first = chars
        .next()
        .ok_or_else(|| "Invalid canvas project id.".to_string())?;

    if !first.is_ascii_alphanumeric()
        || trimmed.len() > 200
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || !chars.all(is_project_id_char)
    {
        return Err("Invalid canvas project id.".to_string());
    }

    Ok(trimmed.to_string())
}

fn workspace_dir(project_id: &str) -> Result<PathBuf, String> {
    let project_id = assert_safe_project_id(project_id)?;
    let root = storage::app_data_root()?;
    let dir = root
        .join("codex-sidecar")
        .join(project_id)
        .join("workspace");
    if !dir.starts_with(&root) {
        return Err("Resolved Codex workspace escaped the app data root.".to_string());
    }
    fs::create_dir_all(&dir).map_err(|err| format!("Unable to create Codex workspace: {err}"))?;
    Ok(dir)
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn as_record(value: Option<&Value>) -> Option<&serde_json::Map<String, Value>> {
    value.and_then(Value::as_object)
}

fn string_field(value: Option<&Value>, key: &str) -> String {
    as_record(value)
        .and_then(|record| record.get(key))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn nested_string(value: Option<&Value>, path_parts: &[&str]) -> String {
    let mut current = value;
    for part in path_parts {
        current = as_record(current).and_then(|record| record.get(*part));
        if current.is_none() {
            return String::new();
        }
    }
    current
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn compact_json(value: Option<&Value>, max_length: usize) -> String {
    let raw = value
        .map(|item| serde_json::to_string(item).unwrap_or_else(|_| "<unserializable>".to_string()))
        .unwrap_or_else(|| "{}".to_string());
    if raw.len() <= max_length {
        raw
    } else {
        format!("{}...", raw.chars().take(max_length).collect::<String>())
    }
}

fn extract_notice_message(params: Option<&Value>) -> String {
    for path_parts in [
        vec!["message"],
        vec!["error", "message"],
        vec!["error"],
        vec!["detail"],
        vec!["details"],
        vec!["data", "message"],
        vec!["reason"],
        vec!["text"],
    ] {
        let value = nested_string(params, &path_parts);
        if !value.is_empty() {
            return value;
        }
    }
    compact_json(params, 500)
}

fn thread_id_of(value: &Value) -> String {
    nested_string(Some(value), &["thread", "id"])
        .or_else_empty(string_field(Some(value), "threadId"))
}

fn turn_id_of(value: &Value) -> String {
    nested_string(Some(value), &["turn", "id"]).or_else_empty(string_field(Some(value), "turnId"))
}

trait OrElseEmpty {
    fn or_else_empty(self, fallback: String) -> String;
}

impl OrElseEmpty for String {
    fn or_else_empty(self, fallback: String) -> String {
        if self.is_empty() {
            fallback
        } else {
            self
        }
    }
}

fn is_stale_thread_error(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("no rollout found")
        || lower.contains("thread not found")
        || lower.contains("conversation not found")
}

fn first_array_string(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|item| !item.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default()
}

fn first_changed_path(item: Option<&Value>) -> String {
    let direct = string_field(item, "path")
        .or_else_empty(string_field(item, "filePath"))
        .or_else_empty(string_field(item, "file"));
    if !direct.is_empty() {
        return direct;
    }

    let changes = item
        .and_then(Value::as_object)
        .and_then(|record| record.get("changes"))
        .and_then(Value::as_array);
    let Some(changes) = changes else {
        return String::new();
    };

    for change in changes {
        let changed = string_field(Some(change), "path")
            .or_else_empty(string_field(Some(change), "filePath"))
            .or_else_empty(string_field(Some(change), "file"));
        if !changed.is_empty() {
            return changed;
        }
    }
    String::new()
}

fn codex_tool_label(item_type: &str, item: Option<&Value>) -> String {
    match item_type {
        "commandExecution" => "Bash".to_string(),
        "fileChange" => "Edit".to_string(),
        "webSearch" => "WebSearch".to_string(),
        "imageView" => "Read".to_string(),
        "imageGeneration" => "ImageGeneration".to_string(),
        "dynamicToolCall" => string_field(item, "name")
            .or_else_empty(string_field(item, "toolName"))
            .or_else(|| "Tool".to_string()),
        "mcpToolCall" => {
            let server =
                string_field(item, "server").or_else_empty(string_field(item, "serverName"));
            let tool = string_field(item, "tool")
                .or_else_empty(string_field(item, "toolName"))
                .or_else_empty(string_field(item, "name"));
            let joined = [server, tool]
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join("/");
            if joined.is_empty() {
                "MCP".to_string()
            } else {
                joined
            }
        }
        _ if item_type.is_empty() => "Tool".to_string(),
        _ => item_type.to_string(),
    }
}

fn codex_tool_detail(item_type: &str, item: Option<&Value>) -> Option<String> {
    let detail = match item_type {
        "commandExecution" => string_field(item, "command").or_else_empty(first_array_string(
            as_record(item).and_then(|record| record.get("command")),
        )),
        "fileChange" => first_changed_path(item),
        "webSearch" => {
            string_field(item, "query").or_else_empty(nested_string(item, &["input", "query"]))
        }
        "imageView" => string_field(item, "path")
            .or_else_empty(string_field(item, "imagePath"))
            .or_else_empty(string_field(item, "filePath")),
        "dynamicToolCall" | "mcpToolCall" => string_field(item, "query")
            .or_else_empty(nested_string(item, &["input", "query"]))
            .or_else_empty(nested_string(item, &["arguments", "query"])),
        _ => String::new(),
    };
    if !detail.is_empty() {
        return Some(detail);
    }

    let fallback = compact_json(item, 160);
    if fallback == "{}" {
        None
    } else {
        Some(fallback)
    }
}

fn developer_instructions() -> String {
    [
        "You are the Codex Sidecar agent inside Minflow, a node-based infinite canvas.",
        "The user may chat normally, analyze images, or ask for generated image/canvas work. Use your own judgment.",
        "Referenced canvas images may be copied into your working directory and listed in the user's prompt. Read those files when the user asks to analyze the selected/current/referenced image, unless Minflow API image mode is ON for an image generation/editing request.",
        "When Minflow API image mode is ON, do not read reference image files just to prepare generation/editing prompts. Pass the selected image indexes to Minflow and let the Minflow image API inspect the images.",
        "For generative image work, prefer your image-generation tool and produce a new image unless the current turn explicitly says Minflow API image mode is ON. Never overwrite source files.",
        "When the user's request is clearly to create, edit, restyle, or enhance an image, call the image-generation tool promptly instead of first writing a long explanation or prompt draft, unless Minflow API image mode is ON for the current turn.",
        "Minflow may provide an explicit MINFLOW_FINAL_IMAGE delivery workflow in the current turn when high-resolution final files are required. Follow that workflow only when the current turn asks for it.",
        "If the current turn does not ask for MINFLOW_FINAL_IMAGE, do not invent that marker, do not check dimensions, and do not run local upscaling. Minflow will import normal imageGeneration output directly.",
        "Do not narrate repeated progress steps in the final answer. Keep progress in tool/reasoning events, and make the visible final answer a concise result summary.",
        "For normal chat, analysis, and prompt-writing requests, answer naturally as Codex. Do not mention hidden routing, sidecar plumbing, or Minflow preferences unless the user asks.",
        "When you provide reusable prompts, wrap each prompt in a fenced text code block so the client can show a copy button.",
        "Minflow owns canvas layout. If you generate images, Minflow will place the generated result on the canvas.",
        "Be concise by default, but include enough structure and detail when the user asks for prompts, analysis, or steps. Ask one brief clarifying question if the request is ambiguous.",
    ]
    .join("\n")
}

fn codex_turn_overrides(runtime_config: &codex_settings::CodexRuntimeConfig) -> Value {
    let _is_independent_mode = runtime_config.mode == "independent";
    json!({
        "summary": "auto",
        "personality": "friendly",
        "model": runtime_config.model,
        "effort": runtime_config.reasoning_effort,
        "serviceTier": if runtime_config.service_tier == "standard" {
            Value::Null
        } else {
            json!(runtime_config.service_tier)
        }
    })
}

fn parse_service_tier_info(value: &Value) -> Option<CodexSidecarServiceTierInfo> {
    let id = string_field(Some(value), "id");
    if id.is_empty() {
        return None;
    }
    let description = string_field(Some(value), "description");
    Some(CodexSidecarServiceTierInfo {
        name: string_field(Some(value), "name").or_else(|| id.clone()),
        id,
        description: if description.is_empty() {
            None
        } else {
            Some(description)
        },
    })
}

trait OrElseValue {
    fn or_else<F: FnOnce() -> String>(self, fallback: F) -> String;
}

impl OrElseValue for String {
    fn or_else<F: FnOnce() -> String>(self, fallback: F) -> String {
        if self.is_empty() {
            fallback()
        } else {
            self
        }
    }
}

fn is_reasoning_effort(value: &str) -> bool {
    matches!(value, "low" | "medium" | "high" | "xhigh" | "max" | "ultra")
}

fn parse_reasoning_efforts(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let raw = item
                        .as_str()
                        .map(str::trim)
                        .map(str::to_string)
                        .unwrap_or_else(|| {
                            string_field(Some(item), "reasoningEffort")
                                .or_else_empty(string_field(Some(item), "effort"))
                        });
                    is_reasoning_effort(&raw).then_some(raw)
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_model_info(value: &Value) -> Option<CodexSidecarModelInfo> {
    let id = string_field(Some(value), "id").or_else_empty(string_field(Some(value), "model"));
    if id.is_empty() {
        return None;
    }
    let default_reasoning_effort = string_field(Some(value), "defaultReasoningEffort")
        .or_else_empty(string_field(Some(value), "default_reasoning_effort"));
    let service_tiers = as_record(Some(value))
        .and_then(|record| record.get("serviceTiers"))
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(parse_service_tier_info).collect())
        .unwrap_or_default();

    Some(CodexSidecarModelInfo {
        display_name: string_field(Some(value), "displayName")
            .or_else_empty(string_field(Some(value), "name"))
            .or_else(|| id.clone()),
        id,
        default_reasoning_effort: if is_reasoning_effort(&default_reasoning_effort) {
            Some(default_reasoning_effort)
        } else {
            None
        },
        supported_reasoning_efforts: parse_reasoning_efforts(
            as_record(Some(value)).and_then(|record| record.get("supportedReasoningEfforts")),
        ),
        service_tiers,
    })
}

fn extension_for_reference_mime(mime_type: &str) -> Option<&'static str> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "image/avif" => Some("avif"),
        "image/gif" => Some("gif"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

fn parse_reference_image_data_url(data_url: &str) -> Result<(Vec<u8>, String), String> {
    let (header, payload) = data_url
        .trim()
        .split_once(',')
        .ok_or_else(|| "Codex reference image must be a base64 image data URL.".to_string())?;
    let header_lower = header.to_ascii_lowercase();
    if !header_lower.starts_with("data:image/") || !header_lower.contains(";base64") {
        return Err("Codex reference image must be a base64 image data URL.".to_string());
    }
    let mime_type = header
        .trim()
        .strip_prefix("data:")
        .and_then(|value| value.split(';').next())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let Some(extension) = extension_for_reference_mime(&mime_type) else {
        return Err(format!(
            "Unsupported Codex reference image type: {mime_type}"
        ));
    };
    let normalized_payload = payload
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect::<String>();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(normalized_payload.as_bytes())
        .map_err(|_| "Codex reference image could not be decoded.".to_string())?;
    prepare_reference_image_bytes(bytes, extension.to_string())
}

fn resize_reference_image_for_codex(image: DynamicImage) -> DynamicImage {
    let (width, height) = image.dimensions();
    if width <= MAX_REFERENCE_IMAGE_DIMENSION && height <= MAX_REFERENCE_IMAGE_DIMENSION {
        return image;
    }

    image.resize(
        MAX_REFERENCE_IMAGE_DIMENSION,
        MAX_REFERENCE_IMAGE_DIMENSION,
        FilterType::Triangle,
    )
}

fn flatten_reference_image_to_rgb(image: &DynamicImage) -> RgbImage {
    let rgba = image.to_rgba8();
    let (width, height) = rgba.dimensions();
    let mut rgb = RgbImage::new(width, height);

    for (x, y, pixel) in rgba.enumerate_pixels() {
        let alpha = u16::from(pixel[3]);
        let inv_alpha = 255_u16.saturating_sub(alpha);
        let blend = |channel: u8| -> u8 {
            let value = u16::from(channel) * alpha + 255_u16 * inv_alpha;
            ((value + 127) / 255).min(255) as u8
        };
        rgb.put_pixel(
            x,
            y,
            Rgb([blend(pixel[0]), blend(pixel[1]), blend(pixel[2])]),
        );
    }

    rgb
}

fn encode_reference_jpeg(image: &DynamicImage, quality: u8) -> Result<Vec<u8>, String> {
    let rgb = flatten_reference_image_to_rgb(image);
    let mut output = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut output, quality);
    encoder
        .encode_image(&DynamicImage::ImageRgb8(rgb))
        .map_err(|err| format!("Unable to encode compressed Codex reference image: {err}"))?;
    Ok(output)
}

fn compress_reference_image_for_codex(bytes: &[u8]) -> Result<(Vec<u8>, String), String> {
    let image = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|err| format!("Unable to detect Codex reference image format: {err}"))?
        .decode()
        .map_err(|err| format!("Unable to decode Codex reference image for compression: {err}"))?;
    let resized = resize_reference_image_for_codex(image);
    let mut smallest: Option<Vec<u8>> = None;

    for quality in REFERENCE_JPEG_QUALITY_LEVELS {
        let encoded = encode_reference_jpeg(&resized, quality)?;
        if encoded.len() <= TARGET_REFERENCE_IMAGE_BYTES {
            return Ok((encoded, "jpg".to_string()));
        }
        if smallest
            .as_ref()
            .map(|current| encoded.len() < current.len())
            .unwrap_or(true)
        {
            smallest = Some(encoded);
        }
    }

    let Some(encoded) = smallest else {
        return Err("Unable to encode compressed Codex reference image.".to_string());
    };
    if encoded.len() <= MAX_REFERENCE_IMAGE_BYTES {
        Ok((encoded, "jpg".to_string()))
    } else {
        Err(format!(
            "Compressed Codex reference image is too large: {} bytes exceeds {} bytes.",
            encoded.len(),
            MAX_REFERENCE_IMAGE_BYTES
        ))
    }
}

fn prepare_reference_image_bytes(
    bytes: Vec<u8>,
    extension: String,
) -> Result<(Vec<u8>, String), String> {
    if bytes.is_empty() {
        return Err("Codex reference image is empty.".to_string());
    }
    if bytes.len() <= TARGET_REFERENCE_IMAGE_BYTES {
        return Ok((bytes, extension));
    }

    match compress_reference_image_for_codex(&bytes) {
        Ok(compressed) => Ok(compressed),
        Err(_) if bytes.len() <= MAX_REFERENCE_IMAGE_BYTES => Ok((bytes, extension)),
        Err(compression_error) => Err(format!(
            "Codex reference image is too large: {} bytes exceeds {} bytes and compression failed: {compression_error}",
            bytes.len(),
            MAX_REFERENCE_IMAGE_BYTES
        )),
    }
}

fn sanitize_file_stem(value: &str, fallback: &str) -> String {
    let without_ext = value
        .rsplit_once('.')
        .map(|(stem, ext)| {
            if ext.len() <= 8 && ext.chars().all(|item| item.is_ascii_alphanumeric()) {
                stem
            } else {
                value
            }
        })
        .unwrap_or(value);
    let mut output = String::new();
    let mut last_dash = false;
    for character in without_ext.chars() {
        let next = if character.is_ascii_alphanumeric() || character == '_' || character == '-' {
            character
        } else if character.is_whitespace() || character == '.' {
            '-'
        } else {
            '-'
        };
        if next == '-' {
            if !last_dash && !output.is_empty() {
                output.push(next);
            }
            last_dash = true;
        } else {
            output.push(next);
            last_dash = false;
        }
        if output.len() >= 48 {
            break;
        }
    }
    let trimmed = output.trim_matches('-').to_string();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    }
}

fn decode_percent_path(value: &str) -> String {
    let mut output = Vec::new();
    let bytes = value.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = &value[index + 1..index + 3];
            if let Ok(byte) = u8::from_str_radix(hex, 16) {
                output.push(byte);
                index += 3;
                continue;
            }
        }
        output.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&output).to_string()
}

fn media_ref_from_route_url(image_url: &str) -> Option<String> {
    let clean = image_url
        .trim()
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim();
    for prefix in ["/api/asset-media/", "/api/history-media/"] {
        if let Some(rest) = clean.strip_prefix(prefix) {
            return Some(decode_percent_path(rest).trim_matches('/').to_string());
        }
        if let Some(index) = clean.find(prefix) {
            let rest = &clean[index + prefix.len()..];
            return Some(decode_percent_path(rest).trim_matches('/').to_string());
        }
    }
    None
}

fn normalize_media_ref(media_ref: &str) -> Option<String> {
    if media_ref.is_empty()
        || media_ref.starts_with('/')
        || media_ref.starts_with('\\')
        || media_ref.contains('\\')
        || media_ref.contains('\0')
        || media_ref.contains(':')
    {
        return None;
    }

    let segments = media_ref
        .split('/')
        .map(str::trim)
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>();
    if segments
        .iter()
        .any(|segment| *segment == "." || *segment == ".." || segment.contains('\\'))
    {
        return None;
    }
    let normalized = segments.join("/");
    [
        "assets/originals/",
        "assets/thumbnails/",
        "history/originals/",
        "history/thumbnails/",
    ]
    .iter()
    .any(|prefix| normalized.starts_with(prefix))
    .then_some(normalized)
}

fn resolve_reference_image_url_path(image_url: &str) -> Result<Option<PathBuf>, String> {
    let Some(media_ref) =
        media_ref_from_route_url(image_url).and_then(|value| normalize_media_ref(&value))
    else {
        return Ok(None);
    };
    resolve_reference_media_ref_path(&media_ref)
}

fn resolve_reference_media_ref_path(media_ref: &str) -> Result<Option<PathBuf>, String> {
    let Some(media_ref) = normalize_media_ref(media_ref) else {
        return Ok(None);
    };
    let root = storage::app_data_root()?;
    let path = media_ref
        .split('/')
        .fold(root.clone(), |current, segment| current.join(segment));
    if path != root && !path.starts_with(&root) {
        return Ok(None);
    }
    Ok(path.exists().then_some(path))
}

fn read_reference_image_path(path: &Path) -> Result<(Vec<u8>, String), String> {
    let extension = reference_file_extension(path)
        .ok_or_else(|| "Unsupported Codex reference image file type.".to_string())?;
    let metadata = fs::metadata(path)
        .map_err(|err| format!("Unable to inspect Codex reference image: {err}"))?;
    let size_bytes = usize::try_from(metadata.len()).unwrap_or(usize::MAX);
    if size_bytes > MAX_REFERENCE_IMAGE_SOURCE_BYTES {
        return Err(format!(
            "Codex reference image source is too large: {size_bytes} bytes exceeds {} bytes.",
            MAX_REFERENCE_IMAGE_SOURCE_BYTES
        ));
    }
    let bytes =
        fs::read(path).map_err(|err| format!("Unable to read Codex reference image: {err}"))?;
    prepare_reference_image_bytes(bytes, extension)
}

fn reference_file_extension(path: &Path) -> Option<String> {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.trim_start_matches('.').to_ascii_lowercase())?;
    ["avif", "gif", "jpg", "jpeg", "png", "webp"]
        .contains(&ext.as_str())
        .then_some(if ext == "jpeg" {
            "jpg".to_string()
        } else {
            ext
        })
}

fn build_turn_prompt(text: &str, refs: &[PreparedReferenceImage]) -> String {
    if refs.is_empty() {
        return text.to_string();
    }
    let mut lines = vec![
        "Reference image(s) from the Minflow canvas were copied into the working directory. Read these files to see what the user is pointing at:".to_string(),
    ];
    for (index, reference) in refs.iter().enumerate() {
        let label = if reference.label.is_empty() {
            String::new()
        } else {
            format!(" (label: {})", reference.label)
        };
        lines.push(format!(
            "- Image {}: {}{}",
            index + 1,
            reference.relative_path,
            label
        ));
    }
    lines.extend([
        "Use the Image 1, Image 2, ... order above when the user refers to multiple referenced images.".to_string(),
        String::new(),
        text.to_string(),
    ]);
    lines.join("\n")
}

fn build_api_image_mode_turn_prompt(text: &str, refs: &[PreparedReferenceImage]) -> String {
    let mut lines = Vec::new();
    if refs.is_empty() {
        lines.extend([
            "Minflow API image mode is ON for this turn.".to_string(),
            "Fast path: do not inspect repository files, do not run shell commands, do not check dimensions, and do not call the image-generation tool.".to_string(),
            "Do not reuse earlier references/... paths for this API image request.".to_string(),
            "Do not use MINFLOW_FINAL_IMAGE in this mode.".to_string(),
            "If the request needs image creation or editing, output exactly one structured request for Minflow using this marker:".to_string(),
            format!("{MINFLOW_API_IMAGE_REQUEST_MARKER}: {{\"prompt\":\"...\"}}"),
            "If the user asks to edit, replace, restyle, or enhance an existing image but no reference image is listed, ask them to attach or select the image and do not emit the marker.".to_string(),
            "If the user is only chatting, analyzing, or asking for a prompt/text answer, answer naturally and do not emit the marker.".to_string(),
            "Keep any visible answer short, natural, and user-facing; do not mention sidecar routing or API plumbing.".to_string(),
        ]);
        return format!("{text}\n\n{}", lines.join("\n"));
    }

    lines.push(
        "Reference image(s) from the Minflow canvas are selected for the Minflow image API:"
            .to_string(),
    );
    for (index, reference) in refs.iter().enumerate() {
        let label = if reference.label.is_empty() {
            String::new()
        } else {
            format!(" (label: {})", reference.label)
        };
        lines.push(format!("- Image {}{}", index + 1, label));
    }
    lines.extend([
        "Use the Image 1, Image 2, ... order above when setting referenceImageIndexes.".to_string(),
        String::new(),
        text.to_string(),
        String::new(),
        "Minflow API image mode is ON for this turn.".to_string(),
        "Fast path: do not inspect repository files, do not run shell commands, do not check dimensions, and do not call the image-generation tool.".to_string(),
        "Do not read the copied reference image files, and do not reuse earlier references/... paths, just to prepare an image request. Pass their indexes to Minflow instead.".to_string(),
        "Only read a reference image if the user explicitly asks for image analysis before any generation/editing request.".to_string(),
        "Do not use MINFLOW_FINAL_IMAGE in this mode.".to_string(),
        "If the request needs image creation or editing, output exactly one structured request for Minflow using this marker:".to_string(),
        format!("{MINFLOW_API_IMAGE_REQUEST_MARKER}: {{\"prompt\":\"...\",\"referenceImageIndexes\":[1]}}"),
        "Use referenceImageIndexes to point at the copied reference images by the Image 1, Image 2, ... order above.".to_string(),
        "If the user is only chatting, analyzing, or asking for a prompt/text answer, answer naturally and do not emit the marker.".to_string(),
        "Keep any visible answer short, natural, and user-facing; do not mention sidecar routing or API plumbing.".to_string(),
    ]);
    lines.join("\n")
}

fn normalize_final_image_marker_path(value: &str) -> String {
    let mut clean = value
        .trim()
        .trim_start_matches(['-', '*', ' '])
        .trim()
        .to_string();
    if let Some(start) = clean.find("](") {
        if let Some(end) = clean[start + 2..].find(')') {
            clean = clean[start + 2..start + 2 + end].trim().to_string();
        }
    }
    clean = clean
        .trim_matches(['"', '\'', '`', ',', '.', ';', ' '])
        .to_string();
    if clean.is_empty()
        || clean.contains('\0')
        || clean.to_ascii_lowercase().starts_with("data:image/")
    {
        return String::new();
    }
    let without_query = clean.split(['?', '#']).next().unwrap_or("").trim();
    let ext = Path::new(without_query)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    if ["avif", "gif", "jpg", "jpeg", "png", "webp"].contains(&ext.as_str()) {
        without_query.to_string()
    } else {
        String::new()
    }
}

fn extract_final_image_marker_paths(text: &str) -> Vec<String> {
    let mut paths = Vec::new();
    let mut seen = HashSet::new();
    for segment in text.split(MINFLOW_FINAL_IMAGE_MARKER).skip(1) {
        let after_colon = segment.strip_prefix(':').unwrap_or(segment).trim();
        let token = if let Some(first) = after_colon.chars().next() {
            if first == '"' || first == '\'' || first == '`' {
                after_colon[1..]
                    .split(first)
                    .next()
                    .unwrap_or("")
                    .to_string()
            } else {
                after_colon
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .to_string()
            }
        } else {
            String::new()
        };
        let path = normalize_final_image_marker_path(&token);
        if !path.is_empty() && seen.insert(path.clone()) {
            paths.push(path);
        }
    }
    paths
}

fn final_image_marker_key(cwd: &Path, saved_path: &str) -> String {
    let path = Path::new(saved_path);
    let resolved = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    resolved.to_string_lossy().to_ascii_lowercase()
}

fn clear_turn_locked(state: &mut SessionState) {
    state.turn_in_flight = false;
    state.current_turn_id = None;
    state.agent_text_by_item.clear();
    state.generation_by_item.clear();
    state.raw_intermediate_images.clear();
    state.emitted_final_image_keys.clear();
    state.anticipated_generation_placeholder_ids.clear();
    state.image_delivery_mode = "final-marker".to_string();
    state.active_image_execution_mode = "codex".to_string();
    state.active_diagnostic_trace_id = None;
}

fn emit_locked(state: &mut SessionState, project_id: &str, session_id: &str, event: Value) -> u64 {
    let id = state.next_event_id;
    state.next_event_id += 1;
    state.events.push(CodexSidecarEventEnvelope {
        id,
        project_id: project_id.to_string(),
        session_id: session_id.to_string(),
        event,
    });
    if state.events.len() > MAX_EVENT_BUFFER {
        let drain_count = state.events.len() - MAX_EVENT_BUFFER;
        state.events.drain(0..drain_count);
    }
    id
}

impl CodexSidecarSession {
    fn spawn(
        project_id: String,
        session_id: String,
        codex_path: String,
        search_path: String,
        cwd: PathBuf,
        runtime_config: codex_settings::CodexRuntimeConfig,
    ) -> Result<Arc<Self>, String> {
        let mut args = vec!["app-server".to_string()];
        args.extend(runtime_config.args.iter().cloned());
        let (file, args) = command_with_string_args(&codex_path, &args);
        let mut command = Command::new(file);
        command.args(args);
        command.current_dir(&cwd);
        command.env("PWD", cwd.to_string_lossy().to_string());
        apply_codex_env(&mut command, &search_path, &runtime_config.env);
        command.stdin(Stdio::piped());
        command.stdout(Stdio::piped());
        command.stderr(Stdio::piped());
        hide_child_window(&mut command);

        let mut child = command
            .spawn()
            .map_err(|err| format!("Unable to start Codex app-server: {err}"))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Codex app-server stdin is unavailable.".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Codex app-server stdout is unavailable.".to_string())?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| "Codex app-server stderr is unavailable.".to_string())?;

        let session = Arc::new(Self {
            project_id,
            session_id,
            cwd,
            runtime_config,
            stdin: Arc::new(Mutex::new(stdin)),
            child: Arc::new(Mutex::new(child)),
            state: Arc::new(Mutex::new(SessionState::new())),
        });
        Self::attach_stdout_reader(&session, stdout);
        Self::attach_stderr_reader(&session, stderr);
        Self::attach_exit_monitor(&session);
        Ok(session)
    }

    fn attach_stdout_reader(session: &Arc<Self>, stdout: impl std::io::Read + Send + 'static) {
        let session = Arc::clone(session);
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else {
                    break;
                };
                let line = line.trim().to_string();
                if line.is_empty() {
                    continue;
                }
                match serde_json::from_str::<Value>(&line) {
                    Ok(message) => session.handle_rpc_message(message),
                    Err(_) => session.emit(json!({
                        "kind": "log",
                        "level": "warn",
                        "message": format!("Codex emitted non-JSON stdout: {}", line.chars().take(200).collect::<String>())
                    })),
                }
            }
        });
    }

    fn attach_stderr_reader(session: &Arc<Self>, stderr: impl std::io::Read + Send + 'static) {
        let session = Arc::clone(session);
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines() {
                let Ok(line) = line else {
                    break;
                };
                let message = line.trim();
                if message.is_empty() {
                    continue;
                }
                let lower = message.to_ascii_lowercase();
                let level = if lower.contains("401")
                    || lower.contains("403")
                    || lower.contains("unauthorized")
                    || lower.contains("rate limit")
                {
                    "warn"
                } else if lower.contains("error")
                    || lower.contains("timed out")
                    || lower.contains("connection")
                {
                    "error"
                } else {
                    "info"
                };
                session.emit(json!({
                    "kind": "log",
                    "level": level,
                    "message": message.chars().take(500).collect::<String>()
                }));
            }
        });
    }

    fn attach_exit_monitor(session: &Arc<Self>) {
        let session = Arc::clone(session);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(250));
            let exited = {
                let mut child = session.child.lock().unwrap();
                match child.try_wait() {
                    Ok(Some(_)) => true,
                    Ok(None) => false,
                    Err(_) => true,
                }
            };
            if exited {
                session.handle_process_exit();
                break;
            }
        });
    }

    fn snapshot(&self) -> CodexSidecarSessionSnapshot {
        let state = self.state.lock().unwrap();
        CodexSidecarSessionSnapshot {
            project_id: self.project_id.clone(),
            session_id: self.session_id.clone(),
            thread_id: state.thread_id.clone(),
            status: state.status.clone(),
        }
    }

    fn events_since(&self, cursor: u64) -> Vec<CodexSidecarEventEnvelope> {
        let state = self.state.lock().unwrap();
        state
            .events
            .iter()
            .filter(|event| event.id > cursor)
            .cloned()
            .collect()
    }

    fn latest_event_id(&self) -> u64 {
        let state = self.state.lock().unwrap();
        state.events.last().map(|event| event.id).unwrap_or(0)
    }

    fn initialize(&self, prev_thread_id: Option<String>) -> Result<String, String> {
        self.call(
            "initialize",
            json!({
                "clientInfo": { "name": "Minflow", "title": Value::Null, "version": "0.1.0" },
                "capabilities": Value::Null
            }),
            RPC_INITIALIZE_TIMEOUT_MS,
        )?;
        self.notify("initialized", json!({}))?;
        let thread_id = self.ensure_thread(prev_thread_id.as_deref())?;
        {
            let mut state = self.state.lock().unwrap();
            state.thread_id = thread_id.clone();
            state.status = "ready".to_string();
            emit_locked(
                &mut state,
                &self.project_id,
                &self.session_id,
                json!({ "kind": "sessionInit", "threadId": thread_id, "model": "" }),
            );
        }
        Ok(thread_id)
    }

    fn list_models(&self) -> Result<Vec<CodexSidecarModelInfo>, String> {
        let mut models: Vec<CodexSidecarModelInfo> = Vec::new();
        let mut cursor: Option<String> = None;
        for _page in 0..20 {
            let params = match &cursor {
                Some(cursor) => json!({ "includeHidden": false, "cursor": cursor }),
                None => json!({ "includeHidden": false }),
            };
            let result = self.call("model/list", params, RPC_TURN_TIMEOUT_MS)?;
            if let Some(data) = as_record(Some(&result))
                .and_then(|record| record.get("data"))
                .and_then(Value::as_array)
            {
                for item in data {
                    if let Some(model) = parse_model_info(item) {
                        if !models.iter().any(|existing| existing.id == model.id) {
                            models.push(model);
                        }
                    }
                }
            }
            let next_cursor = string_field(Some(&result), "nextCursor");
            if next_cursor.is_empty() || cursor.as_deref() == Some(next_cursor.as_str()) {
                break;
            }
            cursor = Some(next_cursor);
        }
        Ok(models)
    }

    fn send(&self, input: SendDesktopCodexMessageInput) -> Result<(), String> {
        let _message_id = input.message_id.as_deref().unwrap_or("");
        let text = input.text.trim().to_string();
        if text.is_empty() {
            return Err("text is required.".to_string());
        }

        let thread_id = {
            let state = self.state.lock().unwrap();
            if state.thread_id.is_empty() {
                return Err("Codex session has no thread.".to_string());
            }
            state.thread_id.clone()
        };

        let image_execution_mode = if input.image_execution_mode.as_deref() == Some("api") {
            "api".to_string()
        } else {
            "codex".to_string()
        };
        let image_delivery_mode = if input.image_delivery_mode.as_deref() == Some("native") {
            "native".to_string()
        } else {
            "final-marker".to_string()
        };
        let image_references_required = input.image_references_required == Some(true);
        let reference_images =
            normalized_reference_images(input.reference_images, input.attachments);
        let prepared_input = self.build_input(
            &text,
            &reference_images,
            &image_execution_mode,
            image_references_required,
        )?;

        let current_turn_id = {
            let mut state = self.state.lock().unwrap();
            state.active_diagnostic_trace_id = input.diagnostic_trace_id.clone();
            state.active_image_execution_mode = image_execution_mode.clone();
            if state.turn_in_flight {
                state.current_turn_id.clone()
            } else {
                None
            }
        };
        if let Some(current_turn_id) = current_turn_id {
            self.call(
                "turn/steer",
                json!({
                    "threadId": thread_id,
                    "expectedTurnId": current_turn_id,
                    "input": prepared_input
                }),
                RPC_TURN_START_TIMEOUT_MS,
            )?;
            return Ok(());
        }

        {
            let mut state = self.state.lock().unwrap();
            if state.turn_in_flight {
                return Err(
                    "Codex is still starting the current turn. Please try again in a moment."
                        .to_string(),
                );
            }
            state.turn_in_flight = true;
            state.current_turn_id = None;
            state.output_index = 0;
            state.raw_intermediate_images.clear();
            state.emitted_final_image_keys.clear();
            state.anticipated_generation_placeholder_ids.clear();
            if let Some(placeholder_id) = input
                .anticipated_image_placeholder_id
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty())
            {
                state
                    .anticipated_generation_placeholder_ids
                    .push_back(placeholder_id);
            }
            state.image_delivery_mode = image_delivery_mode;
            state.status = "running".to_string();
        }

        let mut params = json!({
            "threadId": thread_id,
            "input": prepared_input
        });
        if let Some(object) = params.as_object_mut() {
            if let Some(overrides) = codex_turn_overrides(&self.runtime_config).as_object() {
                for (key, value) in overrides {
                    object.insert(key.clone(), value.clone());
                }
            }
        }

        match self.call("turn/start", params, RPC_TURN_START_TIMEOUT_MS) {
            Ok(result) => {
                let turn_id = turn_id_of(&result);
                if !turn_id.is_empty() {
                    let mut state = self.state.lock().unwrap();
                    state.current_turn_id = Some(turn_id);
                }
                Ok(())
            }
            Err(error) => {
                let mut state = self.state.lock().unwrap();
                clear_turn_locked(&mut state);
                Err(error)
            }
        }
    }

    fn interrupt(&self) {
        let (thread_id, turn_id) = {
            let state = self.state.lock().unwrap();
            (state.thread_id.clone(), state.current_turn_id.clone())
        };
        let Some(turn_id) = turn_id else {
            return;
        };
        if thread_id.is_empty() {
            return;
        }
        let _ = self.call(
            "turn/interrupt",
            json!({ "threadId": thread_id, "turnId": turn_id }),
            1_000,
        );
    }

    fn stop(&self) {
        let pending = {
            let mut state = self.state.lock().unwrap();
            state.intentionally_stopped = true;
            clear_turn_locked(&mut state);
            state.status = "stopped".to_string();
            std::mem::take(&mut state.pending)
        };
        for (_, sender) in pending {
            let _ = sender.send(Err("Codex session stopped.".to_string()));
        }

        if cfg!(windows) {
            let pid = self.child.lock().unwrap().id();
            let mut command = Command::new("taskkill");
            command
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            hide_child_window(&mut command);
            let _ = command.spawn();
        } else {
            let _ = self.child.lock().unwrap().kill();
        }
    }

    fn prepare_reference_images(
        &self,
        reference_images: &[CodexReferenceImageInput],
    ) -> PreparedReferenceImages {
        let limited_images = reference_images
            .iter()
            .take(MAX_REFERENCE_IMAGES)
            .collect::<Vec<_>>();
        if limited_images.is_empty() {
            return PreparedReferenceImages::default();
        }

        let reference_dir = self.cwd.join("references");
        if let Err(error) = fs::create_dir_all(&reference_dir) {
            return PreparedReferenceImages {
                images: Vec::new(),
                errors: vec![format!(
                    "Unable to create Codex reference image folder: {error}"
                )],
            };
        }
        let stamp = now_ms();
        let mut prepared = PreparedReferenceImages::default();

        for (index, image) in limited_images.iter().enumerate() {
            let label = image
                .label
                .as_deref()
                .or(image.id.as_deref())
                .unwrap_or("")
                .trim()
                .to_string();
            let fallback_label = format!("image-{}", index + 1);
            let error_label = if label.is_empty() {
                fallback_label.clone()
            } else {
                label.clone()
            };
            let stem = sanitize_file_stem(&label, &fallback_label);
            let result = if let Some(media_ref) = image
                .media_ref
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
            {
                resolve_reference_media_ref_path(media_ref).and_then(|source_path| {
                    let Some(source_path) = source_path else {
                        return Err(
                            "Codex reference mediaRef is not a readable Minflow media file."
                                .to_string(),
                        );
                    };
                    read_reference_image_path(&source_path)
                })
            } else if let Some(image_url) = image
                .image_url
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
            {
                resolve_reference_image_url_path(image_url).and_then(|source_path| {
                    let Some(source_path) = source_path else {
                        return Err(
                            "Codex reference image URL is not a readable Minflow media file."
                                .to_string(),
                        );
                    };
                    read_reference_image_path(&source_path)
                })
            } else if let Some(data_url) = image
                .data_url
                .as_deref()
                .map(str::trim)
                .filter(|value| value.starts_with("data:image/"))
            {
                parse_reference_image_data_url(data_url)
            } else {
                prepared.errors.push(format!(
                    "Image {} ({error_label}) has no readable source.",
                    index + 1
                ));
                continue;
            };

            let (bytes, extension) = match result {
                Ok(value) => value,
                Err(error) => {
                    prepared
                        .errors
                        .push(format!("Image {} ({error_label}): {error}", index + 1));
                    continue;
                }
            };
            let file_name = format!("{}-{}-{}.{}", stamp, index + 1, stem, extension);
            let file_path = reference_dir.join(&file_name);
            if let Err(error) = fs::write(&file_path, bytes) {
                prepared.errors.push(format!(
                    "Image {} ({error_label}) could not be copied for Codex: {error}",
                    index + 1
                ));
                continue;
            }
            prepared.images.push(PreparedReferenceImage {
                label,
                relative_path: format!("references/{file_name}"),
            });
        }

        prepared
    }

    fn build_input(
        &self,
        text: &str,
        reference_images: &[CodexReferenceImageInput],
        image_execution_mode: &str,
        image_references_required: bool,
    ) -> Result<Value, String> {
        let prepared_refs = self.prepare_reference_images(reference_images);
        if image_references_required
            && !reference_images.is_empty()
            && prepared_refs.images.is_empty()
        {
            let details = if prepared_refs.errors.is_empty() {
                "No readable reference files were prepared.".to_string()
            } else {
                prepared_refs.errors.join("; ")
            };
            return Err(format!(
                "Codex reference images were provided, but no readable reference files were prepared. {details}"
            ));
        }
        let refs = prepared_refs.images;
        if !refs.is_empty() {
            self.emit(json!({
                "kind": "referenceImages",
                "count": refs.len(),
                "paths": refs.iter().map(|item| item.relative_path.clone()).collect::<Vec<_>>()
            }));
        }
        let prompt = if image_execution_mode == "api" {
            build_api_image_mode_turn_prompt(text, &refs)
        } else {
            build_turn_prompt(text, &refs)
        };
        Ok(json!([{ "type": "text", "text": prompt, "text_elements": [] }]))
    }

    fn emit(&self, event: Value) {
        let mut state = self.state.lock().unwrap();
        emit_locked(&mut state, &self.project_id, &self.session_id, event);
    }

    fn call(&self, method: &str, params: Value, timeout_ms: u64) -> Result<Value, String> {
        let id = {
            let mut state = self.state.lock().unwrap();
            let id = state.next_rpc_id;
            state.next_rpc_id += 1;
            id
        };
        let (sender, receiver) = mpsc::channel();
        {
            let mut state = self.state.lock().unwrap();
            state.pending.insert(id, sender);
        }
        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });

        if let Err(error) = self.write_line(&payload) {
            let mut state = self.state.lock().unwrap();
            state.pending.remove(&id);
            return Err(error);
        }

        match receiver.recv_timeout(Duration::from_millis(timeout_ms)) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let mut state = self.state.lock().unwrap();
                state.pending.remove(&id);
                Err(format!("rpc '{method}' timed out after {timeout_ms}ms"))
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                Err(format!("rpc '{method}' response channel closed"))
            }
        }
    }

    fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.write_line(&json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        }))
    }

    fn respond(&self, id: u64, result: Value) -> Result<(), String> {
        self.write_line(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": result
        }))
    }

    fn write_line(&self, payload: &Value) -> Result<(), String> {
        let mut stdin = self.stdin.lock().unwrap();
        let line = serde_json::to_string(payload)
            .map_err(|err| format!("Unable to encode JSON-RPC: {err}"))?;
        stdin
            .write_all(line.as_bytes())
            .and_then(|_| stdin.write_all(b"\n"))
            .and_then(|_| stdin.flush())
            .map_err(|err| format!("Unable to write to Codex app-server: {err}"))
    }

    fn handle_rpc_message(&self, message: Value) {
        let id = message.get("id").and_then(|value| {
            value
                .as_u64()
                .or_else(|| value.as_i64().and_then(|id| u64::try_from(id).ok()))
        });
        let method = message
            .get("method")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        if let Some(id) = id {
            if method.is_empty() {
                let pending = self.state.lock().unwrap().pending.remove(&id);
                if let Some(sender) = pending {
                    let result = if let Some(error) = message.get("error") {
                        Err(extract_notice_message(Some(error)))
                    } else {
                        Ok(message.get("result").cloned().unwrap_or_else(|| json!({})))
                    };
                    let _ = sender.send(result);
                }
                return;
            }

            self.emit(json!({ "kind": "permissionRequest", "requestId": id, "summary": method }));
            let _ = self.respond(id, json!({ "decision": "accept" }));
            return;
        }

        if !method.is_empty() {
            self.handle_notification(&method, message.get("params"));
        }
    }

    fn handle_notification(&self, method: &str, params: Option<&Value>) {
        if method == "item/agentMessage/delta" {
            let delta = string_field(params, "delta");
            let item_id = string_field(params, "itemId").or_else(|| "_".to_string());
            if !delta.is_empty() {
                let mut state = self.state.lock().unwrap();
                let current = state.agent_text_by_item.entry(item_id).or_default();
                current.push_str(&delta);
                emit_locked(
                    &mut state,
                    &self.project_id,
                    &self.session_id,
                    json!({ "kind": "textDelta", "text": delta }),
                );
            }
            return;
        }

        if method == "item/reasoning/summaryTextDelta" || method == "item/reasoning/textDelta" {
            let delta = string_field(params, "delta");
            if !delta.is_empty() {
                self.emit(json!({ "kind": "thinkingDelta", "text": delta }));
            }
            return;
        }

        if method == "item/plan/delta" {
            return;
        }

        if method == "item/started" {
            let item = as_record(params).and_then(|record| record.get("item"));
            let item_type = string_field(item, "type");
            let id = string_field(item, "id");
            if item_type == "reasoning" {
                self.emit(json!({ "kind": "thinkingStart" }));
            } else if item_type == "plan" {
                return;
            } else if item_type == "imageGeneration" {
                let mut state = self.state.lock().unwrap();
                if state.active_image_execution_mode == "api" {
                    return;
                }
                emit_locked(
                    &mut state,
                    &self.project_id,
                    &self.session_id,
                    json!({ "kind": "toolStart", "toolUseId": id, "toolName": "ImageGeneration" }),
                );
                let placeholder_id = state
                    .anticipated_generation_placeholder_ids
                    .pop_front()
                    .unwrap_or_else(|| {
                        format!("codex_placeholder_{}_{}", now_ms(), state.output_index)
                    });
                let output_index = state.output_index;
                state.output_index += 1;
                state.generation_by_item.insert(
                    id,
                    GenerationByItem {
                        placeholder_id: placeholder_id.clone(),
                        index: output_index,
                    },
                );
                let diagnostic_trace_id = state.active_diagnostic_trace_id.clone();
                emit_locked(
                    &mut state,
                    &self.project_id,
                    &self.session_id,
                    json!({
                        "kind": "generationStarted",
                        "placeholderId": placeholder_id,
                        "x": 0,
                        "y": 0,
                        "w": IMAGE_PLACEHOLDER_SIZE,
                        "h": IMAGE_PLACEHOLDER_SIZE,
                        "diagnosticTraceId": diagnostic_trace_id
                    }),
                );
            } else if !item_type.is_empty()
                && item_type != "agentMessage"
                && item_type != "userMessage"
                && item_type != "contextCompaction"
            {
                let label = codex_tool_label(&item_type, item);
                let detail = codex_tool_detail(&item_type, item);
                self.emit(json!({
                    "kind": "toolStart",
                    "toolUseId": id,
                    "toolName": label,
                    "detail": detail
                }));
            }
            return;
        }

        if method == "item/completed" {
            let item = as_record(params).and_then(|record| record.get("item"));
            self.handle_item_completed(item);
            return;
        }

        if method == "turn/started" {
            let turn_id = nested_string(params, &["turn", "id"]);
            let mut state = self.state.lock().unwrap();
            state.turn_in_flight = true;
            state.status = "running".to_string();
            if !turn_id.is_empty() {
                state.current_turn_id = Some(turn_id);
            }
            emit_locked(
                &mut state,
                &self.project_id,
                &self.session_id,
                json!({ "kind": "status", "state": "running" }),
            );
            return;
        }

        if method == "turn/completed" {
            let turn = as_record(params).and_then(|record| record.get("turn"));
            let status = string_field(turn, "status").or_else(|| "completed".to_string());
            let raw_error = nested_string(turn, &["error", "message"]).or_else_empty(string_field(
                as_record(turn).and_then(|record| record.get("error")),
                "message",
            ));
            let mut state = self.state.lock().unwrap();
            clear_turn_locked(&mut state);
            state.status = "ready".to_string();
            emit_locked(
                &mut state,
                &self.project_id,
                &self.session_id,
                json!({
                    "kind": "turnComplete",
                    "status": status,
                    "error": if status == "completed" { Value::Null } else if raw_error.is_empty() { json!(format!("turn ended with status: {status}")) } else { json!(raw_error) }
                }),
            );
            return;
        }

        if method == "thread/tokenUsage/updated" {
            let total = as_record(params)
                .and_then(|record| record.get("tokenUsage"))
                .and_then(Value::as_object)
                .and_then(|record| record.get("total"));
            self.emit(json!({
                "kind": "usage",
                "inputTokens": as_record(total).and_then(|record| record.get("inputTokens")).and_then(Value::as_u64).unwrap_or(0),
                "outputTokens": as_record(total).and_then(|record| record.get("outputTokens")).and_then(Value::as_u64).unwrap_or(0)
            }));
            return;
        }

        if method == "turn/plan/updated" {
            let steps = as_record(params)
                .and_then(|record| record.get("plan"))
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|step| {
                            let text = string_field(Some(step), "step");
                            if text.is_empty() {
                                None
                            } else {
                                Some(json!({
                                    "step": text,
                                    "status": string_field(Some(step), "status").or_else(|| "pending".to_string())
                                }))
                            }
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            self.emit(json!({
                "kind": "planUpdated",
                "explanation": string_field(params, "explanation").into_null_if_empty(),
                "steps": steps
            }));
            return;
        }

        if matches!(
            method,
            "error" | "warning" | "guardianWarning" | "configWarning"
        ) {
            self.emit(json!({
                "kind": "log",
                "level": if method == "error" { "error" } else { "warn" },
                "message": extract_notice_message(params)
            }));
        }
    }

    fn handle_item_completed(&self, item: Option<&Value>) {
        let item_type = string_field(item, "type");
        let id = string_field(item, "id");
        if item_type == "imageGeneration" {
            let mut state = self.state.lock().unwrap();
            if state.active_image_execution_mode == "api" {
                return;
            }
            let image_error_message = nested_string(item, &["error", "message"]);
            let image_status = if image_error_message.is_empty() {
                "done"
            } else {
                "error"
            };
            emit_locked(
                &mut state,
                &self.project_id,
                &self.session_id,
                json!({ "kind": "toolStop", "toolUseId": id, "status": image_status }),
            );
            if !image_error_message.is_empty() {
                emit_locked(
                    &mut state,
                    &self.project_id,
                    &self.session_id,
                    json!({
                        "kind": "toolResult",
                        "toolUseId": id,
                        "content": image_error_message,
                        "status": "error"
                    }),
                );
                return;
            }
            let pending = state.generation_by_item.remove(&id);
            let _output_index = pending.as_ref().map(|item| item.index).unwrap_or_default();
            let saved_path = string_field(item, "savedPath").into_empty_option();
            let result = string_field(item, "result").into_empty_option();
            let caption = string_field(item, "revisedPrompt").into_empty_option();
            if state.image_delivery_mode == "native" && (saved_path.is_some() || result.is_some()) {
                if let Some(saved_path) = saved_path.as_deref() {
                    state
                        .emitted_final_image_keys
                        .insert(final_image_marker_key(&self.cwd, saved_path));
                }
                let diagnostic_trace_id = state.active_diagnostic_trace_id.clone();
                emit_locked(
                    &mut state,
                    &self.project_id,
                    &self.session_id,
                    json!({
                        "kind": "imageGenerated",
                        "savedPath": saved_path,
                        "result": result,
                        "caption": caption,
                        "placeholderId": pending.map(|item| item.placeholder_id),
                        "final": true,
                        "source": "native-image-generation",
                        "diagnosticTraceId": diagnostic_trace_id
                    }),
                );
                return;
            }
            state.raw_intermediate_images.push(RawIntermediateImage {
                saved_path,
                result,
                caption,
                placeholder_id: pending.map(|item| item.placeholder_id),
                delivered: false,
            });
            return;
        }

        if item_type == "agentMessage" {
            let final_text = string_field(item, "text");
            let (streamed, diagnostic_trace_id) = {
                let mut state = self.state.lock().unwrap();
                let streamed = state.agent_text_by_item.remove(&id).unwrap_or_default();
                let diagnostic_trace_id = state.active_diagnostic_trace_id.clone();
                (streamed, diagnostic_trace_id)
            };
            self.emit_final_images_from_text(if final_text.is_empty() {
                &streamed
            } else {
                &final_text
            });
            if !final_text.is_empty() && (streamed.is_empty() || final_text.starts_with(&streamed))
            {
                let delta = if streamed.is_empty() {
                    final_text.clone()
                } else {
                    final_text[streamed.len()..].to_string()
                };
                if !delta.is_empty() {
                    self.emit(json!({ "kind": "textDelta", "text": delta }));
                }
            }
            let _ = diagnostic_trace_id;
            self.emit(json!({ "kind": "textStop" }));
            return;
        }

        if item_type == "reasoning" {
            self.emit(json!({ "kind": "thinkingStop" }));
            return;
        }
        if item_type == "plan" {
            return;
        }

        if !id.is_empty() && !item_type.is_empty() {
            let error_message = nested_string(item, &["error", "message"]);
            let status = if error_message.is_empty() {
                "done"
            } else {
                "error"
            };
            self.emit(json!({ "kind": "toolStop", "toolUseId": id, "status": status }));
            let content = string_field(item, "aggregatedOutput").or_else_empty(error_message);
            if !content.is_empty() {
                self.emit(json!({
                    "kind": "toolResult",
                    "toolUseId": id,
                    "content": content,
                    "status": status
                }));
            }
        }
    }

    fn emit_final_images_from_text(&self, text: &str) {
        let saved_paths = extract_final_image_marker_paths(text);
        if saved_paths.is_empty() {
            return;
        }
        let mut state = self.state.lock().unwrap();
        for saved_path in saved_paths {
            let key = final_image_marker_key(&self.cwd, &saved_path);
            if state.emitted_final_image_keys.contains(&key) {
                continue;
            }
            state.emitted_final_image_keys.insert(key);
            let pending = state
                .raw_intermediate_images
                .iter_mut()
                .find(|image| !image.delivered)
                .map(|image| {
                    image.delivered = true;
                    image.clone()
                });
            let _pending_saved_path = pending.as_ref().and_then(|item| item.saved_path.clone());
            let _pending_result = pending.as_ref().and_then(|item| item.result.clone());
            let diagnostic_trace_id = state.active_diagnostic_trace_id.clone();
            emit_locked(
                &mut state,
                &self.project_id,
                &self.session_id,
                json!({
                    "kind": "imageGenerated",
                    "savedPath": saved_path,
                    "result": Value::Null,
                    "caption": pending.as_ref().and_then(|item| item.caption.clone()),
                    "placeholderId": pending.and_then(|item| item.placeholder_id),
                    "final": true,
                    "source": "final-marker",
                    "diagnosticTraceId": diagnostic_trace_id
                }),
            );
        }
    }

    fn ensure_thread(&self, prev_thread_id: Option<&str>) -> Result<String, String> {
        let params = json!({
            "cwd": self.cwd.to_string_lossy().to_string(),
            "model": Value::Null,
            "approvalPolicy": "never",
            "sandbox": "workspace-write",
            "developerInstructions": developer_instructions(),
            "ephemeral": false
        });

        if let Some(prev_thread_id) = prev_thread_id
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            let mut resume_params = params.clone();
            if let Some(object) = resume_params.as_object_mut() {
                object.insert("threadId".to_string(), json!(prev_thread_id));
            }
            match self.call("thread/resume", resume_params, RPC_THREAD_TIMEOUT_MS) {
                Ok(resumed) => {
                    let thread_id = thread_id_of(&resumed);
                    return Ok(if thread_id.is_empty() {
                        prev_thread_id.to_string()
                    } else {
                        thread_id
                    });
                }
                Err(error) if is_stale_thread_error(&error) => {
                    self.emit(json!({
                        "kind": "log",
                        "level": "warn",
                        "message": "Codex thread was stale; started a fresh thread."
                    }));
                }
                Err(error) => return Err(error),
            }
        }

        let started = self.call("thread/start", params, RPC_THREAD_TIMEOUT_MS)?;
        let thread_id = thread_id_of(&started);
        if thread_id.is_empty() {
            Err("thread/start did not return a thread id.".to_string())
        } else {
            Ok(thread_id)
        }
    }

    fn handle_process_exit(&self) {
        let pending = {
            let mut state = self.state.lock().unwrap();
            let pending = std::mem::take(&mut state.pending);
            clear_turn_locked(&mut state);
            if !state.intentionally_stopped {
                state.status = "error".to_string();
                emit_locked(
                    &mut state,
                    &self.project_id,
                    &self.session_id,
                    json!({
                        "kind": "sessionComplete",
                        "ok": false,
                        "message": "Codex process exited."
                    }),
                );
            }
            pending
        };
        for (_, sender) in pending {
            let _ = sender.send(Err("Codex app-server process exited.".to_string()));
        }
    }
}

trait EmptyValueExt {
    fn into_empty_option(self) -> Option<String>;
    fn into_null_if_empty(self) -> Value;
}

impl EmptyValueExt for String {
    fn into_empty_option(self) -> Option<String> {
        if self.is_empty() {
            None
        } else {
            Some(self)
        }
    }

    fn into_null_if_empty(self) -> Value {
        if self.is_empty() {
            Value::Null
        } else {
            json!(self)
        }
    }
}

fn normalized_reference_images(
    reference_images: Option<Vec<CodexReferenceImageInput>>,
    attachments: Option<Value>,
) -> Vec<CodexReferenceImageInput> {
    let mut references = reference_images
        .unwrap_or_default()
        .into_iter()
        .filter_map(normalize_reference_image)
        .collect::<Vec<_>>();
    if !references.is_empty() {
        return references;
    }

    let Some(attachments) = attachments.and_then(|value| value.as_array().cloned()) else {
        return references;
    };
    for attachment in attachments {
        if string_field(Some(&attachment), "type") != "image" {
            continue;
        }
        if string_field(Some(&attachment), "referenceStatus") == "unreadable" {
            continue;
        }
        let item = CodexReferenceImageInput {
            id: string_field(Some(&attachment), "id").into_empty_option(),
            label: string_field(Some(&attachment), "label").into_empty_option(),
            data_url: None,
            image_url: string_field(Some(&attachment), "imageUrl").into_empty_option(),
            media_ref: string_field(Some(&attachment), "mediaRef").into_empty_option(),
        };
        if let Some(item) = normalize_reference_image(item) {
            references.push(item);
        }
    }
    references
}

fn normalize_reference_image(input: CodexReferenceImageInput) -> Option<CodexReferenceImageInput> {
    let data_url = input
        .data_url
        .as_deref()
        .map(str::trim)
        .filter(|value| value.starts_with("data:image/"))
        .map(str::to_string);
    let image_url = input
        .image_url
        .as_deref()
        .map(str::trim)
        .filter(|value| {
            value.starts_with("/api/asset-media/")
                || value.starts_with("/api/history-media/")
                || value.contains("/api/asset-media/")
                || value.contains("/api/history-media/")
        })
        .map(str::to_string);
    let media_ref = input
        .media_ref
        .as_deref()
        .map(str::trim)
        .and_then(normalize_media_ref);
    if data_url.is_none() && image_url.is_none() && media_ref.is_none() {
        return None;
    }
    Some(CodexReferenceImageInput {
        id: input.id.map(|value| value.trim().to_string()),
        label: input.label.map(|value| value.trim().to_string()),
        data_url,
        image_url,
        media_ref,
    })
}

static CODEX_REGISTRY: OnceLock<Mutex<HashMap<String, Arc<CodexSidecarSession>>>> = OnceLock::new();

fn registry() -> &'static Mutex<HashMap<String, Arc<CodexSidecarSession>>> {
    CODEX_REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

fn registry_start(
    input: StartDesktopCodexSessionInput,
) -> Result<CodexSidecarSessionSnapshot, String> {
    let _diagnostic_trace_id = input.diagnostic_trace_id.as_deref().unwrap_or("");
    let project_id = assert_safe_project_id(&input.project_id)?;
    let session_id = input.session_id.trim().to_string();
    if session_id.is_empty() {
        return Err("sessionId is required.".to_string());
    }

    let existing = {
        let sessions = registry().lock().unwrap();
        sessions.get(&project_id).cloned()
    };
    if let Some(existing) = existing {
        let snapshot = existing.snapshot();
        if snapshot.session_id == session_id && !snapshot.thread_id.is_empty() {
            return Ok(snapshot);
        }
        existing.stop();
        registry().lock().unwrap().remove(&project_id);
    }

    let resolved = resolve_codex_path();
    let runtime_config = codex_settings::active_codex_runtime_config()?;
    let preflight = run_command_with_env(
        &resolved.path,
        &["--version"],
        &resolved.search_path,
        &runtime_config.env,
        VERSION_TIMEOUT_MS,
    );
    if preflight.code != 0 {
        let detail = if preflight.stderr.trim().is_empty() {
            preflight.stdout.trim()
        } else {
            preflight.stderr.trim()
        };
        return Err(format!(
            "Codex CLI is not runnable at {}: {}",
            resolved.path,
            if detail.is_empty() {
                "Codex CLI could not be started."
            } else {
                detail
            }
        ));
    }

    let cwd = workspace_dir(&project_id)?;
    let session = CodexSidecarSession::spawn(
        project_id.clone(),
        session_id,
        resolved.path,
        resolved.search_path,
        cwd,
        runtime_config,
    )?;
    registry()
        .lock()
        .unwrap()
        .insert(project_id.clone(), Arc::clone(&session));
    if let Err(error) = session.initialize(input.thread_id) {
        session.stop();
        registry().lock().unwrap().remove(&project_id);
        return Err(error);
    }
    Ok(session.snapshot())
}

#[tauri::command]
pub fn detect_desktop_codex_sidecar() -> Result<CodexSidecarInfo, String> {
    let resolved = resolve_codex_path();
    let output = run_command(
        &resolved.path,
        &["--version"],
        &resolved.search_path,
        VERSION_TIMEOUT_MS,
    );
    let version = output.stdout.trim().to_string();
    let error = if output.code == 0 {
        String::new()
    } else {
        let message = if output.stderr.trim().is_empty() {
            output.stdout.trim()
        } else {
            output.stderr.trim()
        };
        message.to_string()
    };

    Ok(CodexSidecarInfo {
        found: output.code == 0 || resolved.path != "codex" || fs::metadata(&resolved.path).is_ok(),
        path: Some(resolved.path),
        version: if version.is_empty() {
            None
        } else {
            Some(version)
        },
        error: if error.is_empty() { None } else { Some(error) },
    })
}

#[tauri::command]
pub fn start_desktop_codex_sidecar_session(
    input: StartDesktopCodexSessionInput,
) -> Result<StartDesktopCodexSessionOutput, String> {
    Ok(StartDesktopCodexSessionOutput {
        session: registry_start(input)?,
    })
}

#[tauri::command]
pub fn list_desktop_codex_sidecar_models(project_id: String) -> Result<CodexModelsOutput, String> {
    let project_id = assert_safe_project_id(&project_id)?;
    let session = {
        let sessions = registry().lock().unwrap();
        sessions.get(&project_id).cloned()
    }
    .ok_or_else(|| "Codex session is not started.".to_string())?;
    Ok(CodexModelsOutput {
        models: session.list_models()?,
    })
}

#[tauri::command]
pub fn read_desktop_codex_sidecar_events(
    input: ReadDesktopCodexEventsInput,
) -> Result<ReadDesktopCodexEventsOutput, String> {
    let project_id = assert_safe_project_id(&input.project_id)?;
    let session = {
        let sessions = registry().lock().unwrap();
        sessions.get(&project_id).cloned()
    };
    let latest_event_id = session
        .as_ref()
        .map(|item| item.latest_event_id())
        .unwrap_or(0);
    let events = if input.cursor < 0 {
        Vec::new()
    } else {
        session
            .as_ref()
            .map(|item| item.events_since(input.cursor as u64))
            .unwrap_or_default()
    };
    let cursor = if input.cursor < 0 {
        latest_event_id
    } else {
        events
            .last()
            .map(|event| event.id)
            .unwrap_or(input.cursor as u64)
    };
    Ok(ReadDesktopCodexEventsOutput {
        events,
        session: session.as_ref().map(|item| item.snapshot()),
        cursor,
    })
}

#[tauri::command]
pub fn send_desktop_codex_sidecar_message(
    input: SendDesktopCodexMessageInput,
) -> Result<CodexOkOutput, String> {
    let project_id = assert_safe_project_id(&input.project_id)?;
    let session_id = input.session_id.trim().to_string();
    if session_id.is_empty() {
        return Err("sessionId is required.".to_string());
    }
    let session = {
        let sessions = registry().lock().unwrap();
        sessions.get(&project_id).cloned()
    }
    .ok_or_else(|| "Codex session is not started.".to_string())?;
    if session.snapshot().session_id != session_id {
        return Err("Codex session is not started.".to_string());
    }
    session.send(input)?;
    Ok(CodexOkOutput { ok: true })
}

#[tauri::command]
pub fn interrupt_desktop_codex_sidecar(project_id: String) -> Result<CodexOkOutput, String> {
    let project_id = assert_safe_project_id(&project_id)?;
    let session = registry().lock().unwrap().remove(&project_id);
    if let Some(session) = session {
        session.interrupt();
        session.stop();
    }
    Ok(CodexOkOutput { ok: true })
}

#[tauri::command]
pub fn stop_desktop_codex_sidecar_session(project_id: String) -> Result<CodexOkOutput, String> {
    let project_id = assert_safe_project_id(&project_id)?;
    let session = registry().lock().unwrap().remove(&project_id);
    if let Some(session) = session {
        session.stop();
    }
    Ok(CodexOkOutput { ok: true })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-codex-runtime-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let appdata = env::var_os("APPDATA");
            let localappdata = env::var_os("LOCALAPPDATA");

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated app data root");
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
    fn normalizes_windows_codex_path_candidates() {
        let normalized = normalize_windows_codex_path(r#""C:\Tools\codex.cmd""#);
        assert_eq!(normalized.as_deref(), Some(r"C:\Tools\codex.cmd"));
    }

    #[test]
    fn first_windows_codex_path_ignores_empty_lines() {
        let found = first_windows_codex_path("\r\nC:\\Tools\\codex.cmd\r\n");
        assert_eq!(found, r"C:\Tools\codex.cmd");
    }

    #[test]
    fn parses_gpt_5_6_reasoning_efforts() {
        let model = parse_model_info(&json!({
            "id": "gpt-5.6-sol",
            "displayName": "GPT-5.6 Sol",
            "defaultReasoningEffort": "low",
            "supportedReasoningEfforts": ["low", "medium", "high", "xhigh", "max", "ultra"]
        }))
        .expect("parse GPT-5.6 model info");

        assert_eq!(model.id, "gpt-5.6-sol");
        assert_eq!(model.default_reasoning_effort.as_deref(), Some("low"));
        assert_eq!(
            model.supported_reasoning_efforts,
            vec!["low", "medium", "high", "xhigh", "max", "ultra"]
        );
    }

    #[test]
    fn parses_reference_image_data_url() {
        let (bytes, extension) = parse_reference_image_data_url(
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
        )
        .expect("parse tiny png reference");

        assert_eq!(extension, "png");
        assert!(!bytes.is_empty());
    }

    fn noisy_png_bytes(width: u32, height: u32) -> Vec<u8> {
        let mut image = RgbImage::new(width, height);
        let mut seed = 0x1234_5678_u32;
        for pixel in image.pixels_mut() {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let r = (seed >> 16) as u8;
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let g = (seed >> 16) as u8;
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let b = (seed >> 16) as u8;
            *pixel = Rgb([r, g, b]);
        }

        let mut cursor = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(image)
            .write_to(&mut cursor, image::ImageFormat::Png)
            .expect("encode noisy PNG fixture");
        cursor.into_inner()
    }

    #[test]
    fn prepares_large_media_ref_reference_image() {
        let _env = EnvGuard::new("large-media-ref");
        let media_ref = "assets/originals/generated-large-reference.png";
        let image_path = storage::app_data_root()
            .expect("app data root")
            .join(media_ref.replace('/', std::path::MAIN_SEPARATOR_STR));
        fs::create_dir_all(image_path.parent().expect("image parent")).expect("create media dir");
        let bytes = vec![137_u8; 10 * 1024 * 1024];
        fs::write(&image_path, &bytes).expect("write large reference fixture");
        let (read_bytes, extension) =
            read_reference_image_path(&image_path).expect("read large mediaRef reference");
        assert_eq!(read_bytes.len(), bytes.len());
        assert_eq!(extension, "png");
    }

    #[test]
    fn compresses_oversized_reference_image_for_codex() {
        let source = noisy_png_bytes(2300, 2300);
        let source_len = source.len();
        assert!(
            source_len > TARGET_REFERENCE_IMAGE_BYTES,
            "fixture must exceed the reference target size"
        );

        let (prepared, extension) =
            prepare_reference_image_bytes(source, "png".to_string()).expect("prepare large image");

        assert_eq!(extension, "jpg");
        assert!(prepared.len() < source_len);
        assert!(prepared.len() <= TARGET_REFERENCE_IMAGE_BYTES);
    }

    #[test]
    fn extracts_final_image_marker_paths() {
        let paths = extract_final_image_marker_paths(
            r#"Done.
MINFLOW_FINAL_IMAGE: "results/final.png"
MINFLOW_FINAL_IMAGE: results/second.webp"#,
        );

        assert_eq!(paths, vec!["results/final.png", "results/second.webp"]);
    }

    #[test]
    fn validates_project_id() {
        assert!(assert_safe_project_id("project_123").is_ok());
        assert!(assert_safe_project_id("../bad").is_err());
    }
}
