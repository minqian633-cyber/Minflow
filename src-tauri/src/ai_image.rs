use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::future::Future;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex as StdMutex, OnceLock,
};
use std::time::Duration;

use crate::image_composite::{
    compose_inpaint_result, create_provider_inpaint_mask, ImageCompositeError,
    RedrawCompositeProfile,
};
use crate::storage;

const IMAGE_REQUEST_TIMEOUT_MS: u64 = 12 * 60 * 1000;
const IMAGE_CANCEL_POLL_MS: u64 = 50;
const GRSAI_NANO_BANANA_POLL_INTERVAL_MS: u64 = 2000;
const MAX_IMAGE_REQUEST_ID_CHARS: usize = 200;
const MAX_PROMPT_CHARS: usize = 32_000;
const MAX_TEXT_TO_IMAGE_COUNT: usize = 8;
const MAX_REFERENCE_IMAGE_URL_CHARS: usize = 18 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_URLS_TOTAL_CHARS: usize = 36 * 1024 * 1024;
const MAX_MASK_DATA_URL_CHARS: usize = 8 * 1024 * 1024;
const MAX_CUSTOM_EDIT_DIMENSION: u32 = 4096;
const MAX_CUSTOM_EDIT_PIXELS: u32 = 4096 * 4096;

type ActiveImageRequests = HashMap<String, Arc<AtomicBool>>;

static ACTIVE_IMAGE_REQUESTS: OnceLock<StdMutex<ActiveImageRequests>> = OnceLock::new();

#[derive(Clone, Default)]
struct ImageRequestCancellation {
    cancelled: Arc<AtomicBool>,
}

impl ImageRequestCancellation {
    fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
    }

    fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }

    async fn cancelled(&self) {
        while !self.is_cancelled() {
            tokio::time::sleep(Duration::from_millis(IMAGE_CANCEL_POLL_MS)).await;
        }
    }
}

struct ActiveImageRequestGuard {
    request_id: Option<String>,
    cancellation: ImageRequestCancellation,
}

impl Drop for ActiveImageRequestGuard {
    fn drop(&mut self) {
        let Some(request_id) = self.request_id.as_deref() else {
            return;
        };
        let Ok(mut requests) = active_image_requests().lock() else {
            return;
        };
        if requests
            .get(request_id)
            .is_some_and(|value| Arc::ptr_eq(value, &self.cancellation.cancelled))
        {
            requests.remove(request_id);
        }
    }
}

fn active_image_requests() -> &'static StdMutex<ActiveImageRequests> {
    ACTIVE_IMAGE_REQUESTS.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn normalize_image_request_id(value: Option<String>) -> Option<String> {
    value
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty() && item.len() <= MAX_IMAGE_REQUEST_ID_CHARS)
}

fn register_image_request(request_id: Option<String>) -> ActiveImageRequestGuard {
    let request_id = normalize_image_request_id(request_id);
    let cancellation = ImageRequestCancellation::default();
    if let Some(value) = request_id.as_ref() {
        if let Ok(mut requests) = active_image_requests().lock() {
            requests.insert(value.clone(), cancellation.cancelled.clone());
        }
    }
    ActiveImageRequestGuard {
        request_id,
        cancellation,
    }
}

fn cancelled_failure() -> DesktopAiImageResult {
    failure("Image generation cancelled.")
}

async fn await_cancellable_request<T, F>(
    future: F,
    cancellation: &ImageRequestCancellation,
    timeout_message: &'static str,
    failure_message: &'static str,
) -> Result<T, DesktopAiImageResult>
where
    F: Future<Output = Result<T, reqwest::Error>>,
{
    if cancellation.is_cancelled() {
        return Err(cancelled_failure());
    }

    tokio::select! {
        result = future => result.map_err(|error| {
            if error.is_timeout() {
                failure(timeout_message)
            } else {
                failure(failure_message)
            }
        }),
        _ = cancellation.cancelled() => Err(cancelled_failure()),
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAiImageInput {
    pub prompt: String,
    pub ratio: Option<String>,
    pub resolution: Option<String>,
    pub quality: Option<String>,
    pub count: Option<u8>,
    pub image_urls: Option<Vec<String>>,
    pub mask_data_url: Option<String>,
    pub redraw_process_mode: Option<String>,
    pub lock_unmasked_pixels: Option<bool>,
    pub pixel_lock_source_image_url: Option<String>,
    pub edit_size: Option<String>,
    pub model: Option<String>,
    pub provider_id: Option<String>,
    pub model_config_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGeneratedImage {
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revised_prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAiImageResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub images: Vec<DesktopGeneratedImage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone, Debug)]
struct RuntimeConfig {
    protocol: String,
    model_id: String,
    image_profile_id: Option<String>,
    image_size_overrides: Option<Value>,
    base_url: String,
    api_key: String,
}

#[derive(Clone, Debug)]
struct ImageLayout {
    size: String,
    ratio: &'static str,
    resolution: &'static str,
}

fn settings_file_path() -> Result<PathBuf, String> {
    let dir = storage::child_dir(storage::SETTINGS_DIR_NAME)?;
    storage::safe_file_path(&dir, "api-settings.json")
}

fn text_field(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn normalize_base_url(value: &str) -> String {
    let mut value = value.trim().trim_end_matches('/').to_string();
    if value.to_lowercase().ends_with("/v1") {
        value.truncate(value.len().saturating_sub(3));
    }
    value
}

fn endpoint(base_url: &str, path: &str) -> String {
    let base = normalize_base_url(base_url);
    let path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    format!("{base}{path}")
}

fn read_settings() -> Value {
    let Ok(path) = settings_file_path() else {
        return json!({});
    };

    storage::read_json_file(&path)
        .ok()
        .flatten()
        .unwrap_or_else(|| json!({}))
}

fn default_model_id(model_config_id: &str) -> String {
    match model_config_id {
        "image-gpt-image-2" => "gpt-image-2".to_string(),
        "image-nano-banana-pro" => "nano banana pro".to_string(),
        "image-nano-banana-2" => "nano banana 2".to_string(),
        _ => String::new(),
    }
}

fn default_model_by_requested_model(
    requested_model_id: &str,
) -> Option<(&'static str, &'static str)> {
    let requested = requested_model_id.trim().to_lowercase();
    match requested.as_str() {
        "image-gpt-image-2" | "gpt image 2" | "gpt-image-2" => {
            Some(("image-gpt-image-2", "gpt-image-2"))
        }
        "image-nano-banana-pro" | "nano banana pro" | "nano-banana-pro" => {
            Some(("image-nano-banana-pro", "nano banana pro"))
        }
        "image-nano-banana-2" | "nano banana 2" | "nano-banana-2" => {
            Some(("image-nano-banana-2", "nano banana 2"))
        }
        _ => None,
    }
}

fn image_model(settings: &Value, model_config_id: &str) -> Option<Value> {
    settings
        .get("models")
        .and_then(|models| models.get("image"))
        .and_then(|models| models.get(model_config_id))
        .cloned()
}

fn has_known_image_model(settings: &Value, model_config_id: &str) -> bool {
    !default_model_id(model_config_id).is_empty()
        || image_model(settings, model_config_id).is_some()
}

fn selected_model_config_id(settings: &Value) -> String {
    text_field(
        settings
            .get("selectedModelIds")
            .and_then(|selected| selected.get("image")),
    )
}

fn select_image_model(
    settings: &Value,
    model_config_id: Option<&str>,
    requested_model_id: Option<&str>,
) -> Result<(Option<Value>, String), String> {
    if let Some(model_config_id) = model_config_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        if !has_known_image_model(settings, model_config_id) {
            return Err("Image model configuration was not found.".to_string());
        }
        return Ok((
            image_model(settings, model_config_id),
            default_model_id(model_config_id),
        ));
    }

    let requested_model_id = requested_model_id.unwrap_or("").trim();
    if let Some((matched_id, default_model_id)) =
        default_model_by_requested_model(requested_model_id)
    {
        return Ok((
            image_model(settings, matched_id),
            default_model_id.to_string(),
        ));
    }

    let selected_model_id = selected_model_config_id(settings);
    if !selected_model_id.is_empty() && has_known_image_model(settings, &selected_model_id) {
        return Ok((
            image_model(settings, &selected_model_id),
            requested_model_id.to_string(),
        ));
    }

    Ok((
        image_model(settings, "image-gpt-image-2"),
        if requested_model_id.is_empty() {
            "gpt-image-2".to_string()
        } else {
            requested_model_id.to_string()
        },
    ))
}

fn provider_api_key(settings: &Value, provider_id: &str) -> String {
    let credential = settings
        .get("providerCredentials")
        .and_then(|credentials| credentials.get(provider_id));
    let api_key = text_field(credential.and_then(|value| value.get("apiKey")));
    if provider_id == "runninghub" && api_key.is_empty() {
        text_field(credential.and_then(|value| value.get("walletApiKey")))
    } else {
        api_key
    }
}

fn resolve_provider_runtime_config(
    settings: &Value,
    provider_id: &str,
    requested_model_id: Option<&str>,
) -> Option<Result<RuntimeConfig, String>> {
    let provider_id = provider_id.trim();
    if provider_id.is_empty() {
        return None;
    }

    let provider = settings
        .get("providers")
        .and_then(Value::as_array)
        .and_then(|providers| {
            providers.iter().find(|provider| {
                text_field(provider.get("id")) == provider_id
                    && provider
                        .get("enabled")
                        .and_then(Value::as_bool)
                        .unwrap_or(true)
            })
        });
    let Some(provider) = provider else {
        return Some(Err("API provider was not found.".to_string()));
    };

    let model_id = requested_model_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            provider
                .get("modelGroups")
                .and_then(|groups| groups.get("image"))
                .and_then(Value::as_array)
                .and_then(|items| items.first())
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string()
        });
    let image_profile_id = provider
        .get("imageModelProfiles")
        .and_then(|profiles| profiles.get(&model_id))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| is_image_profile_id(value))
        .map(ToString::to_string);
    let image_size_overrides = provider
        .get("imageModelSizeOverrides")
        .and_then(|overrides| overrides.get(&model_id))
        .cloned();
    let base_url = normalize_base_url(&text_field(provider.get("baseUrl")));
    let api_key = provider_api_key(settings, provider_id);
    if model_id.is_empty() || base_url.is_empty() || api_key.is_empty() {
        return Some(Err(
            "API provider is missing base URL, API key, or image model ID.".to_string(),
        ));
    }

    Some(Ok(RuntimeConfig {
        protocol: text_field(provider.get("protocol")),
        model_id,
        image_profile_id,
        image_size_overrides,
        base_url,
        api_key,
    }))
}

fn resolve_settings_runtime_config(input: &DesktopAiImageInput) -> Result<RuntimeConfig, String> {
    let settings = read_settings();
    if let Some(provider_result) = input.provider_id.as_deref().and_then(|provider_id| {
        resolve_provider_runtime_config(&settings, provider_id, input.model.as_deref())
    }) {
        return provider_result;
    }

    let (stored_model, default_model_id) = select_image_model(
        &settings,
        input.model_config_id.as_deref(),
        input.model.as_deref(),
    )?;
    let global = settings.get("global");
    let model_base_url = normalize_base_url(&text_field(
        stored_model.as_ref().and_then(|item| item.get("baseUrl")),
    ));
    let model_api_key = text_field(stored_model.as_ref().and_then(|item| item.get("apiKey")));
    let model_id = text_field(stored_model.as_ref().and_then(|item| item.get("modelId")));
    let global_base_url =
        normalize_base_url(&text_field(global.and_then(|item| item.get("baseUrl"))));
    let global_api_key = text_field(global.and_then(|item| item.get("apiKey")));
    let env_base_url =
        normalize_base_url(&std::env::var("COMFLY_API_BASE_URL").unwrap_or_default());
    let env_api_key = std::env::var("COMFLY_API_KEY")
        .unwrap_or_default()
        .trim()
        .to_string();
    let env_model_id = std::env::var("COMFLY_IMAGE_MODEL")
        .unwrap_or_else(|_| "gpt-image-2".to_string())
        .trim()
        .to_string();

    let resolved_model_id = if !model_id.is_empty() {
        model_id
    } else if !default_model_id.is_empty() {
        default_model_id
    } else {
        env_model_id
    };
    let base_url = if !model_base_url.is_empty() {
        model_base_url.clone()
    } else if !global_base_url.is_empty() {
        global_base_url.clone()
    } else {
        env_base_url
    };
    let api_key = if !model_api_key.is_empty() {
        model_api_key.clone()
    } else if !global_api_key.is_empty() {
        global_api_key.clone()
    } else {
        env_api_key
    };

    if base_url.is_empty() || api_key.is_empty() || resolved_model_id.is_empty() {
        return Err("Missing API base URL, API key, or image model ID.".to_string());
    }

    Ok(RuntimeConfig {
        protocol: "openai".to_string(),
        model_id: resolved_model_id,
        image_profile_id: None,
        image_size_overrides: None,
        base_url,
        api_key,
    })
}

