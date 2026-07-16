use crate::storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::fs;
use std::path::PathBuf;

// Desktop projects intentionally mirror the existing web storage shape:
// one JSON file per project with `{ meta, document }` at the top level.
const DEFAULT_PROJECT_NAME: &str = "Untitled project";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasProjectMeta {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasProjectMetaPatch {
    pub name: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub cover_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDesktopProjectInput {
    pub project_id: String,
    pub document: Value,
    pub meta: Option<CanvasProjectMetaPatch>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredDesktopProject {
    pub meta: CanvasProjectMeta,
    pub document: Value,
    pub file_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProjectList {
    pub data_dir: String,
    pub projects: Vec<CanvasProjectMeta>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDesktopProjectAgentChatInput {
    pub project_id: String,
    pub agent_chat: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProjectAgentChat {
    pub agent_chat: Value,
    pub file_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDesktopProjectCodexAgentChatInput {
    pub project_id: String,
    pub codex_chat: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProjectCodexAgentChat {
    pub codex_chat: Value,
    pub file_path: String,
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

fn projects_dir() -> Result<PathBuf, String> {
    storage::child_dir(storage::PROJECTS_DIR_NAME)
}

fn project_file_path(project_id: &str) -> Result<(String, PathBuf), String> {
    let safe_project_id = assert_safe_project_id(project_id)?;
    let dir = projects_dir()?;
    let path = storage::safe_file_path(&dir, &format!("{safe_project_id}.json"))?;

    Ok((safe_project_id, path))
}

fn agent_chat_file_path(project_id: &str) -> Result<(String, PathBuf), String> {
    let safe_project_id = assert_safe_project_id(project_id)?;
    let dir = projects_dir()?;
    let path = storage::safe_file_path(&dir, &format!("{safe_project_id}.agent-chat.json"))?;

    Ok((safe_project_id, path))
}

fn codex_agent_chat_file_path(project_id: &str) -> Result<(String, PathBuf), String> {
    let safe_project_id = assert_safe_project_id(project_id)?;
    let dir = projects_dir()?;
    let path = storage::safe_file_path(&dir, &format!("{safe_project_id}.codex-agent-chat.json"))?;

    Ok((safe_project_id, path))
}

fn text_field(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn normalize_project_name(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        DEFAULT_PROJECT_NAME.to_string()
    } else {
        trimmed.to_string()
    }
}

fn create_project_id() -> String {
    format!("project_{}_{}", storage::now_stamp(), std::process::id())
}

fn default_document(project_id: &str, name: &str, updated_at: &str) -> Value {
    json!({
        "version": 1,
        "id": project_id,
        "name": name,
        "updatedAt": updated_at,
        "nodes": [],
        "edges": [],
        "assets": [],
        "viewport": { "x": 0, "y": 0, "zoom": 1 },
        "history": { "undoStack": [], "redoStack": [] }
    })
}

fn normalize_document(project_id: &str, name: &str, updated_at: &str, value: Value) -> Value {
    let mut object = match value {
        Value::Object(object) => object,
        _ => Map::new(),
    };

    let version = object.remove("version").unwrap_or(json!(1));
    object.insert("version".to_string(), version);
    object.insert("id".to_string(), json!(project_id));
    object.insert("name".to_string(), json!(name));
    object.insert("updatedAt".to_string(), json!(updated_at));
    object
        .entry("nodes".to_string())
        .or_insert_with(|| json!([]));
    object
        .entry("edges".to_string())
        .or_insert_with(|| json!([]));
    object
        .entry("assets".to_string())
        .or_insert_with(|| json!([]));
    object
        .entry("viewport".to_string())
        .or_insert_with(|| json!({ "x": 0, "y": 0, "zoom": 1 }));
    object
        .entry("history".to_string())
        .or_insert_with(|| json!({ "undoStack": [], "redoStack": [] }));

    Value::Object(object)
}

fn sanitize_agent_chat_string(value: String) -> String {
    let trimmed = value.trim().to_string();
    let lower = trimmed.to_ascii_lowercase();

    if lower.starts_with("data:image/") || lower.starts_with("blob:") {
        return "[inline-image-redacted]".to_string();
    }

    if trimmed.len() > 12_000 {
        return trimmed.chars().take(12_000).collect();
    }

    trimmed
}

fn sanitize_agent_chat_value(value: Value) -> Value {
    match value {
        Value::String(text) => json!(sanitize_agent_chat_string(text)),
        Value::Array(items) => {
            Value::Array(items.into_iter().map(sanitize_agent_chat_value).collect())
        }
        Value::Object(object) => Value::Object(
            object
                .into_iter()
                .filter_map(|(key, value)| {
                    if key == "imageUrl" {
                        if let Some(image_url) = value.as_str() {
                            let normalized = image_url.trim().to_ascii_lowercase();
                            if normalized.starts_with("data:")
                                || normalized.starts_with("blob:")
                                || normalized == "[inline-image-redacted]"
                                || normalized == "[data-url-redacted]"
                            {
                                return None;
                            }
                        }
                    }
                    Some((key, sanitize_agent_chat_value(value)))
                })
                .collect(),
        ),
        other => other,
    }
}

fn normalize_agent_chat(project_id: &str, value: Value) -> Value {
    let mut object = match sanitize_agent_chat_value(value) {
        Value::Object(object) => object,
        _ => Map::new(),
    };
    let updated_at = object
        .get("updatedAt")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(storage::now_stamp);
    let active_session_id = object
        .get("activeSessionId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let sessions = object
        .remove("sessions")
        .filter(Value::is_array)
        .unwrap_or_else(|| json!([]));
    let messages = object
        .remove("messages")
        .filter(Value::is_array)
        .unwrap_or_else(|| json!([]));

    json!({
        "version": 2,
        "projectId": project_id,
        "updatedAt": updated_at,
        "activeSessionId": active_session_id,
        "sessions": sessions,
        "messages": messages
    })
}

fn normalize_codex_agent_chat(project_id: &str, value: Value) -> Value {
    let mut object = match sanitize_agent_chat_value(value) {
        Value::Object(object) => object,
        _ => Map::new(),
    };
    let updated_at = object
        .get("updatedAt")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(storage::now_stamp);
    let active_session_id = object
        .get("activeSessionId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let sessions = object
        .remove("sessions")
        .filter(Value::is_array)
        .unwrap_or_else(|| json!([]));
    let messages = object
        .remove("messages")
        .filter(Value::is_array)
        .unwrap_or_else(|| json!([]));

    json!({
        "version": 1,
        "projectId": project_id,
        "updatedAt": updated_at,
        "activeSessionId": active_session_id,
        "sessions": sessions,
        "messages": messages
    })
}

fn meta_from_value(project_id: &str, value: Option<&Value>, document: &Value) -> CanvasProjectMeta {
    let now = storage::now_stamp();
    let source = value.and_then(Value::as_object);
    let document_name = text_field(document.get("name"));
    let document_updated_at = text_field(document.get("updatedAt"));
    let name = source
        .and_then(|item| item.get("name"))
        .and_then(Value::as_str)
        .map(normalize_project_name)
        .unwrap_or_else(|| normalize_project_name(&document_name));
    let updated_at = source
        .and_then(|item| item.get("updatedAt"))
        .and_then(Value::as_str)
        .unwrap_or(&document_updated_at)
        .trim()
        .to_string();
    let created_at = source
        .and_then(|item| item.get("createdAt"))
        .and_then(Value::as_str)
        .unwrap_or(if updated_at.is_empty() {
            &now
        } else {
            &updated_at
        })
        .trim()
        .to_string();
    let cover_url = source
        .and_then(|item| item.get("coverUrl"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);

    CanvasProjectMeta {
        id: project_id.to_string(),
        name,
        created_at,
        updated_at: if updated_at.is_empty() {
            now
        } else {
            updated_at
        },
        cover_url,
    }
}

fn meta_from_patch(
    project_id: &str,
    patch: Option<CanvasProjectMetaPatch>,
    existing: Option<&CanvasProjectMeta>,
    document: &Value,
) -> CanvasProjectMeta {
    let now = storage::now_stamp();
    let document_name = text_field(document.get("name"));
    let document_updated_at = text_field(document.get("updatedAt"));
    let name = patch
        .as_ref()
        .and_then(|item| item.name.as_deref())
        .map(normalize_project_name)
        .or_else(|| existing.map(|item| item.name.clone()))
        .unwrap_or_else(|| normalize_project_name(&document_name));
    let updated_at = patch
        .as_ref()
        .and_then(|item| item.updated_at.clone())
        .or_else(|| {
            if document_updated_at.is_empty() {
                None
            } else {
                Some(document_updated_at)
            }
        })
        .unwrap_or_else(|| now.clone());
    let created_at = patch
        .as_ref()
        .and_then(|item| item.created_at.clone())
        .or_else(|| existing.map(|item| item.created_at.clone()))
        .unwrap_or_else(|| updated_at.clone());
    let cover_url = patch
        .and_then(|item| item.cover_url)
        .or_else(|| existing.and_then(|item| item.cover_url.clone()));

    CanvasProjectMeta {
        id: project_id.to_string(),
        name,
        created_at,
        updated_at,
        cover_url,
    }
}

fn stored_project_from_value(
    project_id: &str,
    path: PathBuf,
    value: Value,
) -> StoredDesktopProject {
    let raw_document = value
        .as_object()
        .and_then(|item| item.get("document"))
        .cloned()
        .unwrap_or_else(|| value.clone());
    let raw_meta = value.as_object().and_then(|item| item.get("meta"));
    let draft_meta = meta_from_value(project_id, raw_meta, &raw_document);
    let document = normalize_document(
        project_id,
        &draft_meta.name,
        &draft_meta.updated_at,
        raw_document,
    );
    let meta = meta_from_value(project_id, raw_meta, &document);

    StoredDesktopProject {
        meta,
        document,
        file_path: path.display().to_string(),
    }
}

fn read_project(project_id: &str) -> Result<Option<StoredDesktopProject>, String> {
    let (safe_project_id, path) = project_file_path(project_id)?;
    let Some(value) = storage::read_json_file(&path)? else {
        return Ok(None);
    };

    Ok(Some(stored_project_from_value(
        &safe_project_id,
        path,
        value,
    )))
}

fn write_project(
    project_id: &str,
    document: Value,
    meta_patch: Option<CanvasProjectMetaPatch>,
) -> Result<StoredDesktopProject, String> {
    let (safe_project_id, path) = project_file_path(project_id)?;
    let existing = read_project(&safe_project_id)?;
    let initial_meta = meta_from_patch(
        &safe_project_id,
        meta_patch,
        existing.as_ref().map(|item| &item.meta),
        &document,
    );
    let document = normalize_document(
        &safe_project_id,
        &initial_meta.name,
        &initial_meta.updated_at,
        document,
    );
    let meta = meta_from_patch(&safe_project_id, None, Some(&initial_meta), &document);
    let stored = json!({
        "meta": meta,
        "document": document
    });

    storage::write_json_file(&path, &stored)?;
    Ok(stored_project_from_value(&safe_project_id, path, stored))
}

#[tauri::command]
pub fn list_desktop_projects() -> Result<DesktopProjectList, String> {
    let dir = projects_dir()?;
    let entries =
        fs::read_dir(&dir).map_err(|err| format!("Unable to read projects directory: {err}"))?;
    let mut projects = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|err| format!("Unable to read project entry: {err}"))?;
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        if path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| {
                name.ends_with(".agent-chat.json") || name.ends_with(".codex-agent-chat.json")
            })
        {
            continue;
        }

        let Some(project_id) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };

        match read_project(project_id) {
            Ok(Some(project)) => projects.push(project.meta),
            Ok(None) => {}
            Err(_) => continue,
        }
    }

    projects.sort_by(|left, right| right.updated_at.cmp(&left.updated_at));

    Ok(DesktopProjectList {
        data_dir: dir.display().to_string(),
        projects,
    })
}

#[tauri::command]
pub fn create_desktop_project(name: Option<String>) -> Result<StoredDesktopProject, String> {
    let project_id = create_project_id();
    let name = normalize_project_name(name.as_deref().unwrap_or(DEFAULT_PROJECT_NAME));
    let updated_at = storage::now_stamp();
    let document = default_document(&project_id, &name, &updated_at);

    write_project(
        &project_id,
        document,
        Some(CanvasProjectMetaPatch {
            name: Some(name),
            created_at: Some(updated_at.clone()),
            updated_at: Some(updated_at),
            cover_url: None,
        }),
    )
}

#[tauri::command]
pub fn read_desktop_project(project_id: String) -> Result<Option<StoredDesktopProject>, String> {
    read_project(&project_id)
}

#[tauri::command]
pub fn write_desktop_project(
    input: WriteDesktopProjectInput,
) -> Result<StoredDesktopProject, String> {
    write_project(&input.project_id, input.document, input.meta)
}

#[tauri::command]
pub fn delete_desktop_project(project_id: String) -> Result<DesktopProjectList, String> {
    let (_, path) = project_file_path(&project_id)?;
    let (_, agent_chat_path) = agent_chat_file_path(&project_id)?;
    let (_, codex_agent_chat_path) = codex_agent_chat_file_path(&project_id)?;
    fs::remove_file(path)
        .or_else(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                Ok(())
            } else {
                Err(error)
            }
        })
        .map_err(|err| format!("Unable to delete project file: {err}"))?;
    fs::remove_file(agent_chat_path)
        .or_else(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                Ok(())
            } else {
                Err(error)
            }
        })
        .map_err(|err| format!("Unable to delete project agent chat file: {err}"))?;
    fs::remove_file(codex_agent_chat_path)
        .or_else(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                Ok(())
            } else {
                Err(error)
            }
        })
        .map_err(|err| format!("Unable to delete project Codex agent chat file: {err}"))?;

    list_desktop_projects()
}

#[tauri::command]
pub fn read_desktop_project_agent_chat(
    project_id: String,
) -> Result<DesktopProjectAgentChat, String> {
    let (safe_project_id, path) = agent_chat_file_path(&project_id)?;
    let agent_chat = storage::read_json_file(&path)?
        .map(|value| normalize_agent_chat(&safe_project_id, value))
        .unwrap_or_else(|| normalize_agent_chat(&safe_project_id, json!({})));

    Ok(DesktopProjectAgentChat {
        agent_chat,
        file_path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn write_desktop_project_agent_chat(
    input: WriteDesktopProjectAgentChatInput,
) -> Result<DesktopProjectAgentChat, String> {
    let (safe_project_id, path) = agent_chat_file_path(&input.project_id)?;
    let agent_chat = normalize_agent_chat(&safe_project_id, input.agent_chat);

    storage::write_json_file(&path, &agent_chat)?;

    Ok(DesktopProjectAgentChat {
        agent_chat,
        file_path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn delete_desktop_project_agent_chat(project_id: String) -> Result<DesktopProjectList, String> {
    let (_, path) = agent_chat_file_path(&project_id)?;
    fs::remove_file(path)
        .or_else(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                Ok(())
            } else {
                Err(error)
            }
        })
        .map_err(|err| format!("Unable to delete project agent chat file: {err}"))?;

    list_desktop_projects()
}

#[tauri::command]
pub fn read_desktop_project_codex_agent_chat(
    project_id: String,
) -> Result<DesktopProjectCodexAgentChat, String> {
    let (safe_project_id, path) = codex_agent_chat_file_path(&project_id)?;
    let codex_chat = storage::read_json_file(&path)?
        .map(|value| normalize_codex_agent_chat(&safe_project_id, value))
        .unwrap_or_else(|| normalize_codex_agent_chat(&safe_project_id, json!({})));

    Ok(DesktopProjectCodexAgentChat {
        codex_chat,
        file_path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn write_desktop_project_codex_agent_chat(
    input: WriteDesktopProjectCodexAgentChatInput,
) -> Result<DesktopProjectCodexAgentChat, String> {
    let (safe_project_id, path) = codex_agent_chat_file_path(&input.project_id)?;
    let codex_chat = normalize_codex_agent_chat(&safe_project_id, input.codex_chat);

    storage::write_json_file(&path, &codex_chat)?;

    Ok(DesktopProjectCodexAgentChat {
        codex_chat,
        file_path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn delete_desktop_project_codex_agent_chat(
    project_id: String,
) -> Result<DesktopProjectList, String> {
    let (_, path) = codex_agent_chat_file_path(&project_id)?;
    fs::remove_file(path)
        .or_else(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                Ok(())
            } else {
                Err(error)
            }
        })
        .map_err(|err| format!("Unable to delete project Codex agent chat file: {err}"))?;

    list_desktop_projects()
}

#[cfg(test)]
mod tests {
    use super::{normalize_agent_chat, normalize_codex_agent_chat, sanitize_agent_chat_value};
    use serde_json::json;

    #[test]
    fn normalize_agent_chat_keeps_project_id_and_redacts_inline_images() {
        let agent_chat = normalize_agent_chat(
            "project_123",
            json!({
                "activeSessionId": "session_1",
                "sessions": [
                    {
                        "id": "session_1",
                        "messages": [
                            {
                                "role": "user",
                                "content": "data:image/png;base64,abc123"
                            }
                        ]
                    }
                ]
            }),
        );

        assert_eq!(agent_chat["version"], json!(2));
        assert_eq!(agent_chat["projectId"], json!("project_123"));
        assert_eq!(
            agent_chat["sessions"][0]["messages"][0]["content"],
            json!("[inline-image-redacted]")
        );
    }

    #[test]
    fn sanitize_agent_chat_value_truncates_long_strings() {
        let value = sanitize_agent_chat_value(json!("x".repeat(12_010)));

        assert_eq!(value.as_str().unwrap().len(), 12_000);
    }

    #[test]
    fn normalize_codex_agent_chat_keeps_threads_and_redacts_inline_images() {
        let codex_chat = normalize_codex_agent_chat(
            "project_123",
            json!({
                "activeSessionId": "session_1",
                "sessions": [
                    {
                        "id": "session_1",
                        "threadIds": {
                            "default": "thread_default",
                            "independent": "thread_independent"
                        },
                        "messages": [
                            {
                                "role": "assistant",
                                "content": "data:image/png;base64,abc123",
                                "attachments": [
                                    {
                                        "id": "image_1",
                                        "type": "image",
                                        "label": "Image",
                                        "imageUrl": "blob:http://localhost/image_1",
                                        "mediaRef": "assets/originals/image_1.png"
                                    }
                                ]
                            }
                        ]
                    }
                ]
            }),
        );

        assert_eq!(codex_chat["version"], json!(1));
        assert_eq!(codex_chat["projectId"], json!("project_123"));
        assert_eq!(
            codex_chat["sessions"][0]["threadIds"]["independent"],
            json!("thread_independent")
        );
        assert_eq!(
            codex_chat["sessions"][0]["messages"][0]["content"],
            json!("[inline-image-redacted]")
        );
        assert!(codex_chat["sessions"][0]["messages"][0]["attachments"][0]
            .get("imageUrl")
            .is_none());
        assert_eq!(
            codex_chat["sessions"][0]["messages"][0]["attachments"][0]["mediaRef"],
            json!("assets/originals/image_1.png")
        );
    }
}
