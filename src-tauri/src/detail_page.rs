use crate::ai_image::{run_desktop_ai_image_blocking, DesktopAiImageInput};
use crate::assets::{store_desktop_asset_media_blocking, StoreDesktopImageSourceInput};
use base64::Engine as _;
use image::{
    imageops::FilterType, DynamicImage, GenericImage, GenericImageView, ImageBuffer, Rgba,
};
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::time::Duration;

const MAX_DETAIL_PROMPT_CHARS: usize = 28_000;
const MAX_DETAIL_REFERENCE_IMAGES: usize = 4;
const MAX_STITCH_IMAGES: usize = 12;
const MAX_STITCH_INPUT_BYTES: usize = 64 * 1024 * 1024;
const MAX_STITCH_TOTAL_BYTES: usize = 256 * 1024 * 1024;
const MAX_STITCH_OUTPUT_PIXELS: u64 = 80_000_000;
const STITCH_IMAGE_FETCH_TIMEOUT_MS: u64 = 120_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDetailPageScreenInput {
    pub screen_index: u8,
    pub product_name: Option<String>,
    pub reference_images: Vec<String>,
    pub aspect_ratio: Option<String>,
    pub resolution: Option<String>,
    pub image_count: Option<u8>,
    pub language: Option<String>,
    pub product_desc: Option<String>,
    pub design_req: Option<String>,
    pub screen_title: Option<String>,
    pub screen_copy: Option<String>,
    pub model: Option<String>,
    pub provider_id: Option<String>,
    pub model_config_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDetailPageScreenResult {
    pub success: bool,
    pub screen_index: u8,
    pub screen_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLongImageStitchInput {
    pub image_urls: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLongImageStitchResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn text(value: Option<&String>) -> String {
    value.map(String::as_str).unwrap_or("").trim().to_string()
}

fn non_empty(value: Option<&String>, fallback: &str) -> String {
    let value = text(value);
    if value.is_empty() {
        fallback.to_string()
    } else {
        value
    }
}

fn screen_name(screen_index: u8) -> &'static str {
    match screen_index {
        1 => "首屏海报/母版",
        2 => "痛点/需求页",
        3 => "卖点拆解A",
        4 => "卖点拆解B",
        5 => "材质/成分/结构页",
        6 => "场景/人群/使用状态页",
        7 => "细节/质地/工艺页",
        8 => "对比页",
        9 => "使用方法/操作步骤页",
        10 => "适用说明/选择指南页",
        11 => "包装清单/到手展示页",
        12 => "信任背书页",
        13 => "收尾成交页",
        _ => "详情页",
    }
}

fn normalize_aspect_ratio(value: Option<&String>) -> String {
    match text(value).as_str() {
        "1:1" | "3:4" | "4:3" | "2:3" | "3:2" | "16:9" | "9:16" => text(value),
        _ => "3:4".to_string(),
    }
}

fn normalize_resolution(value: Option<&String>) -> String {
    match text(value).to_ascii_uppercase().as_str() {
        "1K" => "1K".to_string(),
        "2K" => "2K".to_string(),
        "4K" => "4K".to_string(),
        _ => "1K".to_string(),
    }
}

fn prompt_empty(screen_index: u8) -> Option<&'static str> {
    match screen_index {
        1 => Some(include_str!("../../tishici/空-1/1.txt")),
        2 => Some(include_str!("../../tishici/空-1/2.txt")),
        3 => Some(include_str!("../../tishici/空-1/3.txt")),
        4 => Some(include_str!("../../tishici/空-1/4.txt")),
        5 => Some(include_str!("../../tishici/空-1/5.txt")),
        6 => Some(include_str!("../../tishici/空-1/6.txt")),
        7 => Some(include_str!("../../tishici/空-1/7.txt")),
        8 => Some(include_str!("../../tishici/空-1/8.txt")),
        9 => Some(include_str!("../../tishici/空-1/9.txt")),
        10 => Some(include_str!("../../tishici/空-1/10.txt")),
        11 => Some(include_str!("../../tishici/空-1/11.txt")),
        12 => Some(include_str!("../../tishici/空-1/12.txt")),
        13 => Some(include_str!("../../tishici/空-1/13.txt")),
        _ => None,
    }
}

fn prompt_selling(screen_index: u8) -> Option<&'static str> {
    match screen_index {
        1 => Some(include_str!("../../tishici/有卖点/1.txt")),
        2 => Some(include_str!("../../tishici/有卖点/2.txt")),
        3 => Some(include_str!("../../tishici/有卖点/3.txt")),
        4 => Some(include_str!("../../tishici/有卖点/4.txt")),
        5 => Some(include_str!("../../tishici/有卖点/5.txt")),
        6 => Some(include_str!("../../tishici/有卖点/6.txt")),
        7 => Some(include_str!("../../tishici/有卖点/7.txt")),
        8 => Some(include_str!("../../tishici/有卖点/8.txt")),
        9 => Some(include_str!("../../tishici/有卖点/9.txt")),
        10 => Some(include_str!("../../tishici/有卖点/10.txt")),
        11 => Some(include_str!("../../tishici/有卖点/11.txt")),
        12 => Some(include_str!("../../tishici/有卖点/12.txt")),
        13 => Some(include_str!("../../tishici/有卖点/13.txt")),
        _ => None,
    }
}

