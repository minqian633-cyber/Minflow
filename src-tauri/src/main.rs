#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const PROBE_DIR_NAME: &str = "MinflowTauriSpike";
const PROBE_FILE_NAME: &str = "probe-document.txt";
const MAX_PROBE_BYTES: usize = 64 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopProbe {
    runtime: &'static str,
    data_dir: String,
    probe_file: String,
    settings_policy: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProbeDocument {
    path: String,
    content: String,
    updated_at_ms: u128,
}

fn app_data_root() -> Result<PathBuf, String> {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    let root = base.join(PROBE_DIR_NAME);

    fs::create_dir_all(&root)
        .map_err(|err| format!("Unable to create probe data directory: {err}"))?;
    Ok(root)
}

fn probe_path(root: &Path) -> Result<PathBuf, String> {
    let path = root.join(PROBE_FILE_NAME);

    // Keep file IO pinned to the spike data directory until the final storage design is explicit.
    if !path.starts_with(root) {
        return Err("Resolved probe file escaped the spike data directory.".to_string());
    }

    Ok(path)
}

fn unix_ms(value: SystemTime) -> u128 {
    value
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn read_document_from(path: &Path) -> Result<ProbeDocument, String> {
    if !path.exists() {
        return Ok(ProbeDocument {
            path: path.display().to_string(),
            content: String::new(),
            updated_at_ms: 0,
        });
    }

    let content =
        fs::read_to_string(path).map_err(|err| format!("Unable to read probe document: {err}"))?;
    let updated_at_ms = fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map(unix_ms)
        .unwrap_or_default();

    Ok(ProbeDocument {
        path: path.display().to_string(),
        content,
        updated_at_ms,
    })
}

#[tauri::command]
fn get_desktop_probe() -> Result<DesktopProbe, String> {
    let root = app_data_root()?;
    let file = probe_path(&root)?;

    Ok(DesktopProbe {
        runtime: "tauri-webview2-rust",
        data_dir: root.display().to_string(),
        probe_file: file.display().to_string(),
        settings_policy: "Secret-bearing API settings must stay in Rust commands; the UI should receive redacted metadata only.",
    })
}

#[tauri::command]
fn read_probe_document() -> Result<ProbeDocument, String> {
    let root = app_data_root()?;
    let file = probe_path(&root)?;

    read_document_from(&file)
}

#[tauri::command]
fn write_probe_document(content: String) -> Result<ProbeDocument, String> {
    if content.len() > MAX_PROBE_BYTES {
        return Err("Probe document is too large for the spike command.".to_string());
    }

    let root = app_data_root()?;
    let file = probe_path(&root)?;

    fs::write(&file, content.as_bytes())
        .map_err(|err| format!("Unable to write probe document: {err}"))?;
    read_document_from(&file)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_desktop_probe,
            read_probe_document,
            write_probe_document
        ])
        .run(tauri::generate_context!())
        .expect("error while running Minflow Tauri spike");
}
