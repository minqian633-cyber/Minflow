use crate::storage;
use base64::Engine as _;
use reqwest::header::CONTENT_TYPE;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_DESKTOP_IMAGE_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const MAX_DESKTOP_ASSET_MEDIA_BYTES: usize = 256 * 1024 * 1024;
const MAX_DESKTOP_MEDIA_REF_READ_BYTES: usize = 64 * 1024 * 1024;
const DESKTOP_IMAGE_URL_FETCH_TIMEOUT_MS: u64 = 120_000;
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreDesktopImageUrlInput {
    pub image_url: String,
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadDesktopMediaRefInput {
    pub media_ref: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopResolvedMediaRef {
    pub media_ref: String,
    pub file_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMediaRefFile {
    pub media_ref: String,
    pub bytes: Vec<u8>,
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

fn image_mime_for_path(path: &Path) -> Option<&'static str> {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.trim_start_matches('.').to_ascii_lowercase())
        .and_then(|extension| image_mime_for_extension(&extension))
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

fn is_image_mime_type(value: &str) -> bool {
    value.trim().to_ascii_lowercase().starts_with("image/")
}

fn image_mime_type_from_format(format: image::ImageFormat) -> Option<&'static str> {
    match format {
        image::ImageFormat::Png => Some("image/png"),
        image::ImageFormat::Jpeg => Some("image/jpeg"),
        image::ImageFormat::WebP => Some("image/webp"),
        image::ImageFormat::Gif => Some("image/gif"),
        _ => None,
    }
}

fn sniff_image_mime_type(bytes: &[u8]) -> Option<&'static str> {
    image::guess_format(bytes)
        .ok()
        .and_then(image_mime_type_from_format)
}

fn mime_type_from_data_header(header: &str, fallback: Option<&str>) -> Result<String, String> {
    let header_mime_type = header
        .trim()
        .strip_prefix("data:")
        .and_then(|value| value.split(';').next())
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let mime_type = header_mime_type.or(fallback.map(str::trim)).unwrap_or("");

    if is_image_mime_type(mime_type) {
        Ok(mime_type.to_ascii_lowercase())
    } else {
        Err("Desktop generated image data URL must use an image mime type.".to_string())
    }
}

fn parse_data_image_url(
    image_url: &str,
    fallback_mime_type: Option<&str>,
) -> Result<(Vec<u8>, String), String> {
    let (header, payload) = image_url
        .trim()
        .split_once(',')
        .ok_or_else(|| "Desktop generated image data URL is malformed.".to_string())?;
    let header_lower = header.to_ascii_lowercase();
    if !header_lower.starts_with("data:image/") || !header_lower.contains(";base64") {
        return Err("Desktop generated image data URL must be base64 encoded.".to_string());
    }

    let mime_type = mime_type_from_data_header(header, fallback_mime_type)?;
    let normalized_payload = payload
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect::<String>();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(normalized_payload.as_bytes())
        .map_err(|_| "Desktop generated image data URL could not be decoded.".to_string())?;

    if bytes.len() > MAX_DESKTOP_IMAGE_SOURCE_BYTES {
        return Err("Desktop generated image is too large.".to_string());
    }

    Ok((bytes, mime_type))
}

fn image_mime_type_from_header(value: Option<&reqwest::header::HeaderValue>) -> Option<String> {
    value
        .and_then(|item| item.to_str().ok())
        .and_then(|item| item.split(';').next())
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .filter(|item| is_image_mime_type(item))
        .map(|item| item.to_ascii_lowercase())
}

fn mime_type_from_response(
    value: Option<&reqwest::header::HeaderValue>,
    fallback: Option<&str>,
    bytes: &[u8],
) -> Result<String, String> {
    if let Some(mime_type) = image_mime_type_from_header(value) {
        return Ok(mime_type);
    }
    if let Some(mime_type) = sniff_image_mime_type(bytes) {
        return Ok(mime_type.to_string());
    }
    if let Some(mime_type) = fallback
        .map(str::trim)
        .filter(|item| is_image_mime_type(item))
    {
        return Ok(mime_type.to_ascii_lowercase());
    }

    Err("Desktop generated image URL did not return an image response.".to_string())
}

fn fetch_remote_image_url(
    image_url: &str,
    fallback_mime_type: Option<&str>,
) -> Result<(Vec<u8>, String), String> {
    let normalized = image_url.trim();
    if !(normalized.starts_with("http://") || normalized.starts_with("https://")) {
        return Err("Desktop generated image URL must be a data, http, or https URL.".to_string());
    }

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(DESKTOP_IMAGE_URL_FETCH_TIMEOUT_MS))
        .build()
        .map_err(|err| format!("Unable to create desktop image fetch client: {err}"))?;
    let response = client
        .get(normalized)
        .send()
        .map_err(|err| format!("Unable to fetch desktop generated image: {err}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Desktop generated image URL returned HTTP {}.",
            response.status()
        ));
    }

    let content_type = response.headers().get(CONTENT_TYPE).cloned();
    let bytes = response
        .bytes()
        .map_err(|err| format!("Unable to read desktop generated image bytes: {err}"))?
        .to_vec();
    if bytes.len() > MAX_DESKTOP_IMAGE_SOURCE_BYTES {
        return Err("Desktop generated image is too large.".to_string());
    }
    let mime_type = mime_type_from_response(content_type.as_ref(), fallback_mime_type, &bytes)?;

    Ok((bytes, mime_type))
}

