use crate::ai_image::{run_desktop_ai_image_blocking, DesktopAiImageInput};
use crate::ai_reason::{run_desktop_ai_reason_blocking, DesktopAiReasonInput};
use crate::api_provider_models::{
    fetch_desktop_provider_models_blocking, test_desktop_provider_connection_blocking,
    DesktopProviderModelsInput,
};
use crate::api_settings::{
    read_desktop_api_settings, write_desktop_api_settings, DesktopApiSettingsWriteInput,
};
use crate::api_settings_test::{
    test_desktop_api_settings_connection_blocking, DesktopApiSettingsTestInput,
};
use crate::assets::{
    resolve_desktop_media_refs, store_desktop_asset_media_from_url_blocking,
    ResolveDesktopMediaRefsInput, StoreDesktopImageUrlInput,
};
use crate::projects::{
    list_desktop_projects, read_desktop_project, write_desktop_project, CanvasProjectMetaPatch,
    WriteDesktopProjectInput,
};
use crate::storage;
use image::{GenericImageView, ImageReader};
use serde::Serialize;
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

const RELEASE_SMOKE_ENABLED_ENV: &str = "MINFLOW_TAURI_RELEASE_SMOKE";
const RELEASE_SMOKE_OUTPUT_ENV: &str = "MINFLOW_TAURI_RELEASE_SMOKE_OUTPUT";
const LIVE_API_BASE_ENV: &str = "MINFLOW_LIVE_API_BASE";
const LIVE_API_KEY_ENV: &str = "MINFLOW_LIVE_API_KEY";
const LIVE_IMAGE_MODEL_ENV: &str = "MINFLOW_LIVE_IMAGE_MODEL";
const LIVE_REASON_MODEL_ENV: &str = "MINFLOW_LIVE_REASON_MODEL";
const SAVED_CREDENTIAL_VALUE: &str = "__minflow_saved_provider_credential__";
const NETWORK_RETRY_ATTEMPTS: usize = 3;
const NETWORK_RETRY_DELAY_SECONDS: u64 = 5;

static RELEASE_SMOKE_RAN: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseSmokeResult {
    enabled: bool,
    ok: bool,
    already_ran: bool,
    steps: Vec<String>,
    elapsed_ms: u128,
    model_count: usize,
    chat_chars: usize,
    image_model: String,
    image_width: u32,
    image_height: u32,
    image_bytes: u64,
    media_ref: String,
    project_id: String,
    output_path: Option<String>,
    error: Option<String>,
}

struct ReleaseSmokeEnv {
    base_url: String,
    api_key: String,
    image_model: String,
    reason_model: String,
    output_path: PathBuf,
}

impl ReleaseSmokeResult {
    fn disabled() -> Self {
        Self {
            enabled: false,
            ok: true,
            already_ran: false,
            steps: Vec::new(),
            elapsed_ms: 0,
            model_count: 0,
            chat_chars: 0,
            image_model: String::new(),
            image_width: 0,
            image_height: 0,
            image_bytes: 0,
            media_ref: String::new(),
            project_id: String::new(),
            output_path: None,
            error: None,
        }
    }

    fn already_ran() -> Self {
        Self {
            enabled: true,
            ok: true,
            already_ran: true,
            steps: vec!["release smoke already ran in this process".to_string()],
            elapsed_ms: 0,
            model_count: 0,
            chat_chars: 0,
            image_model: String::new(),
            image_width: 0,
            image_height: 0,
            image_bytes: 0,
            media_ref: String::new(),
            project_id: String::new(),
            output_path: None,
            error: None,
        }
    }

    fn failure(error: String, output_path: Option<String>, elapsed_ms: u128) -> Self {
        Self {
            enabled: true,
            ok: false,
            already_ran: false,
            steps: Vec::new(),
            elapsed_ms,
            model_count: 0,
            chat_chars: 0,
            image_model: String::new(),
            image_width: 0,
            image_height: 0,
            image_bytes: 0,
            media_ref: String::new(),
            project_id: String::new(),
            output_path,
            error: Some(error),
        }
    }
}