fn prompt_design(screen_index: u8) -> Option<&'static str> {
    match screen_index {
        1 => Some(include_str!("../../tishici/有设计/1.txt")),
        2 => Some(include_str!("../../tishici/有设计/2.txt")),
        3 => Some(include_str!("../../tishici/有设计/3.txt")),
        4 => Some(include_str!("../../tishici/有设计/4.txt")),
        5 => Some(include_str!("../../tishici/有设计/5.txt")),
        6 => Some(include_str!("../../tishici/有设计/6.txt")),
        7 => Some(include_str!("../../tishici/有设计/7.txt")),
        8 => Some(include_str!("../../tishici/有设计/8.txt")),
        9 => Some(include_str!("../../tishici/有设计/9.txt")),
        10 => Some(include_str!("../../tishici/有设计/10.txt")),
        11 => Some(include_str!("../../tishici/有设计/11.txt")),
        12 => Some(include_str!("../../tishici/有设计/12.txt")),
        13 => Some(include_str!("../../tishici/有设计/13.txt")),
        _ => None,
    }
}

fn prompt_both(screen_index: u8) -> Option<&'static str> {
    match screen_index {
        1 => Some(include_str!("../../tishici/有-2/1.txt")),
        2 => Some(include_str!("../../tishici/有-2/2.txt")),
        3 => Some(include_str!("../../tishici/有-2/3.txt")),
        4 => Some(include_str!("../../tishici/有-2/4.txt")),
        5 => Some(include_str!("../../tishici/有-2/5.txt")),
        6 => Some(include_str!("../../tishici/有-2/6.txt")),
        7 => Some(include_str!("../../tishici/有-2/7.txt")),
        8 => Some(include_str!("../../tishici/有-2/8.txt")),
        9 => Some(include_str!("../../tishici/有-2/9.txt")),
        10 => Some(include_str!("../../tishici/有-2/10.txt")),
        11 => Some(include_str!("../../tishici/有-2/11.txt")),
        12 => Some(include_str!("../../tishici/有-2/12.txt")),
        13 => Some(include_str!("../../tishici/有-2/13.txt")),
        _ => None,
    }
}

// Tauri cannot read Next.js route files at runtime, so detail prompts are embedded at compile time.
fn prompt_template(
    screen_index: u8,
    has_selling_point: bool,
    has_design_req: bool,
) -> Option<&'static str> {
    match (has_selling_point, has_design_req) {
        (true, true) => prompt_both(screen_index),
        (true, false) => prompt_selling(screen_index),
        (false, true) => prompt_design(screen_index),
        (false, false) => prompt_empty(screen_index),
    }
}

fn replace_template_placeholders(
    template: &str,
    input: &DesktopDetailPageScreenInput,
    aspect_ratio: &str,
    resolution: &str,
    selling_point_text: &str,
    design_req: &str,
) -> String {
    let product_name = non_empty(input.product_name.as_ref(), "当前商品");
    let image_count = input.image_count.unwrap_or(13).to_string();
    let screen_index = input.screen_index.to_string();
    let design_text = if design_req.is_empty() {
        "无特殊要求"
    } else {
        design_req
    };
    let selling_text = if selling_point_text.is_empty() {
        text(input.screen_title.as_ref())
    } else {
        selling_point_text.to_string()
    };

    template
        .replace("[产品名称]", &product_name)
        .replace("{productName}", &product_name)
        .replace("{{图片比例}}", aspect_ratio)
        .replace("{{图片分辨率}}", resolution)
        .replace("{{图片数量}}", &image_count)
        .replace("{{当前屏号}}", &screen_index)
        .replace("{{设计风格}}", design_text)
        .replace("{{卖点A}}", &selling_text)
        .replace("{{卖点B}}", &selling_text)
}

