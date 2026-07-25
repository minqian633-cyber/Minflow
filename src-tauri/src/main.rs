#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai_image;
mod ai_reason;
mod api_provider_models;
mod api_settings;
mod api_settings_test;
mod assets;
mod codex_images;
mod codex_runtime;
mod codex_settings;
mod control_map_runtime;
mod detail_page;
mod image_composite;
#[cfg(test)]
mod live_api_tests;
mod project_package_export;
mod projects;
mod release_smoke;
mod storage;
mod web_search;

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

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

fn probe_path(root: &Path) -> Result<PathBuf, String> {
    let path = root.join(PROBE_FILE_NAME);

    // Keep file IO pinned to the spike data directory until the final storage design is explicit.
    if !path.starts_with(root) {
        return Err("Resolved probe file escaped the spike data directory.".to_string());
    }

    Ok(path)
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
        .map(storage::unix_ms)
        .unwrap_or_default();

    Ok(ProbeDocument {
        path: path.display().to_string(),
        content,
        updated_at_ms,
    })
}

#[tauri::command]
fn get_desktop_probe() -> Result<DesktopProbe, String> {
    let root = storage::app_data_root()?;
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
    let root = storage::app_data_root()?;
    let file = probe_path(&root)?;

    read_document_from(&file)
}

#[tauri::command]
fn write_probe_document(content: String) -> Result<ProbeDocument, String> {
    if content.len() > MAX_PROBE_BYTES {
        return Err("Probe document is too large for the spike command.".to_string());
    }

    let root = storage::app_data_root()?;
    let file = probe_path(&root)?;

    fs::write(&file, content.as_bytes())
        .map_err(|err| format!("Unable to write probe document: {err}"))?;
    read_document_from(&file)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(control_map_runtime::ControlMapRuntimeState::default())
        .manage(project_package_export::DesktopProjectPackageExportState::default())
        .setup(|_app| {
            if release_smoke::release_smoke_enabled() {
                std::thread::spawn(|| {
                    let _ = release_smoke::run_desktop_release_smoke_blocking();
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_probe,
            read_probe_document,
            write_probe_document,
            projects::list_desktop_projects,
            projects::create_desktop_project,
            projects::read_desktop_project,
            projects::write_desktop_project,
            projects::delete_desktop_project,
            projects::read_desktop_project_agent_chat,
            projects::write_desktop_project_agent_chat,
            projects::delete_desktop_project_agent_chat,
            projects::read_desktop_project_codex_agent_chat,
            projects::write_desktop_project_codex_agent_chat,
            projects::delete_desktop_project_codex_agent_chat,
            project_package_export::prepare_desktop_project_package_export,
            project_package_export::write_desktop_project_package,
            assets::store_desktop_image_source,
            assets::store_desktop_asset_media,
            assets::store_desktop_asset_media_from_url,
            assets::read_desktop_asset_history_store,
            assets::write_desktop_asset_history_store,
            assets::resolve_desktop_media_refs,
            assets::read_desktop_media_ref,
            assets::save_desktop_media_to_downloads,
            codex_images::load_desktop_codex_generated_image,
            codex_settings::read_desktop_codex_sidecar_settings,
            codex_settings::write_desktop_codex_sidecar_settings,
            codex_settings::test_desktop_codex_sidecar_independent_connection,
            codex_runtime::detect_desktop_codex_sidecar,
            codex_runtime::start_desktop_codex_sidecar_session,
            codex_runtime::list_desktop_codex_sidecar_models,
            codex_runtime::read_desktop_codex_sidecar_events,
            codex_runtime::send_desktop_codex_sidecar_message,
            codex_runtime::interrupt_desktop_codex_sidecar,
            codex_runtime::stop_desktop_codex_sidecar_session,
            control_map_runtime::probe_control_map_runtime,
            control_map_runtime::install_control_map_runtime,
            control_map_runtime::cancel_control_map_runtime_install,
            control_map_runtime::process_control_map_image,
            api_settings::read_desktop_api_settings_status,
            api_settings::read_desktop_api_settings,
            api_settings::write_desktop_api_settings,
            api_settings::ensure_desktop_api_settings_file,
            api_provider_models::fetch_desktop_provider_models,
            api_provider_models::test_desktop_provider_connection,
            api_provider_models::probe_desktop_provider_protocol,
            api_settings_test::test_desktop_api_settings_connection,
            ai_reason::run_desktop_ai_reason,
            web_search::run_desktop_web_search,
            ai_image::run_desktop_ai_image,
            ai_image::cancel_desktop_ai_image,
            detail_page::generate_desktop_detail_page_screen,
            detail_page::stitch_desktop_long_image,
            release_smoke::run_desktop_release_smoke
        ])
        .run(tauri::generate_context!())
        .expect("error while running Minflow Tauri spike");
}
