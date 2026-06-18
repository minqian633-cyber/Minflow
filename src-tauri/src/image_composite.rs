use image::{imageops::FilterType, DynamicImage, ImageFormat, RgbaImage};
use serde_json::{json, Value};
use std::fmt;
use std::io::Cursor;

const DISTANCE_SCALE: u32 = 256;
const DIAGONAL_DISTANCE: u32 = 362;
const MAX_DISTANCE: u32 = 0x3fff_ffff;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RedrawCompositeProfile {
    Precision,
    Structure,
}

impl RedrawCompositeProfile {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Precision => "precision",
            Self::Structure => "structure",
        }
    }
}

pub struct CompositeImageOutput {
    pub bytes: Vec<u8>,
    pub mime_type: &'static str,
    pub metadata: Value,
}

#[derive(Debug)]
pub struct ImageCompositeError {
    code: &'static str,
    message: String,
}

impl ImageCompositeError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn code(&self) -> &'static str {
        self.code
    }
}

impl fmt::Display for ImageCompositeError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}", self.message)
    }
}

impl std::error::Error for ImageCompositeError {}

#[derive(Clone)]
struct DecodedImage {
    data: Vec<u8>,
    width: u32,
    height: u32,
}

#[derive(Clone, Copy)]
enum MatteMorphology {
    Dilate,
    Erode,
}

struct MaskPipelineSettings {
    profile: RedrawCompositeProfile,
    provider_dilate_px: usize,
    composite_dilate_px: usize,
    composite_shrink_px: usize,
    inner_feather_px: usize,
    locked_diff_boundary: &'static str,
}

struct EditedWeightMatte {
    data: Vec<u8>,
    source_matte: Vec<u8>,
    feather_mode: &'static str,
    provider_dilate_px: usize,
    composite_dilate_px: usize,
    composite_shrink_px: usize,
    inner_feather_px: usize,
    locked_diff_boundary: &'static str,
    channels_before_blur: usize,
    channels_after_blur: usize,
    channels_for_composite: usize,
}

struct LockedOutsideDiff {
    max: u8,
    pixel_count: usize,
}

fn clamp_integer(value: f64, min: usize, max: usize) -> usize {
    let rounded = if value.is_finite() {
        value.round().max(0.0) as usize
    } else {
        min
    };
    rounded.clamp(min, max)
}

fn resolve_dynamic_px(short_side: u32, ratio: f64, min: usize, max: usize) -> usize {
    clamp_integer(short_side as f64 * ratio, min, max)
}

fn resolve_mask_pipeline_settings(
    width: u32,
    height: u32,
    profile: RedrawCompositeProfile,
) -> MaskPipelineSettings {
    let short_side = width.min(height).max(1);
    match profile {
        RedrawCompositeProfile::Structure => MaskPipelineSettings {
            profile,
            provider_dilate_px: resolve_dynamic_px(short_side, 0.024, 8, 40),
            composite_dilate_px: resolve_dynamic_px(short_side, 0.01, 4, 18),
            composite_shrink_px: resolve_dynamic_px(short_side, 0.0, 0, 12),
            inner_feather_px: resolve_dynamic_px(short_side, 0.022, 10, 36),
            locked_diff_boundary: "safe_expanded_mask",
        },
        RedrawCompositeProfile::Precision => MaskPipelineSettings {
            profile,
            provider_dilate_px: resolve_dynamic_px(short_side, 0.012, 4, 24),
            composite_dilate_px: resolve_dynamic_px(short_side, 0.0, 0, 8),
            composite_shrink_px: resolve_dynamic_px(short_side, 0.0035, 1, 8),
            inner_feather_px: resolve_dynamic_px(short_side, 0.014, 6, 24),
            locked_diff_boundary: "user_mask",
        },
    }
}

fn decode_rgba_image(bytes: &[u8], label: &str) -> Result<DecodedImage, ImageCompositeError> {
    let rgba = image::load_from_memory(bytes)
        .map_err(|_| {
            ImageCompositeError::new(
                "image_decode_failed",
                format!("{label} could not be decoded"),
            )
        })?
        .to_rgba8();
    let (width, height) = rgba.dimensions();
    let data = rgba.into_raw();
    let expected_len = width as usize * height as usize * 4;
    if width == 0 || height == 0 || data.len() != expected_len {
        return Err(ImageCompositeError::new(
            "image_decode_failed",
            format!("{label} has invalid image dimensions"),
        ));
    }

    Ok(DecodedImage {
        data,
        width,
        height,
    })
}