pub fn release_smoke_enabled() -> bool {
    env::var(RELEASE_SMOKE_ENABLED_ENV)
        .unwrap_or_default()
        .trim()
        == "1"
}

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    if let Some(message) = payload.downcast_ref::<&str>() {
        (*message).to_string()
    } else if let Some(message) = payload.downcast_ref::<String>() {
        message.clone()
    } else {
        "unknown panic".to_string()
    }
}

fn required_env(name: &str) -> Result<String, String> {
    let value = env::var(name).unwrap_or_default().trim().to_string();
    if value.is_empty() {
        Err(format!("{name} is required for release smoke validation."))
    } else {
        Ok(value)
    }
}

fn release_env() -> Result<ReleaseSmokeEnv, String> {
    Ok(ReleaseSmokeEnv {
        base_url: required_env(LIVE_API_BASE_ENV)?,
        api_key: required_env(LIVE_API_KEY_ENV)?,
        image_model: required_env(LIVE_IMAGE_MODEL_ENV)?,
        reason_model: required_env(LIVE_REASON_MODEL_ENV)?,
        output_path: PathBuf::from(required_env(RELEASE_SMOKE_OUTPUT_ENV)?),
    })
}

fn redact(value: String, api_key: &str) -> String {
    if api_key.is_empty() {
        value
    } else {
        value.replace(api_key, "[redacted-api-key]")
    }
}

fn provider(provider_id: &str, config: &ReleaseSmokeEnv) -> Value {
    json!({
        "id": provider_id,
        "name": "Minflow release smoke provider",
        "enabled": true,
        "protocol": "openai",
        "baseUrl": config.base_url,
        "modelGroups": {
            "chat": [config.reason_model],
            "image": [config.image_model],
            "video": []
        }
    })
}

fn settings(provider_id: &str, config: &ReleaseSmokeEnv) -> Value {
    json!({
        "version": 1,
        "global": {
            "baseUrl": "",
            "apiKey": ""
        },
        "selectedModelIds": {
            "chat": "release-smoke-chat",
            "image": "release-smoke-image",
            "video": ""
        },
        "models": {
            "chat": {
                "release-smoke-chat": {
                    "enabled": true,
                    "modelId": config.reason_model,
                    "baseUrl": config.base_url,
                    "apiKey": config.api_key
                }
            },
            "image": {
                "release-smoke-image": {
                    "enabled": true,
                    "modelId": config.image_model,
                    "baseUrl": config.base_url,
                    "apiKey": config.api_key
                }
            },
            "video": {}
        },
        "providers": [
            provider(provider_id, config)
        ],
        "providerCredentials": {
            provider_id: {
                "apiKey": config.api_key
            }
        },
        "updatedAt": storage::now_stamp()
    })
}

fn assert_redacted(value: &Value, api_key: &str) -> Result<(), String> {
    let serialized =
        serde_json::to_string(value).map_err(|err| format!("serialize settings: {err}"))?;
    if serialized.contains(api_key) {
        Err("public desktop API settings exposed the live API key".to_string())
    } else if !serialized.contains(SAVED_CREDENTIAL_VALUE) {
        Err("public desktop API settings did not expose saved credential placeholders".to_string())
    } else {
        Ok(())
    }
}

fn write_output(path: &PathBuf, result: &ReleaseSmokeResult) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("create release smoke output directory: {err}"))?;
    }
    let payload = serde_json::to_string_pretty(result)
        .map_err(|err| format!("serialize release smoke output: {err}"))?;
    fs::write(path, payload).map_err(|err| format!("write release smoke output: {err}"))
}

