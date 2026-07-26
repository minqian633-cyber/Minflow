use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use fs2::available_space;
use reqwest::blocking::Client;
use reqwest::header::RANGE;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};
use zip::ZipArchive;

const RUNTIME_MANIFEST_JSON: &str =
    include_str!("../../services/control-map/manifests/windows-x64.runtime.v1.json");
const CONTROL_MAP_WORKER_SOURCE: &str =
    include_str!("../../services/control-map/runtime/control_map_worker.py");
const LINEART_CONVERTER_SOURCE: &str =
    include_str!("../../services/control-map/runtime/convert_lineart_to_onnx.py");
const PROGRESS_EVENT: &str = "control-map-runtime://install-progress";
const STATE_FILE_NAME: &str = "installed-state.json";
const STATE_BACKUP_FILE_NAME: &str = "installed-state.backup.json";
const DOWNLOADS_DIR_NAME: &str = "downloads";
const RUNTIME_DIR_NAME: &str = "runtime";
const PYTHON_DIR_NAME: &str = "python";
const MODELS_DIR_NAME: &str = "models";
const DOWNLOAD_CHUNK_BYTES: usize = 256 * 1024;
const MAX_CONCURRENT_DOWNLOADS: usize = 3;
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(180);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_PROCESS_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const MAX_PROCESS_OUTPUT_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeManifest {
    runtime_id: String,
    platform: RuntimePlatform,
    constraints: RuntimeConstraints,
    artifacts: Vec<RuntimeArtifact>,
    bundles: HashMap<String, RuntimeBundle>,
    feature_install_estimates: HashMap<String, FeatureInstallEstimate>,
    lineart_conversion: LineartConversion,
}