fn encode_rgba_png(data: Vec<u8>, width: u32, height: u32) -> Result<Vec<u8>, ImageCompositeError> {
    let image = RgbaImage::from_raw(width, height, data).ok_or_else(|| {
        ImageCompositeError::new("image_encode_failed", "RGBA buffer length is invalid")
    })?;
    let mut cursor = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(image)
        .write_to(&mut cursor, ImageFormat::Png)
        .map_err(|_| ImageCompositeError::new("image_encode_failed", "PNG encoding failed"))?;

    Ok(cursor.into_inner())
}

fn assert_same_size(
    label: &'static str,
    actual: (u32, u32),
    expected: (u32, u32),
) -> Result<(), ImageCompositeError> {
    if actual == expected {
        return Ok(());
    }

    let code = match label {
        "mask" => "mask_size_mismatch",
        "edited" => "edited_size_mismatch",
        _ => "image_size_mismatch",
    };
    Err(ImageCompositeError::new(
        code,
        format!("{label} size does not match the original image"),
    ))
}

fn create_user_editable_matte(mask: &DecodedImage) -> Vec<u8> {
    let pixel_count = mask.width as usize * mask.height as usize;
    let mut matte = vec![0; pixel_count];
    for (pixel_index, value) in matte.iter_mut().enumerate() {
        let source_index = pixel_index * 4;
        let alpha = mask.data.get(source_index + 3).copied().unwrap_or(255);
        *value = 255u8.saturating_sub(alpha);
    }

    matte
}

fn count_visible_matte_pixels(matte: &[u8]) -> usize {
    matte.iter().filter(|value| **value > 0).count()
}

fn has_visible_matte_pixels(matte: &[u8]) -> bool {
    matte.iter().any(|value| *value > 0)
}

fn ensure_single_channel(
    data: &[u8],
    width: usize,
    height: usize,
    label: &'static str,
) -> Result<(), ImageCompositeError> {
    let expected_len = width * height;
    if data.len() == expected_len {
        Ok(())
    } else {
        Err(ImageCompositeError::new(
            label,
            "Matte has an invalid single-channel buffer length",
        ))
    }
}

fn apply_extrema_line<F>(
    source: &[u8],
    output: &mut [u8],
    length: usize,
    radius_px: usize,
    get_index: F,
    operation: MatteMorphology,
) where
    F: Fn(usize) -> usize,
{
    let mut deque = vec![0usize; length.max(1)];
    let mut head = 0usize;
    let mut tail = 0usize;
    let mut next_to_add = 0usize;

    for position in 0..length {
        let add_until = (position + radius_px).min(length.saturating_sub(1));
        while next_to_add <= add_until {
            let next_index = get_index(next_to_add);
            let next_value = source[next_index];
            while tail > head {
                let tail_position = deque[tail - 1];
                let tail_value = source[get_index(tail_position)];
                let should_pop_tail = match operation {
                    MatteMorphology::Dilate => next_value >= tail_value,
                    MatteMorphology::Erode => next_value <= tail_value,
                };
                if !should_pop_tail {
                    break;
                }
                tail -= 1;
            }
            deque[tail] = next_to_add;
            tail += 1;
            next_to_add += 1;
        }

        let min_position = position.saturating_sub(radius_px);
        while tail > head && deque[head] < min_position {
            head += 1;
        }

        output[get_index(position)] = source[get_index(deque[head])];
    }
}

fn apply_matte_morphology(
    matte: &[u8],
    width: u32,
    height: u32,
    operation: MatteMorphology,
    radius_px: usize,
) -> Result<Vec<u8>, ImageCompositeError> {
    let width = width as usize;
    let height = height as usize;
    if radius_px == 0 {
        return Ok(matte.to_vec());
    }
    ensure_single_channel(matte, width, height, "mask_morphology_input")?;

    let mut horizontal = vec![0; matte.len()];
    let mut output = vec![0; matte.len()];

    for y in 0..height {
        apply_extrema_line(
            matte,
            &mut horizontal,
            width,
            radius_px,
            |x| y * width + x,
            operation,
        );
    }
    for x in 0..width {
        apply_extrema_line(
            &horizontal,
            &mut output,
            height,
            radius_px,
            |y| y * width + x,
            operation,
        );
    }

    Ok(output)
}

