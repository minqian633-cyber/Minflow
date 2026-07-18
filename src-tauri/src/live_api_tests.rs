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
use serde_json::{json, Value};
use std::env;
use std::ffi::OsString;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

static LIVE_ENV_LOCK: Mutex<()> = Mutex::new(());
const SAVED_CREDENTIAL_VALUE: &str = "__minflow_saved_provider_credential__";

struct LiveEnvGuard {
    root: PathBuf,
    appdata: Option<OsString>,
    localappdata: Option<OsString>,
    comfly_base_url: Option<OsString>,
    comfly_api_key: Option<OsString>,
    comfly_image_model: Option<OsString>,
    comfly_reasoning_model: Option<OsString>,
}

impl LiveEnvGuard {
    fn new(
        name: &str,
        base_url: &str,
        api_key: &str,
        image_model: &str,
        reason_model: &str,
    ) -> Self {
        let root = env::temp_dir().join(format!(
            "minflow-tauri-live-api-{name}-{}-{}",
            std::process::id(),
            storage::now_stamp()
        ));
        let appdata = env::var_os("APPDATA");
        let localappdata = env::var_os("LOCALAPPDATA");
        let comfly_base_url = env::var_os("COMFLY_API_BASE_URL");
        let comfly_api_key = env::var_os("COMFLY_API_KEY");
        let comfly_image_model = env::var_os("COMFLY_IMAGE_MODEL");
        let comfly_reasoning_model = env::var_os("COMFLY_REASONING_MODEL");

        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).expect("create isolated live API APPDATA root");
        env::set_var("APPDATA", &root);
        env::remove_var("LOCALAPPDATA");
        env::set_var("COMFLY_API_BASE_URL", base_url);
        env::set_var("COMFLY_API_KEY", api_key);
        env::set_var("COMFLY_IMAGE_MODEL", image_model);
        env::set_var("COMFLY_REASONING_MODEL", reason_model);

        Self {
            root,
            appdata,
            localappdata,
            comfly_base_url,
            comfly_api_key,
            comfly_image_model,
            comfly_reasoning_model,
        }
    }
}

