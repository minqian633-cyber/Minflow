import sharp from "sharp";

export type MaskSemantics = "transparent_is_editable" | "white_is_editable" | "black_is_editable";
export type CompositeOutputFormat = "png" | "webp";
export type RedrawCompositeProfile = "precision" | "structure";
export type LockedDiffBoundary = "user_mask" | "safe_expanded_mask";

export type ImageCompositeSize = {
  width: number;
  height: number;
};

export type InpaintCompositeMetadata = {
  editMode: "inpaint";
  composeMode: "pixel_locked";
  savedImageKind: "composite";
  providerReturnedFullImage: true;
  usedEditedRawResult: false;
  redrawCompositeProfile: RedrawCompositeProfile;
  maskSemantics: MaskSemantics;
  featherRadius: number;
  featherMode: "none" | "inside_only";
  providerDilatePx: number;
  compositeDilatePx: number;
  compositeShrinkPx: number;
  innerFeatherPx: number;
  lockedDiffBoundary: LockedDiffBoundary;
  compositeOutputFormat: CompositeOutputFormat;
  originalSize: ImageCompositeSize;
  maskSize: ImageCompositeSize;
  editedSize: ImageCompositeSize;
  finalCompositeSize: ImageCompositeSize;
  editedResizedForComposite: boolean;
  editedOriginalSize?: ImageCompositeSize;
  editedFinalSize?: ImageCompositeSize;
  matteChannelsBeforeBlur: number;
  matteChannelsAfterBlur: number;
  matteChannelsForComposite: 1;
  lockedOutsideDiffMax: number;
  lockedOutsideDiffPixelCount: number;
  rawEditAvailableForDebug: false;
  compositeAddedTextureRisk: boolean;
};

export class ImageCompositeError extends Error {
  code: string;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ImageCompositeError";
    this.code = code;
    this.details = details;
  }
}

type DecodedImage = {
  data: Buffer;
  width: number;
  height: number;
};

type EditedWeightMatte = {
  data: Buffer;
  sourceMatte: Buffer;
  featherMode: "none" | "inside_only";
  providerDilatePx: number;
  compositeDilatePx: number;
  compositeShrinkPx: number;
  innerFeatherPx: number;
  lockedDiffBoundary: LockedDiffBoundary;
  channelsBeforeBlur: number;
  channelsAfterBlur: number;
  channelsForComposite: 1;
};

type InpaintMaskPipelineSettings = {
  redrawCompositeProfile: RedrawCompositeProfile;
  providerDilatePx: number;
  compositeDilatePx: number;
  compositeShrinkPx: number;
  innerFeatherPx: number;
  lockedDiffBoundary: LockedDiffBoundary;
};

type LockedOutsideDiff = {
  max: number;
  pixelCount: number;
};

const DISTANCE_SCALE = 256;
const DIAGONAL_DISTANCE = 362;
const MAX_DISTANCE = 0x3fffffff;

type ComposeInpaintResultInput = {
  originalImageBuffer: Buffer;
  editedImageBuffer: Buffer;
  maskImageBuffer: Buffer;
  maskSemantics: MaskSemantics;
  redrawCompositeProfile?: RedrawCompositeProfile;
  featherRadius?: number;
  providerDilatePx?: number;
  compositeDilatePx?: number;
  compositeShrinkPx?: number;
  innerFeatherPx?: number;
  outputFormat?: CompositeOutputFormat;
};

type ComposeInpaintResultOutput = {
  buffer: Buffer;
  mimeType: "image/png" | "image/webp";
  metadata: InpaintCompositeMetadata;
};

type CreateProviderInpaintMaskInput = {
  maskImageBuffer: Buffer;
  maskSemantics: MaskSemantics;
  redrawCompositeProfile?: RedrawCompositeProfile;
  providerDilatePx?: number;
};

type CreateProviderInpaintMaskOutput = {
  buffer: Buffer;
  mimeType: "image/png";
  metadata: {
    redrawCompositeProfile: RedrawCompositeProfile;
    providerDilatePx: number;
    maskSize: ImageCompositeSize;
    maskSemantics: MaskSemantics;
  };
};