fn smoothstep(value: f64) -> f64 {
    let clamped = value.clamp(0.0, 1.0);
    clamped * clamped * (3.0 - 2.0 * clamped)
}

fn relax_distance(distances: &mut [u32], target_index: usize, neighbor_index: usize, cost: u32) {
    let neighbor_distance = distances[neighbor_index];
    if neighbor_distance >= MAX_DISTANCE {
        return;
    }
    let next_distance = neighbor_distance.saturating_add(cost);
    if next_distance < distances[target_index] {
        distances[target_index] = next_distance;
    }
}

fn create_inside_distance_feather_matte(
    matte: &[u8],
    width: u32,
    height: u32,
    radius_px: usize,
) -> Result<Vec<u8>, ImageCompositeError> {
    let width_usize = width as usize;
    let height_usize = height as usize;
    ensure_single_channel(matte, width_usize, height_usize, "mask_feather")?;
    if radius_px == 0 {
        return Ok(matte.to_vec());
    }

    let pixel_count = width_usize * height_usize;
    let mut distances = vec![0u32; pixel_count];
    let mut has_editable_pixel = false;
    let mut has_locked_pixel = false;
    for pixel_index in 0..pixel_count {
        if matte[pixel_index] > 0 {
            distances[pixel_index] = MAX_DISTANCE;
            has_editable_pixel = true;
        } else {
            distances[pixel_index] = 0;
            has_locked_pixel = true;
        }
    }

    if !has_editable_pixel || !has_locked_pixel {
        return Ok(matte.to_vec());
    }

    for y in 0..height_usize {
        for x in 0..width_usize {
            let index = y * width_usize + x;
            if x > 0 {
                relax_distance(&mut distances, index, index - 1, DISTANCE_SCALE);
            }
            if y > 0 {
                relax_distance(&mut distances, index, index - width_usize, DISTANCE_SCALE);
            }
            if x > 0 && y > 0 {
                relax_distance(
                    &mut distances,
                    index,
                    index - width_usize - 1,
                    DIAGONAL_DISTANCE,
                );
            }
            if x + 1 < width_usize && y > 0 {
                relax_distance(
                    &mut distances,
                    index,
                    index - width_usize + 1,
                    DIAGONAL_DISTANCE,
                );
            }
        }
    }

    for y in (0..height_usize).rev() {
        for x in (0..width_usize).rev() {
            let index = y * width_usize + x;
            if x + 1 < width_usize {
                relax_distance(&mut distances, index, index + 1, DISTANCE_SCALE);
            }
            if y + 1 < height_usize {
                relax_distance(&mut distances, index, index + width_usize, DISTANCE_SCALE);
            }
            if x + 1 < width_usize && y + 1 < height_usize {
                relax_distance(
                    &mut distances,
                    index,
                    index + width_usize + 1,
                    DIAGONAL_DISTANCE,
                );
            }
            if x > 0 && y + 1 < height_usize {
                relax_distance(
                    &mut distances,
                    index,
                    index + width_usize - 1,
                    DIAGONAL_DISTANCE,
                );
            }
        }
    }

    let radius_distance = radius_px.max(1) as f64 * DISTANCE_SCALE as f64;
    let mut output = vec![0; pixel_count];
    for pixel_index in 0..pixel_count {
        let base_weight = matte[pixel_index];
        if base_weight == 0 {
            output[pixel_index] = 0;
            continue;
        }

        let edge_adjusted_distance =
            distances[pixel_index].saturating_sub(DISTANCE_SCALE / 2) as f64;
        let weight = base_weight as f64 * smoothstep(edge_adjusted_distance / radius_distance);
        output[pixel_index] = (weight.round() as u8).min(base_weight);
    }

    Ok(output)
}

fn encode_transparent_editable_mask(
    matte: &[u8],
    width: u32,
    height: u32,
) -> Result<Vec<u8>, ImageCompositeError> {
    ensure_single_channel(matte, width as usize, height as usize, "provider_mask")?;
    let pixel_count = width as usize * height as usize;
    let mut rgba = vec![0u8; pixel_count * 4];
    for pixel_index in 0..pixel_count {
        let source_index = pixel_index * 4;
        rgba[source_index] = 0;
        rgba[source_index + 1] = 0;
        rgba[source_index + 2] = 0;
        rgba[source_index + 3] = 255u8.saturating_sub(matte[pixel_index]);
    }

    encode_rgba_png(rgba, width, height)
}