#[derive(Debug, Clone, Deserialize)]
struct RuntimePlatform {
    os: String,
    arch: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeConstraints {
    minimum_free_bytes_for_lineart_conversion: u64,
    download_part_suffix: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeArtifact {
    id: String,
    kind: String,
    file_name: String,
    url: String,
    bytes: u64,
    sha256: String,
    retention: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeBundle {
    artifacts: Vec<String>,
    download_bytes: u64,
    installed_bytes_measured: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FeatureInstallEstimate {
    clean_install_download_bytes: u64,
    post_cleanup_installed_bytes: u64,
    temporary_peak_installed_bytes_approx: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LineartConversion {
    source_artifact: String,
    temporary_artifacts: Vec<String>,
    derived_artifact: DerivedRuntimeArtifact,
    cleanup: LineartConversionCleanup,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DerivedRuntimeArtifact {
    file_name: String,
    bytes: u64,
    sha256: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LineartConversionCleanup {
    delete_source_pth: bool,
    delete_temporary_wheels: bool,
    delete_temporary_site_packages: bool,
    retain_derived_onnx_only: bool,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstalledRuntimeState {
    runtime_id: String,
    installed_artifact_ids: Vec<String>,
    ready_processors: Vec<String>,
    updated_at_ms: u128,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ControlMapRuntimeInstallRequest {
    request_id: String,
    processor: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlMapRuntimeArtifactSummary {
    id: String,
    file_name: String,
    bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlMapRuntimeProbeResult {
    runtime_id: String,
    processor: String,
    availability: String,
    required_download_bytes: u64,
    required_disk_bytes: u64,
    downloaded_bytes: u64,
    missing_artifacts: Vec<ControlMapRuntimeArtifactSummary>,
    installed_artifact_ids: Vec<String>,
    can_resume: bool,
    active_request_id: Option<String>,
    message: Option<String>,
    error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlMapRuntimeInstallProgress {
    request_id: String,
    processor: String,
    stage: String,
    progress_percent: f64,
    downloaded_bytes: u64,
    total_bytes: u64,
    speed_bytes_per_second: Option<u64>,
    eta_seconds: Option<u64>,
    current_item: Option<String>,
    completed_items: usize,
    total_items: usize,
    can_cancel: bool,
    can_resume: bool,
    can_retry: bool,
    message: Option<String>,
    error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlMapRuntimeInstallResult {
    runtime_id: String,
    processor: String,
    ready: bool,
    installed_artifact_ids: Vec<String>,
    runtime_root: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ControlMapProcessInput {
    processor: String,
    source_base64: String,
    source_file_name: Option<String>,
    source_mime_type: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlMapProcessResult {
    processor: String,
    output_base64: String,
    width: u32,
    height: u32,
    mime_type: String,
    file_name: String,
    runtime_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ControlMapWorkerMetadata {
    processor: String,
    width: u32,
    height: u32,
    mime_type: String,
    runtime_name: String,
}

#[derive(Clone)]
struct ActiveInstall {
    processor: String,
    cancelled: Arc<AtomicBool>,
}

#[derive(Clone, Default)]
pub struct ControlMapRuntimeState {
    active: Arc<Mutex<HashMap<String, ActiveInstall>>>,
    processing: Arc<Mutex<()>>,
}

impl ControlMapRuntimeState {
    fn begin(&self, request_id: &str, processor: &str) -> Result<Arc<AtomicBool>, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Control Map runtime install state is unavailable.".to_string())?;
        if active.contains_key(request_id) {
            return Err(
                "A Control Map runtime install with this request ID is already active.".to_string(),
            );
        }
        if !active.is_empty() {
            return Err("Another Control Map runtime install is already active.".to_string());
        }

        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(
            request_id.to_string(),
            ActiveInstall {
                processor: processor.to_string(),
                cancelled: cancelled.clone(),
            },
        );
        Ok(cancelled)
    }

    fn finish(&self, request_id: &str) {
        if let Ok(mut active) = self.active.lock() {
            active.remove(request_id);
        }
    }

    fn cancel(&self, request_id: &str, processor: &str) -> Result<(), String> {
        if let Ok(active) = self.active.lock() {
            if let Some(install) = active.get(request_id) {
                if install.processor != processor {
                    return Err(
                        "Control Map install request does not match the processor.".to_string()
                    );
                }
                install.cancelled.store(true, Ordering::SeqCst);
            }
        }
        Ok(())
    }

    fn active_request_for_processor(&self, processor: &str) -> Option<String> {
        self.active.lock().ok().and_then(|active| {
            active
                .iter()
                .find(|(_, install)| install.processor == processor)
                .map(|(request_id, _)| request_id.clone())
        })
    }
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn parse_manifest() -> Result<RuntimeManifest, String> {
    let manifest: RuntimeManifest = serde_json::from_str(RUNTIME_MANIFEST_JSON)
        .map_err(|_| "Control Map runtime manifest could not be parsed.".to_string())?;
    if manifest.runtime_id.trim().is_empty()
        || manifest.constraints.download_part_suffix != ".part"
        || manifest.platform.os != "windows"
        || manifest.platform.arch != "x86_64"
    {
        return Err("Control Map runtime manifest does not match this desktop build.".to_string());
    }
    let artifacts = artifact_map(&manifest);
    for bundle in manifest.bundles.values() {
        let calculated_bytes = bundle.artifacts.iter().try_fold(0_u64, |total, id| {
            artifacts
                .get(id.as_str())
                .map(|artifact| total.saturating_add(artifact.bytes))
                .ok_or_else(|| {
                    "Control Map runtime bundle references an unknown artifact.".to_string()
                })
        })?;
        if calculated_bytes != bundle.download_bytes {
            return Err(
                "Control Map runtime bundle size does not match its artifacts.".to_string(),
            );
        }
    }
    let base = manifest
        .bundles
        .get("base")
        .ok_or_else(|| "Control Map base runtime bundle is missing.".to_string())?;
    if base.installed_bytes_measured.unwrap_or_default() == 0
        || manifest.feature_install_estimates.values().any(|estimate| {
            estimate.clean_install_download_bytes == 0 || estimate.post_cleanup_installed_bytes == 0
        })
    {
        return Err("Control Map runtime install estimates are incomplete.".to_string());
    }
    let conversion = &manifest.lineart_conversion;
    let mut expected_lineart_ids = vec![conversion.source_artifact.as_str()];
    expected_lineart_ids.extend(conversion.temporary_artifacts.iter().map(String::as_str));
    let lineart_bundle = manifest
        .bundles
        .get("lineart-conversion")
        .ok_or_else(|| "Control Map line-art conversion bundle is missing.".to_string())?;
    let derived_sha_is_valid = conversion.derived_artifact.sha256.len() == 64
        && conversion
            .derived_artifact
            .sha256
            .chars()
            .all(|character| character.is_ascii_hexdigit() && !character.is_ascii_uppercase());
    if lineart_bundle.artifacts.len() != expected_lineart_ids.len()
        || !lineart_bundle
            .artifacts
            .iter()
            .all(|id| expected_lineart_ids.contains(&id.as_str()))
        || expected_lineart_ids.iter().any(|id| {
            artifacts
                .get(id)
                .map(|artifact| artifact.retention.as_str())
                != Some("temporary-conversion")
        })
        || conversion.derived_artifact.file_name.trim().is_empty()
        || conversion.derived_artifact.bytes == 0
        || !derived_sha_is_valid
        || !conversion.cleanup.delete_source_pth
        || !conversion.cleanup.delete_temporary_wheels
        || !conversion.cleanup.delete_temporary_site_packages
        || !conversion.cleanup.retain_derived_onnx_only
    {
        return Err("Control Map line-art conversion manifest is inconsistent.".to_string());
    }
    Ok(manifest)
}

fn validate_processor(processor: &str) -> Result<(), String> {
    match processor {
        "canny" | "lineart" | "depth" | "pose" => Ok(()),
        _ => Err("Unsupported Control Map processor.".to_string()),
    }
}

fn local_runtime_supported() -> bool {
    cfg!(target_os = "windows") && cfg!(target_arch = "x86_64")
}

fn runtime_root() -> Result<PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .ok_or_else(|| "Windows local app data directory is unavailable.".to_string())?;
    runtime_root_from_base(&base)
}

fn runtime_root_from_base(base: &Path) -> Result<PathBuf, String> {
    let root = base.join("Minflow").join("control-map-runtime").join("v1");
    if !root.starts_with(base) {
        return Err("Control Map runtime path escaped local app data.".to_string());
    }
    fs::create_dir_all(&root)
        .map_err(|_| "Control Map runtime directory could not be created.".to_string())?;
    Ok(root)
}

fn safe_child(root: &Path, name: &str) -> Result<PathBuf, String> {
    if name.contains('/') || name.contains('\\') || name.contains("..") || name.trim().is_empty() {
        return Err("Control Map runtime file name is invalid.".to_string());
    }
    let path = root.join(name);
    if !path.starts_with(root) {
        return Err("Control Map runtime path escaped its private directory.".to_string());
    }
    Ok(path)
}

fn downloads_dir(root: &Path) -> Result<PathBuf, String> {
    let dir = safe_child(root, DOWNLOADS_DIR_NAME)?;
    fs::create_dir_all(&dir)
        .map_err(|_| "Control Map download directory could not be created.".to_string())?;
    Ok(dir)
}

fn installed_state_paths(root: &Path) -> Result<(PathBuf, PathBuf), String> {
    Ok((
        safe_child(root, STATE_FILE_NAME)?,
        safe_child(root, STATE_BACKUP_FILE_NAME)?,
    ))
}

fn read_installed_state(root: &Path, runtime_id: &str) -> InstalledRuntimeState {
    let Ok((state_path, backup_path)) = installed_state_paths(root) else {
        return InstalledRuntimeState::default();
    };
    for path in [state_path, backup_path] {
        let Ok(raw) = fs::read_to_string(path) else {
            continue;
        };
        let Ok(state) = serde_json::from_str::<InstalledRuntimeState>(&raw) else {
            continue;
        };
        if state.runtime_id == runtime_id {
            return state;
        }
    }
    InstalledRuntimeState {
        runtime_id: runtime_id.to_string(),
        ..InstalledRuntimeState::default()
    }
}

fn write_installed_state(root: &Path, state: &InstalledRuntimeState) -> Result<(), String> {
    let (state_path, backup_path) = installed_state_paths(root)?;
    let temp_path = safe_child(root, "installed-state.next.json")?;
    let json = serde_json::to_string_pretty(state)
        .map_err(|_| "Control Map installed state could not be serialized.".to_string())?;
    fs::write(&temp_path, format!("{json}\n"))
        .map_err(|_| "Control Map installed state could not be written.".to_string())?;

    if backup_path.exists() {
        fs::remove_file(&backup_path)
            .map_err(|_| "Control Map installed state backup could not be replaced.".to_string())?;
    }
    if state_path.exists() {
        fs::rename(&state_path, &backup_path)
            .map_err(|_| "Control Map installed state could not be staged.".to_string())?;
    }
    if let Err(error) = fs::rename(&temp_path, &state_path) {
        if backup_path.exists() {
            let _ = fs::rename(&backup_path, &state_path);
        }
        return Err(format!(
            "Control Map installed state could not be finalized: {error}"
        ));
    }
    if backup_path.exists() {
        let _ = fs::remove_file(&backup_path);
    }
    Ok(())
}

fn artifact_map(manifest: &RuntimeManifest) -> HashMap<&str, &RuntimeArtifact> {
    manifest
        .artifacts
        .iter()
        .map(|artifact| (artifact.id.as_str(), artifact))
        .collect()
}

fn required_artifact_ids(
    manifest: &RuntimeManifest,
    processor: &str,
) -> Result<Vec<String>, String> {
    validate_processor(processor)?;
    let base = manifest
        .bundles
        .get("base")
        .ok_or_else(|| "Control Map base runtime bundle is missing.".to_string())?;
    let mut ids = base.artifacts.clone();
    let feature_bundle = match processor {
        "canny" => None,
        "lineart" => Some("lineart-conversion"),
        "depth" => Some("depth"),
        "pose" => Some("pose"),
        _ => None,
    };
    if let Some(bundle_id) = feature_bundle {
        let bundle = manifest
            .bundles
            .get(bundle_id)
            .ok_or_else(|| "Control Map processor bundle is missing.".to_string())?;
        ids.extend(bundle.artifacts.iter().cloned());
    }
    let mut seen = HashSet::new();
    ids.retain(|id| seen.insert(id.clone()));
    Ok(ids)
}

fn base_runtime_is_healthy(root: &Path) -> bool {
    let runtime = root.join(RUNTIME_DIR_NAME);
    let python = runtime.join(PYTHON_DIR_NAME);
    python.join("python.exe").is_file()
        && python.join("python311._pth").is_file()
        && python.join("Lib").join("site-packages").is_dir()
}

fn model_artifact_is_healthy(root: &Path, manifest: &RuntimeManifest, artifact_id: &str) -> bool {
    let Some(artifact) = manifest
        .artifacts
        .iter()
        .find(|artifact| artifact.id == artifact_id)
    else {
        return false;
    };
    let path = root
        .join(RUNTIME_DIR_NAME)
        .join(MODELS_DIR_NAME)
        .join(&artifact.file_name);
    artifact_is_verified(&path, artifact)
}

fn processor_is_healthy(root: &Path, manifest: &RuntimeManifest, processor: &str) -> bool {
    if !base_runtime_is_healthy(root) {
        return false;
    }
    match processor {
        "canny" => true,
        "lineart" => {
            let derived = &manifest.lineart_conversion.derived_artifact;
            integrity_is_verified(
                &root
                    .join(RUNTIME_DIR_NAME)
                    .join(MODELS_DIR_NAME)
                    .join(&derived.file_name),
                derived.bytes,
                &derived.sha256,
            )
        }
        "depth" => model_artifact_is_healthy(root, manifest, "depth-anything-v2-small"),
        "pose" => {
            model_artifact_is_healthy(root, manifest, "dwpose-wholebody")
                && model_artifact_is_healthy(root, manifest, "dwpose-yolox-person-detector")
        }
        _ => false,
    }
}

fn reconciled_installed_state(
    root: &Path,
    manifest: &RuntimeManifest,
) -> Result<InstalledRuntimeState, String> {
    let mut state = read_installed_state(root, &manifest.runtime_id);
    let known_artifacts: HashSet<&str> = manifest
        .artifacts
        .iter()
        .map(|artifact| artifact.id.as_str())
        .collect();
    state
        .installed_artifact_ids
        .retain(|id| known_artifacts.contains(id.as_str()));

    let base = manifest
        .bundles
        .get("base")
        .ok_or_else(|| "Control Map base runtime bundle is missing.".to_string())?;
    let installed: HashSet<&str> = state
        .installed_artifact_ids
        .iter()
        .map(String::as_str)
        .collect();
    let base_complete = base
        .artifacts
        .iter()
        .all(|id| installed.contains(id.as_str()))
        && base_runtime_is_healthy(root);
    if !base_complete {
        let base_ids: HashSet<&str> = base.artifacts.iter().map(String::as_str).collect();
        state
            .installed_artifact_ids
            .retain(|id| !base_ids.contains(id.as_str()));
        state.ready_processors.clear();
        return Ok(state);
    }

    for (processor, bundle_id) in [
        ("lineart", "lineart-conversion"),
        ("depth", "depth"),
        ("pose", "pose"),
    ] {
        if processor_is_healthy(root, manifest, processor) {
            continue;
        }
        state
            .ready_processors
            .retain(|candidate| candidate != processor);
        let bundle = manifest
            .bundles
            .get(bundle_id)
            .ok_or_else(|| "Control Map processor bundle is missing.".to_string())?;
        let bundle_ids: HashSet<&str> = bundle.artifacts.iter().map(String::as_str).collect();
        state
            .installed_artifact_ids
            .retain(|id| !bundle_ids.contains(id.as_str()));
    }
    Ok(state)
}

fn cached_artifact_bytes(downloads: &Path, artifact: &RuntimeArtifact) -> u64 {
    let final_path = downloads.join(&artifact.file_name);
    if final_path.is_file() {
        return fs::metadata(final_path)
            .map(|metadata| metadata.len().min(artifact.bytes))
            .unwrap_or_default();
    }
    let part_path = downloads.join(format!("{}{}", artifact.file_name, ".part"));
    fs::metadata(part_path)
        .map(|metadata| metadata.len().min(artifact.bytes))
        .unwrap_or_default()
}

fn probe_at(
    root: &Path,
    state_manager: &ControlMapRuntimeState,
    processor: &str,
) -> Result<ControlMapRuntimeProbeResult, String> {
    validate_processor(processor)?;
    let manifest = parse_manifest()?;
    let required_ids = required_artifact_ids(&manifest, processor)?;
    let installed_state = reconciled_installed_state(root, &manifest)?;
    let installed_set: HashSet<&str> = installed_state
        .installed_artifact_ids
        .iter()
        .map(String::as_str)
        .collect();
    let artifacts = artifact_map(&manifest);
    let downloads = downloads_dir(root)?;
    let mut missing_artifacts = Vec::new();
    let mut required_download_bytes = 0_u64;
    let mut downloaded_bytes = 0_u64;

    for id in required_ids {
        if installed_set.contains(id.as_str()) {
            continue;
        }
        let artifact = artifacts.get(id.as_str()).ok_or_else(|| {
            "Control Map runtime artifact is missing from the manifest.".to_string()
        })?;
        required_download_bytes = required_download_bytes.saturating_add(artifact.bytes);
        downloaded_bytes =
            downloaded_bytes.saturating_add(cached_artifact_bytes(&downloads, artifact));
        missing_artifacts.push(ControlMapRuntimeArtifactSummary {
            id: artifact.id.clone(),
            file_name: artifact.file_name.clone(),
            bytes: artifact.bytes,
        });
    }

    let estimate = manifest
        .feature_install_estimates
        .get(processor)
        .ok_or_else(|| "Control Map install estimate is missing.".to_string())?;
    let active_request_id = state_manager.active_request_for_processor(processor);
    let state_ready = installed_state
        .ready_processors
        .iter()
        .any(|candidate| candidate == processor);
    let healthy = processor_is_healthy(root, &manifest, processor);
    let ready = state_ready && healthy && missing_artifacts.is_empty();
    let availability = if ready {
        "ready"
    } else if active_request_id.is_some() {
        "installing"
    } else {
        "install-required"
    };

    Ok(ControlMapRuntimeProbeResult {
        runtime_id: manifest.runtime_id,
        processor: processor.to_string(),
        availability: availability.to_string(),
        required_download_bytes: if ready { 0 } else { required_download_bytes },
        required_disk_bytes: estimate.post_cleanup_installed_bytes,
        downloaded_bytes: if ready { 0 } else { downloaded_bytes },
        missing_artifacts,
        installed_artifact_ids: installed_state.installed_artifact_ids,
        can_resume: !ready && downloaded_bytes > 0,
        active_request_id,
        message: None,
        error_message: None,
    })
}

#[tauri::command]
pub fn probe_control_map_runtime(
    state: State<'_, ControlMapRuntimeState>,
    processor: String,
) -> Result<ControlMapRuntimeProbeResult, String> {
    validate_processor(&processor)?;
    if !local_runtime_supported() {
        return Ok(ControlMapRuntimeProbeResult {
            runtime_id: "control-map-windows-x64-v1".to_string(),
            processor,
            availability: "unsupported".to_string(),
            required_download_bytes: 0,
            required_disk_bytes: 0,
            downloaded_bytes: 0,
            missing_artifacts: Vec::new(),
            installed_artifact_ids: Vec::new(),
            can_resume: false,
            active_request_id: None,
            message: None,
            error_message: Some(
                "Local Control Map runtime currently requires Windows x64.".to_string(),
            ),
        });
    }
    let root = runtime_root()?;
    probe_at(&root, state.inner(), &processor)
}

fn emit_progress(
    app: &AppHandle,
    progress: &ControlMapRuntimeInstallProgress,
) -> Result<(), String> {
    app.emit(PROGRESS_EVENT, progress)
        .map_err(|_| "Control Map install progress could not be delivered.".to_string())
}

fn progress_percent(downloaded: u64, total: u64) -> f64 {
    if total == 0 {
        100.0
    } else {
        ((downloaded as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
    }
}

struct DownloadProgressContext<'a> {
    app: &'a AppHandle,
    request: &'a ControlMapRuntimeInstallRequest,
    total_bytes: u64,
    downloaded_bytes: &'a AtomicU64,
    completed_items: &'a AtomicUsize,
    active_items: &'a Mutex<Vec<String>>,
    total_items: usize,
    started_at: Instant,
    baseline_downloaded_bytes: u64,
    cancelled: &'a AtomicBool,
}

fn mark_download_active(context: &DownloadProgressContext<'_>, current_item: &str) {
    if let Ok(mut active_items) = context.active_items.lock() {
        if !active_items.iter().any(|item| item == current_item) {
            active_items.push(current_item.to_string());
        }
    }
}

fn finish_download_active(context: &DownloadProgressContext<'_>, current_item: &str) -> String {
    if let Ok(mut active_items) = context.active_items.lock() {
        active_items.retain(|item| item != current_item);
        if let Some(item) = active_items.first() {
            return item.clone();
        }
    }
    current_item.to_string()
}

fn emit_download_progress(
    context: &DownloadProgressContext<'_>,
    current_item: &str,
) -> Result<(), String> {
    let downloaded_bytes = context.downloaded_bytes.load(Ordering::SeqCst);
    let elapsed = context.started_at.elapsed().as_secs_f64();
    let transferred = downloaded_bytes.saturating_sub(context.baseline_downloaded_bytes);
    let speed = if elapsed >= 0.2 {
        Some((transferred as f64 / elapsed).round() as u64)
    } else {
        None
    };
    let remaining = context.total_bytes.saturating_sub(downloaded_bytes);
    let eta = speed
        .filter(|value| *value > 0)
        .map(|value| remaining / value);
    emit_progress(
        context.app,
        &ControlMapRuntimeInstallProgress {
            request_id: context.request.request_id.clone(),
            processor: context.request.processor.clone(),
            stage: "downloading".to_string(),
            progress_percent: progress_percent(downloaded_bytes, context.total_bytes),
            downloaded_bytes,
            total_bytes: context.total_bytes,
            speed_bytes_per_second: speed,
            eta_seconds: eta,
            current_item: Some(current_item.to_string()),
            completed_items: context.completed_items.load(Ordering::SeqCst),
            total_items: context.total_items,
            can_cancel: !context.cancelled.load(Ordering::SeqCst),
            can_resume: false,
            can_retry: false,
            message: None,
            error_message: None,
        },
    )
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|_| {
        "Control Map downloaded file could not be opened for verification.".to_string()
    })?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; DOWNLOAD_CHUNK_BYTES];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|_| "Control Map downloaded file could not be verified.".to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn artifact_is_verified(path: &Path, artifact: &RuntimeArtifact) -> bool {
    integrity_is_verified(path, artifact.bytes, &artifact.sha256)
}

fn integrity_is_verified(path: &Path, expected_bytes: u64, expected_sha256: &str) -> bool {
    fs::metadata(path)
        .map(|metadata| metadata.len() == expected_bytes)
        .unwrap_or(false)
        && sha256_file(path)
            .map(|digest| digest == expected_sha256)
            .unwrap_or(false)
}

fn remove_cached_file(
    path: &Path,
    downloaded_bytes: &AtomicU64,
    counted_bytes: u64,
    failure_message: &str,
) -> Result<(), String> {
    fs::remove_file(path).map_err(|_| failure_message.to_string())?;
    let _ = downloaded_bytes.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |value| {
        Some(value.saturating_sub(counted_bytes))
    });
    Ok(())
}

fn download_artifact(
    client: &Client,
    downloads: &Path,
    artifact: &RuntimeArtifact,
    context: &DownloadProgressContext<'_>,
) -> Result<PathBuf, String> {
    let final_path = safe_child(downloads, &artifact.file_name)?;
    let part_name = format!("{}{}", artifact.file_name, ".part");
    let part_path = safe_child(downloads, &part_name)?;

    if final_path.exists() {
        if artifact_is_verified(&final_path, artifact) {
            return Ok(final_path);
        }
        let counted_bytes = fs::metadata(&final_path)
            .map(|metadata| metadata.len().min(artifact.bytes))
            .unwrap_or_default();
        remove_cached_file(
            &final_path,
            context.downloaded_bytes,
            counted_bytes,
            "Invalid Control Map download could not be replaced.",
        )?;
    }

    let mut resume_bytes = fs::metadata(&part_path)
        .map(|metadata| metadata.len())
        .unwrap_or_default();
    if resume_bytes == artifact.bytes {
        if artifact_is_verified(&part_path, artifact) {
            fs::rename(&part_path, &final_path)
                .map_err(|_| "Verified Control Map download could not be finalized.".to_string())?;
            emit_download_progress(context, &artifact.file_name)?;
            return Ok(final_path);
        }
        remove_cached_file(
            &part_path,
            context.downloaded_bytes,
            resume_bytes,
            "Invalid Control Map partial download could not be reset.",
        )?;
        resume_bytes = 0;
    }
    if resume_bytes > artifact.bytes {
        remove_cached_file(
            &part_path,
            context.downloaded_bytes,
            artifact.bytes,
            "Invalid Control Map partial download could not be reset.",
        )?;
        resume_bytes = 0;
    }

    if context.cancelled.load(Ordering::SeqCst) {
        return Err("control-map-install-cancelled".to_string());
    }

    let mut request = client.get(&artifact.url);
    if resume_bytes > 0 {
        request = request.header(RANGE, format!("bytes={resume_bytes}-"));
    }
    let mut response = request
        .send()
        .map_err(|_| format!("Download failed for {}.", artifact.file_name))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "Download failed for {} with HTTP {}.",
            artifact.file_name,
            status.as_u16()
        ));
    }

    let resumed = resume_bytes > 0 && status.as_u16() == 206;
    if resume_bytes > 0 && !resumed {
        let _ =
            context
                .downloaded_bytes
                .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |value| {
                    Some(value.saturating_sub(resume_bytes))
                });
    }
    let mut output = OpenOptions::new()
        .create(true)
        .write(true)
        .append(resumed)
        .truncate(!resumed)
        .open(&part_path)
        .map_err(|_| "Control Map partial download could not be opened.".to_string())?;
    if resumed {
        output
            .seek(SeekFrom::End(0))
            .map_err(|_| "Control Map partial download could not resume.".to_string())?;
    }

    let mut buffer = vec![0_u8; DOWNLOAD_CHUNK_BYTES];
    let mut last_emit = Instant::now() - PROGRESS_EMIT_INTERVAL;
    loop {
        if context.cancelled.load(Ordering::SeqCst) {
            output.flush().ok();
            return Err("control-map-install-cancelled".to_string());
        }
        let read = response.read(&mut buffer).map_err(|_| {
            if context.cancelled.load(Ordering::SeqCst) {
                "control-map-install-cancelled".to_string()
            } else {
                format!("Download was interrupted for {}.", artifact.file_name)
            }
        })?;
        if read == 0 {
            break;
        }
        output
            .write_all(&buffer[..read])
            .map_err(|_| "Control Map partial download could not be written.".to_string())?;
        context
            .downloaded_bytes
            .fetch_add(read as u64, Ordering::SeqCst);
        if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
            emit_download_progress(context, &artifact.file_name)?;
            last_emit = Instant::now();
        }
    }
    output
        .flush()
        .map_err(|_| "Control Map partial download could not be finalized.".to_string())?;

    let actual_bytes = fs::metadata(&part_path)
        .map(|metadata| metadata.len())
        .unwrap_or_default();
    if actual_bytes != artifact.bytes {
        if actual_bytes > artifact.bytes {
            remove_cached_file(
                &part_path,
                context.downloaded_bytes,
                actual_bytes,
                "Oversized Control Map partial download could not be reset.",
            )?;
        }
        return Err(format!(
            "Downloaded size did not match the manifest for {}.",
            artifact.file_name
        ));
    }
    if sha256_file(&part_path)? != artifact.sha256 {
        remove_cached_file(
            &part_path,
            context.downloaded_bytes,
            actual_bytes,
            "Invalid Control Map partial download could not be reset.",
        )?;
        return Err(format!(
            "Downloaded SHA-256 did not match the manifest for {}.",
            artifact.file_name
        ));
    }
    fs::rename(&part_path, &final_path)
        .map_err(|_| "Verified Control Map download could not be finalized.".to_string())?;
    emit_download_progress(context, &artifact.file_name)?;
    Ok(final_path)
}

fn download_artifact_with_fallback(
    system_proxy_client: &Client,
    direct_client: &Client,
    downloads: &Path,
    artifact: &RuntimeArtifact,
    context: &DownloadProgressContext<'_>,
) -> Result<PathBuf, String> {
    match download_artifact(system_proxy_client, downloads, artifact, context) {
        Ok(path) => Ok(path),
        Err(error) if error == "control-map-install-cancelled" => Err(error),
        Err(_) => download_artifact(direct_client, downloads, artifact, context),
    }
}

fn extract_zip(archive_path: &Path, destination: &Path) -> Result<(), String> {
    let archive_file = File::open(archive_path)
        .map_err(|_| "Python embeddable archive could not be opened.".to_string())?;
    let mut archive = ZipArchive::new(archive_file)
        .map_err(|_| "Python embeddable archive is invalid.".to_string())?;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|_| "Python embeddable archive entry is invalid.".to_string())?;
        let relative = entry
            .enclosed_name()
            .ok_or_else(|| "Python embeddable archive contains an unsafe path.".to_string())?;
        let output_path = destination.join(relative);
        if !output_path.starts_with(destination) {
            return Err("Python embeddable archive escaped its staging directory.".to_string());
        }
        if entry.is_dir() {
            fs::create_dir_all(&output_path)
                .map_err(|_| "Python staging directory could not be created.".to_string())?;
            continue;
        }
        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|_| "Python staging directory could not be created.".to_string())?;
        }
        let mut output = File::create(&output_path)
            .map_err(|_| "Python staging file could not be created.".to_string())?;
        std::io::copy(&mut entry, &mut output)
            .map_err(|_| "Python embeddable archive could not be extracted.".to_string())?;
    }
    Ok(())
}

fn configure_embedded_python(python_root: &Path) -> Result<PathBuf, String> {
    let pth_path = python_root.join("python311._pth");
    let raw = fs::read_to_string(&pth_path)
        .map_err(|_| "Python embeddable path configuration is missing.".to_string())?;
    let mut lines: Vec<String> = raw
        .lines()
        .map(|line| {
            if line.trim() == "#import site" {
                "import site".to_string()
            } else {
                line.to_string()
            }
        })
        .collect();
    if !lines.iter().any(|line| line.trim() == "Lib\\site-packages") {
        lines.push("Lib\\site-packages".to_string());
    }
    fs::write(&pth_path, format!("{}\n", lines.join("\n")))
        .map_err(|_| "Python embeddable path configuration could not be updated.".to_string())?;
    let site_packages = python_root.join("Lib").join("site-packages");
    fs::create_dir_all(&site_packages)
        .map_err(|_| "Python site-packages directory could not be created.".to_string())?;
    Ok(site_packages)
}

#[cfg(windows)]
fn hide_command_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_command_window(_command: &mut Command) {}

fn run_private_python(command: &mut Command, failure_message: &str) -> Result<(), String> {
    hide_command_window(command);
    let output = command.output().map_err(|_| failure_message.to_string())?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let diagnostic = stderr.lines().last().unwrap_or_default().trim();
    if diagnostic.is_empty() {
        Err(failure_message.to_string())
    } else {
        Err(format!("{failure_message} {diagnostic}"))
    }
}

fn install_base_runtime(
    root: &Path,
    manifest: &RuntimeManifest,
    downloaded_paths: &HashMap<String, PathBuf>,
) -> Result<(), String> {
    let artifacts = artifact_map(manifest);
    let base = manifest
        .bundles
        .get("base")
        .ok_or_else(|| "Control Map base runtime bundle is missing.".to_string())?;
    let runtime = safe_child(root, RUNTIME_DIR_NAME)?;
    fs::create_dir_all(&runtime)
        .map_err(|_| "Control Map runtime directory could not be created.".to_string())?;
    let staging = runtime.join("python.installing");
    let target = runtime.join(PYTHON_DIR_NAME);
    let previous = runtime.join("python.previous");
    for path in [&staging, &previous] {
        if path.exists() {
            fs::remove_dir_all(path).map_err(|_| {
                "Old Python runtime staging directory could not be removed.".to_string()
            })?;
        }
    }
    fs::create_dir_all(&staging)
        .map_err(|_| "Python runtime staging directory could not be created.".to_string())?;

    let python_archive = downloaded_paths
        .get("python-embed")
        .ok_or_else(|| "Python embeddable download is missing.".to_string())?;
    extract_zip(python_archive, &staging)?;
    let site_packages = configure_embedded_python(&staging)?;
    let python_exe = staging.join("python.exe");
    let pip_wheel = downloaded_paths
        .get("pip-bootstrap")
        .ok_or_else(|| "Pip bootstrap download is missing.".to_string())?;
    extract_zip(pip_wheel, &site_packages)?;
    let mut install_command = Command::new(&python_exe);
    install_command
        .arg("-m")
        .arg("pip")
        .arg("install")
        .arg("--no-index")
        .arg("--no-deps")
        .arg("--disable-pip-version-check")
        .arg("--no-warn-script-location")
        .arg("--target")
        .arg(&site_packages);
    for artifact_id in &base.artifacts {
        let artifact = artifacts
            .get(artifact_id.as_str())
            .ok_or_else(|| "Control Map base artifact is missing.".to_string())?;
        if artifact.kind == "python-wheel" && artifact.id != "pip-bootstrap" {
            install_command.arg(
                downloaded_paths
                    .get(&artifact.id)
                    .ok_or_else(|| format!("Downloaded wheel is missing for {}.", artifact.id))?,
            );
        }
    }
    run_private_python(
        &mut install_command,
        "Private Control Map Python packages could not be installed.",
    )?;

    let mut import_command = Command::new(&python_exe);
    import_command.arg("-c").arg(
        "import cv2, numpy, onnxruntime, coloredlogs, flatbuffers, packaging, google.protobuf, sympy, humanfriendly, mpmath, pyreadline3",
    );
    run_private_python(
        &mut import_command,
        "Private Control Map Python import check failed.",
    )?;

    if target.exists() {
        fs::rename(&target, &previous).map_err(|_| {
            "Existing Python runtime could not be staged for replacement.".to_string()
        })?;
    }
    if let Err(error) = fs::rename(&staging, &target) {
        if previous.exists() {
            let _ = fs::rename(&previous, &target);
        }
        return Err(format!("Python runtime could not be activated: {error}"));
    }
    if previous.exists() {
        let _ = fs::remove_dir_all(previous);
    }
    Ok(())
}

fn install_model_artifact(
    root: &Path,
    artifact: &RuntimeArtifact,
    downloaded_path: &Path,
) -> Result<(), String> {
    let models = root.join(RUNTIME_DIR_NAME).join(MODELS_DIR_NAME);
    fs::create_dir_all(&models)
        .map_err(|_| "Control Map model directory could not be created.".to_string())?;
    let target = safe_child(&models, &artifact.file_name)?;
    let staging = safe_child(&models, &format!("{}.installing", artifact.file_name))?;
    let previous = safe_child(&models, &format!("{}.previous", artifact.file_name))?;
    for path in [&staging, &previous] {
        if path.exists() {
            fs::remove_file(path).map_err(|_| {
                "Old Control Map model staging file could not be removed.".to_string()
            })?;
        }
    }
    fs::copy(downloaded_path, &staging)
        .map_err(|_| "Control Map model could not be copied into the runtime.".to_string())?;
    if !artifact_is_verified(&staging, artifact) {
        let _ = fs::remove_file(&staging);
        return Err("Installed Control Map model failed verification.".to_string());
    }
    if target.exists() {
        fs::rename(&target, &previous)
            .map_err(|_| "Existing Control Map model could not be staged.".to_string())?;
    }
    if let Err(error) = fs::rename(&staging, &target) {
        if previous.exists() {
            let _ = fs::rename(&previous, &target);
        }
        return Err(format!("Control Map model could not be activated: {error}"));
    }
    if previous.exists() {
        let _ = fs::remove_file(previous);
    }
    Ok(())
}

fn install_lineart_model(
    root: &Path,
    manifest: &RuntimeManifest,
    downloaded_paths: &HashMap<String, PathBuf>,
) -> Result<(), String> {
    let conversion = &manifest.lineart_conversion;
    let artifacts = artifact_map(manifest);
    let source_artifact = artifacts
        .get(conversion.source_artifact.as_str())
        .ok_or_else(|| "Control Map line-art source artifact is missing.".to_string())?;
    let source_path = downloaded_paths
        .get(&conversion.source_artifact)
        .ok_or_else(|| "Downloaded Control Map line-art source is missing.".to_string())?;
    if source_artifact.kind != "model-source" {
        return Err("Control Map line-art source artifact is invalid.".to_string());
    }
    let temporary_wheels = conversion
        .temporary_artifacts
        .iter()
        .map(|id| {
            let artifact = artifacts
                .get(id.as_str())
                .ok_or_else(|| "Control Map line-art converter artifact is missing.".to_string())?;
            if artifact.kind != "python-wheel" {
                return Err("Control Map line-art converter artifact is invalid.".to_string());
            }
            downloaded_paths.get(id).cloned().ok_or_else(|| {
                "Downloaded Control Map line-art converter wheel is missing.".to_string()
            })
        })
        .collect::<Result<Vec<_>, _>>()?;

    let runtime = safe_child(root, RUNTIME_DIR_NAME)?;
    fs::create_dir_all(&runtime)
        .map_err(|_| "Control Map runtime directory could not be created.".to_string())?;
    let staging = runtime.join("lineart-conversion.installing");
    if !staging.starts_with(&runtime) {
        return Err("Control Map line-art staging path escaped the private runtime.".to_string());
    }
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(|_| {
            "Old Control Map line-art staging directory could not be removed.".to_string()
        })?;
    }
    let converter_site_packages = staging.join("site-packages");
    fs::create_dir_all(&converter_site_packages).map_err(|_| {
        "Control Map line-art converter directory could not be created.".to_string()
    })?;
    let converter_script = staging.join("convert_lineart_to_onnx.py");
    let derived_staging = staging.join(&conversion.derived_artifact.file_name);
    let python_executable = runtime.join(PYTHON_DIR_NAME).join("python.exe");

    let conversion_result = (|| {
        let mut install_command = Command::new(&python_executable);
        install_command
            .arg("-m")
            .arg("pip")
            .arg("install")
            .arg("--no-index")
            .arg("--no-deps")
            .arg("--disable-pip-version-check")
            .arg("--no-warn-script-location")
            .arg("--target")
            .arg(&converter_site_packages);
        for wheel in &temporary_wheels {
            install_command.arg(wheel);
        }
        run_private_python(
            &mut install_command,
            "Private Control Map line-art converter packages could not be installed.",
        )?;

        fs::write(&converter_script, LINEART_CONVERTER_SOURCE.as_bytes()).map_err(|_| {
            "Control Map line-art conversion script could not be staged.".to_string()
        })?;
        let mut conversion_command = Command::new(&python_executable);
        conversion_command
            .arg(&converter_script)
            .arg("--source")
            .arg(source_path)
            .arg("--output")
            .arg(&derived_staging)
            .arg("--converter-site-packages")
            .arg(&converter_site_packages);
        run_private_python(
            &mut conversion_command,
            "Control Map line-art model conversion failed.",
        )?;
        let derived = &conversion.derived_artifact;
        if !integrity_is_verified(&derived_staging, derived.bytes, &derived.sha256) {
            return Err("Converted Control Map line-art model failed verification.".to_string());
        }

        let models = runtime.join(MODELS_DIR_NAME);
        fs::create_dir_all(&models)
            .map_err(|_| "Control Map model directory could not be created.".to_string())?;
        let target = safe_child(&models, &derived.file_name)?;
        let previous = safe_child(&models, &format!("{}.previous", derived.file_name))?;
        if previous.exists() {
            fs::remove_file(&previous).map_err(|_| {
                "Old Control Map line-art model staging file could not be removed.".to_string()
            })?;
        }
        if target.exists() {
            fs::rename(&target, &previous).map_err(|_| {
                "Existing Control Map line-art model could not be staged.".to_string()
            })?;
        }
        if let Err(error) = fs::rename(&derived_staging, &target) {
            if previous.exists() {
                let _ = fs::rename(&previous, &target);
            }
            return Err(format!(
                "Control Map line-art model could not be activated: {error}"
            ));
        }
        if previous.exists() {
            fs::remove_file(&previous).map_err(|_| {
                "Previous Control Map line-art model could not be removed.".to_string()
            })?;
        }
        Ok(())
    })();

    let staging_cleanup = if staging.exists() {
        fs::remove_dir_all(&staging)
            .map_err(|_| "Control Map line-art staging cleanup failed.".to_string())
    } else {
        Ok(())
    };
    conversion_result?;
    staging_cleanup?;

    let downloads = downloads_dir(root)?;
    for id in
        std::iter::once(&conversion.source_artifact).chain(conversion.temporary_artifacts.iter())
    {
        let artifact = artifacts
            .get(id.as_str())
            .ok_or_else(|| "Control Map line-art cleanup artifact is missing.".to_string())?;
        let final_path = safe_child(&downloads, &artifact.file_name)?;
        if final_path.exists() {
            fs::remove_file(&final_path)
                .map_err(|_| "Control Map line-art download cleanup failed.".to_string())?;
        }
        let part_path = safe_child(
            &downloads,
            &format!(
                "{}{}",
                artifact.file_name, manifest.constraints.download_part_suffix
            ),
        )?;
        if part_path.exists() {
            fs::remove_file(&part_path)
                .map_err(|_| "Control Map line-art partial cleanup failed.".to_string())?;
        }
    }
    Ok(())
}

fn emit_terminal_progress(
    app: &AppHandle,
    request: &ControlMapRuntimeInstallRequest,
    stage: &str,
    downloaded_bytes: u64,
    total_bytes: u64,
    completed_items: usize,
    total_items: usize,
    error_message: Option<String>,
) {
    let _ = emit_progress(
        app,
        &ControlMapRuntimeInstallProgress {
            request_id: request.request_id.clone(),
            processor: request.processor.clone(),
            stage: stage.to_string(),
            progress_percent: progress_percent(downloaded_bytes, total_bytes),
            downloaded_bytes,
            total_bytes,
            speed_bytes_per_second: None,
            eta_seconds: None,
            current_item: None,
            completed_items,
            total_items,
            can_cancel: false,
            can_resume: stage == "cancelled" || stage == "error",
            can_retry: stage == "error",
            message: None,
            error_message,
        },
    );
}

fn install_blocking(
    app: AppHandle,
    request: ControlMapRuntimeInstallRequest,
    cancelled: Arc<AtomicBool>,
) -> Result<ControlMapRuntimeInstallResult, String> {
    validate_processor(&request.processor)?;
    if request.request_id.trim().is_empty() {
        return Err("Control Map runtime install request ID is required.".to_string());
    }
    if !local_runtime_supported() {
        return Err("Local Control Map runtime currently requires Windows x64.".to_string());
    }
    let manifest = parse_manifest()?;
    let root = runtime_root()?;
    let probe = probe_at(
        &root,
        &ControlMapRuntimeState::default(),
        &request.processor,
    )?;
    if probe.availability == "ready" {
        return Ok(ControlMapRuntimeInstallResult {
            runtime_id: manifest.runtime_id,
            processor: request.processor,
            ready: true,
            installed_artifact_ids: probe.installed_artifact_ids,
            runtime_root: Some(root.display().to_string()),
        });
    }
    let estimate = manifest
        .feature_install_estimates
        .get(&request.processor)
        .ok_or_else(|| "Control Map install estimate is missing.".to_string())?;
    let required_free_bytes = estimate
        .temporary_peak_installed_bytes_approx
        .unwrap_or_else(|| {
            estimate
                .post_cleanup_installed_bytes
                .saturating_add(probe.required_download_bytes)
        })
        .max(if request.processor == "lineart" {
            manifest
                .constraints
                .minimum_free_bytes_for_lineart_conversion
        } else {
            0
        });
    let free_bytes = available_space(&root)
        .map_err(|_| "Available disk space could not be checked.".to_string())?;
    if free_bytes < required_free_bytes {
        return Err(format!(
            "Control Map runtime requires at least {required_free_bytes} bytes of free disk space."
        ));
    }

    let installed_state = reconciled_installed_state(&root, &manifest)?;
    let installed_set: HashSet<&str> = installed_state
        .installed_artifact_ids
        .iter()
        .map(String::as_str)
        .collect();
    let required_ids = required_artifact_ids(&manifest, &request.processor)?;
    let artifacts = artifact_map(&manifest);
    let missing: Vec<&RuntimeArtifact> = required_ids
        .iter()
        .filter(|id| !installed_set.contains(id.as_str()))
        .map(|id| {
            artifacts.get(id.as_str()).copied().ok_or_else(|| {
                "Control Map runtime artifact is missing from the manifest.".to_string()
            })
        })
        .collect::<Result<_, _>>()?;
    let total_bytes = missing.iter().map(|artifact| artifact.bytes).sum::<u64>();
    let downloads = downloads_dir(&root)?;
    let initial_downloaded_bytes = missing
        .iter()
        .map(|artifact| cached_artifact_bytes(&downloads, artifact))
        .sum::<u64>();
    let total_items = missing.len();
    emit_progress(
        &app,
        &ControlMapRuntimeInstallProgress {
            request_id: request.request_id.clone(),
            processor: request.processor.clone(),
            stage: "preparing".to_string(),
            progress_percent: progress_percent(initial_downloaded_bytes, total_bytes),
            downloaded_bytes: initial_downloaded_bytes,
            total_bytes,
            speed_bytes_per_second: None,
            eta_seconds: None,
            current_item: None,
            completed_items: 0,
            total_items,
            can_cancel: true,
            can_resume: initial_downloaded_bytes > 0,
            can_retry: false,
            message: None,
            error_message: None,
        },
    )?;

    let system_proxy_client = Client::builder()
        .user_agent("Minflow-ControlMap-Runtime/1.0")
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(900))
        .build()
        .map_err(|_| "Control Map download client could not be created.".to_string())?;
    let direct_client = Client::builder()
        .user_agent("Minflow-ControlMap-Runtime/1.0")
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(900))
        .no_proxy()
        .build()
        .map_err(|_| "Control Map direct download client could not be created.".to_string())?;
    let started_at = Instant::now();
    let baseline_downloaded_bytes = initial_downloaded_bytes;
    let downloaded_bytes = AtomicU64::new(initial_downloaded_bytes);
    let completed_items = AtomicUsize::new(0);
    let active_items = Mutex::new(Vec::new());
    let next_index = AtomicUsize::new(0);
    let (result_sender, result_receiver) = mpsc::channel();
    std::thread::scope(|scope| {
        for _ in 0..MAX_CONCURRENT_DOWNLOADS.min(missing.len()) {
            let result_sender = result_sender.clone();
            let missing = &missing;
            let downloads = &downloads;
            let app = &app;
            let request = &request;
            let cancelled = &cancelled;
            let downloaded_bytes = &downloaded_bytes;
            let completed_items = &completed_items;
            let active_items = &active_items;
            let next_index = &next_index;
            let system_proxy_client = &system_proxy_client;
            let direct_client = &direct_client;
            scope.spawn(move || {
                while !cancelled.load(Ordering::SeqCst) {
                    let index = next_index.fetch_add(1, Ordering::SeqCst);
                    if index >= missing.len() {
                        return;
                    }
                    let artifact = missing[index];
                    let context = DownloadProgressContext {
                        app,
                        request,
                        total_bytes,
                        downloaded_bytes,
                        completed_items,
                        active_items,
                        total_items,
                        started_at,
                        baseline_downloaded_bytes,
                        cancelled,
                    };
                    mark_download_active(&context, &artifact.file_name);
                    let _ = emit_download_progress(&context, &artifact.file_name);
                    match download_artifact_with_fallback(
                        system_proxy_client,
                        direct_client,
                        downloads,
                        artifact,
                        &context,
                    ) {
                        Ok(path) => {
                            completed_items.fetch_add(1, Ordering::SeqCst);
                            let current_item =
                                finish_download_active(&context, &artifact.file_name);
                            let _ = emit_download_progress(&context, &current_item);
                            let _ = result_sender.send(Ok((artifact.id.clone(), path)));
                        }
                        Err(error) => {
                            finish_download_active(&context, &artifact.file_name);
                            let _ = result_sender.send(Err(error));
                        }
                    }
                }
            });
        }
        drop(result_sender);
    });

    let mut downloaded_paths = HashMap::new();
    let mut first_error = None;
    for result in result_receiver {
        match result {
            Ok((artifact_id, path)) => {
                downloaded_paths.insert(artifact_id, path);
            }
            Err(error) if first_error.is_none() => first_error = Some(error),
            Err(_) => {}
        }
    }

    let downloaded_bytes = downloaded_bytes.load(Ordering::SeqCst);
    let completed_items = completed_items.load(Ordering::SeqCst);
    if cancelled.load(Ordering::SeqCst) {
        emit_terminal_progress(
            &app,
            &request,
            "cancelled",
            downloaded_bytes,
            total_bytes,
            completed_items,
            total_items,
            None,
        );
        return Err("control-map-install-cancelled".to_string());
    }
    if let Some(error) = first_error {
        emit_terminal_progress(
            &app,
            &request,
            "error",
            downloaded_bytes,
            total_bytes,
            completed_items,
            total_items,
            Some(error.clone()),
        );
        return Err(error);
    }
    emit_progress(
        &app,
        &ControlMapRuntimeInstallProgress {
            request_id: request.request_id.clone(),
            processor: request.processor.clone(),
            stage: "verifying".to_string(),
            progress_percent: progress_percent(downloaded_bytes, total_bytes),
            downloaded_bytes,
            total_bytes,
            speed_bytes_per_second: None,
            eta_seconds: None,
            current_item: None,
            completed_items,
            total_items,
            can_cancel: true,
            can_resume: false,
            can_retry: false,
            message: None,
            error_message: None,
        },
    )?;
    emit_progress(
        &app,
        &ControlMapRuntimeInstallProgress {
            request_id: request.request_id.clone(),
            processor: request.processor.clone(),
            stage: "installing".to_string(),
            progress_percent: 100.0,
            downloaded_bytes,
            total_bytes,
            speed_bytes_per_second: None,
            eta_seconds: None,
            current_item: None,
            completed_items: total_items,
            total_items,
            can_cancel: false,
            can_resume: false,
            can_retry: false,
            message: None,
            error_message: None,
        },
    )?;

    let base = manifest
        .bundles
        .get("base")
        .ok_or_else(|| "Control Map base runtime bundle is missing.".to_string())?;
    let base_needs_install = base
        .artifacts
        .iter()
        .any(|id| !installed_set.contains(id.as_str()));
    if base_needs_install {
        install_base_runtime(&root, &manifest, &downloaded_paths)?;
    }
    if request.processor == "lineart" {
        install_lineart_model(&root, &manifest, &downloaded_paths)?;
    }
    for artifact in &missing {
        if artifact.kind == "model-onnx" {
            let path = downloaded_paths
                .get(&artifact.id)
                .ok_or_else(|| "Downloaded Control Map model is missing.".to_string())?;
            install_model_artifact(&root, artifact, path)?;
        }
    }

    let mut next_installed: HashSet<String> = installed_state
        .installed_artifact_ids
        .iter()
        .cloned()
        .collect();
    next_installed.extend(missing.iter().map(|artifact| artifact.id.clone()));
    let mut installed_artifact_ids: Vec<String> = next_installed.into_iter().collect();
    installed_artifact_ids.sort();
    let mut ready_processors = installed_state.ready_processors.clone();
    if !ready_processors
        .iter()
        .any(|processor| processor == &request.processor)
    {
        ready_processors.push(request.processor.clone());
        ready_processors.sort();
    }
    if !processor_is_healthy(&root, &manifest, &request.processor) {
        return Err("Control Map runtime health check failed after installation.".to_string());
    }
    let next_state = InstalledRuntimeState {
        runtime_id: manifest.runtime_id.clone(),
        installed_artifact_ids: installed_artifact_ids.clone(),
        ready_processors,
        updated_at_ms: now_ms(),
    };
    write_installed_state(&root, &next_state)?;

    for artifact in &missing {
        if artifact.retention != "temporary-conversion" {
            if let Some(path) = downloaded_paths.get(&artifact.id) {
                let _ = fs::remove_file(path);
            }
        }
    }
    emit_terminal_progress(
        &app,
        &request,
        "ready",
        total_bytes,
        total_bytes,
        total_items,
        total_items,
        None,
    );
    Ok(ControlMapRuntimeInstallResult {
        runtime_id: manifest.runtime_id,
        processor: request.processor,
        ready: true,
        installed_artifact_ids,
        runtime_root: Some(root.display().to_string()),
    })
}

fn read_worker_error(stderr: &[u8]) -> Option<String> {
    let line = String::from_utf8_lossy(stderr)
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())?
        .trim()
        .to_string();
    serde_json::from_str::<serde_json::Value>(&line)
        .ok()
        .and_then(|value| value.get("error")?.as_str().map(str::to_string))
        .or(Some(line))
}

fn parse_worker_metadata(
    stdout: &[u8],
    processor: &str,
) -> Result<ControlMapWorkerMetadata, String> {
    let stdout_text = String::from_utf8_lossy(stdout);
    let line = stdout_text
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .ok_or_else(|| "Control Map worker returned no metadata.".to_string())?;
    let metadata: ControlMapWorkerMetadata = serde_json::from_str(line)
        .map_err(|_| "Control Map worker returned invalid metadata.".to_string())?;
    if metadata.processor != processor
        || metadata.width == 0
        || metadata.height == 0
        || metadata.mime_type != "image/png"
        || metadata.runtime_name.trim().is_empty()
    {
        return Err("Control Map worker returned invalid metadata.".to_string());
    }
    Ok(metadata)
}

fn process_control_map_blocking(
    state: ControlMapRuntimeState,
    input: ControlMapProcessInput,
) -> Result<ControlMapProcessResult, String> {
    if input.processor != "canny"
        && input.processor != "lineart"
        && input.processor != "depth"
        && input.processor != "pose"
    {
        return Err(format!(
            "The {} processor is not available in this runtime phase.",
            input.processor
        ));
    }
    if input
        .source_file_name
        .as_deref()
        .is_some_and(|name| name.chars().count() > 260)
    {
        return Err("Control Map source file name is too long.".to_string());
    }
    if input.source_mime_type.as_deref().is_some_and(|mime_type| {
        let normalized = mime_type.trim().to_ascii_lowercase();
        !normalized.is_empty()
            && !normalized.starts_with("image/")
            && normalized != "application/octet-stream"
    }) {
        return Err("Control Map source MIME type is unsupported.".to_string());
    }
    let maximum_base64_length = ((MAX_PROCESS_SOURCE_BYTES + 2) / 3) * 4 + 4;
    if input.source_base64.is_empty() || input.source_base64.len() > maximum_base64_length {
        return Err("Control Map source image exceeds the 64 MB limit.".to_string());
    }
    let source_bytes = BASE64_STANDARD
        .decode(input.source_base64.as_bytes())
        .map_err(|_| "Control Map source image encoding is invalid.".to_string())?;
    if source_bytes.is_empty() {
        return Err("Control Map source image is empty.".to_string());
    }
    if source_bytes.len() > MAX_PROCESS_SOURCE_BYTES {
        return Err("Control Map source image exceeds the 64 MB limit.".to_string());
    }

    let _processing_guard = state
        .processing
        .lock()
        .map_err(|_| "Control Map processing state is unavailable.".to_string())?;
    let root = runtime_root()?;
    let probe = probe_at(&root, &state, &input.processor)?;
    if probe.availability != "ready" {
        return Err("Control Map runtime is not installed for this processor.".to_string());
    }

    let processing_root = safe_child(&root, "processing")?;
    fs::create_dir_all(&processing_root)
        .map_err(|_| "Control Map processing directory could not be created.".to_string())?;
    let job_root = processing_root.join(format!("job-{}-{}", now_ms(), std::process::id()));
    if !job_root.starts_with(&processing_root) {
        return Err("Control Map processing path escaped its private directory.".to_string());
    }
    fs::create_dir(&job_root)
        .map_err(|_| "Control Map processing job could not be created.".to_string())?;

    let result = (|| {
        let source_path = job_root.join("source-image.bin");
        let output_path = job_root.join("control-map.png");
        let worker_path = job_root.join("control_map_worker.py");
        fs::write(&source_path, source_bytes)
            .map_err(|_| "Control Map source image could not be staged.".to_string())?;
        fs::write(&worker_path, CONTROL_MAP_WORKER_SOURCE.as_bytes())
            .map_err(|_| "Control Map worker could not be staged.".to_string())?;

        let python_executable = root
            .join(RUNTIME_DIR_NAME)
            .join(PYTHON_DIR_NAME)
            .join("python.exe");
        let mut command = Command::new(python_executable);
        command
            .arg(&worker_path)
            .arg("--processor")
            .arg(&input.processor)
            .arg("--input")
            .arg(&source_path)
            .arg("--output")
            .arg(&output_path)
            .arg("--models")
            .arg(root.join(RUNTIME_DIR_NAME).join(MODELS_DIR_NAME));
        hide_command_window(&mut command);
        let output = command
            .output()
            .map_err(|_| "Private Control Map worker could not be started.".to_string())?;
        if !output.status.success() {
            let diagnostic = read_worker_error(&output.stderr);
            return Err(diagnostic
                .map(|message| format!("Private Control Map worker failed. {message}"))
                .unwrap_or_else(|| "Private Control Map worker failed.".to_string()));
        }
        let metadata = parse_worker_metadata(&output.stdout, &input.processor)?;
        let output_bytes = fs::read(&output_path)
            .map_err(|_| "Control Map output could not be read.".to_string())?;
        if output_bytes.is_empty() || output_bytes.len() > MAX_PROCESS_OUTPUT_BYTES {
            return Err("Control Map worker returned an invalid output file.".to_string());
        }
        Ok(ControlMapProcessResult {
            processor: input.processor.clone(),
            output_base64: BASE64_STANDARD.encode(output_bytes),
            width: metadata.width,
            height: metadata.height,
            mime_type: metadata.mime_type,
            file_name: format!("control-map-{}-{}.png", input.processor, now_ms()),
            runtime_name: metadata.runtime_name,
        })
    })();
    let _ = fs::remove_dir_all(&job_root);
    result
}

#[tauri::command]
pub async fn process_control_map_image(
    state: State<'_, ControlMapRuntimeState>,
    input: ControlMapProcessInput,
) -> Result<ControlMapProcessResult, String> {
    validate_processor(&input.processor)?;
    if !local_runtime_supported() {
        return Err("Local Control Map processing currently requires Windows x64.".to_string());
    }
    let manager = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || process_control_map_blocking(manager, input))
        .await
        .map_err(|_| "Control Map processing task stopped unexpectedly.".to_string())?
}