fn compact_prompt(value: &str, max_chars: usize) -> String {
    let compact = value.split_whitespace().collect::<Vec<_>>().join(" ");
    compact.chars().take(max_chars).collect()
}

fn build_generation_prompt(input: &DesktopDetailPageScreenInput) -> Result<String, String> {
    if !(1..=13).contains(&input.screen_index) {
        return Err("screenIndex must be between 1 and 13.".to_string());
    }

    let screen_copy = text(input.screen_copy.as_ref());
    let product_desc = text(input.product_desc.as_ref());
    let design_req = text(input.design_req.as_ref());
    let selling_point_text = [screen_copy.as_str(), product_desc.as_str()]
        .into_iter()
        .filter(|value| !value.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    let has_selling_point = !selling_point_text.trim().is_empty();
    let has_design_req = !design_req.trim().is_empty();
    let template = prompt_template(input.screen_index, has_selling_point, has_design_req)
        .ok_or_else(|| "Detail page prompt template was not found.".to_string())?;
    let aspect_ratio = normalize_aspect_ratio(input.aspect_ratio.as_ref());
    let resolution = normalize_resolution(input.resolution.as_ref());
    let scene_prompt = replace_template_placeholders(
        template,
        input,
        &aspect_ratio,
        &resolution,
        &selling_point_text,
        &design_req,
    );
    let reference_rule = if input.screen_index == 1 {
        "参考图1是白底产品图，是产品外观的最高优先级约束。必须保持产品形状、结构、颜色、材质、配件数量和关键细节。"
    } else {
        "参考图1是白底产品图，是产品外观的最高优先级约束；后续参考图只用于延续版式、光影、字体氛围和整体风格，不得改变产品本身。"
    };
    let product_name = non_empty(
        input.product_name.as_ref(),
        "the product in reference image 1",
    );
    let language = non_empty(input.language.as_ref(), "Chinese");
    let selling_points = if selling_point_text.trim().is_empty() {
        "Infer from the product reference image.".to_string()
    } else {
        selling_point_text.clone()
    };
    let design = if design_req.trim().is_empty() {
        "Clean, premium, professional e-commerce detail page.".to_string()
    } else {
        design_req
    };
    let prompt = format!(
        "Generate exactly one high-end Chinese e-commerce product-detail-page image.\n\nUse the uploaded reference image(s) as real visual inputs, not just inspiration.\nReference rule:\n{reference_rule}\n\nHard product lock:\n- The product in reference image 1 is the exact product to use.\n- Do not redesign, replace, simplify, or convert it into another product in the same category.\n- Preserve the visible silhouette, proportions, color blocks, material, accessories, label/brand text, cap/lid/handle/strap position, and key details.\n- Only the background, layout, lighting, typography, decorative elements, and detail-page information modules may change.\n\nPage task:\n- Product name: {product_name}\n- Screen: {} / {}\n- Aspect ratio: {aspect_ratio}\n- Resolution preference: {resolution}\n- Language: {language}\n- Selling points: {selling_points}\n- Design requirement: {design}\n\nConcise template guidance:\n{}\n\nReturn only the generated image. Do not return explanation text.",
        input.screen_index,
        screen_name(input.screen_index),
        compact_prompt(&scene_prompt, 900)
    );

    Ok(prompt.chars().take(MAX_DETAIL_PROMPT_CHARS).collect())
}

fn failure(screen_index: u8, message: String) -> DesktopDetailPageScreenResult {
    DesktopDetailPageScreenResult {
        success: false,
        screen_index,
        screen_name: screen_name(screen_index).to_string(),
        data_url: None,
        url: None,
        error: Some(message),
    }
}

fn success(screen_index: u8, image_url: String) -> DesktopDetailPageScreenResult {
    let (data_url, url) = if image_url.starts_with("data:image/") {
        (Some(image_url), None)
    } else {
        (None, Some(image_url))
    };

    DesktopDetailPageScreenResult {
        success: true,
        screen_index,
        screen_name: screen_name(screen_index).to_string(),
        data_url,
        url,
        error: None,
    }
}

pub fn generate_desktop_detail_page_screen_blocking(
    input: DesktopDetailPageScreenInput,
) -> Result<DesktopDetailPageScreenResult, String> {
    let reference_images = input
        .reference_images
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .take(MAX_DETAIL_REFERENCE_IMAGES)
        .collect::<Vec<_>>();
    if reference_images.is_empty() {
        return Ok(failure(
            input.screen_index,
            "Detail page generation requires at least one product reference image.".to_string(),
        ));
    }

    let prompt = match build_generation_prompt(&input) {
        Ok(prompt) => prompt,
        Err(message) => return Ok(failure(input.screen_index, message)),
    };
    let image_result = run_desktop_ai_image_blocking(DesktopAiImageInput {
        prompt,
        ratio: Some(normalize_aspect_ratio(input.aspect_ratio.as_ref())),
        resolution: Some(normalize_resolution(input.resolution.as_ref())),
        quality: Some("high".to_string()),
        count: Some(1),
        image_urls: Some(reference_images),
        mask_data_url: None,
        redraw_process_mode: None,
        lock_unmasked_pixels: None,
        pixel_lock_source_image_url: None,
        edit_size: None,
        model: input.model,
        provider_id: input.provider_id,
        model_config_id: input.model_config_id,
    })?;

    if !image_result.ok {
        return Ok(failure(
            input.screen_index,
            image_result
                .error
                .unwrap_or_else(|| "Desktop detail page generation failed.".to_string()),
        ));
    }

    let Some(image) = image_result.images.into_iter().next() else {
        return Ok(failure(
            input.screen_index,
            "Desktop detail page generation returned no image.".to_string(),
        ));
    };

    Ok(success(input.screen_index, image.url))
}

#[tauri::command]
pub async fn generate_desktop_detail_page_screen(
    input: DesktopDetailPageScreenInput,
) -> Result<DesktopDetailPageScreenResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        generate_desktop_detail_page_screen_blocking(input)
    })
    .await
    .map_err(|err| format!("Desktop detail page generation task failed: {err}"))?
}

