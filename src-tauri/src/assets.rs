use crate::storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_DESKTOP_IMAGE_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const MAX_DESKTOP_ASSET_MEDIA_BYTES: usize = 256 * 1024 * 1024;
const ORIGINALS_DIR_NAME: &str = "originals";
const ASSET_HISTORY_DIR_NAME: &str = "asset-history";
const STORE_ASSETS_FILE_NAME: &str = "assets.json";
const STORE_HISTORY_FILE_NAME: &str = "history.json";
const STORE_USAGE_FILE_NAME: &str = "usage.json";
const ALLOWED_MEDIA_REF_PREFIXES: [&str; 4] = [
    "assets/originals/",
    "assets/thumbnails/",
    "history/originals/",
    "history/thumbnails/",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreDesktopImageSourceInput {
    pub bytes: Vec<u8>,
    pub file_name: String,
    pub mime_type: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopImageSource {
    pub file_path: String,
    pub media_ref: String,
    pub mime_type: String,
    pub size_bytes: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAssetHistoryStoreInput {
    pub assets: Vec<Value>,
    pub history: Vec<Value>,
    pub usage: Vec<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAssetHistoryStore {
    pub assets: Vec<Value>,
    pub history: Vec<Value>,
    pub usage: Vec<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveDesktopMediaRefsInput {
    pub media_refs: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopResolvedMediaRef {
    pub media_ref: String,
    pub file_path: String,
}

fn image_mime_for_extension(extension: &str) -> Option<&'static str> {
    match extension {
        "avif" => Some("image/avif"),
        "gif" => Some("image/gif"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "svg" => Some("image/svg+xml"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn media_mime_for_extension(extension: &str) -> Option<&'static str> {
    match extension {
        "aac" => Some("audio/aac"),
        "avif" => Some("image/avif"),
        "gif" => Some("image/gif"),
        "jpeg" | "jpg" => Some("image/jpeg"),
        "json" => Some("application/json"),
        "m4a" => Some("audio/mp4"),
        "md" => Some("text/markdown"),
        "mp3" => Some("audio/mpeg"),
        "mp4" => Some("video/mp4"),
        "ogg" => Some("audio/ogg"),
        "png" => Some("image/png"),
        "svg" => Some("image/svg+xml"),
        "txt" => Some("text/plain"),
        "wav" => Some("audio/wav"),
        "webm" => Some("video/webm"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn extension_for_mime_type(mime_type: &str) -> Option<&'static str> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "image/avif" => Some("avif"),
        "image/gif" => Some("gif"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/svg+xml" => Some("svg"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

fn extension_for_media_mime_type(mime_type: &str) -> Option<&'static str> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "application/json" => Some("json"),
        "audio/aac" => Some("aac"),
        "audio/mpeg" | "audio/mp3" => Some("mp3"),
        "audio/mp4" => Some("m4a"),
        "audio/ogg" => Some("ogg"),
        "audio/wav" | "audio/wave" | "audio/x-wav" => Some("wav"),
        "image/avif" => Some("avif"),
        "image/gif" => Some("gif"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/svg+xml" => Some("svg"),
        "image/webp" => Some("webp"),
        "text/markdown" => Some("md"),
        "text/plain" => Some("txt"),
        "video/mp4" => Some("mp4"),
        "video/webm" => Some("webm"),
        _ => None,
    }
}

fn file_extension(file_name: &str) -> Option<String> {
    Path::new(file_name)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            extension
                .trim()
                .trim_start_matches('.')
                .to_ascii_lowercase()
        })
        .filter(|extension| image_mime_for_extension(extension).is_some())
}

fn media_file_extension(file_name: &str) -> Option<String> {
    Path::new(file_name)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            extension
                .trim()
                .trim_start_matches('.')
                .to_ascii_lowercase()
        })
        .filter(|extension| {
            !extension.is_empty()
                && extension.len() <= 12
                && extension.chars().all(|value| value.is_ascii_alphanumeric())
        })
}

fn normalize_mime_type(file_name: &str, mime_type: Option<&str>) -> Result<String, String> {
    let declared_mime_type = mime_type
        .map(str::trim)
        .filter(|value| value.starts_with("image/"));
    if let Some(value) = declared_mime_type {
        return Ok(value.to_ascii_lowercase());
    }

    if let Some(extension) = file_extension(file_name) {
        if let Some(inferred) = image_mime_for_extension(&extension) {
            return Ok(inferred.to_string());
        }
    }

    Err("Image mime type could not be inferred.".to_string())
}

fn normalize_media_mime_type(file_name: &str, mime_type: Option<&str>) -> String {
    if let Some(value) = mime_type.map(str::trim).filter(|value| !value.is_empty()) {
        return value.to_ascii_lowercase();
    }

    media_file_extension(file_name)
        .and_then(|extension| media_mime_for_extension(&extension).map(str::to_string))
        .unwrap_or_else(|| "application/octet-stream".to_string())
}

fn extension_for_image(file_name: &str, mime_type: &str) -> String {
    extension_for_mime_type(mime_type)
        .map(str::to_string)
        .or_else(|| file_extension(file_name))
        .unwrap_or_else(|| "png".to_string())
}

fn extension_for_media(file_name: &str, mime_type: &str) -> String {
    extension_for_media_mime_type(mime_type)
        .map(str::to_string)
        .or_else(|| media_file_extension(file_name))
        .unwrap_or_else(|| "bin".to_string())
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn assets_originals_dir() -> Result<PathBuf, String> {
    let assets_dir = storage::child_dir(storage::ASSETS_DIR_NAME)?;
    let originals_dir = assets_dir.join(ORIGINALS_DIR_NAME);

    if !originals_dir.starts_with(&assets_dir) {
        return Err("Resolved asset directory escaped the app data root.".to_string());
    }

    fs::create_dir_all(&originals_dir)
        .map_err(|err| format!("Unable to create asset directory: {err}"))?;
    Ok(originals_dir)
}

fn asset_original_path(file_name: &str) -> Result<PathBuf, String> {
    let originals_dir = assets_originals_dir()?;
    let path = originals_dir.join(file_name);

    if !path.starts_with(&originals_dir) {
        return Err("Resolved asset file escaped the asset directory.".to_string());
    }

    Ok(path)
}

fn asset_media_ref(file_name: &str) -> String {
    format!("assets/originals/{file_name}")
}

fn store_desktop_media(
    bytes: &[u8],
    file_name: &str,
    mime_type: Option<&str>,
    image_only: bool,
) -> Result<DesktopImageSource, String> {
    if bytes.is_empty() {
        return Err("Media file is empty.".to_string());
    }
    if image_only && bytes.len() > MAX_DESKTOP_IMAGE_SOURCE_BYTES {
        return Err("Image file is too large.".to_string());
    }
    if !image_only && bytes.len() > MAX_DESKTOP_ASSET_MEDIA_BYTES {
        return Err("Media file is too large.".to_string());
    }

    let normalized_mime_type = if image_only {
        normalize_mime_type(file_name, mime_type)?
    } else {
        normalize_media_mime_type(file_name, mime_type)
    };
    let extension = if image_only {
        extension_for_image(file_name, &normalized_mime_type)
    } else {
        extension_for_media(file_name, &normalized_mime_type)
    };
    let hash = fnv1a_64(bytes);
    let safe_file_name = format!("{hash:016x}-{}.{}", bytes.len(), extension);
    let file_path = asset_original_path(&safe_file_name)?;

    if !file_path.exists() {
        fs::write(&file_path, bytes)
            .map_err(|err| format!("Unable to write desktop media file: {err}"))?;
    }

    Ok(DesktopImageSource {
        file_path: file_path.display().to_string(),
        media_ref: asset_media_ref(&safe_file_name),
        mime_type: normalized_mime_type,
        size_bytes: bytes.len(),
    })
}

fn asset_history_dir() -> Result<PathBuf, String> {
    storage::child_dir(ASSET_HISTORY_DIR_NAME)
}

fn asset_history_file(file_name: &str) -> Result<PathBuf, String> {
    storage::safe_file_path(&asset_history_dir()?, file_name)
}

fn read_json_array(file_name: &str) -> Result<Vec<Value>, String> {
    let path = asset_history_file(file_name)?;
    let value = storage::read_json_file(&path)?;
    match value {
        Some(Value::Array(items)) => Ok(items),
        Some(_) => Err(format!("{file_name} must contain a JSON array.")),
        None => {
            storage::write_json_file(&path, &json!([]))?;
            Ok(Vec::new())
        }
    }
}

fn contains_base64_data(value: &Value) -> bool {
    match value {
        Value::String(text) => {
            let lower = text.to_ascii_lowercase();
            lower.starts_with("data:") || lower.contains(";base64,")
        }
        Value::Array(items) => items.iter().any(contains_base64_data),
        Value::Object(entries) => entries.values().any(contains_base64_data),
        _ => false,
    }
}

fn write_store_array(
    file_name: &str,
    items: Vec<Value>,
    reject_base64: bool,
) -> Result<(), String> {
    let value = Value::Array(items);
    if reject_base64 && contains_base64_data(&value) {
        return Err(format!("{file_name} contains embedded base64/data URLs."));
    }

    let path = asset_history_file(file_name)?;
    storage::write_json_file(&path, &value)?;
    Ok(())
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
    ALLOWED_MEDIA_REF_PREFIXES
        .iter()
        .any(|prefix| normalized.starts_with(prefix))
        .then_some(normalized)
}

fn media_ref_path(media_ref: &str) -> Result<Option<PathBuf>, String> {
    let Some(normalized) = normalize_media_ref(media_ref) else {
        return Ok(None);
    };

    let root = storage::app_data_root()?;
    let path = normalized
        .split('/')
        .fold(root.clone(), |current, segment| current.join(segment));

    if path != root && !path.starts_with(&root) {
        return Ok(None);
    }

    Ok(path.exists().then_some(path))
}

#[tauri::command]
pub fn store_desktop_image_source(
    input: StoreDesktopImageSourceInput,
) -> Result<DesktopImageSource, String> {
    store_desktop_media(
        &input.bytes,
        &input.file_name,
        input.mime_type.as_deref(),
        true,
    )
}

#[tauri::command]
pub fn store_desktop_asset_media(
    input: StoreDesktopImageSourceInput,
) -> Result<DesktopImageSource, String> {
    store_desktop_media(
        &input.bytes,
        &input.file_name,
        input.mime_type.as_deref(),
        false,
    )
}

#[tauri::command]
pub fn read_desktop_asset_history_store() -> Result<DesktopAssetHistoryStore, String> {
    Ok(DesktopAssetHistoryStore {
        assets: read_json_array(STORE_ASSETS_FILE_NAME)?,
        history: read_json_array(STORE_HISTORY_FILE_NAME)?,
        usage: read_json_array(STORE_USAGE_FILE_NAME)?,
    })
}

#[tauri::command]
pub fn write_desktop_asset_history_store(
    input: DesktopAssetHistoryStoreInput,
) -> Result<DesktopAssetHistoryStore, String> {
    write_store_array(STORE_ASSETS_FILE_NAME, input.assets, true)?;
    write_store_array(STORE_HISTORY_FILE_NAME, input.history, true)?;
    write_store_array(STORE_USAGE_FILE_NAME, input.usage, false)?;
    read_desktop_asset_history_store()
}

#[tauri::command]
pub fn resolve_desktop_media_refs(
    input: ResolveDesktopMediaRefsInput,
) -> Result<Vec<DesktopResolvedMediaRef>, String> {
    let mut resolved = Vec::new();

    for media_ref in input.media_refs {
        if let Some(path) = media_ref_path(&media_ref)? {
            resolved.push(DesktopResolvedMediaRef {
                media_ref,
                file_path: path.display().to_string(),
            });
        }
    }

    Ok(resolved)
}