fn retry_network_step<T, F>(label: &str, mut operation: F) -> Result<T, String>
where
    F: FnMut() -> Result<T, String>,
{
    let mut last_error = None;
    for attempt in 0..NETWORK_RETRY_ATTEMPTS {
        if attempt > 0 {
            thread::sleep(Duration::from_secs(NETWORK_RETRY_DELAY_SECONDS));
        }

        match operation() {
            Ok(value) => return Ok(value),
            Err(error) => last_error = Some(error),
        }
    }

    Err(format!(
        "{label} failed after {NETWORK_RETRY_ATTEMPTS} attempts: {}",
        last_error.unwrap_or_else(|| "unknown error".to_string())
    ))
}

fn generate_and_store_image(
    provider_id: &str,
    config: &ReleaseSmokeEnv,
) -> Result<(String, String, String, usize, u32, u32, u64), String> {
    let mut last_error = None;
    let generated = (0..3)
        .find_map(|attempt| {
            if attempt > 0 {
                thread::sleep(Duration::from_secs(6));
            }

            let result = run_desktop_ai_image_blocking(DesktopAiImageInput {
                prompt: "A clean 1:1 test image for Minflow packaged desktop validation: a simple blue square on a white background, no text.".to_string(),
                ratio: Some("1:1".to_string()),
                resolution: Some("2K".to_string()),
                quality: Some("high".to_string()),
                count: Some(1),
                image_urls: None,
                mask_data_url: None,
                redraw_process_mode: None,
                lock_unmasked_pixels: None,
                pixel_lock_source_image_url: None,
                edit_size: None,
                model: Some(config.image_model.clone()),
                provider_id: Some(provider_id.to_string()),
                model_config_id: None,
            })
            .map_err(|err| redact(err, &config.api_key));

            match result {
                Ok(generated) if generated.ok => Some(generated),
                Ok(generated) => {
                    last_error = generated.error.map(|err| redact(err, &config.api_key));
                    None
                }
                Err(err) => {
                    last_error = Some(err);
                    None
                }
            }
        })
        .ok_or_else(|| {
            format!(
                "live desktop image bridge failed after retries: {}",
                last_error.unwrap_or_else(|| "unknown error".to_string())
            )
        })?;

    let first = generated
        .images
        .first()
        .ok_or_else(|| "live desktop image bridge returned no images".to_string())?;
    if first.url.trim().is_empty() {
        return Err("live desktop image bridge returned an empty image URL".to_string());
    }

    let stored = store_desktop_asset_media_from_url_blocking(StoreDesktopImageUrlInput {
        image_url: first.url.clone(),
        file_name: "release-smoke-gpt-image-2k.png".to_string(),
        mime_type: None,
    })?;
    let metadata =
        fs::metadata(&stored.file_path).map_err(|err| format!("read stored image: {err}"))?;
    if metadata.len() <= 1024 {
        return Err("stored live image file is unexpectedly small".to_string());
    }
    if !stored.media_ref.starts_with("assets/originals/") {
        return Err("stored live image mediaRef should use asset originals".to_string());
    }

    let decoded = ImageReader::open(&stored.file_path)
        .map_err(|err| format!("open stored image: {err}"))?
        .with_guessed_format()
        .map_err(|err| format!("guess stored image format: {err}"))?
        .decode()
        .map_err(|err| format!("decode stored image: {err}"))?;
    let (width, height) = decoded.dimensions();
    if width < 1024 || height < 1024 {
        return Err(format!(
            "stored live image should be decodable and at least 1K, got {width}x{height}"
        ));
    }

    let resolved = resolve_desktop_media_refs(ResolveDesktopMediaRefsInput {
        media_refs: vec![stored.media_ref.clone()],
    })?;
    if resolved.len() != 1
        || resolved[0].media_ref != stored.media_ref
        || resolved[0].file_path != stored.file_path
    {
        return Err(
            "stored live image mediaRef did not resolve back to the saved file".to_string(),
        );
    }

    Ok((
        stored.media_ref,
        stored.file_path,
        stored.mime_type,
        stored.size_bytes,
        width,
        height,
        metadata.len(),
    ))
}

