import sharp from "sharp";

export type MaskSemantics = "transparent_is_editable" | "white_is_editable" | "black_is_editable";
export type CompositeOutputFormat = "png" | "webp";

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
  maskSemantics: MaskSemantics;
  featherRadius: number;
  featherMode: "none" | "inside_only";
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
  channelsBeforeBlur: number;
  channelsAfterBlur: number;
  channelsForComposite: 1;
};

type LockedOutsideDiff = {
  max: number;
  pixelCount: number;
};

type ComposeInpaintResultInput = {
  originalImageBuffer: Buffer;
  editedImageBuffer: Buffer;
  maskImageBuffer: Buffer;
  maskSemantics: MaskSemantics;
  featherRadius?: number;
  outputFormat?: CompositeOutputFormat;
};

type ComposeInpaintResultOutput = {
  buffer: Buffer;
  mimeType: "image/png" | "image/webp";
  metadata: InpaintCompositeMetadata;
};

function clampFeatherRadius(value: number, width: number, height: number) {
  if (Number.isFinite(value)) {
    return Math.max(0, Math.min(16, Math.round(value)));
  }

  const adaptiveRadius = Math.round(Math.min(width, height) * 0.003);
  return Math.max(2, Math.min(8, adaptiveRadius));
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

async function createEditedWeightMatte(mask: DecodedImage, semantics: MaskSemantics, featherRadius: number) {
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

  if (featherRadius <= 0) {
    return {
      data: matte,
      sourceMatte: matte,
      featherMode: "none",
      channelsBeforeBlur: 1,
      channelsAfterBlur: 1,
      channelsForComposite: 1,
    } satisfies EditedWeightMatte;
  }

  const { data, info } = await sharp(matte, {
    raw: {
      width: mask.width,
      height: mask.height,
      channels: 1,
    },
  })
    .blur(featherRadius)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels !== 1 || data.length !== pixelCount) {
    throw new ImageCompositeError("mask_feather_failed", "Feathered mask matte has invalid channel layout", {
      width: mask.width,
      height: mask.height,
      channels: info.channels,
      byteLength: data.length,
    });
  }

  const innerFeatheredMatte = Buffer.alloc(pixelCount);
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    // Pixel locking means the user-mask exterior must remain exact original pixels.
    innerFeatheredMatte[pixelIndex] = matte[pixelIndex] > 0 ? Math.min(matte[pixelIndex], data[pixelIndex] ?? 0) : 0;
  }

  return {
    data: innerFeatheredMatte,
    sourceMatte: matte,
    featherMode: "inside_only",
    channelsBeforeBlur: 1,
    channelsAfterBlur: info.channels,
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
  const featherRadius = clampFeatherRadius(input.featherRadius ?? Number.NaN, original.width, original.height);
  const matte = await createEditedWeightMatte(mask, input.maskSemantics, featherRadius);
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
      maskSemantics: input.maskSemantics,
      featherRadius,
      featherMode: matte.featherMode,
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
