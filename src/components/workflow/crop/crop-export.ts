import type { CropPixelRect } from "./crop-geometry";

type ExportImageCropInput = {
  imageUrl: string;
  cropPixelRect: CropPixelRect;
  outputMimeType?: "image/png" | "image/jpeg" | "image/webp";
};

function loadImageForCrop(imageUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("crop-image-load-failed"));
    image.src = imageUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("crop-image-export-failed"));
        return;
      }
      resolve(blob);
    }, mimeType);
  });
}

export async function exportImageCropToBlob({
  imageUrl,
  cropPixelRect,
  outputMimeType = "image/png",
}: ExportImageCropInput) {
  const image = await loadImageForCrop(imageUrl);
  const sourceX = Math.max(0, Math.round(cropPixelRect.x));
  const sourceY = Math.max(0, Math.round(cropPixelRect.y));
  const sourceWidth = Math.max(1, Math.round(cropPixelRect.width));
  const sourceHeight = Math.max(1, Math.round(cropPixelRect.height));
  const canvas = document.createElement("canvas");
  canvas.width = sourceWidth;
  canvas.height = sourceHeight;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("crop-canvas-unavailable");

  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, sourceWidth, sourceHeight);
  return canvasToBlob(canvas, outputMimeType);
}