fn stitch_failure(message: String) -> DesktopLongImageStitchResult {
    DesktopLongImageStitchResult {
        ok: false,
        url: None,
        file_path: None,
        media_ref: None,
        error: Some(message),
    }
}

fn parse_stitch_data_image_url(url: &str) -> Result<Vec<u8>, String> {
    let (header, payload) = url
        .trim()
        .split_once(',')
        .ok_or_else(|| "Detail stitch data URL is malformed.".to_string())?;
    let header_lower = header.to_ascii_lowercase();
    if !header_lower.starts_with("data:image/") || !header_lower.contains(";base64") {
        return Err("Detail stitch data URL must be a base64 image.".to_string());
    }

    let normalized_payload = payload
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect::<String>();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(normalized_payload.as_bytes())
        .map_err(|_| "Detail stitch data URL could not be decoded.".to_string())?;
    if bytes.len() > MAX_STITCH_INPUT_BYTES {
        return Err("Detail stitch input image is too large.".to_string());
    }

    Ok(bytes)
}

fn read_stitch_image_url(url: &str, index: usize) -> Result<Vec<u8>, String> {
    let normalized = url.trim();
    if normalized.starts_with("data:image/") {
        return parse_stitch_data_image_url(normalized);
    }
    if !(normalized.starts_with("http://") || normalized.starts_with("https://")) {
        return Err(format!(
            "Detail stitch image {} must be a data, http, or https URL.",
            index + 1
        ));
    }

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(STITCH_IMAGE_FETCH_TIMEOUT_MS))
        .build()
        .map_err(|err| format!("Unable to create detail stitch image client: {err}"))?;
    let response = client
        .get(normalized)
        .send()
        .map_err(|err| format!("Unable to fetch detail stitch image {}: {err}", index + 1))?;
    if !response.status().is_success() {
        return Err(format!(
            "Detail stitch image {} returned HTTP {}.",
            index + 1,
            response.status()
        ));
    }

    let bytes = response
        .bytes()
        .map_err(|err| format!("Unable to read detail stitch image {}: {err}", index + 1))?
        .to_vec();
    if bytes.len() > MAX_STITCH_INPUT_BYTES {
        return Err("Detail stitch input image is too large.".to_string());
    }

    Ok(bytes)
}

fn decode_stitch_image(bytes: &[u8], index: usize) -> Result<DynamicImage, String> {
    image::load_from_memory(bytes)
        .map_err(|err| format!("Unable to decode detail stitch image {}: {err}", index + 1))
}