fn run_release_smoke_inner(config: &ReleaseSmokeEnv) -> Result<ReleaseSmokeResult, String> {
    let started_at = Instant::now();
    let provider_id = "release-smoke-newapi";
    let project_id = "release-smoke-main-flow-project";
    let mut steps = Vec::new();

    let written = write_desktop_api_settings(DesktopApiSettingsWriteInput {
        settings: settings(provider_id, config),
    })?;
    assert_redacted(&written.settings, &config.api_key)?;
    steps.push("api-settings-written-redacted".to_string());

    let read_back = read_desktop_api_settings()?;
    assert_redacted(&read_back.settings, &config.api_key)?;
    steps.push("api-settings-read-redacted".to_string());

    let provider = provider(provider_id, config);
    let models = retry_network_step("provider model fetch", || {
        let models = fetch_desktop_provider_models_blocking(DesktopProviderModelsInput {
            provider_id: provider_id.to_string(),
            provider: provider.clone(),
            credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
        })?;
        if models.ok {
            Ok(models)
        } else {
            Err(models.message)
        }
    })?;
    if !models.chat_models.contains(&config.reason_model) {
        return Err(format!(
            "provider model list did not include reasoning model {}",
            config.reason_model
        ));
    }
    if !models.image_models.contains(&config.image_model) {
        return Err(format!(
            "provider model list did not include image model {}",
            config.image_model
        ));
    }
    steps.push("provider-models-fetched".to_string());

    retry_network_step("provider connection check", || {
        let provider_check =
            test_desktop_provider_connection_blocking(DesktopProviderModelsInput {
                provider_id: provider_id.to_string(),
                provider: provider.clone(),
                credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
            })?;
        if provider_check.ok {
            Ok(())
        } else {
            Err(provider_check.message)
        }
    })?;
    steps.push("provider-connection-ok".to_string());

    retry_network_step("chat settings connection", || {
        let chat_connection =
            test_desktop_api_settings_connection_blocking(DesktopApiSettingsTestInput {
                tab: "chat".to_string(),
                model_config_id: "release-smoke-chat".to_string(),
            })?;
        if chat_connection.ok {
            Ok(())
        } else {
            Err(chat_connection.message)
        }
    })?;
    steps.push("chat-settings-connection-ok".to_string());

    let reason = retry_network_step("desktop reasoning", || {
        let reason = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
            task: None,
            prompt: Some(
                "Return one short Chinese sentence for Minflow packaged desktop validation."
                    .to_string(),
            ),
            image_urls: None,
            messages: None,
            model: Some(config.reason_model.clone()),
            provider_id: Some(provider_id.to_string()),
            model_config_id: None,
            mock: None,
        })?;
        if !reason.ok {
            return Err(reason
                .error_message
                .unwrap_or_else(|| "unknown error".to_string()));
        }
        if reason.text.trim().is_empty() {
            return Err("desktop reasoning returned empty text".to_string());
        }

        Ok(reason)
    })?;
    steps.push("reasoning-ok".to_string());

    let (media_ref, file_path, mime_type, size_bytes, width, height, bytes) =
        generate_and_store_image(provider_id, config)?;
    steps.push("image-generated-stored".to_string());

    let updated_at = storage::now_stamp();
    let document = json!({
        "version": 1,
        "id": project_id,
        "name": "Release smoke main flow",
        "updatedAt": updated_at,
        "nodes": [
            {
                "id": "release-smoke-generated-image-node",
                "type": "image",
                "position": { "x": 120, "y": 160 },
                "data": {
                    "title": "Release smoke generated image",
                    "imageUrl": file_path,
                    "params": {
                        "model": config.image_model,
                        "providerId": provider_id,
                        "resolution": "2k",
                        "quality": "high",
                        "aspectRatio": "1:1"
                    },
                    "artifacts": [
                        {
                            "id": "release-smoke-generated-artifact",
                            "kind": "image",
                            "url": file_path,
                            "metadata": {
                                "storage": "asset-media",
                                "mediaRef": media_ref,
                                "mimeType": mime_type,
                                "sizeBytes": size_bytes,
                                "width": width,
                                "height": height
                            }
                        }
                    ]
                }
            }
        ],
        "edges": [],
        "assets": [
            {
                "id": "release-smoke-generated-artifact",
                "kind": "image",
                "metadata": {
                    "storage": "asset-media",
                    "mediaRef": media_ref,
                    "mimeType": mime_type,
                    "sizeBytes": size_bytes,
                    "width": width,
                    "height": height
                }
            }
        ],
        "viewport": { "x": 0, "y": 0, "zoom": 1 },
        "history": { "undoStack": [], "redoStack": [] }
    });

    write_desktop_project(WriteDesktopProjectInput {
        project_id: project_id.to_string(),
        document,
        meta: Some(CanvasProjectMetaPatch {
            name: Some("Release smoke main flow".to_string()),
            created_at: Some(updated_at.clone()),
            updated_at: Some(updated_at),
            cover_url: None,
        }),
    })?;
    let projects = list_desktop_projects()?;
    if !projects
        .projects
        .iter()
        .any(|project| project.id == project_id)
    {
        return Err("desktop project list did not include release smoke project".to_string());
    }
    let restored = read_desktop_project(project_id.to_string())?
        .ok_or_else(|| "release smoke project was not restored".to_string())?;
    let restored_media_ref = restored
        .document
        .get("assets")
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("metadata"))
        .and_then(|metadata| metadata.get("mediaRef"))
        .and_then(Value::as_str)
        .ok_or_else(|| "restored project did not keep generated mediaRef".to_string())?;
    if restored_media_ref != media_ref {
        return Err("restored project mediaRef changed unexpectedly".to_string());
    }
    let restored_media = resolve_desktop_media_refs(ResolveDesktopMediaRefsInput {
        media_refs: vec![restored_media_ref.to_string()],
    })?;
    if restored_media.len() != 1 || restored_media[0].file_path != file_path {
        return Err("restored project mediaRef did not resolve to the generated image".to_string());
    }
    steps.push("project-restored-media-ref-ok".to_string());

    Ok(ReleaseSmokeResult {
        enabled: true,
        ok: true,
        already_ran: false,
        steps,
        elapsed_ms: started_at.elapsed().as_millis(),
        model_count: models.total,
        chat_chars: reason.text.chars().count(),
        image_model: config.image_model.clone(),
        image_width: width,
        image_height: height,
        image_bytes: bytes,
        media_ref,
        project_id: project_id.to_string(),
        output_path: Some(config.output_path.display().to_string()),
        error: None,
    })
}