fn create_edited_weight_matte(
    mask: &DecodedImage,
    settings: &MaskPipelineSettings,
) -> Result<EditedWeightMatte, ImageCompositeError> {
    let pixel_count = mask.width as usize * mask.height as usize;
    let user_matte = create_user_editable_matte(mask);
    let mut composite_base_matte = user_matte.clone();
    let mut locked_boundary_matte = user_matte.clone();
    let mut composite_dilate_px = settings.composite_dilate_px;
    let mut composite_shrink_px = settings.composite_shrink_px;
    let original_visible_pixels = count_visible_matte_pixels(&user_matte);

    if composite_dilate_px > 0 {
        let dilated_matte = apply_matte_morphology(
            &user_matte,
            mask.width,
            mask.height,
            MatteMorphology::Dilate,
            composite_dilate_px,
        )?;
        if has_visible_matte_pixels(&dilated_matte) {
            composite_base_matte = dilated_matte.clone();
            if settings.locked_diff_boundary == "safe_expanded_mask" {
                locked_boundary_matte = dilated_matte;
            }
        } else {
            composite_dilate_px = 0;
        }
    }

    if composite_shrink_px > 0 {
        let shrunken_matte = apply_matte_morphology(
            &composite_base_matte,
            mask.width,
            mask.height,
            MatteMorphology::Erode,
            composite_shrink_px,
        )?;
        let shrunken_visible_pixels = count_visible_matte_pixels(&shrunken_matte);
        let min_pixels = (original_visible_pixels as f64 * 0.25).round() as usize;
        if has_visible_matte_pixels(&shrunken_matte) && shrunken_visible_pixels >= min_pixels.max(4)
        {
            composite_base_matte = shrunken_matte;
        } else {
            composite_shrink_px = 0;
        }
    }

    if settings.inner_feather_px == 0 {
        return Ok(EditedWeightMatte {
            data: composite_base_matte,
            source_matte: locked_boundary_matte,
            feather_mode: "none",
            provider_dilate_px: settings.provider_dilate_px,
            composite_dilate_px,
            composite_shrink_px,
            inner_feather_px: 0,
            locked_diff_boundary: settings.locked_diff_boundary,
            channels_before_blur: 1,
            channels_after_blur: 1,
            channels_for_composite: 1,
        });
    }

    let feathered_matte = create_inside_distance_feather_matte(
        &composite_base_matte,
        mask.width,
        mask.height,
        settings.inner_feather_px,
    )?;
    let mut inner_feathered_matte = vec![0; pixel_count];
    for pixel_index in 0..pixel_count {
        inner_feathered_matte[pixel_index] = if composite_base_matte[pixel_index] > 0 {
            composite_base_matte[pixel_index].min(feathered_matte[pixel_index])
        } else {
            0
        };
    }

    Ok(EditedWeightMatte {
        data: inner_feathered_matte,
        source_matte: locked_boundary_matte,
        feather_mode: "inside_only",
        provider_dilate_px: settings.provider_dilate_px,
        composite_dilate_px,
        composite_shrink_px,
        inner_feather_px: settings.inner_feather_px,
        locked_diff_boundary: settings.locked_diff_boundary,
        channels_before_blur: 1,
        channels_after_blur: 1,
        channels_for_composite: 1,
    })
}

fn resize_edited_image_to_original(
    edited: &DecodedImage,
    width: u32,
    height: u32,
) -> Result<DecodedImage, ImageCompositeError> {
    let image =
        RgbaImage::from_raw(edited.width, edited.height, edited.data.clone()).ok_or_else(|| {
            ImageCompositeError::new(
                "raw_buffer_size_mismatch",
                "Edited image raw buffer is invalid",
            )
        })?;
    let resized = image::imageops::resize(&image, width, height, FilterType::Lanczos3);
    let (resized_width, resized_height) = resized.dimensions();

    Ok(DecodedImage {
        data: resized.into_raw(),
        width: resized_width,
        height: resized_height,
    })
}