fn normalize_ratio(value: Option<&String>) -> &'static str {
    match value.map(|item| item.trim()).unwrap_or("") {
        "3:4" => "3:4",
        "4:3" => "4:3",
        "2:3" => "2:3",
        "3:2" => "3:2",
        "4:5" => "4:5",
        "5:4" => "5:4",
        "16:9" => "16:9",
        "9:16" => "9:16",
        "21:9" => "21:9",
        "9:21" => "9:21",
        _ => "1:1",
    }
}

fn normalize_resolution(value: Option<&String>) -> &'static str {
    match value.map(|item| item.trim().to_uppercase()).as_deref() {
        Some("2K") => "2K",
        Some("4K") => "4K",
        _ => "1K",
    }
}

fn normalize_quality(value: Option<&String>) -> &'static str {
    match value.map(|item| item.trim().to_lowercase()).as_deref() {
        Some("low") => "low",
        Some("medium") => "medium",
        Some("high") => "high",
        _ => "high",
    }
}

fn quality_compatibility_requires_high(message: &str) -> bool {
    let normalized = message.trim().to_lowercase();
    normalized.contains("quality")
        && (normalized.contains("high")
            || normalized.contains("support")
            || normalized.contains("unsupported")
            || normalized.contains("invalid"))
}

fn should_retry_with_high_quality(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    result: &DesktopAiImageResult,
) -> bool {
    if normalize_quality(input.quality.as_ref()) == "high"
        || !image_model_profile(config).supports_quality
    {
        return false;
    }

    match result.error.as_deref() {
        Some(message) => quality_compatibility_requires_high(message),
        None => false,
    }
}

fn with_high_quality(input: &DesktopAiImageInput) -> DesktopAiImageInput {
    let mut next = input.clone();
    next.quality = Some("high".to_string());
    next
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ImageSizeTable {
    Default,
    Reference,
    GrsaiGptImage,
}

#[derive(Clone, Copy)]
struct ImageModelProfile {
    size_table: ImageSizeTable,
    supports_quality: bool,
}

fn is_image_profile_id(value: &str) -> bool {
    matches!(
        value,
        "openai_size"
            | "openai_compatible_size"
            | "gemini_image_config"
            | "grsai_gpt_image"
            | "volcengine_size"
    )
}

fn image_model_profile_by_id(profile_id: &str) -> Option<ImageModelProfile> {
    match profile_id {
        "openai_size" | "openai_compatible_size" => Some(ImageModelProfile {
            size_table: ImageSizeTable::Default,
            supports_quality: true,
        }),
        "gemini_image_config" => Some(ImageModelProfile {
            size_table: ImageSizeTable::Reference,
            supports_quality: false,
        }),
        "grsai_gpt_image" => Some(ImageModelProfile {
            size_table: ImageSizeTable::GrsaiGptImage,
            supports_quality: false,
        }),
        "volcengine_size" => Some(ImageModelProfile {
            size_table: ImageSizeTable::Default,
            supports_quality: false,
        }),
        _ => None,
    }
}

fn image_model_profile(config: &RuntimeConfig) -> ImageModelProfile {
    if let Some(profile) = config
        .image_profile_id
        .as_deref()
        .and_then(image_model_profile_by_id)
    {
        return profile;
    }

    if config.protocol == "grsai_nano_banana" && is_gpt_image_model(&config.model_id) {
        return ImageModelProfile {
            size_table: ImageSizeTable::GrsaiGptImage,
            supports_quality: false,
        };
    }

    if is_gpt_image_model(&config.model_id) {
        return ImageModelProfile {
            size_table: ImageSizeTable::Default,
            supports_quality: true,
        };
    }

    if config.protocol == "gemini"
        || config.protocol == "grsai_nano_banana"
        || is_chat_image_model(&config.model_id)
    {
        return ImageModelProfile {
            size_table: ImageSizeTable::Reference,
            supports_quality: false,
        };
    }

    if config.protocol == "volcengine" || is_volcengine_image_model(&config.model_id) {
        return ImageModelProfile {
            size_table: ImageSizeTable::Default,
            supports_quality: false,
        };
    }

    ImageModelProfile {
        size_table: ImageSizeTable::Default,
        supports_quality: true,
    }
}

fn size_for(ratio: &str, resolution: &str, size_table: ImageSizeTable) -> &'static str {
    match (size_table, resolution, ratio) {
        (ImageSizeTable::Default, "1K", "3:4") => "768x1024",
        (ImageSizeTable::Default, "1K", "4:3") => "1024x768",
        (ImageSizeTable::Default, "1K", "2:3") => "768x1152",
        (ImageSizeTable::Default, "1K", "3:2") => "1152x768",
        (ImageSizeTable::Default, "1K", "4:5") => "1024x1280",
        (ImageSizeTable::Default, "1K", "5:4") => "1280x1024",
        (ImageSizeTable::Default, "1K", "16:9") => "1536x864",
        (ImageSizeTable::Default, "1K", "9:16") => "864x1536",
        (ImageSizeTable::Default, "1K", "21:9") => "1536x658",
        (ImageSizeTable::Default, "1K", "9:21") => "658x1536",
        (ImageSizeTable::Default, "2K", _) => "2048x2048",
        (ImageSizeTable::Default, "4K", "3:4") => "2048x3072",
        (ImageSizeTable::Default, "4K", "4:3") => "3072x2048",
        (ImageSizeTable::Default, "4K", "2:3") => "2048x3072",
        (ImageSizeTable::Default, "4K", "3:2") => "3072x2048",
        (ImageSizeTable::Default, "4K", "4:5") => "2048x3072",
        (ImageSizeTable::Default, "4K", "5:4") => "3072x2048",
        (ImageSizeTable::Default, "4K", "16:9") => "3840x2160",
        (ImageSizeTable::Default, "4K", "9:16") => "2160x3840",
        (ImageSizeTable::Default, "4K", "21:9") => "3840x2160",
        (ImageSizeTable::Default, "4K", "9:21") => "2160x3840",
        (ImageSizeTable::Reference, "1K", "3:4") => "896x1200",
        (ImageSizeTable::Reference, "1K", "4:3") => "1200x896",
        (ImageSizeTable::Reference, "1K", "2:3") => "848x1264",
        (ImageSizeTable::Reference, "1K", "3:2") => "1264x848",
        (ImageSizeTable::Reference, "1K", "4:5") => "928x1152",
        (ImageSizeTable::Reference, "1K", "5:4") => "1152x928",
        (ImageSizeTable::Reference, "1K", "16:9") => "1376x768",
        (ImageSizeTable::Reference, "1K", "9:16") => "768x1376",
        (ImageSizeTable::Reference, "1K", "21:9") => "1584x672",
        (ImageSizeTable::Reference, "1K", "9:21") => "672x1584",
        (ImageSizeTable::Reference, "2K", "3:4") => "1792x2400",
        (ImageSizeTable::Reference, "2K", "4:3") => "2400x1792",
        (ImageSizeTable::Reference, "2K", "2:3") => "1696x2528",
        (ImageSizeTable::Reference, "2K", "3:2") => "2528x1696",
        (ImageSizeTable::Reference, "2K", "4:5") => "1856x2304",
        (ImageSizeTable::Reference, "2K", "5:4") => "2304x1856",
        (ImageSizeTable::Reference, "2K", "16:9") => "2752x1536",
        (ImageSizeTable::Reference, "2K", "9:16") => "1536x2752",
        (ImageSizeTable::Reference, "2K", "21:9") => "3168x1344",
        (ImageSizeTable::Reference, "2K", "9:21") => "1344x3168",
        (ImageSizeTable::Reference, "4K", "1:1") => "4096x4096",
        (ImageSizeTable::Reference, "4K", "3:4") => "3584x4800",
        (ImageSizeTable::Reference, "4K", "4:3") => "4800x3584",
        (ImageSizeTable::Reference, "4K", "2:3") => "3392x5056",
        (ImageSizeTable::Reference, "4K", "3:2") => "5056x3392",
        (ImageSizeTable::Reference, "4K", "4:5") => "3712x4608",
        (ImageSizeTable::Reference, "4K", "5:4") => "4608x3712",
        (ImageSizeTable::Reference, "4K", "16:9") => "5504x3072",
        (ImageSizeTable::Reference, "4K", "9:16") => "3072x5504",
        (ImageSizeTable::Reference, "4K", "21:9") => "6336x2688",
        (ImageSizeTable::Reference, "4K", "9:21") => "2688x6336",
        (ImageSizeTable::GrsaiGptImage, "1K", "3:4") => "864x1152",
        (ImageSizeTable::GrsaiGptImage, "1K", "4:3") => "1152x864",
        (ImageSizeTable::GrsaiGptImage, "1K", "2:3") => "1024x1536",
        (ImageSizeTable::GrsaiGptImage, "1K", "3:2") => "1536x1024",
        (ImageSizeTable::GrsaiGptImage, "1K", "4:5") => "896x1120",
        (ImageSizeTable::GrsaiGptImage, "1K", "5:4") => "1120x896",
        (ImageSizeTable::GrsaiGptImage, "1K", "16:9") => "1280x720",
        (ImageSizeTable::GrsaiGptImage, "1K", "9:16") => "720x1280",
        (ImageSizeTable::GrsaiGptImage, "1K", "21:9") => "1456x624",
        (ImageSizeTable::GrsaiGptImage, "1K", "9:21") => "624x1456",
        (ImageSizeTable::GrsaiGptImage, "2K", "1:1") => "2048x2048",
        (ImageSizeTable::GrsaiGptImage, "2K", "3:4") => "1728x2304",
        (ImageSizeTable::GrsaiGptImage, "2K", "4:3") => "2304x1728",
        (ImageSizeTable::GrsaiGptImage, "2K", "2:3") => "1360x2048",
        (ImageSizeTable::GrsaiGptImage, "2K", "3:2") => "2048x1360",
        (ImageSizeTable::GrsaiGptImage, "2K", "4:5") => "1792x2240",
        (ImageSizeTable::GrsaiGptImage, "2K", "5:4") => "2240x1792",
        (ImageSizeTable::GrsaiGptImage, "2K", "16:9") => "2048x1152",
        (ImageSizeTable::GrsaiGptImage, "2K", "9:16") => "1152x2048",
        (ImageSizeTable::GrsaiGptImage, "2K", "21:9") => "2912x1248",
        (ImageSizeTable::GrsaiGptImage, "2K", "9:21") => "1248x2912",
        (ImageSizeTable::GrsaiGptImage, "4K", "1:1") => "2880x2880",
        (ImageSizeTable::GrsaiGptImage, "4K", "3:4") => "2448x3264",
        (ImageSizeTable::GrsaiGptImage, "4K", "4:3") => "3264x2448",
        (ImageSizeTable::GrsaiGptImage, "4K", "2:3") => "2336x3504",
        (ImageSizeTable::GrsaiGptImage, "4K", "3:2") => "3504x2336",
        (ImageSizeTable::GrsaiGptImage, "4K", "4:5") => "2560x3200",
        (ImageSizeTable::GrsaiGptImage, "4K", "5:4") => "3200x2560",
        (ImageSizeTable::GrsaiGptImage, "4K", "16:9") => "3840x2160",
        (ImageSizeTable::GrsaiGptImage, "4K", "9:16") => "2160x3840",
        (ImageSizeTable::GrsaiGptImage, "4K", "21:9") => "3840x1648",
        (ImageSizeTable::GrsaiGptImage, "4K", "9:21") => "1648x3840",
        _ => {
            if matches!(size_table, ImageSizeTable::Reference) && resolution == "2K" {
                "2048x2048"
            } else if matches!(size_table, ImageSizeTable::Reference) && resolution == "4K" {
                "2880x2880"
            } else if matches!(size_table, ImageSizeTable::GrsaiGptImage) && resolution == "2K" {
                "2048x2048"
            } else if matches!(size_table, ImageSizeTable::GrsaiGptImage) && resolution == "4K" {
                "2880x2880"
            } else if resolution == "4K" {
                "2880x2880"
            } else {
                "1024x1024"
            }
        }
    }
}

fn normalize_image_size_value(value: &str) -> Option<String> {
    let normalized = value.trim().replace('X', "x").replace('*', "x");
    let (width, height) = normalized.split_once('x')?;
    let width = width.trim().parse::<u32>().ok()?;
    let height = height.trim().parse::<u32>().ok()?;
    if width == 0 || height == 0 || width > 8192 || height > 8192 {
        return None;
    }
    Some(format!("{width}x{height}"))
}

fn custom_size_for(config: &RuntimeConfig, ratio: &str, resolution: &str) -> Option<String> {
    let value = config
        .image_size_overrides
        .as_ref()?
        .get(resolution)?
        .get(ratio)?
        .as_str()?;
    normalize_image_size_value(value)
}

fn is_gpt_image_model(model: &str) -> bool {
    model.trim().to_lowercase().starts_with("gpt-image")
}

fn should_use_image_edit_endpoint(model: &str) -> bool {
    is_gpt_image_model(model)
}

fn is_chat_image_model(model: &str) -> bool {
    let normalized = model.trim().to_lowercase();
    normalized.contains("banana") || (normalized.contains("gemini") && normalized.contains("image"))
}