#[tauri::command]
pub async fn install_control_map_runtime(
    app: AppHandle,
    state: State<'_, ControlMapRuntimeState>,
    input: ControlMapRuntimeInstallRequest,
) -> Result<ControlMapRuntimeInstallResult, String> {
    validate_processor(&input.processor)?;
    if input.request_id.trim().is_empty() {
        return Err("Control Map runtime install request ID is required.".to_string());
    }
    let manager = state.inner().clone();
    let cancelled = manager.begin(&input.request_id, &input.processor)?;
    let request_id = input.request_id.clone();
    let task_result =
        tauri::async_runtime::spawn_blocking(move || install_blocking(app, input, cancelled)).await;
    manager.finish(&request_id);
    task_result.map_err(|_| "Control Map runtime install task stopped unexpectedly.".to_string())?
}

#[tauri::command]
pub fn cancel_control_map_runtime_install(
    state: State<'_, ControlMapRuntimeState>,
    input: ControlMapRuntimeInstallRequest,
) -> Result<(), String> {
    validate_processor(&input.processor)?;
    if input.request_id.trim().is_empty() {
        return Err("Control Map runtime install request ID is required.".to_string());
    }
    state.cancel(&input.request_id, &input.processor)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!("minflow-control-map-{label}-{}", now_ms()))
    }

    #[test]
    fn manifest_plans_exact_processor_bundles() {
        let manifest = parse_manifest().expect("parse manifest");
        let canny = required_artifact_ids(&manifest, "canny").expect("canny plan");
        let lineart = required_artifact_ids(&manifest, "lineart").expect("lineart plan");
        let depth = required_artifact_ids(&manifest, "depth").expect("depth plan");
        let pose = required_artifact_ids(&manifest, "pose").expect("pose plan");
        assert_eq!(canny.len(), 13);
        assert_eq!(lineart.len(), 18);
        assert_eq!(depth.len(), 14);
        assert_eq!(pose.len(), 15);
        assert!(depth.iter().any(|id| id == "depth-anything-v2-small"));
        assert!(pose.iter().any(|id| id == "dwpose-wholebody"));
        assert!(pose.iter().any(|id| id == "dwpose-yolox-person-detector"));
        assert_eq!(
            manifest.lineart_conversion.derived_artifact.bytes,
            17_217_767
        );
        assert_eq!(
            manifest.lineart_conversion.derived_artifact.sha256,
            "9b3b4c12b07fa57612612467639a2ab013e6a5094e9032adc99c3eeb246f3e28"
        );
        assert_eq!(
            manifest
                .bundles
                .get("base")
                .map(|bundle| bundle.download_bytes),
            Some(86_435_455)
        );
        assert_eq!(
            manifest
                .bundles
                .get("base")
                .and_then(|bundle| bundle.installed_bytes_measured),
            Some(326_097_309)
        );
        assert_eq!(
            manifest
                .feature_install_estimates
                .get("pose")
                .map(|estimate| estimate.clean_install_download_bytes),
            Some(437_581_304)
        );
    }

    #[test]
    fn private_runtime_paths_stay_under_the_selected_base() {
        let base = test_root("paths-base");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        assert!(root.starts_with(&base));
        assert!(safe_child(&root, "installed-state.json")
            .unwrap()
            .starts_with(&root));
        assert!(safe_child(&root, "../escape").is_err());
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn installed_state_recovers_from_atomic_backup() {
        let base = test_root("state-base");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let state = InstalledRuntimeState {
            runtime_id: "control-map-windows-x64-v1".to_string(),
            installed_artifact_ids: vec!["python-embed".to_string()],
            ready_processors: vec!["canny".to_string()],
            updated_at_ms: now_ms(),
        };
        write_installed_state(&root, &state).expect("write state");
        let restored = read_installed_state(&root, "control-map-windows-x64-v1");
        assert_eq!(restored.ready_processors, vec!["canny"]);

        let (state_path, backup_path) = installed_state_paths(&root).expect("state paths");
        fs::rename(&state_path, &backup_path).expect("simulate interrupted switch");
        let recovered = read_installed_state(&root, "control-map-windows-x64-v1");
        assert_eq!(recovered.installed_artifact_ids, vec!["python-embed"]);
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn cancellation_state_is_single_install_and_idempotent() {
        let manager = ControlMapRuntimeState::default();
        let cancelled = manager.begin("request-1", "pose").expect("start install");
        assert!(manager.begin("request-2", "depth").is_err());
        assert!(manager.cancel("request-1", "depth").is_err());
        assert!(!cancelled.load(Ordering::SeqCst));
        manager
            .cancel("request-1", "pose")
            .expect("cancel matching install");
        assert!(cancelled.load(Ordering::SeqCst));
        manager
            .cancel("request-1", "pose")
            .expect("repeat cancellation");
        manager.finish("request-1");
        assert!(manager.begin("request-2", "depth").is_ok());
    }

    #[test]
    fn reconciliation_invalidates_claimed_base_when_python_is_missing() {
        let base = test_root("reconcile-base");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let manifest = parse_manifest().expect("parse manifest");
        let base_artifacts = manifest
            .bundles
            .get("base")
            .expect("base bundle")
            .artifacts
            .clone();
        write_installed_state(
            &root,
            &InstalledRuntimeState {
                runtime_id: manifest.runtime_id.clone(),
                installed_artifact_ids: base_artifacts.clone(),
                ready_processors: vec!["canny".to_string()],
                updated_at_ms: now_ms(),
            },
        )
        .expect("write claimed state");

        let reconciled =
            reconciled_installed_state(&root, &manifest).expect("reconcile installed state");
        assert!(reconciled.ready_processors.is_empty());
        assert!(base_artifacts
            .iter()
            .all(|id| !reconciled.installed_artifact_ids.contains(id)));
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn removing_invalid_cache_updates_aggregate_progress() {
        let base = test_root("cache-progress");
        fs::create_dir_all(&base).expect("create base");
        let file = base.join("invalid.part");
        fs::write(&file, b"invalid").expect("write invalid cache");
        let downloaded_bytes = AtomicU64::new(19);
        remove_cached_file(&file, &downloaded_bytes, 7, "remove cache")
            .expect("remove invalid cache");
        assert_eq!(downloaded_bytes.load(Ordering::SeqCst), 12);
        assert!(!file.exists());
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn model_activation_replaces_existing_file_without_losing_the_new_model() {
        let base = test_root("model-activation");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let downloaded = base.join("downloaded.onnx");
        fs::write(&downloaded, b"new-model").expect("write downloaded model");
        let artifact = RuntimeArtifact {
            id: "fixture-model".to_string(),
            kind: "model-onnx".to_string(),
            file_name: "fixture.onnx".to_string(),
            url: "https://example.invalid/fixture.onnx".to_string(),
            bytes: 9,
            sha256: sha256_file(&downloaded).expect("hash downloaded model"),
            retention: "runtime".to_string(),
        };
        let models = root.join(RUNTIME_DIR_NAME).join(MODELS_DIR_NAME);
        fs::create_dir_all(&models).expect("create models");
        fs::write(models.join("fixture.onnx"), b"old-model").expect("write old model");

        install_model_artifact(&root, &artifact, &downloaded).expect("activate model");
        assert_eq!(
            fs::read(models.join("fixture.onnx")).expect("read active model"),
            b"new-model"
        );
        assert!(!models.join("fixture.onnx.previous").exists());
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn lineart_health_check_rejects_a_wrong_derived_model() {
        let base = test_root("lineart-health");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let manifest = parse_manifest().expect("parse manifest");
        let python = root.join(RUNTIME_DIR_NAME).join(PYTHON_DIR_NAME);
        fs::create_dir_all(python.join("Lib").join("site-packages")).expect("create site-packages");
        fs::write(python.join("python.exe"), b"fixture").expect("write python fixture");
        fs::write(python.join("python311._pth"), b"fixture").expect("write pth fixture");
        let models = root.join(RUNTIME_DIR_NAME).join(MODELS_DIR_NAME);
        fs::create_dir_all(&models).expect("create models");
        fs::write(models.join("sk_model.onnx"), b"wrong-model").expect("write wrong model");
        assert!(!processor_is_healthy(&root, &manifest, "lineart"));
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn install_request_rejects_unknown_fields() {
        let request = serde_json::json!({
            "requestId": "request-1",
            "processor": "canny",
            "unexpected": true
        });
        assert!(serde_json::from_value::<ControlMapRuntimeInstallRequest>(request).is_err());
    }

    #[test]
    #[ignore = "requires MINFLOW_CONTROL_MAP_TEST_DOWNLOADS with audited official artifacts"]
    fn installs_and_health_checks_the_real_private_base_runtime_offline() {
        let downloads = std::env::var_os("MINFLOW_CONTROL_MAP_TEST_DOWNLOADS")
            .map(PathBuf::from)
            .expect("MINFLOW_CONTROL_MAP_TEST_DOWNLOADS");
        let manifest = parse_manifest().expect("parse manifest");
        let base_bundle = manifest.bundles.get("base").expect("base bundle");
        let artifacts = artifact_map(&manifest);
        let downloaded_paths = base_bundle
            .artifacts
            .iter()
            .map(|id| {
                let artifact = artifacts.get(id.as_str()).expect("base artifact");
                let path = downloads.join(&artifact.file_name);
                assert!(artifact_is_verified(&path, artifact), "{}", artifact.id);
                (artifact.id.clone(), path)
            })
            .collect::<HashMap<_, _>>();
        let base = test_root("real-base-runtime");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");

        install_base_runtime(&root, &manifest, &downloaded_paths).expect("install base runtime");
        assert!(base_runtime_is_healthy(&root));
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    #[ignore = "requires MINFLOW_CONTROL_MAP_LINEART_TEST_DOWNLOADS with audited official artifacts"]
    fn converts_and_health_checks_the_real_lineart_model_offline() {
        let fixture_downloads = std::env::var_os("MINFLOW_CONTROL_MAP_LINEART_TEST_DOWNLOADS")
            .map(PathBuf::from)
            .expect("MINFLOW_CONTROL_MAP_LINEART_TEST_DOWNLOADS");
        let manifest = parse_manifest().expect("parse manifest");
        let required_ids = required_artifact_ids(&manifest, "lineart").expect("lineart plan");
        let artifacts = artifact_map(&manifest);
        let base = test_root("real-lineart-runtime");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let downloads = downloads_dir(&root).expect("downloads");
        let downloaded_paths = required_ids
            .iter()
            .map(|id| {
                let artifact = artifacts.get(id.as_str()).expect("lineart artifact");
                let source = fixture_downloads.join(&artifact.file_name);
                assert!(artifact_is_verified(&source, artifact), "{}", artifact.id);
                let target = downloads.join(&artifact.file_name);
                fs::copy(&source, &target).expect("copy audited artifact");
                (artifact.id.clone(), target)
            })
            .collect::<HashMap<_, _>>();

        install_base_runtime(&root, &manifest, &downloaded_paths).expect("install base runtime");
        install_lineart_model(&root, &manifest, &downloaded_paths).expect("convert line-art model");
        assert!(processor_is_healthy(&root, &manifest, "lineart"));
        assert!(!root
            .join(RUNTIME_DIR_NAME)
            .join("lineart-conversion.installing")
            .exists());
        for id in std::iter::once(&manifest.lineart_conversion.source_artifact)
            .chain(manifest.lineart_conversion.temporary_artifacts.iter())
        {
            let artifact = artifacts.get(id.as_str()).expect("cleanup artifact");
            assert!(!downloads.join(&artifact.file_name).exists());
        }
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    #[ignore = "requires MINFLOW_CONTROL_MAP_DEPTH_TEST_DOWNLOADS with audited official artifacts"]
    fn installs_and_health_checks_the_real_depth_model_offline() {
        let fixture_downloads = std::env::var_os("MINFLOW_CONTROL_MAP_DEPTH_TEST_DOWNLOADS")
            .map(PathBuf::from)
            .expect("MINFLOW_CONTROL_MAP_DEPTH_TEST_DOWNLOADS");
        let manifest = parse_manifest().expect("parse manifest");
        let required_ids = required_artifact_ids(&manifest, "depth").expect("depth plan");
        let artifacts = artifact_map(&manifest);
        let base = test_root("real-depth-runtime");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let downloads = downloads_dir(&root).expect("downloads");
        let downloaded_paths = required_ids
            .iter()
            .map(|id| {
                let artifact = artifacts.get(id.as_str()).expect("depth artifact");
                let source = fixture_downloads.join(&artifact.file_name);
                assert!(artifact_is_verified(&source, artifact), "{}", artifact.id);
                let target = downloads.join(&artifact.file_name);
                fs::copy(&source, &target).expect("copy audited artifact");
                (artifact.id.clone(), target)
            })
            .collect::<HashMap<_, _>>();

        install_base_runtime(&root, &manifest, &downloaded_paths).expect("install base runtime");
        let depth_artifact = artifacts
            .get("depth-anything-v2-small")
            .expect("depth model artifact");
        install_model_artifact(
            &root,
            depth_artifact,
            downloaded_paths
                .get(&depth_artifact.id)
                .expect("downloaded depth model"),
        )
        .expect("activate depth model");
        assert!(processor_is_healthy(&root, &manifest, "depth"));
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    #[ignore = "requires MINFLOW_CONTROL_MAP_POSE_TEST_DOWNLOADS with audited official artifacts"]
    fn installs_and_health_checks_the_real_pose_models_offline() {
        let fixture_downloads = std::env::var_os("MINFLOW_CONTROL_MAP_POSE_TEST_DOWNLOADS")
            .map(PathBuf::from)
            .expect("MINFLOW_CONTROL_MAP_POSE_TEST_DOWNLOADS");
        let manifest = parse_manifest().expect("parse manifest");
        let required_ids = required_artifact_ids(&manifest, "pose").expect("pose plan");
        let artifacts = artifact_map(&manifest);
        let base = test_root("real-pose-runtime");
        fs::create_dir_all(&base).expect("create base");
        let root = runtime_root_from_base(&base).expect("runtime root");
        let downloads = downloads_dir(&root).expect("downloads");
        let downloaded_paths = required_ids
            .iter()
            .map(|id| {
                let artifact = artifacts.get(id.as_str()).expect("pose artifact");
                let source = fixture_downloads.join(&artifact.file_name);
                assert!(artifact_is_verified(&source, artifact), "{}", artifact.id);
                let target = downloads.join(&artifact.file_name);
                fs::copy(&source, &target).expect("copy audited artifact");
                (artifact.id.clone(), target)
            })
            .collect::<HashMap<_, _>>();

        install_base_runtime(&root, &manifest, &downloaded_paths).expect("install base runtime");
        for artifact_id in ["dwpose-wholebody", "dwpose-yolox-person-detector"] {
            let artifact = artifacts.get(artifact_id).expect("pose model artifact");
            install_model_artifact(
                &root,
                artifact,
                downloaded_paths
                    .get(&artifact.id)
                    .expect("downloaded pose model"),
            )
            .expect("activate pose model");
        }
        assert!(processor_is_healthy(&root, &manifest, "pose"));
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn sha256_verification_rejects_modified_files() {
        let base = test_root("sha-base");
        fs::create_dir_all(&base).expect("create base");
        let file = base.join("artifact.bin");
        fs::write(&file, b"minflow-control-map").expect("write fixture");
        let digest = sha256_file(&file).expect("hash fixture");
        let artifact = RuntimeArtifact {
            id: "fixture".to_string(),
            kind: "model-onnx".to_string(),
            file_name: "artifact.bin".to_string(),
            url: "https://example.invalid/artifact.bin".to_string(),
            bytes: 19,
            sha256: digest,
            retention: "runtime".to_string(),
        };
        assert!(artifact_is_verified(&file, &artifact));
        fs::write(&file, b"modified").expect("modify fixture");
        assert!(!artifact_is_verified(&file, &artifact));
        let _ = fs::remove_dir_all(base);
    }
}