impl Drop for LiveEnvGuard {
    fn drop(&mut self) {
        match &self.appdata {
            Some(value) => env::set_var("APPDATA", value),
            None => env::remove_var("APPDATA"),
        }
        match &self.localappdata {
            Some(value) => env::set_var("LOCALAPPDATA", value),
            None => env::remove_var("LOCALAPPDATA"),
        }
        match &self.comfly_base_url {
            Some(value) => env::set_var("COMFLY_API_BASE_URL", value),
            None => env::remove_var("COMFLY_API_BASE_URL"),
        }
        match &self.comfly_api_key {
            Some(value) => env::set_var("COMFLY_API_KEY", value),
            None => env::remove_var("COMFLY_API_KEY"),
        }
        match &self.comfly_image_model {
            Some(value) => env::set_var("COMFLY_IMAGE_MODEL", value),
            None => env::remove_var("COMFLY_IMAGE_MODEL"),
        }
        match &self.comfly_reasoning_model {
            Some(value) => env::set_var("COMFLY_REASONING_MODEL", value),
            None => env::remove_var("COMFLY_REASONING_MODEL"),
        }
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn live_env(name: &str) -> String {
    env::var(name).unwrap_or_else(|_| panic!("{name} is required for live desktop API validation"))
}

fn install_live_env(name: &str) -> LiveEnvGuard {
    LiveEnvGuard::new(
        name,
        &live_env("MINFLOW_LIVE_API_BASE"),
        &live_env("MINFLOW_LIVE_API_KEY"),
        &live_env("MINFLOW_LIVE_IMAGE_MODEL"),
        &live_env("MINFLOW_LIVE_REASON_MODEL"),
    )
}

fn live_provider(
    provider_id: &str,
    base_url: &str,
    reason_model: &str,
    image_model: &str,
) -> Value {
    json!({
        "id": provider_id,
        "name": "Minflow live validation provider",
        "enabled": true,
        "protocol": "openai",
        "baseUrl": base_url,
        "modelGroups": {
            "chat": [reason_model],
            "image": [image_model],
            "video": []
        }
    })
}

fn live_settings(base_url: &str, api_key: &str, reason_model: &str, image_model: &str) -> Value {
    let provider_id = "live-newapi";
    let mut settings = json!({
        "version": 1,
        "global": {
            "baseUrl": "",
            "apiKey": ""
        },
        "selectedModelIds": {
            "chat": "live-chat",
            "image": "live-image",
            "video": ""
        },
        "models": {
            "chat": {
                "live-chat": {
                    "enabled": true,
                    "modelId": reason_model,
                    "baseUrl": base_url,
                    "apiKey": api_key
                }
            },
            "image": {
                "live-image": {
                    "enabled": true,
                    "modelId": image_model,
                    "baseUrl": base_url,
                    "apiKey": api_key
                }
            },
            "video": {}
        },
        "providers": [
            live_provider(provider_id, base_url, reason_model, image_model)
        ],
        "providerCredentials": {},
        "updatedAt": ""
    });
    settings
        .get_mut("providerCredentials")
        .and_then(Value::as_object_mut)
        .expect("live settings providerCredentials object")
        .insert(provider_id.to_string(), json!({ "apiKey": api_key }));
    settings
}

fn assert_public_settings_redacted(settings: &Value, api_key: &str) {
    let serialized = serde_json::to_string(settings).expect("serialize public settings");
    assert!(
        !serialized.contains(api_key),
        "public desktop API settings must not expose the live API key"
    );
    assert!(
        serialized.contains(SAVED_CREDENTIAL_VALUE),
        "public desktop API settings should expose saved credential placeholders"
    );
}

fn generate_and_store_live_image(
    image_model: &str,
) -> (String, String, String, usize, u32, u32, u64) {
    let mut last_error = None;
    let generated = (0..3)
        .find_map(|attempt| {
            if attempt > 0 {
                thread::sleep(Duration::from_secs(6));
            }

            let generated = run_desktop_ai_image_blocking(DesktopAiImageInput {
                prompt: "A clean 1:1 test image for Minflow desktop validation: a simple blue square on a white background, no text.".to_string(),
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
                model: Some(image_model.to_string()),
                provider_id: Some("live-newapi".to_string()),
                model_config_id: None,
            })
            .expect("invoke live desktop image bridge");

            if generated.ok {
                return Some(generated);
            }

            last_error = generated.error.clone();
            None
        })
        .unwrap_or_else(|| {
            panic!(
                "live desktop image bridge failed after retries: {:?}",
                last_error
            )
        });

    let first = generated
        .images
        .first()
        .expect("live desktop image bridge returned one image");
    assert!(
        !first.url.trim().is_empty(),
        "live desktop image bridge returned an empty image URL"
    );

    let stored = store_desktop_asset_media_from_url_blocking(StoreDesktopImageUrlInput {
        image_url: first.url.clone(),
        file_name: "live-gpt-image-2k.png".to_string(),
        mime_type: None,
    })
    .expect("store live generated image into desktop media");

    let metadata = fs::metadata(&stored.file_path).expect("read stored live image metadata");
    assert!(
        metadata.len() > 1024,
        "stored live image file is unexpectedly small"
    );
    assert!(
        stored.media_ref.starts_with("assets/originals/"),
        "stored live image mediaRef should use asset originals"
    );

    let decoded = ImageReader::open(&stored.file_path)
        .expect("open stored live image")
        .with_guessed_format()
        .expect("guess stored live image format")
        .decode()
        .expect("decode stored live image");
    let (width, height) = decoded.dimensions();
    assert!(
        width >= 1024 && height >= 1024,
        "stored live image should be a decodable large image from the requested 2K model, got {width}x{height}"
    );

    let resolved = resolve_desktop_media_refs(ResolveDesktopMediaRefsInput {
        media_refs: vec![stored.media_ref.clone()],
    })
    .expect("resolve live generated mediaRef");
    assert_eq!(resolved.len(), 1);
    assert_eq!(resolved[0].media_ref, stored.media_ref);
    assert_eq!(resolved[0].file_path, stored.file_path);

    (
        stored.media_ref,
        stored.file_path,
        stored.mime_type,
        stored.size_bytes,
        width,
        height,
        metadata.len(),
    )
}

#[test]
#[ignore = "requires live provider credentials in MINFLOW_LIVE_* environment variables"]
fn live_gpt_reasoning_bridge_returns_text() {
    let _lock = LIVE_ENV_LOCK.lock().expect("lock live API env");
    let reason_model = live_env("MINFLOW_LIVE_REASON_MODEL");
    let _env = install_live_env("reason");

    let result = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
        task: None,
        prompt: Some(
            "Return one short Chinese sentence confirming Minflow desktop GPT bridge is alive."
                .to_string(),
        ),
        image_urls: None,
        messages: None,
        model: Some(reason_model.clone()),
        provider_id: None,
        model_config_id: None,
        mock: None,
    })
    .expect("invoke live desktop reasoning bridge");