fn is_volcengine_image_model(model: &str) -> bool {
    let normalized = model.trim().to_lowercase();
    normalized.contains("seedream") || normalized.contains("doubao-seedream")
}

fn is_official_google_gemini_base_url(base_url: &str) -> bool {
    base_url
        .trim()
        .to_lowercase()
        .contains("generativelanguage.googleapis.com")
}

fn should_use_chat_image_payload(config: &RuntimeConfig) -> bool {
    if config.protocol == "grsai_nano_banana" {
        return false;
    }
    if !is_chat_image_model(&config.model_id) {
        return false;
    }
    config.protocol != "gemini" || !is_official_google_gemini_base_url(&config.base_url)
}

fn should_use_native_mask_edit(config: &RuntimeConfig) -> bool {
    should_use_image_edit_endpoint(&config.model_id)
        && config.protocol != "grsai_nano_banana"
        && !should_use_chat_image_payload(config)
}

fn layout_for(input: &DesktopAiImageInput, config: &RuntimeConfig) -> ImageLayout {
    let ratio = normalize_ratio(input.ratio.as_ref());
    let resolution = normalize_resolution(input.resolution.as_ref());
    let profile = image_model_profile(config);
    ImageLayout {
        size: custom_size_for(config, ratio, resolution).unwrap_or_else(|| {
            size_for(ratio, resolution, profile.size_table).to_string()
        }),
        ratio,
        resolution,
    }
}

fn count_for(input: &DesktopAiImageInput) -> usize {
    input
        .count
        .map(|count| count as usize)
        .unwrap_or(1)
        .clamp(1, MAX_TEXT_TO_IMAGE_COUNT)
}

fn is_consumable_reference_image_url(url: &str) -> bool {
    let normalized = url.trim();
    normalized.starts_with("data:image/")
        || normalized.starts_with("http://")
        || normalized.starts_with("https://")
}

fn normalized_reference_image_urls(input: &DesktopAiImageInput) -> Vec<String> {
    input
        .image_urls
        .as_ref()
        .map(|urls| {
            urls.iter()
                .map(|url| url.trim())
                .filter(|url| is_consumable_reference_image_url(url))
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn validate_reference_image_urls(image_urls: &[String]) -> Result<(), DesktopAiImageResult> {
    if let Some(index) = image_urls
        .iter()
        .position(|url| url.starts_with("data:") && url.len() > MAX_REFERENCE_IMAGE_URL_CHARS)
    {
        return Err(failure(&format!(
            "Reference image {} is too large. Please compress it and try again.",
            index + 1
        )));
    }

    let total_chars = image_urls.iter().map(String::len).sum::<usize>();
    if total_chars > MAX_REFERENCE_IMAGE_URLS_TOTAL_CHARS {
        return Err(failure(
            "Reference images are too large. Please reduce the number of images or compress them.",
        ));
    }

    Ok(())
}

fn normalized_mask_data_url(input: &DesktopAiImageInput) -> Option<String> {
    input
        .mask_data_url
        .as_ref()
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

fn validate_mask_data_url(mask_data_url: &str) -> Result<(), DesktopAiImageResult> {
    if !mask_data_url
        .to_lowercase()
        .starts_with("data:image/png;base64,")
    {
        return Err(failure(
            "Desktop manual redraw mask must be a PNG image data URL.",
        ));
    }
    if mask_data_url.len() > MAX_MASK_DATA_URL_CHARS {
        return Err(failure(
            "Desktop manual redraw mask is too large. Please reduce the mask size and try again.",
        ));
    }

    Ok(())
}

fn is_manual_redraw(input: &DesktopAiImageInput) -> bool {
    input
        .redraw_process_mode
        .as_deref()
        .map(str::trim)
        .is_some_and(|value| value == "manual")
        && input.lock_unmasked_pixels != Some(true)
}

fn has_pixel_locked_redraw_intent(input: &DesktopAiImageInput) -> bool {
    input.lock_unmasked_pixels == Some(true)
        || input
            .pixel_lock_source_image_url
            .as_ref()
            .is_some_and(|value| !value.trim().is_empty())
        || input
            .redraw_process_mode
            .as_deref()
            .map(str::trim)
            .is_some_and(|value| value == "auto")
}

fn contains_any(value: &str, needles: &[&str]) -> bool {
    needles.iter().any(|needle| value.contains(needle))
}

fn contains_any_char(value: &str, needles: &[char]) -> bool {
    value.chars().any(|character| needles.contains(&character))
}

fn select_redraw_composite_profile(prompt: &str) -> (RedrawCompositeProfile, &'static str) {
    let prompt = prompt.trim().to_lowercase();
    if prompt.is_empty() {
        return (RedrawCompositeProfile::Precision, "empty_prompt");
    }

    if contains_any(
        &prompt,
        &[
            "swap face",
            "change face",
            "replace face",
            "change hair",
            "replace hair",
            "hairstyle",
            "portrait",
        ],
    ) {
        return (
            RedrawCompositeProfile::Structure,
            "matched:structure_keyword",
        );
    }

    let mentions_structure_area = contains_any(&prompt, &["face", "hair", "head"])
        || contains_any_char(
            &prompt,
            &[
                '\u{8138}', '\u{81c9}', '\u{5934}', '\u{982d}', '\u{53d1}', '\u{9aee}',
            ],
        );
    let has_change_verb = contains_any(
        &prompt,
        &["change", "replace", "swap", "redraw", "repair", "remove"],
    ) || contains_any_char(
        &prompt,
        &[
            '\u{6362}', '\u{63db}', '\u{6539}', '\u{4fee}', '\u{91cd}', '\u{53bb}',
        ],
    );
    if mentions_structure_area && has_change_verb {
        return (
            RedrawCompositeProfile::Structure,
            "matched:structure_area_change",
        );
    }

    (RedrawCompositeProfile::Precision, "default_precision")
}

fn build_image_edit_prompt(user_prompt: &str) -> String {
    let request = if user_prompt.trim().is_empty() {
        "Naturally repair or fill the selected area."
    } else {
        user_prompt.trim()
    };
    [
        "Edit only the selected masked area according to the user request.",
        "Keep all unmasked areas, composition, lighting, perspective, style, and text unchanged as much as possible.",
        &format!("User request: {request}"),
    ]
    .join(" ")
}

fn build_reference_image_edit_prompt(user_prompt: &str, has_mask_guide: bool) -> String {
    let request = if user_prompt.trim().is_empty() {
        "Naturally repair the area that needs modification based on the surrounding content."
    } else {
        user_prompt.trim()
    };
    let mut instructions = vec![
        "Edit the provided reference image according to the user request.",
        "Return a full-size image on the same canvas.",
        "Preserve the rest of the image, composition, lighting, perspective, style, and text as much as possible.",
    ];
    if has_mask_guide {
        instructions.extend([
            "Two reference images are provided: Image 1 is the original image and Image 2 is a spatial mask guide.",
            "In the mask guide, the magenta area is the selected editable area and the dark area is protected.",
            "Apply the user request only inside the selected area, do not treat the mask guide as part of the scene, and keep the protected area unchanged as much as possible.",
        ]);
    }
    let user_request = format!("User request: {request}");
    instructions.push(&user_request);
    instructions.join(" ")
}

fn create_reference_mask_guide_data_url(mask_data_url: &str) -> Result<String, DesktopAiImageResult> {
    let mask = parse_data_reference_image(mask_data_url)?;
    let mut guide = image::load_from_memory(&mask.bytes)
        .map_err(|_| failure("Desktop redraw mask guide could not be decoded."))?
        .to_rgba8();

    for pixel in guide.pixels_mut() {
        pixel.0 = if pixel.0[3] <= 8 {
            [255, 0, 170, 255]
        } else {
            [32, 36, 45, 255]
        };
    }

    let mut encoded = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(guide)
        .write_to(&mut encoded, image::ImageFormat::Png)
        .map_err(|_| failure("Desktop redraw mask guide could not be encoded."))?;

    Ok(image_bytes_to_data_url(&encoded.into_inner(), "image/png"))
}

fn with_manual_redraw_metadata(mut result: DesktopAiImageResult) -> DesktopAiImageResult {
    if result.ok {
        for image in &mut result.images {
            image.metadata = Some(json!({
                "redrawProcessMode": "manual",
                "lockUnmaskedPixels": false,
                "savedImageKind": "raw_edit",
                "usedEditedRawResult": true,
            }));
        }
    }

    result
}

fn parse_size_pair(size: &str) -> Option<(u32, u32)> {
    let (width, height) = size.split_once('x')?;
    let width = width.parse::<u32>().ok()?;
    let height = height.parse::<u32>().ok()?;
    Some((width, height))
}

fn normalize_custom_edit_size(
    input: &DesktopAiImageInput,
) -> Result<Option<String>, DesktopAiImageResult> {
    let Some(value) = input
        .edit_size
        .as_ref()
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };

    let Some((width, height)) = parse_size_pair(value) else {
        return Err(failure("Custom edit size is invalid."));
    };
    if width == 0
        || height == 0
        || width > MAX_CUSTOM_EDIT_DIMENSION
        || height > MAX_CUSTOM_EDIT_DIMENSION
        || width.saturating_mul(height) > MAX_CUSTOM_EDIT_PIXELS
    {
        return Err(failure("Custom edit size is too large."));
    }

    Ok(Some(format!("{width}x{height}")))
}

fn prompt_with_layout_instruction(prompt: &str, layout: &ImageLayout) -> String {
    let mut instructions = Vec::new();
    instructions.push(format!("Use aspect ratio {}.", layout.ratio));
    if let Some((width, height)) = parse_size_pair(&layout.size) {
        instructions.push(format!("Target canvas size {width}x{height} pixels."));
    }
    instructions.push(format!("Target resolution {}.", layout.resolution));
    format!(
        "{}\n\nImage generation constraints: {} Do not change the requested orientation or crop to a square.",
        prompt.trim(),
        instructions.join(" ")
    )
}

fn success(images: Vec<DesktopGeneratedImage>) -> DesktopAiImageResult {
    DesktopAiImageResult {
        ok: true,
        images,
        error: None,
    }
}

fn failure(message: &str) -> DesktopAiImageResult {
    DesktopAiImageResult {
        ok: false,
        images: Vec::new(),
        error: Some(message.to_string()),
    }
}

fn normalize_extracted_image_url(value: &str) -> Option<String> {
    let text = value
        .trim()
        .trim_matches(|ch| matches!(ch, '<' | '>' | '"' | '\''));
    if text.starts_with("http://")
        || text.starts_with("https://")
        || text.starts_with("data:image/")
    {
        Some(text.to_string())
    } else {
        None
    }
}

fn extract_markdown_image_url(text: &str) -> Option<String> {
    let mut rest = text;
    while let Some(open_index) = rest.find("](") {
        let candidate_start = open_index + 2;
        let after_open = &rest[candidate_start..];
        let Some(close_index) = after_open.find(')') else {
            return None;
        };
        if let Some(url) = normalize_extracted_image_url(&after_open[..close_index]) {
            return Some(url);
        }
        rest = &after_open[close_index + 1..];
    }

    None
}

fn extract_image_from_text_value(value: Option<&Value>) -> Option<String> {
    let text = value?.as_str()?.trim();
    normalize_extracted_image_url(text).or_else(|| extract_markdown_image_url(text))
}

fn extract_base64_image_data_url(item: &Value) -> Option<String> {
    let base64_image = item
        .get("b64_json")
        .or_else(|| item.get("image_base64"))
        .or_else(|| item.get("base64"))
        .and_then(Value::as_str)?;

    Some(format!(
        "data:image/png;base64,{}",
        base64_image.replace(char::is_whitespace, "")
    ))
}

fn extract_images_payload(payload: &Value) -> Vec<DesktopGeneratedImage> {
    let Some(data) = payload.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };

    let mut images = Vec::new();
    for item in data {
        let revised_prompt = item
            .get("revised_prompt")
            .and_then(Value::as_str)
            .map(ToString::to_string);
        if let Some(url) = extract_base64_image_data_url(item) {
            images.push(DesktopGeneratedImage {
                url,
                revised_prompt,
                metadata: None,
            });
            continue;
        }
        if let Some(url) = extract_image_from_text_value(
            item.get("url")
                .or_else(|| item.get("image_url"))
                .or_else(|| item.get("output_url")),
        ) {
            images.push(DesktopGeneratedImage {
                url,
                revised_prompt,
                metadata: None,
            });
            continue;
        }
    }

    images
}

fn extract_chat_part_image(value: &Value) -> Option<String> {
    if let Some(url) = extract_image_from_text_value(Some(value)) {
        return Some(url);
    }
    for key in ["image_url", "input_image", "image"] {
        if let Some(candidate) = value.get(key) {
            if let Some(url) = extract_image_from_text_value(Some(candidate)) {
                return Some(url);
            }
            if let Some(url) = extract_image_from_text_value(
                candidate
                    .get("url")
                    .or_else(|| candidate.get("image_url"))
                    .or_else(|| candidate.get("output_url"))
                    .or_else(|| candidate.get("data"))
                    .or_else(|| candidate.get("b64_json"))
                    .or_else(|| candidate.get("image_base64")),
            ) {
                return Some(url);
            }
        }
    }
    if let Some(url) = extract_image_from_text_value(
        value
            .get("url")
            .or_else(|| value.get("image_url"))
            .or_else(|| value.get("output_url"))
            .or_else(|| value.get("data")),
    ) {
        return Some(url);
    }
    if let Some(base64_image) = value
        .get("b64_json")
        .or_else(|| value.get("image_base64"))
        .or_else(|| value.get("base64"))
        .and_then(Value::as_str)
    {
        return Some(format!(
            "data:image/png;base64,{}",
            base64_image.replace(char::is_whitespace, "")
        ));
    }

    None
}

fn extract_chat_images(payload: &Value) -> Vec<DesktopGeneratedImage> {
    let Some(choices) = payload.get("choices").and_then(Value::as_array) else {
        return extract_images_payload(payload);
    };
    let mut seen = Vec::<String>::new();
    let mut images = Vec::<DesktopGeneratedImage>::new();

    for choice in choices {
        let message = choice
            .get("message")
            .or_else(|| choice.get("delta"))
            .unwrap_or(&Value::Null);
        let revised_prompt = message
            .get("revised_prompt")
            .and_then(Value::as_str)
            .map(ToString::to_string);
        for key in ["images", "image_urls", "attachments"] {
            if let Some(items) = message.get(key).and_then(Value::as_array) {
                for item in items {
                    if let Some(url) = extract_chat_part_image(item) {
                        if !seen.contains(&url) {
                            seen.push(url.clone());
                            images.push(DesktopGeneratedImage {
                                url,
                                revised_prompt: revised_prompt.clone(),
                                metadata: None,
                            });
                        }
                    }
                }
            }
        }
        if let Some(content) = message.get("content") {
            if let Some(items) = content.as_array() {
                for item in items {
                    if let Some(url) = extract_chat_part_image(item) {
                        if !seen.contains(&url) {
                            seen.push(url.clone());
                            images.push(DesktopGeneratedImage {
                                url,
                                revised_prompt: revised_prompt.clone(),
                                metadata: None,
                            });
                        }
                    }
                }
            } else if let Some(url) = extract_chat_part_image(content) {
                if !seen.contains(&url) {
                    seen.push(url.clone());
                    images.push(DesktopGeneratedImage {
                        url,
                        revised_prompt: revised_prompt.clone(),
                        metadata: None,
                    });
                }
            }
        }
        if let Some(url) = extract_chat_part_image(message) {
            if !seen.contains(&url) {
                seen.push(url.clone());
                images.push(DesktopGeneratedImage {
                    url,
                    revised_prompt,
                    metadata: None,
                });
            }
        }
    }

    if images.is_empty() {
        extract_images_payload(payload)
    } else {
        images
    }
}

fn collect_grsai_images(
    value: &Value,
    seen: &mut Vec<String>,
    images: &mut Vec<DesktopGeneratedImage>,
    depth: usize,
) {
    if depth > 6 || value.is_null() {
        return;
    }

    if let Some(url) = extract_chat_part_image(value) {
        if !seen.contains(&url) {
            seen.push(url.clone());
            images.push(DesktopGeneratedImage {
                url,
                revised_prompt: None,
                metadata: None,
            });
        }
    }

    if let Some(items) = value.as_array() {
        for item in items {
            collect_grsai_images(item, seen, images, depth + 1);
        }
        return;
    }

    let Some(object) = value.as_object() else {
        return;
    };
    for key in ["results", "images", "outputs", "output", "result", "data"] {
        if let Some(next) = object.get(key) {
            collect_grsai_images(next, seen, images, depth + 1);
        }
    }
}

fn extract_grsai_images(payload: &Value) -> Vec<DesktopGeneratedImage> {
    let mut seen = Vec::<String>::new();
    let mut images = Vec::<DesktopGeneratedImage>::new();
    collect_grsai_images(payload, &mut seen, &mut images, 0);
    images
}

fn read_grsai_field(payload: &Value, keys: &[&str]) -> String {
    let mut sources = vec![payload];
    if let Some(data) = payload.get("data").filter(|value| value.is_object()) {
        sources.push(data);
    }

    for source in sources {
        for key in keys {
            if let Some(value) = source.get(*key) {
                if let Some(text) = value
                    .as_str()
                    .map(str::trim)
                    .filter(|text| !text.is_empty())
                {
                    return text.to_string();
                }
                if let Some(number) = value.as_i64() {
                    return number.to_string();
                }
            }
        }
    }

    String::new()
}

fn extract_grsai_request_id(payload: &Value) -> String {
    read_grsai_field(
        payload,
        &[
            "id",
            "requestId",
            "request_id",
            "taskId",
            "task_id",
            "jobId",
            "job_id",
        ],
    )
}

fn extract_grsai_status(payload: &Value) -> String {
    read_grsai_field(payload, &["status", "state", "taskStatus", "task_status"]).to_lowercase()
}

fn is_grsai_failure_status(status: &str) -> bool {
    matches!(
        status,
        "failed" | "failure" | "error" | "cancelled" | "canceled"
    )
}

fn extract_error_message(payload: &Value) -> String {
    if let Some(message) = payload
        .get("error")
        .and_then(|error| error.get("message"))
        .and_then(Value::as_str)
    {
        return message.to_string();
    }
    if let Some(message) = payload.get("error").and_then(Value::as_str) {
        return message.to_string();
    }
    if let Some(message) = payload.get("message").and_then(Value::as_str) {
        return message.to_string();
    }

    "Image generation provider request failed.".to_string()
}

fn provider_status_hint(status: u16) -> Option<&'static str> {
    match status {
        408 | 504 | 524 => {
            Some("The upstream image service timed out before returning a generated image.")
        }
        429 => Some("The provider is rate limited or temporarily overloaded."),
        500..=599 => Some("The upstream image service returned a server error."),
        _ => None,
    }
}

fn provider_json_error_message(status: u16, payload: &Value) -> String {
    let raw_message = extract_error_message(payload);
    let mut parts = vec![format!("Image generation provider returned HTTP {status}.")];

    if raw_message.eq_ignore_ascii_case("openai_error") {
        parts.push("The upstream image service reported openai_error.".to_string());
    } else if raw_message.trim().is_empty()
        || raw_message == "Image generation provider request failed."
    {
        parts.push("The provider did not return a specific error message.".to_string());
    } else {
        parts.push(raw_message);
    }

    if let Some(hint) = provider_status_hint(status) {
        parts.push(hint.to_string());
    }

    parts.join(" ")
}

fn provider_non_json_error_message(status: u16) -> String {
    let mut parts = vec![format!("Image generation provider returned HTTP {status}.")];

    if let Some(hint) = provider_status_hint(status) {
        parts.push(hint.to_string());
    } else {
        parts.push("The provider response was not valid JSON.".to_string());
    }

    parts.join(" ")
}

struct ReferenceImageFile {
    bytes: Vec<u8>,
    mime_type: String,
    extension: &'static str,
}

fn reference_extension_for_mime(mime_type: &str) -> &'static str {
    match mime_type.trim().to_lowercase().as_str() {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/svg+xml" => "svg",
        _ => "img",
    }
}