fn encode_png(image: ImageBuffer<Rgba<u8>, Vec<u8>>) -> Result<Vec<u8>, String> {
    let mut cursor = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(image)
        .write_to(&mut cursor, image::ImageFormat::Png)
        .map_err(|err| format!("Unable to encode detail stitch image: {err}"))?;
    Ok(cursor.into_inner())
}

fn stitch_image_bytes(image_urls: &[String]) -> Result<Vec<u8>, String> {
    let urls = image_urls
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .take(MAX_STITCH_IMAGES)
        .collect::<Vec<_>>();
    if urls.is_empty() {
        return Err("Detail stitch requires at least one image.".to_string());
    }

    let mut total_input_bytes = 0usize;
    let mut images = Vec::new();
    for (index, url) in urls.iter().enumerate() {
        let bytes = read_stitch_image_url(url, index)?;
        total_input_bytes = total_input_bytes
            .checked_add(bytes.len())
            .ok_or_else(|| "Detail stitch input images are too large.".to_string())?;
        if total_input_bytes > MAX_STITCH_TOTAL_BYTES {
            return Err("Detail stitch input images are too large.".to_string());
        }
        images.push(decode_stitch_image(&bytes, index)?);
    }

    let max_width = images
        .iter()
        .map(DynamicImage::width)
        .max()
        .filter(|value| *value > 0)
        .ok_or_else(|| "Detail stitch images have invalid dimensions.".to_string())?;
    let mut prepared = Vec::new();
    let mut total_height = 0u32;

    for image in images {
        let (width, height) = image.dimensions();
        if width == 0 || height == 0 {
            return Err("Detail stitch images have invalid dimensions.".to_string());
        }
        let rgba = image.to_rgba8();
        let next = if width == max_width {
            rgba
        } else {
            let next_height = ((u64::from(height) * u64::from(max_width)) / u64::from(width))
                .max(1)
                .min(u64::from(u32::MAX)) as u32;
            image::imageops::resize(&rgba, max_width, next_height, FilterType::Lanczos3)
        };
        total_height = total_height
            .checked_add(next.height())
            .ok_or_else(|| "Detail stitch output is too tall.".to_string())?;
        prepared.push(next);
    }

    let output_pixels = u64::from(max_width) * u64::from(total_height);
    if output_pixels > MAX_STITCH_OUTPUT_PIXELS {
        return Err("Detail stitch output image is too large.".to_string());
    }

    let mut canvas = ImageBuffer::from_pixel(max_width, total_height, Rgba([255, 255, 255, 255]));
    let mut y = 0u32;
    for image in prepared {
        canvas
            .copy_from(&image, 0, y)
            .map_err(|err| format!("Unable to compose detail stitch image: {err}"))?;
        y = y
            .checked_add(image.height())
            .ok_or_else(|| "Detail stitch output is too tall.".to_string())?;
    }

    encode_png(canvas)
}

pub fn stitch_desktop_long_image_blocking(
    input: DesktopLongImageStitchInput,
) -> Result<DesktopLongImageStitchResult, String> {
    let bytes = match stitch_image_bytes(&input.image_urls) {
        Ok(bytes) => bytes,
        Err(message) => return Ok(stitch_failure(message)),
    };
    let stored = store_desktop_asset_media_blocking(StoreDesktopImageSourceInput {
        bytes,
        file_name: "detail-long-page.png".to_string(),
        mime_type: Some("image/png".to_string()),
    })?;

    Ok(DesktopLongImageStitchResult {
        ok: true,
        url: Some(stored.file_path.clone()),
        file_path: Some(stored.file_path),
        media_ref: Some(stored.media_ref),
        error: None,
    })
}