fn blend_images(
    original: &DecodedImage,
    edited: &DecodedImage,
    matte: &[u8],
) -> Result<Vec<u8>, ImageCompositeError> {
    let pixel_count = original.width as usize * original.height as usize;
    if original.data.len() != pixel_count * 4 || edited.data.len() != pixel_count * 4 {
        return Err(ImageCompositeError::new(
            "raw_buffer_size_mismatch",
            "Image raw buffer length does not match dimensions",
        ));
    }
    if matte.len() != pixel_count {
        return Err(ImageCompositeError::new(
            "matte_size_mismatch",
            "Matte buffer length does not match dimensions",
        ));
    }

    let mut output = vec![0; original.data.len()];
    for pixel_index in 0..pixel_count {
        let weight = matte[pixel_index] as f64 / 255.0;
        let inverse_weight = 1.0 - weight;
        let source_index = pixel_index * 4;
        for channel in 0..4 {
            let original_value = original.data[source_index + channel] as f64;
            let edited_value = edited.data[source_index + channel] as f64;
            output[source_index + channel] =
                (original_value * inverse_weight + edited_value * weight).round() as u8;
        }
    }

    Ok(output)
}

fn compute_locked_outside_diff(
    original: &DecodedImage,
    output: &[u8],
    source_matte: &[u8],
) -> Result<LockedOutsideDiff, ImageCompositeError> {
    let pixel_count = original.width as usize * original.height as usize;
    if source_matte.len() != pixel_count || output.len() != pixel_count * 4 {
        return Err(ImageCompositeError::new(
            "diff_size_mismatch",
            "Diff buffers do not match image dimensions",
        ));
    }

    let mut max = 0u8;
    let mut pixel_count_with_diff = 0usize;
    for pixel_index in 0..pixel_count {
        if source_matte[pixel_index] > 0 {
            continue;
        }
        let source_index = pixel_index * 4;
        let mut pixel_max = 0u8;
        for channel in 0..4 {
            let diff =
                original.data[source_index + channel].abs_diff(output[source_index + channel]);
            pixel_max = pixel_max.max(diff);
        }
        if pixel_max > 0 {
            pixel_count_with_diff += 1;
            max = max.max(pixel_max);
        }
    }

    Ok(LockedOutsideDiff {
        max,
        pixel_count: pixel_count_with_diff,
    })
}

fn image_size(width: u32, height: u32) -> Value {
    json!({
        "width": width,
        "height": height,
    })
}

pub fn create_provider_inpaint_mask(
    mask_bytes: &[u8],
    profile: RedrawCompositeProfile,
) -> Result<CompositeImageOutput, ImageCompositeError> {
    let mask = decode_rgba_image(mask_bytes, "mask image")?;
    let settings = resolve_mask_pipeline_settings(mask.width, mask.height, profile);
    let user_matte = create_user_editable_matte(&mask);
    let provider_matte = apply_matte_morphology(
        &user_matte,
        mask.width,
        mask.height,
        MatteMorphology::Dilate,
        settings.provider_dilate_px,
    )?;
    let bytes = encode_transparent_editable_mask(&provider_matte, mask.width, mask.height)?;

    Ok(CompositeImageOutput {
        bytes,
        mime_type: "image/png",
        metadata: json!({
            "redrawCompositeProfile": settings.profile.as_str(),
            "providerDilatePx": settings.provider_dilate_px,
            "maskSize": image_size(mask.width, mask.height),
            "maskSemantics": "transparent_is_editable",
        }),
    })
}