function clampInteger(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function resolveDynamicPx(value: number | undefined, shortSide: number, ratio: number, min: number, max: number) {
  if (Number.isFinite(value)) {
    return clampInteger(value ?? Number.NaN, 0, max);
  }

  return clampInteger(shortSide * ratio, min, max);
}

function resolveMaskPipelineSettings(
  width: number,
  height: number,
  input: Pick<
    ComposeInpaintResultInput,
    "redrawCompositeProfile" | "providerDilatePx" | "compositeDilatePx" | "compositeShrinkPx" | "innerFeatherPx" | "featherRadius"
  > = {}
): InpaintMaskPipelineSettings {
  const shortSide = Math.max(1, Math.min(width, height));
  const redrawCompositeProfile: RedrawCompositeProfile = input.redrawCompositeProfile === "structure" ? "structure" : "precision";
  const innerFeatherExplicit = input.innerFeatherPx ?? input.featherRadius;
  const shouldDisableInnerBlend = innerFeatherExplicit === 0;

  if (redrawCompositeProfile === "structure") {
    return {
      redrawCompositeProfile,
      providerDilatePx: resolveDynamicPx(input.providerDilatePx, shortSide, 0.024, 8, 40),
      compositeDilatePx: shouldDisableInnerBlend ? 0 : resolveDynamicPx(input.compositeDilatePx, shortSide, 0.01, 4, 18),
      compositeShrinkPx: shouldDisableInnerBlend ? 0 : resolveDynamicPx(input.compositeShrinkPx, shortSide, 0, 0, 12),
      innerFeatherPx: shouldDisableInnerBlend ? 0 : resolveDynamicPx(innerFeatherExplicit, shortSide, 0.022, 10, 36),
      lockedDiffBoundary: "safe_expanded_mask",
    };
  }

  return {
    redrawCompositeProfile,
    providerDilatePx: resolveDynamicPx(input.providerDilatePx, shortSide, 0.012, 4, 24),
    compositeDilatePx: shouldDisableInnerBlend ? 0 : resolveDynamicPx(input.compositeDilatePx, shortSide, 0, 0, 8),
    compositeShrinkPx: shouldDisableInnerBlend ? 0 : resolveDynamicPx(input.compositeShrinkPx, shortSide, 0.0035, 1, 8),
    innerFeatherPx: shouldDisableInnerBlend ? 0 : resolveDynamicPx(innerFeatherExplicit, shortSide, 0.014, 6, 24),
    lockedDiffBoundary: "user_mask",
  };
}

async function decodeRgbaImage(buffer: Buffer, label: string): Promise<DecodedImage> {
  try {
    const { data, info } = await sharp(buffer, { failOn: "none" })
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    if (!info.width || !info.height || info.channels !== 4) {
      throw new Error(`${label} has invalid image dimensions`);
    }

    if (data.length !== info.width * info.height * 4) {
      throw new Error(`${label} has invalid raw buffer length`);
    }

    return {
      data,
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    throw new ImageCompositeError("image_decode_failed", `${label} could not be decoded`, {
      label,
      errorName: error instanceof Error ? error.name : undefined,
    });
  }
}

function assertSameSize(label: string, actual: ImageCompositeSize, expected: ImageCompositeSize) {
  if (actual.width === expected.width && actual.height === expected.height) return;

  throw new ImageCompositeError(`${label}_size_mismatch`, `${label} size does not match the original image`, {
    actual,
    expected,
  });
}

function rgbToLuminance(red: number, green: number, blue: number) {
  return Math.round(red * 0.2126 + green * 0.7152 + blue * 0.0722);
}

function createUserEditableMatte(mask: DecodedImage, semantics: MaskSemantics) {
  const pixelCount = mask.width * mask.height;
  const matte = Buffer.alloc(pixelCount);

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    const sourceIndex = pixelIndex * 4;
    const red = mask.data[sourceIndex] ?? 0;
    const green = mask.data[sourceIndex + 1] ?? 0;
    const blue = mask.data[sourceIndex + 2] ?? 0;
    const alpha = mask.data[sourceIndex + 3] ?? 255;

    if (semantics === "transparent_is_editable") {
      matte[pixelIndex] = 255 - alpha;
    } else {
      const luminance = rgbToLuminance(red, green, blue);
      matte[pixelIndex] = semantics === "white_is_editable" ? luminance : 255 - luminance;
    }
  }

  if (matte.length !== pixelCount) {
    throw new ImageCompositeError("mask_matte_failed", "Mask matte has invalid buffer length", {
      width: mask.width,
      height: mask.height,
      byteLength: matte.length,
    });
  }

  return matte;
}

function hasVisibleMattePixels(matte: Buffer) {
  for (const value of matte) {
    if (value > 0) return true;
  }

  return false;
}

function countVisibleMattePixels(matte: Buffer) {
  let count = 0;
  for (const value of matte) {
    if (value > 0) count += 1;
  }

  return count;
}

async function ensureSingleChannelBuffer(data: Buffer, width: number, height: number, label: string) {
  const expectedLength = width * height;
  if (data.length === expectedLength) return data;

  throw new ImageCompositeError(`${label}_channel_mismatch`, `${label} matte has invalid channel layout`, {
    width,
    height,
    byteLength: data.length,
    expectedByteLength: expectedLength,
  });
}

function applyExtremaLine(
  source: Buffer,
  output: Buffer,
  length: number,
  radiusPx: number,
  getIndex: (position: number) => number,
  operation: "dilate" | "erode"
) {
  const deque = new Array<number>(length);
  let head = 0;
  let tail = 0;
  let nextToAdd = 0;
  const shouldPopTail =
    operation === "dilate"
      ? (nextValue: number, tailValue: number) => nextValue >= tailValue
      : (nextValue: number, tailValue: number) => nextValue <= tailValue;

  for (let position = 0; position < length; position += 1) {
    const addUntil = Math.min(length - 1, position + radiusPx);
    while (nextToAdd <= addUntil) {
      const nextIndex = getIndex(nextToAdd);
      const nextValue = source[nextIndex] ?? 0;
      while (tail > head) {
        const tailPosition = deque[tail - 1] ?? 0;
        const tailValue = source[getIndex(tailPosition)] ?? 0;
        if (!shouldPopTail(nextValue, tailValue)) break;
        tail -= 1;
      }
      deque[tail] = nextToAdd;
      tail += 1;
      nextToAdd += 1;
    }

    const minPosition = position - radiusPx;
    while (tail > head && (deque[head] ?? 0) < minPosition) {
      head += 1;
    }

    output[getIndex(position)] = source[getIndex(deque[head] ?? position)] ?? 0;
  }
}

async function applyMatteMorphology(matte: Buffer, width: number, height: number, operation: "dilate" | "erode", radiusPx: number) {
  if (radiusPx <= 0) return Buffer.from(matte);
  await ensureSingleChannelBuffer(matte, width, height, "mask_morphology_input");

  const horizontal = Buffer.alloc(matte.length);
  const output = Buffer.alloc(matte.length);

  for (let y = 0; y < height; y += 1) {
    applyExtremaLine(matte, horizontal, width, radiusPx, (x) => y * width + x, operation);
  }
  for (let x = 0; x < width; x += 1) {
    applyExtremaLine(horizontal, output, height, radiusPx, (y) => y * width + x, operation);
  }

  return output;
}

function smoothstep(value: number) {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

function relaxDistance(distances: Uint32Array, targetIndex: number, neighborIndex: number, cost: number) {
  const neighborDistance = distances[neighborIndex] ?? MAX_DISTANCE;
  if (neighborDistance >= MAX_DISTANCE) return;
  const nextDistance = neighborDistance + cost;
  if (nextDistance < (distances[targetIndex] ?? MAX_DISTANCE)) {
    distances[targetIndex] = nextDistance;
  }
}

async function createInsideDistanceFeatherMatte(matte: Buffer, width: number, height: number, radiusPx: number) {
  await ensureSingleChannelBuffer(matte, width, height, "mask_feather");
  if (radiusPx <= 0) return Buffer.from(matte);

  const pixelCount = width * height;
  const distances = new Uint32Array(pixelCount);
  let hasEditablePixel = false;
  let hasLockedPixel = false;

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    if ((matte[pixelIndex] ?? 0) > 0) {
      distances[pixelIndex] = MAX_DISTANCE;
      hasEditablePixel = true;
    } else {
      distances[pixelIndex] = 0;
      hasLockedPixel = true;
    }
  }

  if (!hasEditablePixel) return Buffer.from(matte);
  if (!hasLockedPixel) return Buffer.from(matte);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (x > 0) relaxDistance(distances, index, index - 1, DISTANCE_SCALE);
      if (y > 0) relaxDistance(distances, index, index - width, DISTANCE_SCALE);
      if (x > 0 && y > 0) relaxDistance(distances, index, index - width - 1, DIAGONAL_DISTANCE);
      if (x + 1 < width && y > 0) relaxDistance(distances, index, index - width + 1, DIAGONAL_DISTANCE);
    }
  }

  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const index = y * width + x;
      if (x + 1 < width) relaxDistance(distances, index, index + 1, DISTANCE_SCALE);
      if (y + 1 < height) relaxDistance(distances, index, index + width, DISTANCE_SCALE);
      if (x + 1 < width && y + 1 < height) relaxDistance(distances, index, index + width + 1, DIAGONAL_DISTANCE);
      if (x > 0 && y + 1 < height) relaxDistance(distances, index, index + width - 1, DIAGONAL_DISTANCE);
    }
  }

  const radiusDistance = Math.max(1, radiusPx) * DISTANCE_SCALE;
  const output = Buffer.alloc(pixelCount);

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    const baseWeight = matte[pixelIndex] ?? 0;
    if (baseWeight <= 0) {
      output[pixelIndex] = 0;
      continue;
    }

    // Match the Photoshop-style layer mask feel: the first inside pixel starts soft,
    // then eases to the edited image as it moves deeper into the painted region.
    const edgeAdjustedDistance = Math.max(0, (distances[pixelIndex] ?? 0) - DISTANCE_SCALE / 2);
    output[pixelIndex] = Math.min(baseWeight, Math.round(baseWeight * smoothstep(edgeAdjustedDistance / radiusDistance)));
  }

  return output;
}