async fn generate_with_images_endpoint(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    layout: ImageLayout,
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    let mut request_input = input.clone();
    let mut retried = false;
    loop {
        let Some((width, height)) = parse_size_pair(&layout.size) else {
            return failure("Image layout size is invalid.");
        };
        let body = json!({
            "model": config.model_id,
            "prompt": prompt_with_layout_instruction(&request_input.prompt, &layout),
            "size": layout.size.clone(),
            "n": count_for(&request_input),
            "width": width,
            "height": height,
            "image_size_pixels": layout.size.clone(),
            "imageSizePixels": {
                "width": width,
                "height": height
            },
            "aspect_ratio": layout.ratio,
            "ratio": layout.ratio,
            "aspectRatio": layout.ratio,
            "resolution": layout.resolution.to_lowercase(),
            "resolution_label": layout.resolution,
            "image_size": layout.resolution,
            "imageSize": layout.resolution,
        });
        let mut body = body;
        if image_model_profile(config).supports_quality {
            body["quality"] = json!(normalize_quality(request_input.quality.as_ref()));
        }
        let payload = match post_json(config, "/v1/images/generations", body, cancellation).await {
            Ok(payload) => payload,
            Err(result) => {
                if !retried && should_retry_with_high_quality(&request_input, config, &result) {
                    request_input = with_high_quality(&request_input);
                    retried = true;
                    continue;
                }
                return result;
            }
        };
        let images = extract_images_payload(&payload);
        if images.is_empty() {
            return failure("Image generation provider returned no usable image.");
        }

        return success(images);
    }
}

fn encode_query_component(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char)
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

fn grsai_result_path(request_id: &str) -> String {
    format!("/v1/api/result?id={}", encode_query_component(request_id))
}

// GrsAI 文档：vip / flare / sunburst 只接受 1-4K 像素值，不接受比例字符串。
const GRSAI_GPT_IMAGE_PIXEL_SIZE_MODEL_MARKERS: [&str; 3] = ["vip", "flare", "sunburst"];

fn is_grsai_gpt_image_pixel_size_model(model: &str) -> bool {
    let normalized = model.trim().to_lowercase();
    GRSAI_GPT_IMAGE_PIXEL_SIZE_MODEL_MARKERS
        .iter()
        .any(|marker| normalized.contains(marker))
}

fn grsai_gpt_image_aspect_ratio(model: &str, layout: &ImageLayout) -> String {
    if is_grsai_gpt_image_pixel_size_model(model) || layout.resolution == "1K" {
        return layout.size.clone();
    }

    layout.ratio.to_string()
}

fn grsai_image_generate_body(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    layout: &ImageLayout,
    image_urls: &[String],
) -> Value {
    if is_gpt_image_model(&config.model_id) {
        return json!({
            "model": config.model_id,
            "prompt": input.prompt.trim(),
            "images": image_urls,
            "replyType": "json",
            "aspectRatio": grsai_gpt_image_aspect_ratio(&config.model_id, layout),
        });
    }

    json!({
        "model": config.model_id,
        "prompt": input.prompt.trim(),
        "images": image_urls,
        "replyType": "json",
        "aspectRatio": layout.ratio,
        "imageSize": layout.resolution,
    })
}

async fn generate_with_grsai_nano_banana_endpoint(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    layout: ImageLayout,
    image_urls: &[String],
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    let body = grsai_image_generate_body(input, config, &layout, image_urls);

    let payload = match post_json(config, "/v1/api/generate", body, cancellation).await {
        Ok(payload) => payload,
        Err(result) => return result,
    };
    let images = extract_grsai_images(&payload);
    if !images.is_empty() {
        return success(images);
    }

    let request_id = extract_grsai_request_id(&payload);
    if request_id.is_empty() {
        return failure("GrsAI image generate provider returned no usable image or task id.");
    }

    let max_polls = (IMAGE_REQUEST_TIMEOUT_MS / GRSAI_NANO_BANANA_POLL_INTERVAL_MS).max(1);
    for _ in 0..max_polls {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_millis(GRSAI_NANO_BANANA_POLL_INTERVAL_MS)) => {},
            _ = cancellation.cancelled() => return cancelled_failure(),
        }

        let result_path = grsai_result_path(&request_id);
        let payload = match get_json(config, &result_path, cancellation).await {
            Ok(payload) => payload,
            Err(result) => return result,
        };
        let images = extract_grsai_images(&payload);
        if !images.is_empty() {
            return success(images);
        }

        let status = extract_grsai_status(&payload);
        if is_grsai_failure_status(&status) {
            return failure(&extract_error_message(&payload));
        }
    }

    failure("Image generation provider request timed out.")
}

fn parse_data_reference_image(url: &str) -> Result<ReferenceImageFile, DesktopAiImageResult> {
    let Some((header, payload)) = url.split_once(',') else {
        return Err(failure("Reference image data URL is invalid."));
    };
    let header = header.trim();
    let header_lower = header.to_lowercase();
    if !header_lower.starts_with("data:image/") || !header_lower.contains(";base64") {
        return Err(failure(
            "Reference image data URL must be a base64 image data URL.",
        ));
    }

    let mime_type = header
        .trim_start_matches("data:")
        .split(';')
        .next()
        .unwrap_or("image/png")
        .trim()
        .to_lowercase();
    let base64_payload = payload
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect::<String>();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_payload.as_bytes())
        .map_err(|_| failure("Reference image data URL could not be decoded."))?;

    Ok(ReferenceImageFile {
        bytes,
        extension: reference_extension_for_mime(&mime_type),
        mime_type,
    })
}

async fn download_reference_image(
    client: &reqwest::Client,
    url: &str,
    cancellation: &ImageRequestCancellation,
) -> Result<ReferenceImageFile, DesktopAiImageResult> {
    let response = await_cancellable_request(
        client.get(url).send(),
        cancellation,
        "Reference image download timed out.",
        "Reference image could not be downloaded.",
    )
    .await?;
    if !response.status().is_success() {
        return Err(failure("Reference image could not be downloaded."));
    }

    let mime_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("image/png")
        .to_lowercase();
    if !mime_type.starts_with("image/") {
        return Err(failure("Reference image URL did not return an image."));
    }

    let bytes = await_cancellable_request(
        response.bytes(),
        cancellation,
        "Reference image response timed out.",
        "Reference image response could not be read.",
    )
    .await?
    .to_vec();

    Ok(ReferenceImageFile {
        bytes,
        extension: reference_extension_for_mime(&mime_type),
        mime_type,
    })
}

