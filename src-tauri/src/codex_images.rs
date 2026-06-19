use crate::{assets, storage};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_CODEX_IMAGE_BYTES: usize = 32 * 1024 * 1024;
const CODEX_SIDECAR_DIR_NAME: &str = "codex-sidecar";
const CODEX_INDEPENDENT_HOME_DIR_NAME: &str = "independent-codex-home";
const CODEX_WORKSPACE_DIR_NAME: &str = "workspace";
const CODEX_GENERATED_IMAGES_DIR_NAME: &str = "generated_images";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadDesktopCodexGeneratedImageInput {
    pub project_id: String,
    pub saved_path: Option<String>,
    pub result: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCodexGeneratedImage {
    pub file_name: String,
    pub file_path: String,
    pub media_ref: String,
    pub mime_type: String,
    pub size_bytes: usize,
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

fn text_field(value: Option<&str>) -> String {
    value.unwrap_or("").trim().to_string()
}

fn path_key(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase()
}

fn is_path_inside(parent: &Path, child: &Path) -> bool {
    let parent_key = path_key(parent).trim_end_matches('/').to_string();
    let child_key = path_key(child);

    child_key == parent_key || child_key.starts_with(&format!("{parent_key}/"))
}

fn workspace_dir(project_id: &str) -> Result<PathBuf, String> {
    let safe_project_id = assert_safe_project_id(project_id)?;
    Ok(storage::app_data_root()?
        .join(CODEX_SIDECAR_DIR_NAME)
        .join(safe_project_id)
        .join(CODEX_WORKSPACE_DIR_NAME))
}

fn user_home_dir() -> Option<PathBuf> {
    env::var_os("USERPROFILE")
        .or_else(|| env::var_os("HOME"))
        .map(PathBuf::from)
}

fn generated_image_dirs() -> Result<Vec<PathBuf>, String> {
    let mut dirs = Vec::new();
    if let Some(home) = user_home_dir() {
        dirs.push(home.join(".codex").join(CODEX_GENERATED_IMAGES_DIR_NAME));
    }
    dirs.push(
        storage::app_data_root()?
            .join(CODEX_SIDECAR_DIR_NAME)
            .join(CODEX_INDEPENDENT_HOME_DIR_NAME)
            .join(CODEX_GENERATED_IMAGES_DIR_NAME),
    );
    Ok(dirs)
}

fn canonical_allowed_roots(project_id: &str) -> Result<Vec<PathBuf>, String> {
    let mut roots = Vec::new();
    if let Ok(path) = fs::canonicalize(workspace_dir(project_id)?) {
        roots.push(path);
    }
    for dir in generated_image_dirs()? {
        if let Ok(path) = fs::canonicalize(dir) {
            roots.push(path);
        }
    }
    Ok(roots)
}

fn is_allowed_codex_image_path(project_id: &str, file_path: &Path) -> Result<bool, String> {
    Ok(canonical_allowed_roots(project_id)?
        .iter()
        .any(|root| is_path_inside(root, file_path)))
}

fn mime_type_for_extension(extension: &str) -> Option<&'static str> {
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

fn mime_type_for_path(path: &Path) -> String {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.trim_start_matches('.').to_ascii_lowercase())
        .and_then(|extension| mime_type_for_extension(&extension).map(str::to_string))
        .unwrap_or_else(|| "image/png".to_string())
}

fn file_name_for_path(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("codex-generated.png")
        .to_string()
}

fn resolve_saved_path(project_id: &str, saved_path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(saved_path);
    if path.is_absolute() {
        Ok(path)
    } else {
        Ok(workspace_dir(project_id)?.join(path))
    }
}

fn store_codex_image(
    bytes: Vec<u8>,
    file_name: &str,
    mime_type: &str,
) -> Result<DesktopCodexGeneratedImage, String> {
    if bytes.is_empty() {
        return Err("Codex image is empty.".to_string());
    }
    if bytes.len() > MAX_CODEX_IMAGE_BYTES {
        return Err("Codex image is too large.".to_string());
    }

    let stored = assets::store_desktop_media(&bytes, file_name, Some(mime_type), true)?;
    Ok(DesktopCodexGeneratedImage {
        file_name: file_name.to_string(),
        file_path: stored.file_path,
        media_ref: stored.media_ref,
        mime_type: stored.mime_type,
        size_bytes: stored.size_bytes,
    })
}

fn parse_data_image_url(data_url: &str) -> Result<(Vec<u8>, String), String> {
    let (header, payload) = data_url
        .trim()
        .split_once(',')
        .ok_or_else(|| "Codex image data URL is malformed.".to_string())?;
    let header_lower = header.to_ascii_lowercase();
    if !header_lower.starts_with("data:image/") || !header_lower.contains(";base64") {
        return Err("Codex image data URL must be a base64 image.".to_string());
    }

    let mime_type = header
        .trim()
        .strip_prefix("data:")
        .and_then(|value| value.split(';').next())
        .map(str::trim)
        .filter(|value| value.starts_with("image/"))
        .unwrap_or("image/png")
        .to_ascii_lowercase();
    let normalized_payload = payload
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect::<String>();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(normalized_payload.as_bytes())
        .map_err(|_| "Codex image data URL could not be decoded.".to_string())?;

    Ok((bytes, mime_type))
}

fn parse_result_image(result: &str) -> Result<(Vec<u8>, String), String> {
    let trimmed = result.trim();
    if trimmed.starts_with("data:image/") {
        return parse_data_image_url(trimmed);
    }

    let normalized_payload = trimmed
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect::<String>();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(normalized_payload.as_bytes())
        .map_err(|_| "Codex image result is not valid base64.".to_string())?;
    Ok((bytes, "image/png".to_string()))
}

fn load_result_image(result: &str) -> Result<DesktopCodexGeneratedImage, String> {
    let (bytes, mime_type) = parse_result_image(result)?;
    store_codex_image(bytes, "codex-generated.png", &mime_type)
}

fn read_saved_image(
    project_id: &str,
    saved_path: &str,
) -> Result<DesktopCodexGeneratedImage, String> {
    let resolved_path = resolve_saved_path(project_id, saved_path)?;
    let canonical_path = fs::canonicalize(&resolved_path)
        .map_err(|err| format!("Unable to locate Codex image: {err}"))?;
    if !is_allowed_codex_image_path(project_id, &canonical_path)? {
        return Err(
            "Codex image path is outside the allowed Minflow/Codex image folders.".to_string(),
        );
    }

    let metadata = fs::metadata(&canonical_path)
        .map_err(|err| format!("Unable to inspect Codex image: {err}"))?;
    if !metadata.is_file() {
        return Err("Codex image path is not a file.".to_string());
    }
    let size_bytes = usize::try_from(metadata.len()).unwrap_or(usize::MAX);
    if size_bytes > MAX_CODEX_IMAGE_BYTES {
        return Err("Codex image is too large.".to_string());
    }

    let bytes =
        fs::read(&canonical_path).map_err(|err| format!("Unable to read Codex image: {err}"))?;
    store_codex_image(
        bytes,
        &file_name_for_path(&canonical_path),
        &mime_type_for_path(&canonical_path),
    )
}

fn read_latest_sibling_codex_image(
    project_id: &str,
    saved_path: &str,
) -> Result<DesktopCodexGeneratedImage, String> {
    let resolved_path = resolve_saved_path(project_id, saved_path)?;
    let parent_dir = resolved_path
        .parent()
        .ok_or_else(|| "Codex image fallback path has no parent directory.".to_string())?;
    let canonical_parent = fs::canonicalize(parent_dir)
        .map_err(|err| format!("Unable to locate Codex image folder: {err}"))?;
    let generated_dirs = generated_image_dirs()?;
    let in_generated_dir = generated_dirs
        .iter()
        .filter_map(|dir| fs::canonicalize(dir).ok())
        .any(|dir| is_path_inside(&dir, &canonical_parent));
    if !in_generated_dir {
        return Err(
            "Codex image fallback is only available for Codex generated image folders.".to_string(),
        );
    }
    if !is_allowed_codex_image_path(project_id, &canonical_parent)? {
        return Err(
            "Codex image fallback folder is outside the allowed Minflow/Codex image folders."
                .to_string(),
        );
    }

    let mut candidates = Vec::new();
    for entry in fs::read_dir(&canonical_parent)
        .map_err(|err| format!("Unable to read Codex image folder: {err}"))?
    {
        let entry = entry.map_err(|err| format!("Unable to read Codex image entry: {err}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(extension) = path
            .extension()
            .and_then(|value| value.to_str())
            .map(|value| value.trim_start_matches('.').to_ascii_lowercase())
        else {
            continue;
        };
        if mime_type_for_extension(&extension).is_none() {
            continue;
        }
        let modified = entry
            .metadata()
            .and_then(|metadata| metadata.modified())
            .map(storage::unix_ms)
            .unwrap_or_default();
        candidates.push((path, modified));
    }

    let Some((latest_path, _)) = candidates.into_iter().max_by_key(|(_, modified)| *modified)
    else {
        return Err(
            "Codex image file is missing and no sibling generated image was found.".to_string(),
        );
    };
    let latest = latest_path.to_string_lossy().to_string();
    read_saved_image(project_id, &latest)
}

#[tauri::command]
pub fn load_desktop_codex_generated_image(
    input: LoadDesktopCodexGeneratedImageInput,
) -> Result<DesktopCodexGeneratedImage, String> {
    let project_id = assert_safe_project_id(&input.project_id)?;
    let result = text_field(input.result.as_deref());
    if !result.is_empty() {
        return load_result_image(&result);
    }

    let saved_path = text_field(input.saved_path.as_deref());
    if saved_path.is_empty() {
        return Err("Codex image result is missing.".to_string());
    }

    match read_saved_image(&project_id, &saved_path) {
        Ok(image) => Ok(image),
        Err(error) => {
            let resolved_path = resolve_saved_path(&project_id, &saved_path)?;
            if resolved_path.is_absolute() && !resolved_path.exists() {
                read_latest_sibling_codex_image(&project_id, &saved_path)
            } else {
                Err(error)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
        userprofile: Option<OsString>,
        home: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-codex-images-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let appdata = env::var_os("APPDATA");
            let localappdata = env::var_os("LOCALAPPDATA");
            let userprofile = env::var_os("USERPROFILE");
            let home = env::var_os("HOME");

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated root");
            env::set_var("APPDATA", root.join("AppData"));
            env::remove_var("LOCALAPPDATA");
            env::set_var("USERPROFILE", root.join("Home"));
            env::set_var("HOME", root.join("Home"));

            Self {
                root,
                appdata,
                localappdata,
                userprofile,
                home,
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
            match &self.userprofile {
                Some(value) => env::set_var("USERPROFILE", value),
                None => env::remove_var("USERPROFILE"),
            }
            match &self.home {
                Some(value) => env::set_var("HOME", value),
                None => env::remove_var("HOME"),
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

    #[test]
    fn stores_result_data_url_as_desktop_asset() {
        let _env = EnvGuard::new("result-data-url");

        let image = load_desktop_codex_generated_image(LoadDesktopCodexGeneratedImageInput {
            project_id: "project_123".to_string(),
            saved_path: None,
            result: Some(tiny_png_data_url().to_string()),
        })
        .expect("store result data URL");

        assert_eq!(image.file_name, "codex-generated.png");
        assert_eq!(image.mime_type, "image/png");
        assert!(image.media_ref.starts_with("assets/originals/"));
        assert_eq!(
            fs::read(&image.file_path).expect("read stored image"),
            tiny_png_bytes()
        );
    }

    #[test]
    fn reads_relative_workspace_image() {
        let _env = EnvGuard::new("relative-workspace");
        let project_id = "project_123";
        let image_path = workspace_dir(project_id)
            .expect("workspace path")
            .join("outputs")
            .join("result.png");
        fs::create_dir_all(image_path.parent().expect("image parent")).expect("create workspace");
        fs::write(&image_path, tiny_png_bytes()).expect("write workspace image");

        let image = load_desktop_codex_generated_image(LoadDesktopCodexGeneratedImageInput {
            project_id: project_id.to_string(),
            saved_path: Some("outputs/result.png".to_string()),
            result: None,
        })
        .expect("read workspace image");

        assert_eq!(image.file_name, "result.png");
        assert_eq!(image.mime_type, "image/png");
        assert_eq!(
            fs::read(&image.file_path).expect("read stored image"),
            tiny_png_bytes()
        );
    }

    #[test]
    fn rejects_images_outside_allowed_roots() {
        let env = EnvGuard::new("reject-outside");
        let outside_path = env.root.join("outside.png");
        fs::write(&outside_path, tiny_png_bytes()).expect("write outside image");

        let result = load_desktop_codex_generated_image(LoadDesktopCodexGeneratedImageInput {
            project_id: "project_123".to_string(),
            saved_path: Some(outside_path.to_string_lossy().to_string()),
            result: None,
        });

        assert!(result.is_err());
    }

    #[test]
    fn falls_back_to_latest_sibling_generated_image() {
        let env = EnvGuard::new("latest-sibling");
        let generated_dir = env
            .root
            .join("Home")
            .join(".codex")
            .join(CODEX_GENERATED_IMAGES_DIR_NAME)
            .join("run-1");
        fs::create_dir_all(&generated_dir).expect("create generated dir");
        let only_path = generated_dir.join("result.png");
        fs::write(&only_path, tiny_png_bytes()).expect("write sibling image");

        let missing_path = generated_dir.join("missing.png");
        let image = load_desktop_codex_generated_image(LoadDesktopCodexGeneratedImageInput {
            project_id: "project_123".to_string(),
            saved_path: Some(missing_path.to_string_lossy().to_string()),
            result: None,
        })
        .expect("fallback to latest sibling");

        assert_eq!(image.file_name, "result.png");
    }
}