async function encodeOpenAiTransparentEditableMask(matte: Buffer, width: number, height: number) {
  const pixelCount = width * height;
  await ensureSingleChannelBuffer(matte, width, height, "provider_mask");
  const rgba = Buffer.alloc(pixelCount * 4);

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    const sourceIndex = pixelIndex * 4;
    rgba[sourceIndex] = 0;
    rgba[sourceIndex + 1] = 0;
    rgba[sourceIndex + 2] = 0;
    rgba[sourceIndex + 3] = 255 - (matte[pixelIndex] ?? 0);
  }

  return sharp(rgba, {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

async function createEditedWeightMatte(mask: DecodedImage, semantics: MaskSemantics, settings: InpaintMaskPipelineSettings) {
  const pixelCount = mask.width * mask.height;
  const userMatte = createUserEditableMatte(mask, semantics);
  let compositeBaseMatte = userMatte;
  let lockedBoundaryMatte = userMatte;
  let compositeDilatePx = settings.compositeDilatePx;
  let compositeShrinkPx = settings.compositeShrinkPx;
  const originalVisiblePixels = countVisibleMattePixels(userMatte);

  if (compositeDilatePx > 0) {
    const dilatedMatte = await applyMatteMorphology(userMatte, mask.width, mask.height, "dilate", compositeDilatePx);
    if (hasVisibleMattePixels(dilatedMatte)) {
      compositeBaseMatte = dilatedMatte;
      if (settings.lockedDiffBoundary === "safe_expanded_mask") {
        lockedBoundaryMatte = dilatedMatte;
      }
    } else {
      compositeDilatePx = 0;
    }
  }

  if (compositeShrinkPx > 0) {
    const shrunkenMatte = await applyMatteMorphology(compositeBaseMatte, mask.width, mask.height, "erode", compositeShrinkPx);
    const shrunkenVisiblePixels = countVisibleMattePixels(shrunkenMatte);
    if (hasVisibleMattePixels(shrunkenMatte) && shrunkenVisiblePixels >= Math.max(4, Math.round(originalVisiblePixels * 0.25))) {
      compositeBaseMatte = shrunkenMatte;
    } else {
      compositeShrinkPx = 0;
    }
  }

  if (settings.innerFeatherPx <= 0) {
    return {
      data: compositeBaseMatte,
      sourceMatte: lockedBoundaryMatte,
      featherMode: "none",
      providerDilatePx: settings.providerDilatePx,
      compositeDilatePx,
      compositeShrinkPx,
      innerFeatherPx: 0,
      lockedDiffBoundary: settings.lockedDiffBoundary,
      channelsBeforeBlur: 1,
      channelsAfterBlur: 1,
      channelsForComposite: 1,
    } satisfies EditedWeightMatte;
  }

  const featheredMatte = await createInsideDistanceFeatherMatte(compositeBaseMatte, mask.width, mask.height, settings.innerFeatherPx);
  const innerFeatheredMatte = Buffer.alloc(pixelCount);
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    innerFeatheredMatte[pixelIndex] =
      compositeBaseMatte[pixelIndex] > 0 ? Math.min(compositeBaseMatte[pixelIndex] ?? 0, featheredMatte[pixelIndex] ?? 0) : 0;
  }

  return {
    data: innerFeatheredMatte,
    sourceMatte: lockedBoundaryMatte,
    featherMode: "inside_only",
    providerDilatePx: settings.providerDilatePx,
    compositeDilatePx,
    compositeShrinkPx,
    innerFeatherPx: settings.innerFeatherPx,
    lockedDiffBoundary: settings.lockedDiffBoundary,
    channelsBeforeBlur: 1,
    channelsAfterBlur: 1,
    channelsForComposite: 1,
  } satisfies EditedWeightMatte;
}

async function resizeEditedImageToOriginal(edited: DecodedImage, original: ImageCompositeSize): Promise<DecodedImage> {
  const { data, info } = await sharp(edited.data, {
    raw: {
      width: edited.width,
      height: edited.height,
      channels: 4,
    },
  })
    .resize(original.width, original.height, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    data,
    width: info.width,
    height: info.height,
  };
}

function blendImages(original: DecodedImage, edited: DecodedImage, matte: Buffer) {
  const output = Buffer.alloc(original.data.length);
  const pixelCount = original.width * original.height;
  if (original.data.length !== pixelCount * 4 || edited.data.length !== pixelCount * 4) {
    throw new ImageCompositeError("raw_buffer_size_mismatch", "Image raw buffer length does not match dimensions", {
      originalByteLength: original.data.length,
      editedByteLength: edited.data.length,
      expectedByteLength: pixelCount * 4,
    });
  }
  if (matte.length !== pixelCount) {
    throw new ImageCompositeError("matte_size_mismatch", "Matte buffer length does not match dimensions", {
      matteByteLength: matte.length,
      expectedByteLength: pixelCount,
    });
  }

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    const weight = (matte[pixelIndex] ?? 0) / 255;
    const inverseWeight = 1 - weight;
    const sourceIndex = pixelIndex * 4;

    output[sourceIndex] = Math.round((original.data[sourceIndex] ?? 0) * inverseWeight + (edited.data[sourceIndex] ?? 0) * weight);
    output[sourceIndex + 1] = Math.round((original.data[sourceIndex + 1] ?? 0) * inverseWeight + (edited.data[sourceIndex + 1] ?? 0) * weight);
    output[sourceIndex + 2] = Math.round((original.data[sourceIndex + 2] ?? 0) * inverseWeight + (edited.data[sourceIndex + 2] ?? 0) * weight);
    output[sourceIndex + 3] = Math.round((original.data[sourceIndex + 3] ?? 255) * inverseWeight + (edited.data[sourceIndex + 3] ?? 255) * weight);
  }

  return output;
}