async fn reference_image_part(
    client: &reqwest::Client,
    url: &str,
    index: usize,
    cancellation: &ImageRequestCancellation,
) -> Result<reqwest::multipart::Part, DesktopAiImageResult> {
    let image = if url.starts_with("data:image/") {
        parse_data_reference_image(url)?
    } else if url.starts_with("http://") || url.starts_with("https://") {
        download_reference_image(client, url, cancellation).await?
    } else {
        return Err(failure(
            "Reference image URL must be http, https, or an image data URL.",
        ));
    };
    let filename = format!("reference-{}.{}", index + 1, image.extension);
    reqwest::multipart::Part::bytes(image.bytes)
        .file_name(filename)
        .mime_str(&image.mime_type)
        .map_err(|_| failure("Reference image mime type is invalid."))
}

fn mask_image_part(mask_data_url: &str) -> Result<reqwest::multipart::Part, DesktopAiImageResult> {
    let image = parse_data_reference_image(mask_data_url)?;
    reqwest::multipart::Part::bytes(image.bytes)
        .file_name("mask.png")
        .mime_str("image/png")
        .map_err(|_| failure("Manual redraw mask mime type is invalid."))
}

fn http_client() -> Result<reqwest::Client, DesktopAiImageResult> {
    reqwest::Client::builder()
        .timeout(Duration::from_millis(IMAGE_REQUEST_TIMEOUT_MS))
        .build()
        .map_err(|_| failure("Desktop network client initialization failed."))
}