    assert!(
        result.ok,
        "live desktop reasoning bridge failed: {:?}",
        result.error_message
    );
    assert!(
        !result.text.trim().is_empty(),
        "live desktop reasoning bridge returned empty text"
    );

    println!(
        "live reasoning ok: model={}, chars={}",
        reason_model,
        result.text.chars().count()
    );
}

#[test]
#[ignore = "requires live provider credentials in MINFLOW_LIVE_* environment variables"]
fn live_image_2k_bridge_stores_media_ref() {
    let _lock = LIVE_ENV_LOCK.lock().expect("lock live API env");
    let image_model = live_env("MINFLOW_LIVE_IMAGE_MODEL");
    let _env = install_live_env("image-2k");

    let settings = live_settings(
        &live_env("MINFLOW_LIVE_API_BASE"),
        &live_env("MINFLOW_LIVE_API_KEY"),
        &live_env("MINFLOW_LIVE_REASON_MODEL"),
        &image_model,
    );
    write_desktop_api_settings(DesktopApiSettingsWriteInput { settings })
        .expect("write live API settings before image generation");

    let (media_ref, _file_path, _mime_type, _size_bytes, width, height, bytes) =
        generate_and_store_live_image(&image_model);

    println!(
        "live image ok: model={}, requestedSize=2048x2048, actualDimensions={}x{}, bytes={}, mediaRef={}",
        image_model,
        width,
        height,
        bytes,
        media_ref
    );
}

