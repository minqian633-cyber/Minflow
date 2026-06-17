use crate::storage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_DESKTOP_IMAGE_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const ORIGINALS_DIR_NAME: &str = "originals";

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

fn file_extension(file_name: &str) -> Option<String> {
    Path::new(file_name)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|extension| image_mime_for_extension(extension).is_some())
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

fn extension_for_image(file_name: &str, mime_type: &str) -> String {
    extension_for_mime_type(mime_type)
        .map(str::to_string)
        .or_else(|| file_extension(file_name))
        .unwrap_or_else(|| "png".to_string())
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

#[tauri::command]
pub fn store_desktop_image_source(
    input: StoreDesktopImageSourceInput,
) -> Result<DesktopImageSource, String> {
    if input.bytes.is_empty() {
        return Err("Image file is empty.".to_string());
    }
    if input.bytes.len() > MAX_DESKTOP_IMAGE_SOURCE_BYTES {
        return Err("Image file is too large.".to_string());
    }

    let mime_type = normalize_mime_type(&input.file_name, input.mime_type.as_deref())?;
    let extension = extension_for_image(&input.file_name, &mime_type);
    let hash = fnv1a_64(&input.bytes);
    let safe_file_name = format!("{hash:016x}-{}.{}", input.bytes.len(), extension);
    let file_path = asset_original_path(&safe_file_name)?;

    if !file_path.exists() {
        fs::write(&file_path, &input.bytes)
            .map_err(|err| format!("Unable to write desktop image source: {err}"))?;
    }

    Ok(DesktopImageSource {
        file_path: file_path.display().to_string(),
        media_ref: asset_media_ref(&safe_file_name),
        mime_type,
        size_bytes: input.bytes.len(),
    })
}