pub fn run_desktop_release_smoke_blocking() -> Result<ReleaseSmokeResult, String> {
    if !release_smoke_enabled() {
        return Ok(ReleaseSmokeResult::disabled());
    }

    if RELEASE_SMOKE_RAN.swap(true, Ordering::SeqCst) {
        return Ok(ReleaseSmokeResult::already_ran());
    }

    let started_at = Instant::now();
    let config = release_env()?;
    let result = match catch_unwind(AssertUnwindSafe(|| run_release_smoke_inner(&config))) {
        Ok(Ok(result)) => result,
        Ok(Err(error)) => ReleaseSmokeResult::failure(
            redact(error, &config.api_key),
            Some(config.output_path.display().to_string()),
            started_at.elapsed().as_millis(),
        ),
        Err(payload) => ReleaseSmokeResult::failure(
            redact(
                format!(
                    "release smoke panicked: {}",
                    panic_message(payload.as_ref())
                ),
                &config.api_key,
            ),
            Some(config.output_path.display().to_string()),
            started_at.elapsed().as_millis(),
        ),
    };
    write_output(&config.output_path, &result)?;
    Ok(result)
}

#[tauri::command]
pub async fn run_desktop_release_smoke() -> Result<ReleaseSmokeResult, String> {
    tauri::async_runtime::spawn_blocking(run_desktop_release_smoke_blocking)
        .await
        .map_err(|err| format!("Desktop release smoke task failed: {err}"))?
}