pub fn compose_inpaint_result(
    original_bytes: &[u8],
    edited_bytes: &[u8],
    mask_bytes: &[u8],
    profile: RedrawCompositeProfile,
) -> Result<CompositeImageOutput, ImageCompositeError> {
    let original = decode_rgba_image(original_bytes, "original image")?;
    let mask = decode_rgba_image(mask_bytes, "mask image")?;
    let original_size = (original.width, original.height);
    assert_same_size("mask", (mask.width, mask.height), original_size)?;

    let decoded_edited = decode_rgba_image(edited_bytes, "edited image")?;
    let edited_original_size = (decoded_edited.width, decoded_edited.height);
    let edited_resized_for_composite = edited_original_size != original_size;
    let edited = if edited_resized_for_composite {
        resize_edited_image_to_original(&decoded_edited, original.width, original.height)?
    } else {
        decoded_edited
    };
    let edited_final_size = (edited.width, edited.height);
    assert_same_size("edited", edited_final_size, original_size)?;

    let settings = resolve_mask_pipeline_settings(original.width, original.height, profile);
    let matte = create_edited_weight_matte(&mask, &settings)?;
    let output_raw = blend_images(&original, &edited, &matte.data)?;
    let locked_outside_diff =
        compute_locked_outside_diff(&original, &output_raw, &matte.source_matte)?;
    let bytes = encode_rgba_png(output_raw, original.width, original.height)?;

    let mut metadata = json!({
        "editMode": "inpaint",
        "composeMode": "pixel_locked",
        "savedImageKind": "composite",
        "providerReturnedFullImage": true,
        "usedEditedRawResult": false,
        "redrawCompositeProfile": settings.profile.as_str(),
        "maskSemantics": "transparent_is_editable",
        "featherRadius": matte.inner_feather_px,
        "featherMode": matte.feather_mode,
        "providerDilatePx": matte.provider_dilate_px,
        "compositeDilatePx": matte.composite_dilate_px,
        "compositeShrinkPx": matte.composite_shrink_px,
        "innerFeatherPx": matte.inner_feather_px,
        "lockedDiffBoundary": matte.locked_diff_boundary,
        "compositeOutputFormat": "png",
        "originalSize": image_size(original.width, original.height),
        "maskSize": image_size(mask.width, mask.height),
        "editedSize": image_size(edited_original_size.0, edited_original_size.1),
        "finalCompositeSize": image_size(original.width, original.height),
        "editedResizedForComposite": edited_resized_for_composite,
        "matteChannelsBeforeBlur": matte.channels_before_blur,
        "matteChannelsAfterBlur": matte.channels_after_blur,
        "matteChannelsForComposite": matte.channels_for_composite,
        "lockedOutsideDiffMax": locked_outside_diff.max,
        "lockedOutsideDiffPixelCount": locked_outside_diff.pixel_count,
        "rawEditAvailableForDebug": false,
        "compositeAddedTextureRisk": locked_outside_diff.max > 0 || locked_outside_diff.pixel_count > 0,
    });

    if edited_resized_for_composite {
        metadata["editedOriginalSize"] = image_size(edited_original_size.0, edited_original_size.1);
        metadata["editedFinalSize"] = image_size(edited_final_size.0, edited_final_size.1);
    }

    Ok(CompositeImageOutput {
        bytes,
        mime_type: "image/png",
        metadata,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid_png(width: u32, height: u32, pixel: [u8; 4]) -> Vec<u8> {
        let mut data = Vec::with_capacity(width as usize * height as usize * 4);
        for _ in 0..(width as usize * height as usize) {
            data.extend_from_slice(&pixel);
        }
        encode_rgba_png(data, width, height).expect("encode test png")
    }

    fn mask_png(width: u32, height: u32) -> Vec<u8> {
        let mut data = vec![0u8; width as usize * height as usize * 4];
        for y in 0..height {
            for x in 0..width {
                let index = (y as usize * width as usize + x as usize) * 4;
                data[index + 3] = if x >= 8 && x < 24 && y >= 8 && y < 24 {
                    0
                } else {
                    255
                };
            }
        }
        encode_rgba_png(data, width, height).expect("encode test mask")
    }

    #[test]
    fn provider_mask_keeps_transparent_editable_semantics() {
        let mask = mask_png(32, 32);
        let result =
            create_provider_inpaint_mask(&mask, RedrawCompositeProfile::Precision).unwrap();

        assert_eq!(result.mime_type, "image/png");
        assert_eq!(
            result.metadata["maskSemantics"],
            json!("transparent_is_editable")
        );
        assert_eq!(
            result.metadata["redrawCompositeProfile"],
            json!("precision")
        );
    }

    #[test]
    fn composite_preserves_locked_outside_pixels() {
        let original = solid_png(32, 32, [0, 0, 0, 255]);
        let edited = solid_png(32, 32, [255, 255, 255, 255]);
        let mask = mask_png(32, 32);
        let result =
            compose_inpaint_result(&original, &edited, &mask, RedrawCompositeProfile::Precision)
                .unwrap();
        let decoded = image::load_from_memory(&result.bytes).unwrap().to_rgba8();

        assert_eq!(decoded.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert!(decoded.get_pixel(16, 16).0[0] > 200);
        assert_eq!(result.metadata["composeMode"], json!("pixel_locked"));
        assert_eq!(result.metadata["lockedOutsideDiffMax"], json!(0));
    }
}
