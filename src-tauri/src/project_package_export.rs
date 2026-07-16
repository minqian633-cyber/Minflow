use crate::storage;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const EXPORT_TOKEN_HEADER: &str = "x-minflow-project-package-export-token";
const MAX_PENDING_EXPORTS: usize = 8;

#[derive(Default)]
pub struct DesktopProjectPackageExportState {
    pending_paths: Mutex<HashMap<String, PathBuf>>,
    token_counter: AtomicU64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProjectPackageExportTicket {
    token: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProjectPackageExportResult {
    file_name: String,
    file_path: String,
    size_bytes: usize,
}

fn normalize_default_file_name(file_name: &str) -> String {
    let normalized = Path::new(file_name.trim())
        .file_name()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("minflow-project.minflow.zip");

    if normalized.to_ascii_lowercase().ends_with(".zip") {
        normalized.to_string()
    } else {
        format!("{normalized}.minflow.zip")
    }
}

fn ensure_project_package_extension(path: PathBuf) -> Result<PathBuf, String> {
    let file_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Selected project package path does not have a file name.".to_string())?;

    if file_name.to_ascii_lowercase().ends_with(".zip") {
        return Ok(path);
    }

    let extended_path = path.with_file_name(format!("{file_name}.minflow.zip"));
    if extended_path.exists() {
        return Err("The selected project package file already exists.".to_string());
    }
    Ok(extended_path)
}

fn write_project_package(
    path: &Path,
    bytes: &[u8],
) -> Result<DesktopProjectPackageExportResult, String> {
    if bytes.len() < 4 || !bytes.starts_with(b"PK") {
        return Err("Project package data is not a valid ZIP payload.".to_string());
    }

    let parent = path
        .parent()
        .filter(|value| value.is_dir())
        .ok_or_else(|| "Selected project package directory is unavailable.".to_string())?;
    if !path.starts_with(parent) {
        return Err("Selected project package path is invalid.".to_string());
    }

    fs::write(path, bytes).map_err(|error| format!("Unable to write project package: {error}"))?;
    Ok(DesktopProjectPackageExportResult {
        file_name: path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("minflow-project.minflow.zip")
            .to_string(),
        file_path: path.display().to_string(),
        size_bytes: bytes.len(),
    })
}

#[tauri::command]
pub async fn prepare_desktop_project_package_export(
    app: AppHandle,
    window: WebviewWindow,
    file_name: String,
    state: State<'_, DesktopProjectPackageExportState>,
) -> Result<Option<DesktopProjectPackageExportTicket>, String> {
    let selected_path = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(normalize_default_file_name(&file_name))
        .add_filter("Minflow 项目包", &["zip"])
        .blocking_save_file();
    let Some(selected_path) = selected_path else {
        return Ok(None);
    };
    let selected_path = selected_path
        .into_path()
        .map_err(|error| format!("Unable to resolve selected project package path: {error}"))?;
    let selected_path = ensure_project_package_extension(selected_path)?;

    let token = format!(
        "{}-{}",
        storage::now_stamp(),
        state.token_counter.fetch_add(1, Ordering::Relaxed)
    );
    let mut pending_paths = state
        .pending_paths
        .lock()
        .map_err(|_| "Project package export state is unavailable.".to_string())?;
    if pending_paths.len() >= MAX_PENDING_EXPORTS {
        pending_paths.clear();
    }
    pending_paths.insert(token.clone(), selected_path);

    Ok(Some(DesktopProjectPackageExportTicket { token }))
}

#[tauri::command]
pub fn write_desktop_project_package(
    request: Request<'_>,
    state: State<'_, DesktopProjectPackageExportState>,
) -> Result<DesktopProjectPackageExportResult, String> {
    let token = request
        .headers()
        .get(EXPORT_TOKEN_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Project package export token is missing.".to_string())?;
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.as_slice(),
        InvokeBody::Json(_) => {
            return Err("Project package export requires a binary payload.".to_string())
        }
    };
    let path = state
        .pending_paths
        .lock()
        .map_err(|_| "Project package export state is unavailable.".to_string())?
        .remove(token)
        .ok_or_else(|| "Project package export token is invalid or expired.".to_string())?;

    write_project_package(&path, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_project_package_file_names() {
        assert_eq!(
            normalize_default_file_name(r"folder\牙刷架.minflow.zip"),
            "牙刷架.minflow.zip"
        );
        assert_eq!(normalize_default_file_name("项目"), "项目.minflow.zip");
        assert_eq!(
            normalize_default_file_name(""),
            "minflow-project.minflow.zip"
        );
    }

    #[test]
    fn writes_project_package_bytes() {
        let root =
            std::env::temp_dir().join(format!("minflow-project-package-{}", storage::now_stamp()));
        fs::create_dir_all(&root).expect("create project package test directory");
        let path = root.join("测试项目.minflow.zip");
        let bytes = b"PK\x03\x04test-project-package";

        let result = write_project_package(&path, bytes).expect("write project package");
        assert_eq!(result.file_name, "测试项目.minflow.zip");
        assert_eq!(result.size_bytes, bytes.len());
        assert_eq!(fs::read(&path).expect("read project package"), bytes);

        fs::remove_dir_all(root).expect("remove project package test directory");
    }
}