#[test]
#[ignore = "requires live provider credentials in MINFLOW_LIVE_* environment variables"]
fn live_desktop_main_flow_settings_models_generation_project_restore() {
    let _lock = LIVE_ENV_LOCK.lock().expect("lock live API env");
    let base_url = live_env("MINFLOW_LIVE_API_BASE");
    let api_key = live_env("MINFLOW_LIVE_API_KEY");
    let image_model = live_env("MINFLOW_LIVE_IMAGE_MODEL");
    let reason_model = live_env("MINFLOW_LIVE_REASON_MODEL");
    let provider_id = "live-newapi";
    let _env = install_live_env("main-flow");

    let provider = live_provider(provider_id, &base_url, &reason_model, &image_model);
    let settings = live_settings(&base_url, &api_key, &reason_model, &image_model);
    let written_settings = write_desktop_api_settings(DesktopApiSettingsWriteInput { settings })
        .expect("write live desktop API settings");
    assert_public_settings_redacted(&written_settings.settings, &api_key);

    let read_settings = read_desktop_api_settings().expect("read live desktop API settings");
    assert_public_settings_redacted(&read_settings.settings, &api_key);

    let models = fetch_desktop_provider_models_blocking(DesktopProviderModelsInput {
        provider_id: provider_id.to_string(),
        provider: provider.clone(),
        credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
    })
    .expect("fetch live provider models through saved desktop credential");
    assert!(
        models.ok,
        "live provider model fetch failed: {}",
        models.message
    );
    assert!(
        models.chat_models.contains(&reason_model),
        "live provider model list should include {reason_model}; got {:?}",
        models.chat_models
    );
    assert!(
        models.image_models.contains(&image_model),
        "live provider model list should include {image_model}; got {:?}",
        models.image_models
    );

    let provider_check = test_desktop_provider_connection_blocking(DesktopProviderModelsInput {
        provider_id: provider_id.to_string(),
        provider,
        credential: json!({ "apiKey": SAVED_CREDENTIAL_VALUE }),
    })
    .expect("test live provider connection through saved desktop credential");
    assert!(
        provider_check.ok,
        "live provider connection check failed: {}",
        provider_check.message
    );

    let chat_connection =
        test_desktop_api_settings_connection_blocking(DesktopApiSettingsTestInput {
            tab: "chat".to_string(),
            model_config_id: "live-chat".to_string(),
        })
        .expect("test live chat model connection from desktop settings");
    assert!(
        chat_connection.ok,
        "live chat settings connection failed: {}",
        chat_connection.message
    );

    let reason = run_desktop_ai_reason_blocking(DesktopAiReasonInput {
        task: None,
        prompt: Some(
            "Return one short Chinese sentence for Minflow desktop main-flow validation."
                .to_string(),
        ),
        image_urls: None,
        messages: None,
        model: Some(reason_model.clone()),
        provider_id: Some(provider_id.to_string()),
        model_config_id: None,
        mock: None,
    })
    .expect("invoke live desktop reasoning from saved provider settings");
    assert!(
        reason.ok,
        "live reasoning failed: {:?}",
        reason.error_message
    );
    assert!(
        !reason.text.trim().is_empty(),
        "live reasoning returned empty text"
    );

    let (media_ref, file_path, mime_type, size_bytes, width, height, bytes) =
        generate_and_store_live_image(&image_model);
    let project_id = "live-main-flow-project";
    let updated_at = storage::now_stamp();
    let document = json!({
        "version": 1,
        "id": project_id,
        "name": "Live desktop main flow",
        "updatedAt": updated_at,
        "nodes": [
            {
                "id": "generated-image-node",
                "type": "image",
                "position": { "x": 120, "y": 160 },
                "data": {
                    "title": "Live generated image",
                    "imageUrl": file_path,
                    "params": {
                        "model": image_model,
                        "resolution": "2k",
                        "quality": "high",
                        "aspectRatio": "1:1"
                    },
                    "artifacts": [
                        {
                            "id": "live-generated-artifact",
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
                "id": "live-generated-artifact",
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
            name: Some("Live desktop main flow".to_string()),
            created_at: Some(updated_at.clone()),
            updated_at: Some(updated_at),
            cover_url: None,
        }),
    })
    .expect("write live desktop project with generated mediaRef");

    let projects = list_desktop_projects().expect("list desktop projects after live write");
    assert!(
        projects
            .projects
            .iter()
            .any(|project| project.id == project_id),
        "desktop project list should include the live main-flow project"
    );

    let restored = read_desktop_project(project_id.to_string())
        .expect("read live desktop project after simulated restart")
        .expect("live desktop project should exist after simulated restart");
    assert_eq!(restored.meta.id, project_id);
    let restored_media_ref = restored
        .document
        .get("assets")
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("metadata"))
        .and_then(|metadata| metadata.get("mediaRef"))
        .and_then(Value::as_str)
        .expect("restored project keeps generated mediaRef");
    assert_eq!(restored_media_ref, media_ref);

    let restored_media = resolve_desktop_media_refs(ResolveDesktopMediaRefsInput {
        media_refs: vec![restored_media_ref.to_string()],
    })
    .expect("resolve restored project mediaRef after simulated restart");
    assert_eq!(restored_media.len(), 1);
    assert_eq!(restored_media[0].file_path, file_path);
    assert!(fs::metadata(&restored_media[0].file_path).is_ok());

    println!(
        "live main flow ok: models={}, chatChars={}, imageModel={}, actualDimensions={}x{}, bytes={}, projectId={}, mediaRef={}",
        models.total,
        reason.text.chars().count(),
        image_model,
        width,
        height,
        bytes,
        project_id,
        media_ref
    );
}
