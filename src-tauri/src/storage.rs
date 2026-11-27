use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

// Phase 1 uses an isolated spike data root so it cannot overwrite the existing
// Next.js `.minflow-data` runtime files while we validate the desktop path.
const DATA_DIR_NAME: &str = "MinflowTauriSpike";

pub const PROJECTS_DIR_NAME: &str = "projects";
pub const SETTINGS_DIR_NAME: &str = "settings";
pub const ASSETS_DIR_NAME: &str = "assets";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteResult {
    pub file_path: String,
}

pub fn unix_ms(value: SystemTime) -> u128 {
    value
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

pub fn now_stamp() -> String {
    unix_ms(SystemTime::now()).to_string()
}

pub fn app_data_root() -> Result<PathBuf, String> {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    let root = base.join(DATA_DIR_NAME);

    fs::create_dir_all(&root).map_err(|err| format!("Unable to create data directory: {err}"))?;
    Ok(root)
}

pub fn child_dir(name: &str) -> Result<PathBuf, String> {
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("Invalid data directory name.".to_string());
    }

    let root = app_data_root()?;
    let dir = root.join(name);

    if !dir.starts_with(&root) {
        return Err("Resolved data directory escaped the app data root.".to_string());
    }

    fs::create_dir_all(&dir).map_err(|err| format!("Unable to create data directory: {err}"))?;
    Ok(dir)
}

fn native_settings_file_path() -> Result<PathBuf, String> {
    let dir = child_dir(SETTINGS_DIR_NAME)?;
    safe_file_path(&dir, "api-settings.json")
}

#[cfg(not(test))]
fn shared_web_settings_file_path() -> Option<PathBuf> {
    let mut roots = Vec::new();

    if let Some(data_root) = std::env::var_os("MINFLOW_DATA_ROOT") {
        let data_root = PathBuf::from(data_root);
        if data_root
            .file_name()
            .is_some_and(|name| name == ".minflow-data")
        {
            roots.push(data_root);
        } else {
            roots.push(data_root.join(".minflow-data"));
        }
    }

    if let Ok(current_dir) = std::env::current_dir() {
        roots.extend(current_dir.ancestors().map(Path::to_path_buf));
    }

    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            roots.extend(parent.ancestors().map(Path::to_path_buf));
        }
    }

    roots
        .into_iter()
        .map(|root| {
            if root.file_name().is_some_and(|name| name == ".minflow-data") {
                root.join(SETTINGS_DIR_NAME).join("api-settings.json")
            } else {
                root.join(".minflow-data")
                    .join(SETTINGS_DIR_NAME)
                    .join("api-settings.json")
            }
        })
        .find(|path| path.is_file())
}

/// Prefer the Web project's settings when the desktop app is running beside
/// the same checkout. This keeps the desktop Agent on the same configured
/// model/provider without changing the Web runtime or exposing credentials.
/// In a packaged install with no checkout available, fall back to the native
/// Tauri settings file.
pub fn preferred_settings_file_path() -> Result<PathBuf, String> {
    #[cfg(not(test))]
    if let Some(path) = shared_web_settings_file_path() {
        return Ok(path);
    }

    native_settings_file_path()
}

pub fn safe_file_path(dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    if file_name.contains('/') || file_name.contains('\\') || file_name.contains("..") {
        return Err("Invalid data file name.".to_string());
    }

    let path = dir.join(file_name);

    if !path.starts_with(dir) {
        return Err("Resolved data file escaped the expected directory.".to_string());
    }

    Ok(path)
}

pub fn read_json_file(path: &Path) -> Result<Option<Value>, String> {
    if !path.exists() {
        return Ok(None);
    }

    let raw = fs::read_to_string(path).map_err(|err| format!("Unable to read JSON file: {err}"))?;
    let value =
        serde_json::from_str(&raw).map_err(|err| format!("Unable to parse JSON file: {err}"))?;
    Ok(Some(value))
}

pub fn write_json_file(path: &Path, value: &Value) -> Result<WriteResult, String> {
    let dir = path
        .parent()
        .ok_or_else(|| "JSON file path does not have a parent directory.".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("Unable to create JSON directory: {err}"))?;

    let temp_path = dir.join(format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("data"),
        now_stamp()
    ));
    let content = serde_json::to_string_pretty(value)
        .map_err(|err| format!("Unable to serialize JSON: {err}"))?;

    // Write through a temporary file first so failed serialization or partial
    // writes do not leave a half-written JSON payload at the target path.
    fs::write(&temp_path, format!("{content}\n"))
        .map_err(|err| format!("Unable to write temporary JSON file: {err}"))?;

    if path.exists() {
        fs::remove_file(path).map_err(|err| format!("Unable to replace JSON file: {err}"))?;
    }

    fs::rename(&temp_path, path).map_err(|err| format!("Unable to finalize JSON file: {err}"))?;

    Ok(WriteResult {
        file_path: path.display().to_string(),
    })
}