fn read_desktop_image_url(
    image_url: &str,
    fallback_mime_type: Option<&str>,
) -> Result<(Vec<u8>, String), String> {
    let normalized = image_url.trim();
    if normalized.starts_with("data:") {
        parse_data_image_url(normalized, fallback_mime_type)
    } else {
        fetch_remote_image_url(normalized, fallback_mime_type)
    }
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
pub fn store_desktop_asset_media_from_url(
    input: StoreDesktopImageUrlInput,
) -> Result<DesktopImageSource, String> {
    let (bytes, mime_type) = read_desktop_image_url(&input.image_url, input.mime_type.as_deref())?;

    store_desktop_media(&bytes, &input.file_name, Some(&mime_type), true)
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

#[tauri::command]
pub fn read_desktop_media_ref(
    input: ReadDesktopMediaRefInput,
) -> Result<Option<DesktopMediaRefFile>, String> {
    let Some(media_ref) = normalize_media_ref(&input.media_ref) else {
        return Ok(None);
    };
    let Some(path) = media_ref_path(&media_ref)? else {
        return Ok(None);
    };
    let Some(mime_type) = image_mime_for_path(&path) else {
        return Ok(None);
    };

    let metadata =
        fs::metadata(&path).map_err(|err| format!("Unable to inspect desktop media ref: {err}"))?;
    if !metadata.is_file() {
        return Ok(None);
    }
    let size_bytes = usize::try_from(metadata.len()).unwrap_or(usize::MAX);
    if size_bytes > MAX_DESKTOP_MEDIA_REF_READ_BYTES {
        return Err("Desktop media ref is too large to read.".to_string());
    }

    let bytes =
        fs::read(&path).map_err(|err| format!("Unable to read desktop media ref: {err}"))?;
    if bytes.len() > MAX_DESKTOP_MEDIA_REF_READ_BYTES {
        return Err("Desktop media ref is too large to read.".to_string());
    }
    let size_bytes = bytes.len();

    Ok(Some(DesktopMediaRefFile {
        media_ref,
        bytes,
        mime_type: mime_type.to_string(),
        size_bytes,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::ffi::OsString;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::PathBuf;
    use std::thread;

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-assets-{name}-{}-{}",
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

    fn tiny_png_data_url() -> &'static str {
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="
    }

    fn tiny_png_bytes() -> Vec<u8> {
        let (_, payload) = tiny_png_data_url()
            .split_once(',')
            .expect("tiny PNG fixture has payload");
        base64::engine::general_purpose::STANDARD
            .decode(payload.as_bytes())
            .expect("decode tiny PNG fixture")
    }

    fn spawn_binary_server(content_type: &str, body: Vec<u8>) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test image server");
        let address = listener
            .local_addr()
            .expect("read test image server address");
        let content_type = content_type.to_string();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept test image request");
            let mut buffer = [0_u8; 1024];
            let _ = stream.read(&mut buffer);
            let headers = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream
                .write_all(headers.as_bytes())
                .expect("write test image response headers");
            stream
                .write_all(&body)
                .expect("write test image response body");
        });

        (format!("http://{address}/generated"), handle)
    }

    #[test]
    fn stores_generated_asset_media_from_data_url() {
        let _env = EnvGuard::new("data-url");

        let stored = store_desktop_asset_media_from_url(StoreDesktopImageUrlInput {
            image_url: tiny_png_data_url().to_string(),
            file_name: "generated.png".to_string(),
            mime_type: None,
        })
        .expect("store data URL image");

        assert!(stored.file_path.ends_with(".png"));
        assert!(stored.media_ref.starts_with("assets/originals/"));
        assert_eq!(stored.mime_type, "image/png");
        assert_eq!(
            fs::read(&stored.file_path).expect("read stored image"),
            tiny_png_bytes()
        );

        let resolved = resolve_desktop_media_refs(ResolveDesktopMediaRefsInput {
            media_refs: vec![stored.media_ref.clone()],
        })
        .expect("resolve stored media ref");
        assert_eq!(resolved.len(), 1);
        assert_eq!(resolved[0].media_ref, stored.media_ref);
        assert_eq!(resolved[0].file_path, stored.file_path);

        let read_back = read_desktop_media_ref(ReadDesktopMediaRefInput {
            media_ref: stored.media_ref.clone(),
        })
        .expect("read stored media ref")
        .expect("stored media ref should resolve to image bytes");
        assert_eq!(read_back.media_ref, stored.media_ref);
        assert_eq!(read_back.mime_type, "image/png");
        assert_eq!(read_back.size_bytes, tiny_png_bytes().len());
        assert_eq!(read_back.bytes, tiny_png_bytes());
    }

    #[test]
    fn stores_remote_generated_image_when_content_type_is_generic() {
        let _env = EnvGuard::new("generic-content-type");
        let (url, handle) = spawn_binary_server("application/octet-stream", tiny_png_bytes());

        let stored = store_desktop_asset_media_from_url(StoreDesktopImageUrlInput {
            image_url: url,
            file_name: "generated-from-url.bin".to_string(),
            mime_type: None,
        })
        .expect("store remote image with generic content type");
        handle.join().expect("join test image server");

        assert!(stored.file_path.ends_with(".png"));
        assert!(stored.media_ref.starts_with("assets/originals/"));
        assert_eq!(stored.mime_type, "image/png");
        assert_eq!(
            fs::read(&stored.file_path).expect("read stored remote image"),
            tiny_png_bytes()
        );
    }

    #[test]
    fn rejects_non_image_data_url_asset_media() {
        let _env = EnvGuard::new("reject-non-image");

        let result = store_desktop_asset_media_from_url(StoreDesktopImageUrlInput {
            image_url: "data:text/plain;base64,aGVsbG8=".to_string(),
            file_name: "generated.txt".to_string(),
            mime_type: None,
        });

        assert!(result.is_err());
    }
}