fn image_bytes_to_data_url(bytes: &[u8], mime_type: &str) -> String {
    format!(
        "data:{mime_type};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

fn create_provider_mask_data_url(
    mask_data_url: &str,
    profile: RedrawCompositeProfile,
) -> Result<String, DesktopAiImageResult> {
    let mask = parse_data_reference_image(mask_data_url)?;
    let provider_mask = create_provider_inpaint_mask(&mask.bytes, profile)
        .map_err(|error| failure(&pixel_locked_composite_error_message(&error)))?;

    Ok(image_bytes_to_data_url(
        &provider_mask.bytes,
        provider_mask.mime_type,
    ))
}

async fn read_image_bytes_from_url(
    client: &reqwest::Client,
    url: &str,
    cancellation: &ImageRequestCancellation,
) -> Result<Vec<u8>, DesktopAiImageResult> {
    if url.starts_with("data:image/") {
        return parse_data_reference_image(url).map(|image| image.bytes);
    }
    if url.starts_with("http://") || url.starts_with("https://") {
        return download_reference_image(client, url, cancellation)
            .await
            .map(|image| image.bytes);
    }

    Err(failure(
        "Pixel-locked redraw image must be http, https, or an image data URL.",
    ))
}

fn pixel_lock_source_image_url(input: &DesktopAiImageInput, image_urls: &[String]) -> String {
    input
        .pixel_lock_source_image_url
        .as_ref()
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .or_else(|| image_urls.first().cloned())
        .unwrap_or_default()
}

fn pixel_locked_composite_error_message(error: &ImageCompositeError) -> &'static str {
    match error.code() {
        "mask_size_mismatch" => {
            "Pixel-locked redraw failed because the mask size does not match the source image."
        }
        "image_decode_failed" => {
            "Pixel-locked redraw result could not be decoded. Please try again."
        }
        "edited_size_mismatch" => {
            "Pixel-locked redraw result size is invalid. Please try again or switch models."
        }
        _ => "Pixel-locked redraw composite failed. Please try again.",
    }
}

fn apply_metadata_value(image: &mut DesktopGeneratedImage, metadata: Value) {
    if !metadata.is_object() {
        image.metadata = Some(metadata);
        return;
    }

    let mut existing = image.metadata.take().unwrap_or_else(|| json!({}));
    if !existing.is_object() {
        existing = json!({});
    }
    if let (Some(target), Some(source)) = (existing.as_object_mut(), metadata.as_object()) {
        for (key, value) in source {
            target.insert(key.clone(), value.clone());
        }
    }
    image.metadata = Some(existing);
}

async fn apply_pixel_locked_redraw_composite(
    input: &DesktopAiImageInput,
    image_urls: &[String],
    composite_mask_data_url: &str,
    profile: RedrawCompositeProfile,
    profile_reason: &str,
    mut result: DesktopAiImageResult,
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    if !result.ok {
        return result;
    }

    let source_image_url = pixel_lock_source_image_url(input, image_urls);
    if source_image_url.is_empty() {
        return failure("Pixel-locked redraw requires a source image.");
    }

    let client = match http_client() {
        Ok(client) => client,
        Err(result) => return result,
    };
    let original_bytes =
        match read_image_bytes_from_url(&client, &source_image_url, cancellation).await {
            Ok(bytes) => bytes,
            Err(result) => return result,
        };
    let mask_bytes = match parse_data_reference_image(composite_mask_data_url) {
        Ok(mask) => mask.bytes,
        Err(result) => return result,
    };

    for image in &mut result.images {
        let edited_bytes = match read_image_bytes_from_url(&client, &image.url, cancellation).await
        {
            Ok(bytes) => bytes,
            Err(result) => return result,
        };
        let composite =
            match compose_inpaint_result(&original_bytes, &edited_bytes, &mask_bytes, profile) {
                Ok(composite) => composite,
                Err(error) => return failure(pixel_locked_composite_error_message(&error)),
            };
        image.url = image_bytes_to_data_url(&composite.bytes, composite.mime_type);
        let mut metadata = composite.metadata;
        if let Some(object) = metadata.as_object_mut() {
            object.insert(
                "redrawCompositeProfileReason".to_string(),
                json!(profile_reason),
            );
            object.insert("redrawProcessMode".to_string(), json!("auto"));
            object.insert("lockUnmaskedPixels".to_string(), json!(true));
        }
        apply_metadata_value(image, metadata);
    }

    result
}

async fn post_json(
    config: &RuntimeConfig,
    path: &str,
    body: Value,
    cancellation: &ImageRequestCancellation,
) -> Result<Value, DesktopAiImageResult> {
    let client = http_client()?;
    let response = await_cancellable_request(
        client
            .post(endpoint(&config.base_url, path))
            .header(
                reqwest::header::AUTHORIZATION,
                format!("Bearer {}", config.api_key),
            )
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(body.to_string())
            .send(),
        cancellation,
        "Image generation provider request timed out.",
        "Image generation provider request failed.",
    )
    .await?;
    let status = response.status();
    let is_success = status.is_success();
    let text = await_cancellable_request(
        response.text(),
        cancellation,
        "Image generation provider response timed out.",
        "Image generation provider response could not be read.",
    )
    .await?;
    let payload: Value = match serde_json::from_str(&text) {
        Ok(payload) => payload,
        Err(_) if !is_success => {
            return Err(failure(&provider_non_json_error_message(status.as_u16())));
        }
        Err(_) => return Err(failure("Image generation provider returned invalid JSON.")),
    };

    if !is_success {
        return Err(failure(&provider_json_error_message(
            status.as_u16(),
            &payload,
        )));
    }

    Ok(payload)
}

async fn get_json(
    config: &RuntimeConfig,
    path: &str,
    cancellation: &ImageRequestCancellation,
) -> Result<Value, DesktopAiImageResult> {
    let client = http_client()?;
    let response = await_cancellable_request(
        client
            .get(endpoint(&config.base_url, path))
            .header(
                reqwest::header::AUTHORIZATION,
                format!("Bearer {}", config.api_key),
            )
            .header(reqwest::header::ACCEPT, "application/json")
            .send(),
        cancellation,
        "Image generation provider request timed out.",
        "Image generation provider request failed.",
    )
    .await?;
    let status = response.status();
    let is_success = status.is_success();
    let text = await_cancellable_request(
        response.text(),
        cancellation,
        "Image generation provider response timed out.",
        "Image generation provider response could not be read.",
    )
    .await?;
    let payload: Value = match serde_json::from_str(&text) {
        Ok(payload) => payload,
        Err(_) if !is_success => {
            return Err(failure(&provider_non_json_error_message(status.as_u16())));
        }
        Err(_) => return Err(failure("Image generation provider returned invalid JSON.")),
    };

    if !is_success {
        return Err(failure(&provider_json_error_message(
            status.as_u16(),
            &payload,
        )));
    }

    Ok(payload)
}

async fn post_multipart(
    client: &reqwest::Client,
    config: &RuntimeConfig,
    path: &str,
    form: reqwest::multipart::Form,
    cancellation: &ImageRequestCancellation,
) -> Result<Value, DesktopAiImageResult> {
    let response = await_cancellable_request(
        client
            .post(endpoint(&config.base_url, path))
            .header(
                reqwest::header::AUTHORIZATION,
                format!("Bearer {}", config.api_key),
            )
            .multipart(form)
            .send(),
        cancellation,
        "Image generation provider request timed out.",
        "Image generation provider request failed.",
    )
    .await?;
    let status = response.status();
    let is_success = status.is_success();
    let text = await_cancellable_request(
        response.text(),
        cancellation,
        "Image generation provider response timed out.",
        "Image generation provider response could not be read.",
    )
    .await?;
    let payload: Value = match serde_json::from_str(&text) {
        Ok(payload) => payload,
        Err(_) if !is_success => {
            return Err(failure(&provider_non_json_error_message(status.as_u16())));
        }
        Err(_) => return Err(failure("Image generation provider returned invalid JSON.")),
    };

    if !is_success {
        return Err(failure(&provider_json_error_message(
            status.as_u16(),
            &payload,
        )));
    }

    Ok(payload)
}

async fn generate_with_edit_endpoint(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    layout: ImageLayout,
    image_urls: &[String],
    mask_data_url: Option<&str>,
    prompt: &str,
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    let mut request_input = input.clone();
    let mut retried = false;
    loop {
        let client = match http_client() {
            Ok(client) => client,
            Err(result) => return result,
        };
        let edit_size = match normalize_custom_edit_size(&request_input) {
            Ok(Some(size)) => size,
            Ok(None) => layout.size.clone(),
            Err(result) => return result,
        };
        let mut form = reqwest::multipart::Form::new()
            .text("model", config.model_id.clone())
            .text("prompt", prompt.trim().to_string())
            .text("size", edit_size);
        if image_model_profile(config).supports_quality {
            form = form.text(
                "quality",
                normalize_quality(request_input.quality.as_ref()).to_string(),
            );
        }
        form = form.text("n", count_for(&request_input).to_string());

        for (index, image_url) in image_urls.iter().enumerate() {
            let image_part =
                match reference_image_part(&client, image_url, index, cancellation).await {
                    Ok(part) => part,
                    Err(result) => return result,
                };
            form = form.part("image", image_part);
        }
        if let Some(mask_data_url) = mask_data_url {
            let mask_part = match mask_image_part(mask_data_url) {
                Ok(part) => part,
                Err(result) => return result,
            };
            form = form.part("mask", mask_part);
        }

        let payload =
            match post_multipart(&client, config, "/v1/images/edits", form, cancellation).await {
                Ok(payload) => payload,
                Err(result) => {
                    if !retried && should_retry_with_high_quality(&request_input, config, &result) {
                        request_input = with_high_quality(&request_input);
                        retried = true;
                        continue;
                    }
                    return result;
                }
            };
        let images = extract_images_payload(&payload);
        if images.is_empty() {
            return failure("Image generation provider returned no usable image.");
        }

        return success(images);
    }
}

async fn generate_with_chat_endpoint(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    layout: ImageLayout,
    image_urls: &[String],
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    let mut request_input = input.clone();
    let mut retried = false;
    loop {
        let Some((width, height)) = parse_size_pair(&layout.size) else {
            return failure("Image layout size is invalid.");
        };
        let mut content = vec![json!({
            "type": "text",
            "text": prompt_with_layout_instruction(&request_input.prompt, &layout),
        })];
        for image_url in image_urls {
            content.push(json!({
                "type": "image_url",
                "image_url": {
                    "url": image_url,
                },
            }));
        }

        let body = json!({
            "model": config.model_id,
            "messages": [
                {
                    "role": "user",
                    "content": content
                }
            ],
            "n": count_for(&request_input),
            "size": layout.size.clone(),
            "width": width,
            "height": height,
            "image_size_pixels": layout.size.clone(),
            "imageSizePixels": {
                "width": width,
                "height": height
            },
            "aspect_ratio": layout.ratio,
            "ratio": layout.ratio,
            "aspectRatio": layout.ratio,
            "resolution": layout.resolution.to_lowercase(),
            "resolution_label": layout.resolution,
            "image_size": layout.resolution,
            "imageSize": layout.resolution,
        });
        let mut body = body;
        if image_model_profile(config).supports_quality {
            body["quality"] = json!(normalize_quality(request_input.quality.as_ref()));
        }
        let payload = match post_json(config, "/v1/chat/completions", body, cancellation).await {
            Ok(payload) => payload,
            Err(result) => {
                if !retried && should_retry_with_high_quality(&request_input, config, &result) {
                    request_input = with_high_quality(&request_input);
                    retried = true;
                    continue;
                }
                return result;
            }
        };
        let images = extract_chat_images(&payload);
        if images.is_empty() {
            return failure("Image generation provider returned no usable image.");
        }

        return success(images);
    }
}

async fn generate_with_reference_image_protocol(
    input: &DesktopAiImageInput,
    config: &RuntimeConfig,
    layout: ImageLayout,
    image_urls: &[String],
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    if config.protocol == "grsai_nano_banana" {
        generate_with_grsai_nano_banana_endpoint(input, config, layout, image_urls, cancellation)
            .await
    } else {
        generate_with_chat_endpoint(input, config, layout, image_urls, cancellation).await
    }
}

async fn run_image_generation(
    input: DesktopAiImageInput,
    cancellation: &ImageRequestCancellation,
) -> DesktopAiImageResult {
    if input.prompt.trim().is_empty() {
        return failure("Prompt is required.");
    }
    if input.prompt.len() > MAX_PROMPT_CHARS {
        return failure("Prompt is too long.");
    }

    let config = match resolve_settings_runtime_config(&input) {
        Ok(config) => config,
        Err(message) => return failure(&message),
    };
    if config.protocol == "gemini" && is_official_google_gemini_base_url(&config.base_url) {
        return failure("Official Gemini image generation is not migrated to desktop yet.");
    }

    let layout = layout_for(&input, &config);
    let image_urls = normalized_reference_image_urls(&input);
    let mask_data_url = normalized_mask_data_url(&input);
    if let Some(mask_data_url) = mask_data_url.as_deref() {
        if image_urls.is_empty() {
            return failure("Desktop redraw requires a source image.");
        }
        if let Err(result) = validate_reference_image_urls(&image_urls) {
            return result;
        }
        if let Err(result) = validate_mask_data_url(mask_data_url) {
            return result;
        }
        let use_native_mask_edit = should_use_native_mask_edit(&config);
        let reference_mask_guide_data_url = if use_native_mask_edit {
            None
        } else {
            match create_reference_mask_guide_data_url(mask_data_url) {
                Ok(data_url) => Some(data_url),
                Err(result) => return result,
            }
        };
        let prompt = if use_native_mask_edit {
            build_image_edit_prompt(&input.prompt)
        } else {
            build_reference_image_edit_prompt(&input.prompt, true)
        };
        let mut provider_input = input.clone();
        provider_input.prompt = prompt.clone();
        let pixel_locked_redraw =
            has_pixel_locked_redraw_intent(&input) || !is_manual_redraw(&input);
        if pixel_locked_redraw {
            let (profile, profile_reason) = select_redraw_composite_profile(&input.prompt);
            let result = if use_native_mask_edit {
                let provider_mask_data_url =
                    match create_provider_mask_data_url(mask_data_url, profile) {
                        Ok(data_url) => data_url,
                        Err(result) => return result,
                    };
                generate_with_edit_endpoint(
                    &input,
                    &config,
                    layout,
                    &image_urls,
                    Some(&provider_mask_data_url),
                    &prompt,
                    cancellation,
                )
                .await
            } else {
                let mut reference_image_urls = image_urls.clone();
                reference_image_urls.push(
                    reference_mask_guide_data_url
                        .as_deref()
                        .unwrap_or(mask_data_url)
                        .to_string(),
                );
                generate_with_reference_image_protocol(
                    &provider_input,
                    &config,
                    layout,
                    &reference_image_urls,
                    cancellation,
                )
                .await
            };

            return apply_pixel_locked_redraw_composite(
                &input,
                &image_urls,
                mask_data_url,
                profile,
                profile_reason,
                result,
                cancellation,
            )
            .await;
        }

        let result = if use_native_mask_edit {
            generate_with_edit_endpoint(
                &input,
                &config,
                layout,
                &image_urls,
                Some(mask_data_url),
                &prompt,
                cancellation,
            )
            .await
        } else {
            let mut reference_image_urls = image_urls.clone();
            reference_image_urls.push(
                reference_mask_guide_data_url
                    .as_deref()
                    .unwrap_or(mask_data_url)
                    .to_string(),
            );
            generate_with_reference_image_protocol(
                &provider_input,
                &config,
                layout,
                &reference_image_urls,
                cancellation,
            )
            .await
        };
        return with_manual_redraw_metadata(result);
    }

    if !image_urls.is_empty() {
        if let Err(result) = validate_reference_image_urls(&image_urls) {
            return result;
        }
        if config.protocol == "grsai_nano_banana" {
            return generate_with_grsai_nano_banana_endpoint(
                &input,
                &config,
                layout,
                &image_urls,
                cancellation,
            )
            .await;
        }
        if should_use_image_edit_endpoint(&config.model_id)
            && !should_use_chat_image_payload(&config)
        {
            return generate_with_edit_endpoint(
                &input,
                &config,
                layout,
                &image_urls,
                None,
                &input.prompt,
                cancellation,
            )
            .await;
        }

        return generate_with_chat_endpoint(&input, &config, layout, &image_urls, cancellation)
            .await;
    }

    if config.protocol == "grsai_nano_banana" {
        generate_with_grsai_nano_banana_endpoint(&input, &config, layout, &[], cancellation).await
    } else if should_use_chat_image_payload(&config) {
        generate_with_chat_endpoint(&input, &config, layout, &[], cancellation).await
    } else {
        generate_with_images_endpoint(&input, &config, layout, cancellation).await
    }
}

pub fn run_desktop_ai_image_blocking(
    input: DesktopAiImageInput,
) -> Result<DesktopAiImageResult, String> {
    Ok(tauri::async_runtime::block_on(run_image_generation(
        input,
        &ImageRequestCancellation::default(),
    )))
}

#[tauri::command]
pub async fn run_desktop_ai_image(
    input: DesktopAiImageInput,
    request_id: Option<String>,
) -> Result<DesktopAiImageResult, String> {
    let guard = register_image_request(request_id);
    Ok(run_image_generation(input, &guard.cancellation).await)
}

#[tauri::command]
pub fn cancel_desktop_ai_image(request_id: String) -> bool {
    let request_id = request_id.trim();
    if request_id.is_empty() || request_id.len() > MAX_IMAGE_REQUEST_ID_CHARS {
        return false;
    }
    let Ok(requests) = active_image_requests().lock() else {
        return false;
    };
    let Some(cancellation) = requests.get(request_id) else {
        return false;
    };
    ImageRequestCancellation {
        cancelled: cancellation.clone(),
    }
    .cancel();
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::ffi::OsString;
    use std::fs;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::path::PathBuf;
    use std::sync::{mpsc, Mutex};
    use std::thread;
    use std::time::Instant;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
        comfly_base_url: Option<OsString>,
        comfly_api_key: Option<OsString>,
        comfly_image_model: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-ai-image-{name}-{}-{}",
                std::process::id(),
                storage::now_stamp()
            ));
            let appdata = env::var_os("APPDATA");
            let localappdata = env::var_os("LOCALAPPDATA");
            let comfly_base_url = env::var_os("COMFLY_API_BASE_URL");
            let comfly_api_key = env::var_os("COMFLY_API_KEY");
            let comfly_image_model = env::var_os("COMFLY_IMAGE_MODEL");

            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("create isolated APPDATA root");
            env::set_var("APPDATA", &root);
            env::remove_var("LOCALAPPDATA");
            env::remove_var("COMFLY_API_BASE_URL");
            env::remove_var("COMFLY_API_KEY");
            env::remove_var("COMFLY_IMAGE_MODEL");

            Self {
                root,
                appdata,
                localappdata,
                comfly_base_url,
                comfly_api_key,
                comfly_image_model,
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
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn write_settings(value: Value) {
        let path = settings_file_path().expect("settings path");
        storage::write_json_file(&path, &value).expect("write settings");
    }

    fn read_http_request(stream: &mut TcpStream) -> String {
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .expect("set test request read timeout");
        let mut request = Vec::new();
        let mut buffer = [0; 8192];
        loop {
            let size = stream.read(&mut buffer).expect("read test request");
            if size == 0 {
                break;
            }
            request.extend_from_slice(&buffer[..size]);
            let Some(header_end) = request.windows(4).position(|value| value == b"\r\n\r\n") else {
                continue;
            };
            let headers = String::from_utf8_lossy(&request[..header_end]);
            let content_length = headers.lines().find_map(|line| {
                let (name, value) = line.split_once(':')?;
                if !name.trim().eq_ignore_ascii_case("content-length") {
                    return None;
                }
                value.trim().parse::<usize>().ok()
            });
            if content_length.is_none_or(|length| request.len() >= header_end + 4 + length) {
                break;
            }
        }
        String::from_utf8_lossy(&request).to_string()
    }

    fn spawn_server(status: u16, body: impl Into<String>) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local test server");
        let address = listener.local_addr().expect("local test server address");
        let body = body.into();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept test request");
            let request = read_http_request(&mut stream);
            let response = format!(
                "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream
                .write_all(response.as_bytes())
                .expect("write test response");
            request
        });
        (format!("http://{address}"), handle)
    }

    fn spawn_server_sequence(
        responses: Vec<(u16, String)>,
    ) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local test server");
        let address = listener.local_addr().expect("local test server address");
        let handle = thread::spawn(move || {
            let mut requests = Vec::new();
            for (status, body) in responses {
                let (mut stream, _) = listener.accept().expect("accept test request");
                requests.push(read_http_request(&mut stream));
                let response = format!(
                    "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                stream
                    .write_all(response.as_bytes())
                    .expect("write test response");
            }
            requests
        });
        (format!("http://{address}"), handle)
    }

    fn spawn_hanging_server() -> (String, mpsc::Receiver<()>, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind hanging test server");
        let address = listener.local_addr().expect("hanging test server address");
        let (accepted_tx, accepted_rx) = mpsc::channel();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept hanging test request");
            let _ = read_http_request(&mut stream);
            accepted_tx
                .send(())
                .expect("signal hanging request accepted");
            thread::sleep(Duration::from_secs(2));
        });
        (format!("http://{address}"), accepted_rx, handle)
    }

    fn png_data_url(width: u32, height: u32, mut pixel: impl FnMut(u32, u32) -> [u8; 4]) -> String {
        let mut data = Vec::with_capacity(width as usize * height as usize * 4);
        for y in 0..height {
            for x in 0..width {
                data.extend_from_slice(&pixel(x, y));
            }
        }
        let image = image::RgbaImage::from_raw(width, height, data).expect("test rgba image");
        let mut cursor = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut cursor, image::ImageFormat::Png)
            .expect("encode test png");
        image_bytes_to_data_url(&cursor.into_inner(), "image/png")
    }

    fn input(model: &str) -> DesktopAiImageInput {
        DesktopAiImageInput {
            prompt: "A clean product poster".to_string(),
            ratio: Some("1:1".to_string()),
            resolution: Some("1K".to_string()),
            quality: Some("high".to_string()),
            count: Some(1),
            image_urls: Some(Vec::new()),
            mask_data_url: None,
            redraw_process_mode: None,
            lock_unmasked_pixels: None,
            pixel_lock_source_image_url: None,
            edit_size: None,
            model: Some(model.to_string()),
            provider_id: None,
            model_config_id: None,
        }
    }

    #[test]
    fn openai_profile_2k_size_matches_web_route() {
        for (ratio, expected_size) in [
            ("1:1", "2048x2048"),
            ("4:3", "2048x2048"),
            ("3:4", "2048x2048"),
            ("16:9", "2048x2048"),
            ("9:16", "2048x2048"),
            ("21:9", "2048x2048"),
            ("9:21", "2048x2048"),
        ] {
            assert_eq!(size_for(ratio, "2K", ImageSizeTable::Default), expected_size);
        }
    }

    #[test]
    fn reference_profile_sizes_match_web_route() {
        for (resolution, ratio, expected_size) in [
            ("1K", "3:4", "896x1200"),
            ("1K", "16:9", "1376x768"),
            ("2K", "4:5", "1856x2304"),
            ("2K", "21:9", "3168x1344"),
            ("4K", "1:1", "4096x4096"),
            ("4K", "4:3", "4800x3584"),
        ] {
            assert_eq!(size_for(ratio, resolution, ImageSizeTable::Reference), expected_size);
        }
    }

    #[test]
    fn grsai_gpt_image_profile_sizes_match_provider_docs() {
        for (resolution, ratio, expected_size) in [
            ("1K", "16:9", "1280x720"),
            ("2K", "16:9", "2048x1152"),
            ("2K", "3:4", "1728x2304"),
            ("4K", "1:1", "2880x2880"),
            ("4K", "21:9", "3840x1648"),
        ] {
            assert_eq!(size_for(ratio, resolution, ImageSizeTable::GrsaiGptImage), expected_size);
        }
    }

    #[test]
    fn grsai_gpt_image_pixel_size_family_sends_pixel_aspect_ratio_for_2k_and_4k() {
        let config = RuntimeConfig {
            protocol: "grsai_nano_banana".to_string(),
            model_id: "gpt-image-2.5-sunburst".to_string(),
            image_profile_id: None,
            image_size_overrides: None,
            base_url: "https://example.test".to_string(),
            api_key: "secret".to_string(),
        };

        for (ratio, resolution, expected) in [
            ("1:1", "1K", "1024x1024"),
            ("1:1", "2K", "2048x2048"),
            ("1:1", "4K", "2880x2880"),
            ("16:9", "4K", "3840x2160"),
            ("3:4", "2K", "1728x2304"),
        ] {
            let mut request_input = input("gpt-image-2.5-sunburst");
            request_input.ratio = Some(ratio.to_string());
            request_input.resolution = Some(resolution.to_string());
            let layout = layout_for(&request_input, &config);

            assert_eq!(
                grsai_gpt_image_aspect_ratio(&config.model_id, &layout),
                expected
            );
        }

        let mut flare_input = input("gpt-image-2.5-flare");
        flare_input.ratio = Some("16:9".to_string());
        flare_input.resolution = Some("4K".to_string());
        let flare_layout = layout_for(&flare_input, &config);
        assert_eq!(
            grsai_gpt_image_aspect_ratio("gpt-image-2.5-flare", &flare_layout),
            "3840x2160"
        );

        let mut plain_input = input("gpt-image-2.5");
        plain_input.ratio = Some("16:9".to_string());
        plain_input.resolution = Some("4K".to_string());
        let plain_layout = layout_for(&plain_input, &config);
        assert_eq!(
            grsai_gpt_image_aspect_ratio("gpt-image-2.5", &plain_layout),
            "16:9"
        );
    }

    #[test]
    fn explicit_image_profile_overrides_model_name_inference() {
        let mut request_input = input("custom-image-model");
        request_input.ratio = Some("3:4".to_string());
        request_input.resolution = Some("1K".to_string());
        let config = RuntimeConfig {
            protocol: "openai".to_string(),
            model_id: "custom-image-model".to_string(),
            image_profile_id: Some("gemini_image_config".to_string()),
            image_size_overrides: None,
            base_url: "https://example.test".to_string(),
            api_key: "secret".to_string(),
        };

        let profile = image_model_profile(&config);
        let layout = layout_for(&request_input, &config);

        assert_eq!(profile.size_table, ImageSizeTable::Reference);
        assert!(!profile.supports_quality);
        assert_eq!(layout.size, "896x1200");
    }

    #[test]
    fn custom_image_size_override_takes_precedence_over_profile_table() {
        let mut request_input = input("custom-image-model");
        request_input.ratio = Some("3:4".to_string());
        request_input.resolution = Some("2K".to_string());
        let config = RuntimeConfig {
            protocol: "gemini".to_string(),
            model_id: "custom-image-model".to_string(),
            image_profile_id: Some("gemini_image_config".to_string()),
            image_size_overrides: Some(json!({
                "2K": {
                    "3:4": "1600x1700"
                }
            })),
            base_url: "https://example.test".to_string(),
            api_key: "secret".to_string(),
        };

        let layout = layout_for(&request_input, &config);

        assert_eq!(layout.size, "1600x1700");
    }

    #[test]
    fn cancels_in_flight_desktop_provider_request() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("cancel-in-flight");
        let (base_url, accepted_rx, server_handle) = spawn_hanging_server();
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "cancel-in-flight-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let request_id = "cancel-in-flight-request".to_string();
        let request_id_for_task = request_id.clone();
        let request_id_for_cancel = request_id.clone();
        let (result, cancel_elapsed) = tauri::async_runtime::block_on(async move {
            let task = tauri::async_runtime::spawn(run_desktop_ai_image(
                input("gpt-image-2"),
                Some(request_id_for_task),
            ));
            tauri::async_runtime::spawn_blocking(move || {
                accepted_rx
                    .recv_timeout(Duration::from_secs(3))
                    .expect("provider should receive cancellable request");
            })
            .await
            .expect("join provider accept wait");

            let cancel_started = Instant::now();
            assert!(cancel_desktop_ai_image(request_id_for_cancel));
            let result = task
                .await
                .expect("join cancellable image command")
                .expect("cancellable image command result");
            (result, cancel_started.elapsed())
        });

        assert!(!result.ok);
        assert_eq!(result.error.as_deref(), Some("Image generation cancelled."));
        assert!(
            cancel_elapsed < Duration::from_secs(1),
            "cancelled request should stop promptly, got {cancel_elapsed:?}"
        );
        assert!(!cancel_desktop_ai_image(request_id));
        server_handle.join().expect("join hanging test server");
    }

    #[test]
    fn posts_text_to_image_request_with_saved_global_settings() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("global-success");
        let (base_url, handle) = spawn_server(200, r#"{"data":[{"b64_json":"aW1hZ2U="}]}"#);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "image-secret"
            },
            "selectedModelIds": {
                "image": "image-gpt-image-2"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_ai_image_blocking(input("gpt-image-2")).expect("image result");
        let request = handle.join().expect("join image server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "data:image/png;base64,aW1hZ2U=");
        assert!(request.contains("POST /v1/images/generations HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer image-secret"));
        assert!(request.contains("\"model\":\"gpt-image-2\""));
        assert!(request.contains("\"size\":\"1024x1024\""));
        assert!(!request.contains("\"messages\""));
        assert!(request.contains("\"image_size\":\"1K\""));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("image-secret"));
    }

    #[test]
    fn prefers_base64_image_over_remote_url_when_both_are_returned() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("prefer-base64");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"data":[{"url":"https://example.test/generated.png","b64_json":"aW1hZ2U="}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "image-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_ai_image_blocking(input("gpt-image-2")).expect("image result");
        let _request = handle.join().expect("join image server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "data:image/png;base64,aW1hZ2U=");
    }

    #[test]
    fn retries_gpt_image_quality_compatibility_with_high() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("quality-retry");
        let (base_url, handle) = spawn_server_sequence(vec![
            (
                400,
                r#"{"error":{"message":"This model only supports quality=high."}}"#.to_string(),
            ),
            (200, r#"{"data":[{"b64_json":"aW1hZ2U="}]}"#.to_string()),
        ]);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "image-secret"
            },
            "selectedModelIds": {
                "image": "image-gpt-image-2"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("gpt-image-2");
        request_input.quality = Some("low".to_string());

        let result = run_desktop_ai_image_blocking(request_input).expect("image result");
        let requests = handle.join().expect("join image server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "data:image/png;base64,aW1hZ2U=");
        assert_eq!(requests.len(), 2);
        assert!(requests[0].contains("\"quality\":\"low\""));
        assert!(requests[1].contains("\"quality\":\"high\""));
    }

    #[test]
    fn provider_http_error_keeps_status_and_safe_hint() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("provider-http-error");
        let (base_url, handle) = spawn_server(524, r#"{"error":{"message":"openai_error"}}"#);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "image-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_ai_image_blocking(input("gpt-image-2")).expect("image result");
        let _request = handle.join().expect("join image server");
        let error = result.error.expect("provider error");

        assert!(!result.ok);
        assert!(error.contains("HTTP 524"));
        assert!(error.contains("openai_error"));
        assert!(error.contains("timed out"));
        assert!(!error.contains("image-secret"));
    }

    #[test]
    fn provider_non_json_http_error_keeps_status() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("provider-non-json-error");
        let (base_url, handle) = spawn_server(524, "<html>cloud timeout</html>");
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "image-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let result = run_desktop_ai_image_blocking(input("gpt-image-2")).expect("image result");
        let _request = handle.join().expect("join image server");
        let error = result.error.expect("provider error");

        assert!(!result.ok);
        assert!(error.contains("HTTP 524"));
        assert!(error.contains("timed out"));
        assert!(!error.contains("invalid JSON"));
        assert!(!error.contains("image-secret"));
    }

    #[test]
    fn chat_image_model_posts_chat_completion_payload() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("chat-image-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"choices":[{"message":{"images":[{"url":"https://example.test/generated.png"}]}}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "chat-image-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));

        let result =
            run_desktop_ai_image_blocking(input("nano banana pro")).expect("chat image result");
        let request = handle.join().expect("join chat image server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "https://example.test/generated.png");
        assert!(request.contains("POST /v1/chat/completions HTTP/1.1"));
        assert!(request.contains("\"model\":\"nano banana pro\""));
        assert!(request.contains("\"messages\""));
        assert!(!request.contains("\"quality\""));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer chat-image-secret"));
    }

    #[test]
    fn grsai_nano_banana_protocol_uses_native_generate_and_result_polling() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("grsai-native-success");
        let (base_url, handle) = spawn_server_sequence(vec![
            (
                200,
                r#"{"id":"grsai-task-1","status":"processing"}"#.to_string(),
            ),
            (
                200,
                r#"{"status":"succeeded","results":[{"url":"https://example.test/grsai-4k.png"}]}"#
                    .to_string(),
            ),
        ]);
        write_settings(json!({
            "global": {
                "baseUrl": "",
                "apiKey": ""
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [
                {
                    "id": "grsai-provider",
                    "enabled": true,
                    "baseUrl": base_url,
                    "protocol": "grsai_nano_banana",
                    "modelGroups": {
                        "chat": [],
                        "image": ["nano-banana-pro"],
                        "video": []
                    }
                }
            ],
            "providerCredentials": {
                "grsai-provider": {
                    "apiKey": "grsai-secret"
                }
            }
        }));
        let mut request_input = input("nano-banana-pro");
        request_input.provider_id = Some("grsai-provider".to_string());
        request_input.resolution = Some("4K".to_string());

        let result = run_desktop_ai_image_blocking(request_input).expect("grsai image result");
        let requests = handle.join().expect("join grsai image server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "https://example.test/grsai-4k.png");
        assert_eq!(requests.len(), 2);
        assert!(requests[0].contains("POST /v1/api/generate HTTP/1.1"));
        assert!(requests[1].contains("GET /v1/api/result?id=grsai-task-1 HTTP/1.1"));
        assert!(requests[0].contains("\"model\":\"nano-banana-pro\""));
        assert!(requests[0].contains("\"replyType\":\"json\""));
        assert!(requests[0].contains("\"aspectRatio\":\"1:1\""));
        assert!(requests[0].contains("\"imageSize\":\"4K\""));
        assert!(requests[0].contains("\"images\":[]"));
        assert!(!requests[0].contains("\"messages\""));
        assert!(!requests[0].contains("\"quality\""));
        assert!(!requests[0].contains("\"image_size_pixels\""));
        assert!(!requests[0].contains("\"size\""));
        assert!(requests[0]
            .to_lowercase()
            .contains("authorization: bearer grsai-secret"));
    }

    #[test]
    fn grsai_gpt_image_protocol_uses_pixel_aspect_ratio_without_image_size() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("grsai-gpt-image-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"status":"succeeded","results":[{"url":"https://example.test/grsai-gpt-image.png"}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": "",
                "apiKey": ""
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [
                {
                    "id": "grsai-provider",
                    "enabled": true,
                    "baseUrl": base_url,
                    "protocol": "grsai_nano_banana",
                    "modelGroups": {
                        "chat": [],
                        "image": ["gpt-image-2-vip"],
                        "video": []
                    }
                }
            ],
            "providerCredentials": {
                "grsai-provider": {
                    "apiKey": "grsai-secret"
                }
            }
        }));
        let mut request_input = input("gpt-image-2-vip");
        request_input.provider_id = Some("grsai-provider".to_string());
        request_input.ratio = Some("16:9".to_string());
        request_input.resolution = Some("2K".to_string());
        request_input.image_urls = Some(vec!["data:image/png;base64,ZmFrZQ==".to_string()]);

        let result = run_desktop_ai_image_blocking(request_input).expect("grsai gpt image result");
        let request = handle.join().expect("join grsai gpt image server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "https://example.test/grsai-gpt-image.png");
        assert!(request.contains("POST /v1/api/generate HTTP/1.1"));
        assert!(request.contains("\"model\":\"gpt-image-2-vip\""));
        assert!(request.contains("\"replyType\":\"json\""));
        assert!(request.contains("\"aspectRatio\":\"2048x1152\""));
        assert!(request.contains("\"images\":[\"data:image/png;base64,ZmFrZQ==\"]"));
        assert!(!request.contains("\"imageSize\""));
        assert!(!request.contains("\"messages\""));
        assert!(!request.contains("\"quality\""));
    }

    #[test]
    fn chat_image_parser_accepts_markdown_image_content() {
        let payload = json!({
            "choices": [
                {
                    "message": {
                        "content": "\n\n![image](https://example.test/generated-markdown.png)"
                    }
                }
            ]
        });

        let images = extract_chat_images(&payload);

        assert_eq!(images.len(), 1);
        assert_eq!(images[0].url, "https://example.test/generated-markdown.png");
    }

    #[test]
    fn chat_image_parser_accepts_nested_image_url_parts() {
        let payload = json!({
            "choices": [
                {
                    "message": {
                        "content": [
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": "https://example.test/generated-nested.png"
                                }
                            }
                        ]
                    }
                }
            ]
        });

        let images = extract_chat_images(&payload);

        assert_eq!(images.len(), 1);
        assert_eq!(images[0].url, "https://example.test/generated-nested.png");
    }

    #[test]
    fn provider_settings_use_provider_credentials() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("provider-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"data":[{"url":"https://example.test/provider-image.png"}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": "",
                "apiKey": ""
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [
                {
                    "id": "custom-image-provider",
                    "enabled": true,
                    "baseUrl": base_url,
                    "protocol": "openai",
                    "modelGroups": {
                        "chat": [],
                        "image": ["provider-image-model"],
                        "video": []
                    }
                }
            ],
            "providerCredentials": {
                "custom-image-provider": {
                    "apiKey": "provider-image-secret"
                }
            }
        }));
        let mut request_input = input("");
        request_input.provider_id = Some("custom-image-provider".to_string());
        request_input.model = None;

        let result = run_desktop_ai_image_blocking(request_input).expect("provider image result");
        let request = handle.join().expect("join provider image server");

        assert!(result.ok);
        assert_eq!(
            result.images[0].url,
            "https://example.test/provider-image.png"
        );
        assert!(request.contains("\"model\":\"provider-image-model\""));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer provider-image-secret"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("provider-image-secret"));
    }

    #[test]
    fn reference_images_use_edit_endpoint_for_gpt_image_model() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("reference-edit-success");
        let (base_url, handle) = spawn_server(200, r#"{"data":[{"b64_json":"ZWRpdA=="}]}"#);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "edit-image-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("gpt-image-2");
        request_input.image_urls = Some(vec!["data:image/png;base64,aW1hZ2U=".to_string()]);

        let result = run_desktop_ai_image_blocking(request_input).expect("reference edit result");
        let request = handle.join().expect("join reference edit server");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "data:image/png;base64,ZWRpdA==");
        assert!(request.contains("POST /v1/images/edits HTTP/1.1"));
        assert!(request
            .to_lowercase()
            .contains("content-type: multipart/form-data"));
        assert!(request.contains("name=\"image\""));
        assert!(!request.contains("name=\"image[]\""));
        assert!(request.contains("filename=\"reference-1.png\""));
        assert!(request.contains("name=\"model\""));
        assert!(request.contains("gpt-image-2"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer edit-image-secret"));
    }

    #[test]
    fn reference_images_use_chat_payload_for_chat_image_model() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("reference-chat-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"choices":[{"message":{"images":[{"url":"https://example.test/reference-generated.png"}]}}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "reference-chat-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("nano banana pro");
        request_input.image_urls = Some(vec!["https://example.test/reference.png".to_string()]);

        let result = run_desktop_ai_image_blocking(request_input).expect("reference chat result");
        let request = handle.join().expect("join reference chat server");

        assert!(result.ok);
        assert_eq!(
            result.images[0].url,
            "https://example.test/reference-generated.png"
        );
        assert!(request.contains("POST /v1/chat/completions HTTP/1.1"));
        assert!(request.contains("\"type\":\"image_url\""));
        assert!(request.contains("\"url\":\"https://example.test/reference.png\""));
        assert!(!request.contains("\"quality\""));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer reference-chat-secret"));
        assert!(!request.contains("image[]"));
    }

    #[test]
    fn manual_redraw_posts_edit_endpoint_with_mask() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("manual-redraw-success");
        let (base_url, handle) = spawn_server(200, r#"{"data":[{"b64_json":"cmVkcmF3"}]}"#);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "manual-redraw-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("gpt-image-2");
        request_input.prompt = "Repair the logo".to_string();
        request_input.image_urls = Some(vec!["data:image/png;base64,c291cmNl".to_string()]);
        request_input.mask_data_url = Some("data:image/png;base64,bWFzaw==".to_string());
        request_input.redraw_process_mode = Some("manual".to_string());
        request_input.lock_unmasked_pixels = Some(false);

        let result = run_desktop_ai_image_blocking(request_input).expect("manual redraw result");
        let request = handle.join().expect("join manual redraw server");
        let serialized_result = serde_json::to_string(&result).expect("serialize result");

        assert!(result.ok);
        assert_eq!(result.images[0].url, "data:image/png;base64,cmVkcmF3");
        assert!(request.contains("POST /v1/images/edits HTTP/1.1"));
        assert!(request.contains("name=\"image\""));
        assert!(!request.contains("name=\"image[]\""));
        assert!(request.contains("name=\"mask\""));
        assert!(request.contains("filename=\"mask.png\""));
        assert!(request.contains("Edit only the selected masked area"));
        assert!(request.contains("Repair the logo"));
        assert!(request
            .to_lowercase()
            .contains("authorization: bearer manual-redraw-secret"));
        assert!(serialized_result.contains("\"redrawProcessMode\":\"manual\""));
        assert!(serialized_result.contains("\"savedImageKind\":\"raw_edit\""));
        assert!(serialized_result.contains("\"usedEditedRawResult\":true"));
    }

    #[test]
    fn manual_redraw_uses_reference_image_protocol_for_banana_model() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("manual-redraw-banana-success");
        let (base_url, handle) = spawn_server(
            200,
            r#"{"choices":[{"message":{"images":[{"url":"https://example.test/banana-redraw.png"}]}}]}"#,
        );
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "manual-redraw-banana-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("nano banana pro");
        request_input.prompt = "Replace the bottle cap with a red one".to_string();
        request_input.image_urls = Some(vec!["https://example.test/source.png".to_string()]);
        request_input.mask_data_url = Some(png_data_url(4, 4, |_x, _y| [0, 0, 0, 255]));
        request_input.redraw_process_mode = Some("manual".to_string());
        request_input.lock_unmasked_pixels = Some(false);

        let result =
            run_desktop_ai_image_blocking(request_input).expect("manual banana redraw result");
        let request = handle.join().expect("join manual banana redraw server");
        let serialized_result = serde_json::to_string(&result).expect("serialize result");

        assert!(result.ok);
        assert_eq!(
            result.images[0].url,
            "https://example.test/banana-redraw.png"
        );
        assert!(request.contains("POST /v1/chat/completions HTTP/1.1"));
        assert!(request.contains("\"type\":\"image_url\""));
        assert!(!request.contains("name=\"mask\""));
        assert!(request.contains("Two reference images are provided"));
        assert!(request.contains("magenta area is the selected editable area"));
        assert_eq!(request.matches("\"type\":\"image_url\"").count(), 2);
        assert!(request.contains("Replace the bottle cap with a red one"));
        assert!(serialized_result.contains("\"redrawProcessMode\":\"manual\""));
        assert!(serialized_result.contains("\"savedImageKind\":\"raw_edit\""));
    }

    #[test]
    fn pixel_locked_redraw_composites_banana_reference_result() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("pixel-locked-redraw-banana-success");
        let source_image = png_data_url(32, 32, |_x, _y| [0, 0, 0, 255]);
        let mask_image = png_data_url(32, 32, |x, y| {
            if (8..24).contains(&x) && (8..24).contains(&y) {
                [0, 0, 0, 0]
            } else {
                [0, 0, 0, 255]
            }
        });
        let edited_image = png_data_url(32, 32, |_x, _y| [255, 255, 255, 255]);
        let response = json!({
            "choices": [{
                "message": {
                    "images": [{ "url": edited_image }]
                }
            }]
        })
        .to_string();
        let (base_url, handle) = spawn_server(200, response);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "pixel-lock-banana-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("nano banana pro");
        request_input.prompt = "Repair the selected area".to_string();
        request_input.image_urls = Some(vec![source_image.clone()]);
        request_input.mask_data_url = Some(mask_image);
        request_input.redraw_process_mode = Some("auto".to_string());
        request_input.lock_unmasked_pixels = Some(true);
        request_input.pixel_lock_source_image_url = Some(source_image);

        let result = run_desktop_ai_image_blocking(request_input)
            .expect("pixel-locked banana redraw result");
        let request = handle
            .join()
            .expect("join pixel-locked banana redraw server");
        let serialized_result = serde_json::to_string(&result).expect("serialize result");
        let composite_image =
            parse_data_reference_image(&result.images[0].url).expect("parse composite result");
        let decoded = image::load_from_memory(&composite_image.bytes)
            .expect("decode composite result")
            .to_rgba8();

        assert!(result.ok);
        assert!(request.contains("POST /v1/chat/completions HTTP/1.1"));
        assert!(!request.contains("name=\"mask\""));
        assert_eq!(decoded.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert!(decoded.get_pixel(16, 16).0[0] > 200);
        assert!(serialized_result.contains("\"composeMode\":\"pixel_locked\""));
        assert!(serialized_result.contains("\"savedImageKind\":\"composite\""));
    }

    #[test]
    fn pixel_locked_redraw_posts_provider_mask_and_composites_result() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("pixel-locked-redraw-success");
        let source_image = png_data_url(32, 32, |_x, _y| [0, 0, 0, 255]);
        let mask_image = png_data_url(32, 32, |x, y| {
            if (8..24).contains(&x) && (8..24).contains(&y) {
                [0, 0, 0, 0]
            } else {
                [0, 0, 0, 255]
            }
        });
        let edited_image = png_data_url(32, 32, |_x, _y| [255, 255, 255, 255]);
        let edited_payload = edited_image
            .strip_prefix("data:image/png;base64,")
            .expect("edited test data url")
            .to_string();
        let response_body = format!(r#"{{"data":[{{"b64_json":"{}"}}]}}"#, edited_payload);
        let (base_url, handle) = spawn_server(200, response_body);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "pixel-lock-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("gpt-image-2");
        request_input.prompt = "Repair the selected area".to_string();
        request_input.image_urls = Some(vec![source_image.clone()]);
        request_input.mask_data_url = Some(mask_image);
        request_input.redraw_process_mode = Some("auto".to_string());
        request_input.lock_unmasked_pixels = Some(true);
        request_input.pixel_lock_source_image_url = Some(source_image);

        let result =
            run_desktop_ai_image_blocking(request_input).expect("pixel-locked redraw result");
        let request = handle.join().expect("join pixel-locked redraw server");
        let serialized_result = serde_json::to_string(&result).expect("serialize result");
        let composite_image =
            parse_data_reference_image(&result.images[0].url).expect("parse composite result");
        let decoded = image::load_from_memory(&composite_image.bytes)
            .expect("decode composite result")
            .to_rgba8();

        assert!(result.ok);
        assert!(result.images[0].url.starts_with("data:image/png;base64,"));
        assert_ne!(result.images[0].url, edited_image);
        assert_eq!(decoded.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert!(decoded.get_pixel(16, 16).0[0] > 200);
        assert!(request.contains("POST /v1/images/edits HTTP/1.1"));
        assert!(request.contains("name=\"mask\""));
        assert!(request.contains("filename=\"mask.png\""));
        assert!(serialized_result.contains("\"composeMode\":\"pixel_locked\""));
        assert!(serialized_result.contains("\"savedImageKind\":\"composite\""));
        assert!(serialized_result.contains("\"redrawProcessMode\":\"auto\""));
        assert!(serialized_result.contains("\"lockUnmaskedPixels\":true"));
        assert!(serialized_result.contains("\"redrawCompositeProfile\":\"precision\""));
        assert!(!serialized_result.contains("pixel-lock-secret"));
    }

    #[test]
    fn custom_edit_size_overrides_edit_endpoint_size() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("custom-edit-size");
        let (base_url, handle) = spawn_server(200, r#"{"data":[{"b64_json":"ZWRpdA=="}]}"#);
        write_settings(json!({
            "global": {
                "baseUrl": base_url,
                "apiKey": "custom-edit-size-secret"
            },
            "models": {
                "chat": {},
                "image": {},
                "video": {}
            },
            "providers": [],
            "providerCredentials": {}
        }));
        let mut request_input = input("gpt-image-2");
        request_input.image_urls = Some(vec!["data:image/png;base64,aW1hZ2U=".to_string()]);
        request_input.mask_data_url = Some("data:image/png;base64,bWFzaw==".to_string());
        request_input.redraw_process_mode = Some("manual".to_string());
        request_input.lock_unmasked_pixels = Some(false);
        request_input.edit_size = Some("128x112".to_string());

        let result = run_desktop_ai_image_blocking(request_input).expect("custom edit size result");
        let request = handle.join().expect("join custom edit size server");

        assert!(result.ok);
        assert!(request.contains("POST /v1/images/edits HTTP/1.1"));
        assert!(request.contains("name=\"size\""));
        assert!(request.contains("128x112"));
        assert!(!serde_json::to_string(&result)
            .expect("serialize result")
            .contains("custom-edit-size-secret"));
    }

    #[test]
    fn missing_config_returns_public_failure() {
        let _lock = ENV_LOCK.lock().expect("lock isolated env mutation");
        let _env = EnvGuard::new("missing-config");
        write_settings(json!({}));

        let result =
            run_desktop_ai_image_blocking(input("gpt-image-2")).expect("missing config result");

        assert!(!result.ok);
        assert_eq!(
            result.error.as_deref(),
            Some("Missing API base URL, API key, or image model ID.")
        );
    }
}