function computeLockedOutsideDiff(original: DecodedImage, output: Buffer, sourceMatte: Buffer): LockedOutsideDiff {
  const pixelCount = original.width * original.height;
  if (sourceMatte.length !== pixelCount || output.length !== pixelCount * 4) {
    throw new ImageCompositeError("diff_size_mismatch", "Diff buffers do not match image dimensions", {
      sourceMatteByteLength: sourceMatte.length,
      outputByteLength: output.length,
      expectedMatteByteLength: pixelCount,
      expectedOutputByteLength: pixelCount * 4,
    });
  }

  let max = 0;
  let pixelCountWithDiff = 0;
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    if ((sourceMatte[pixelIndex] ?? 0) > 0) continue;
    const sourceIndex = pixelIndex * 4;
    let pixelMax = 0;
    for (let channel = 0; channel < 4; channel += 1) {
      pixelMax = Math.max(pixelMax, Math.abs((original.data[sourceIndex + channel] ?? 0) - (output[sourceIndex + channel] ?? 0)));
    }
    if (pixelMax > 0) {
      pixelCountWithDiff += 1;
      max = Math.max(max, pixelMax);
    }
  }

  return {
    max,
    pixelCount: pixelCountWithDiff,
  };
}

export async function composeInpaintResult(input: ComposeInpaintResultInput): Promise<ComposeInpaintResultOutput> {
  const original = await decodeRgbaImage(input.originalImageBuffer, "original image");
  const mask = await decodeRgbaImage(input.maskImageBuffer, "mask image");
  const originalSize = { width: original.width, height: original.height };
  const maskSize = { width: mask.width, height: mask.height };
  assertSameSize("mask", maskSize, originalSize);

  const decodedEdited = await decodeRgbaImage(input.editedImageBuffer, "edited image");
  const editedOriginalSize = { width: decodedEdited.width, height: decodedEdited.height };
  const editedResizedForComposite =
    decodedEdited.width !== original.width || decodedEdited.height !== original.height;
  const edited = editedResizedForComposite ? await resizeEditedImageToOriginal(decodedEdited, originalSize) : decodedEdited;
  const editedFinalSize = { width: edited.width, height: edited.height };
  assertSameSize("edited", editedFinalSize, originalSize);

  const outputFormat = input.outputFormat ?? "png";
  const settings = resolveMaskPipelineSettings(original.width, original.height, input);
  const matte = await createEditedWeightMatte(mask, input.maskSemantics, settings);
  const outputRaw = blendImages(original, edited, matte.data);
  const lockedOutsideDiff = computeLockedOutsideDiff(original, outputRaw, matte.sourceMatte);
  const pipeline = sharp(outputRaw, {
    raw: {
      width: original.width,
      height: original.height,
      channels: 4,
    },
  });
  const buffer = outputFormat === "webp" ? await pipeline.webp({ quality: 100 }).toBuffer() : await pipeline.png().toBuffer();

  return {
    buffer,
    mimeType: outputFormat === "webp" ? "image/webp" : "image/png",
    metadata: {
      editMode: "inpaint",
      composeMode: "pixel_locked",
      savedImageKind: "composite",
      providerReturnedFullImage: true,
      usedEditedRawResult: false,
      redrawCompositeProfile: settings.redrawCompositeProfile,
      maskSemantics: input.maskSemantics,
      featherRadius: matte.innerFeatherPx,
      featherMode: matte.featherMode,
      providerDilatePx: matte.providerDilatePx,
      compositeDilatePx: matte.compositeDilatePx,
      compositeShrinkPx: matte.compositeShrinkPx,
      innerFeatherPx: matte.innerFeatherPx,
      lockedDiffBoundary: matte.lockedDiffBoundary,
      compositeOutputFormat: outputFormat,
      originalSize,
      maskSize,
      editedSize: editedOriginalSize,
      finalCompositeSize: originalSize,
      editedResizedForComposite,
      matteChannelsBeforeBlur: matte.channelsBeforeBlur,
      matteChannelsAfterBlur: matte.channelsAfterBlur,
      matteChannelsForComposite: matte.channelsForComposite,
      lockedOutsideDiffMax: lockedOutsideDiff.max,
      lockedOutsideDiffPixelCount: lockedOutsideDiff.pixelCount,
      rawEditAvailableForDebug: false,
      compositeAddedTextureRisk: lockedOutsideDiff.max > 0 || lockedOutsideDiff.pixelCount > 0,
      ...(editedResizedForComposite
        ? {
            editedOriginalSize,
            editedFinalSize,
          }
        : {}),
    },
  };
}

export async function createProviderInpaintMask(input: CreateProviderInpaintMaskInput): Promise<CreateProviderInpaintMaskOutput> {
  const mask = await decodeRgbaImage(input.maskImageBuffer, "mask image");
  const maskSize = { width: mask.width, height: mask.height };
  const settings = resolveMaskPipelineSettings(mask.width, mask.height, {
    providerDilatePx: input.providerDilatePx,
    redrawCompositeProfile: input.redrawCompositeProfile,
  });
  const userMatte = createUserEditableMatte(mask, input.maskSemantics);
  const providerMatte = await applyMatteMorphology(userMatte, mask.width, mask.height, "dilate", settings.providerDilatePx);
  const buffer = await encodeOpenAiTransparentEditableMask(providerMatte, mask.width, mask.height);

  return {
    buffer,
    mimeType: "image/png",
    metadata: {
      redrawCompositeProfile: settings.redrawCompositeProfile,
      providerDilatePx: settings.providerDilatePx,
      maskSize,
      maskSemantics: input.maskSemantics,
    },
  };
}