#[tauri::command]
pub async fn stitch_desktop_long_image(
    input: DesktopLongImageStitchInput,
) -> Result<DesktopLongImageStitchResult, String> {
    tauri::async_runtime::spawn_blocking(move || stitch_desktop_long_image_blocking(input))
        .await
        .map_err(|err| format!("Desktop long image stitch task failed: {err}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::ffi::OsString;
    use std::fs;
    use std::path::PathBuf;

    struct EnvGuard {
        root: PathBuf,
        appdata: Option<OsString>,
        localappdata: Option<OsString>,
    }

    impl EnvGuard {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!(
                "minflow-tauri-detail-page-{name}-{}",
                crate::storage::now_stamp()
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

    fn input() -> DesktopDetailPageScreenInput {
        DesktopDetailPageScreenInput {
            screen_index: 1,
            product_name: Some("Test product".to_string()),
            reference_images: vec!["data:image/png;base64,aW1hZ2U=".to_string()],
            aspect_ratio: Some("3:4".to_string()),
            resolution: Some("1K".to_string()),
            image_count: Some(13),
            language: Some("中文".to_string()),
            product_desc: Some("卖点".to_string()),
            design_req: Some("高级电商风格".to_string()),
            screen_title: Some("首屏".to_string()),
            screen_copy: Some("核心利益点".to_string()),
            model: Some("gpt-image-2".to_string()),
            provider_id: None,
            model_config_id: None,
        }
    }

    fn test_png_data_url(width: u32, height: u32, color: [u8; 4]) -> String {
        let image = ImageBuffer::from_pixel(width, height, Rgba(color));
        let mut cursor = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(image)
            .write_to(&mut cursor, image::ImageFormat::Png)
            .expect("encode test PNG");
        format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(cursor.into_inner())
        )
    }

    #[test]
    fn embeds_prompt_templates() {
        for screen_index in 1..=13 {
            assert!(prompt_empty(screen_index).unwrap_or("").trim().len() > 10);
            assert!(prompt_selling(screen_index).unwrap_or("").trim().len() > 10);
            assert!(prompt_design(screen_index).unwrap_or("").trim().len() > 10);
            assert!(prompt_both(screen_index).unwrap_or("").trim().len() > 10);
        }
    }

    #[test]
    fn builds_prompt_with_product_lock() {
        let prompt = build_generation_prompt(&input()).expect("build prompt");

        assert!(prompt.contains("Test product"));
        assert!(prompt.contains("Hard product lock"));
        assert!(prompt.contains("Return only the generated image"));
    }

    #[test]
    fn rejects_missing_reference_images_before_model_call() {
        let mut request = input();
        request.reference_images = Vec::new();

        let result =
            generate_desktop_detail_page_screen_blocking(request).expect("detail screen result");
        assert!(!result.success);
        assert!(result.error.unwrap_or_default().contains("reference image"));
    }

    #[test]
    fn stitches_data_url_images_to_desktop_asset() {
        let _env = EnvGuard::new("stitch");
        let result = stitch_desktop_long_image_blocking(DesktopLongImageStitchInput {
            image_urls: vec![
                test_png_data_url(4, 2, [255, 0, 0, 255]),
                test_png_data_url(2, 2, [0, 0, 255, 255]),
            ],
        })
        .expect("stitch result");

        assert!(result.ok, "stitch failed: {:?}", result.error);
        let file_path = result.file_path.expect("stitch file path");
        let bytes = fs::read(file_path).expect("read stitched image");
        let image = image::load_from_memory(&bytes).expect("decode stitched image");
        assert_eq!(image.width(), 4);
        assert_eq!(image.height(), 6);
        assert!(result
            .media_ref
            .unwrap_or_default()
            .starts_with("assets/originals/"));
    }

    #[test]
    fn rejects_empty_stitch_input() {
        let result = stitch_desktop_long_image_blocking(DesktopLongImageStitchInput {
            image_urls: Vec::new(),
        })
        .expect("stitch empty result");

        assert!(!result.ok);
        assert!(result
            .error
            .unwrap_or_default()
            .contains("at least one image"));
    }

    #[test]
    #[ignore]
    fn live_detail_page_screen_generates_image() {
        let _env = EnvGuard::new("live");
        let _base_url = env::var("COMFLY_API_BASE_URL")
            .expect("COMFLY_API_BASE_URL is required for live detail page screen test");
        let _api_key = env::var("COMFLY_API_KEY")
            .expect("COMFLY_API_KEY is required for live detail page screen test");
        let model = env::var("MINFLOW_LIVE_DETAIL_IMAGE_MODEL")
            .or_else(|_| env::var("COMFLY_IMAGE_MODEL"))
            .unwrap_or_else(|_| "gpt-image-2".to_string());
        let reference_image = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD
                .encode(include_bytes!("../../tishici/图标.png"))
        );
        let mut request = input();
        request.reference_images = vec![reference_image];
        request.aspect_ratio = Some("1:1".to_string());
        request.resolution = Some("1K".to_string());
        request.model = Some(model);

        let result =
            generate_desktop_detail_page_screen_blocking(request).expect("live detail page result");
        assert!(result.success, "live generation failed: {:?}", result.error);
        assert!(result.data_url.is_some() || result.url.is_some());
    }
}
