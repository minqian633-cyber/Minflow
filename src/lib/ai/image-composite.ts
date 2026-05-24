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
  providerReturnedFullImage: true;
  usedEditedRawResult: false;
  maskSemantics: MaskSemantics;
  featherRadius: number;
  compositeOutputFormat: CompositeOutputFormat;
  originalSize: ImageCompositeSize;
  maskSize: ImageCompositeSize;
  editedSize: ImageCompositeSize;
  editedResizedForComposite: boolean;
  editedOriginalSize?: ImageCompositeSize;
  editedFinalSize?: ImageCompositeSize;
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

  if (featherRadius <= 0) return matte;

  return sharp(matte, {
    raw: {
      width: mask.width,
      height: mask.height,
      channels: 1,
    },
  })
    .blur(featherRadius)
    .raw()
    .toBuffer();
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
  const outputRaw = blendImages(original, edited, matte);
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
      providerReturnedFullImage: true,
      usedEditedRawResult: false,
      maskSemantics: input.maskSemantics,
      featherRadius,
      compositeOutputFormat: outputFormat,
      originalSize,
      maskSize,
      editedSize: editedOriginalSize,
      editedResizedForComposite,
      ...(editedResizedForComposite
        ? {
            editedOriginalSize,
            editedFinalSize,
          }
        : {}),
    },
  };
}
