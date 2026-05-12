import sharp from "sharp";

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export async function createDesignedSeparator(input: {
  width: number;
  height?: number;
  topColor: { r: number; g: number; b: number };
  bottomColor: { r: number; g: number; b: number };
}) {
  const height = Math.max(16, Math.min(48, input.height || 28));
  const raw = Buffer.alloc(input.width * height * 3);

  for (let y = 0; y < height; y += 1) {
    const t = height <= 1 ? 0 : y / (height - 1);
    for (let x = 0; x < input.width; x += 1) {
      const index = (y * input.width + x) * 3;
      raw[index] = clampByte(input.topColor.r * (1 - t) + input.bottomColor.r * t);
      raw[index + 1] = clampByte(input.topColor.g * (1 - t) + input.bottomColor.g * t);
      raw[index + 2] = clampByte(input.topColor.b * (1 - t) + input.bottomColor.b * t);
    }
  }

  return sharp(raw, { raw: { width: input.width, height, channels: 3 } }).png().toBuffer();
}
