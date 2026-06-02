import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import sharp from "sharp";
import { assetMediaUrlToRef, resolveAssetMediaPath } from "@/lib/asset-media-store";
import { historyMediaUrlToRef, resolveHistoryMediaPath } from "@/lib/history-media-store";
import type { JoinPlan, LongPageType, SectionBoundaryContract } from "../../types/longpage";
import { analyzeJoinFeasibility } from "./stitch/JoinFeasibilityAnalyzer";
import { mergeImagesWithJoinPlan, type StitchImageBuffer } from "./stitch/SeamSearchBlender";

const PUBLIC_LONGPAGE_DIR = join(process.cwd(), "public", "minflow-detail-longpages");
const PUBLIC_LONGPAGE_URL_PREFIX = "/minflow-detail-longpages";

export interface StitchLongPageOptions {
  pageType?: LongPageType;
  boundaryContracts?: SectionBoundaryContract[];
  joinPlans?: JoinPlan[];
}

function resolveStoredImagePath(imageUrl: string) {
  const cleanUrl = imageUrl.split(/[?#]/)[0];
  const assetRef = assetMediaUrlToRef(cleanUrl);
  if (assetRef) return resolveAssetMediaPath(assetRef, { imageOnly: true });

  const historyRef = historyMediaUrlToRef(cleanUrl);
  if (historyRef) return resolveHistoryMediaPath(historyRef, { imageOnly: true });

  return null;
}

function isPathInsideDirectory(root: string, targetPath: string) {
  const relativePath = relative(root, targetPath);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

async function bufferFromUrl(imageUrl: string) {
  if (imageUrl.startsWith("data:image/")) {
    const base64 = imageUrl.split(",")[1];
    if (!base64) throw new Error("Image data is empty");
    return Buffer.from(base64, "base64");
  }

  const storedImagePath = resolveStoredImagePath(imageUrl);
  if (storedImagePath) return readFile(storedImagePath);
  if (imageUrl.startsWith("/api/asset-media/") || imageUrl.startsWith("/api/history-media/")) {
    throw new Error("Stored image path is not readable for stitching.");
  }

  if (imageUrl.startsWith("/")) {
    const publicRoot = resolve(process.cwd(), "public");
    const publicPath = resolve(publicRoot, imageUrl.split(/[?#]/)[0].replace(/^\/+/, ""));
    if (!isPathInsideDirectory(publicRoot, publicPath)) throw new Error("Image path is not allowed");
    return readFile(publicPath);
  }

  const response = await fetch(imageUrl);
  if (!response.ok) throw new Error(`Failed to fetch image for stitching: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function readImage(url: string) {
  const buffer = await bufferFromUrl(url);
  const metadata = await sharp(buffer, { limitInputPixels: false }).metadata();
  if (!metadata.width || !metadata.height) throw new Error("Unable to read image size for stitching");
  return { buffer, width: metadata.width, height: metadata.height };
}

async function normalizeImage(input: Awaited<ReturnType<typeof readImage>>, targetWidth: number): Promise<StitchImageBuffer> {
  const resizedBuffer = await sharp(input.buffer, { limitInputPixels: false })
    .resize({ width: targetWidth, withoutEnlargement: true })
    .png()
    .toBuffer();
  const metadata = await sharp(resizedBuffer, { limitInputPixels: false }).metadata();
  return {
    buffer: resizedBuffer,
    width: metadata.width || targetWidth,
    height: metadata.height || Math.round((input.height * targetWidth) / input.width),
  };
}

async function hardStackImages(images: StitchImageBuffer[]) {
  const width = images[0].width;
  const totalHeight = images.reduce((sum, image) => sum + image.height, 0);
  let top = 0;
  const composites: sharp.OverlayOptions[] = [];
  for (const image of images) {
    composites.push({ input: image.buffer, top, left: 0 });
    top += image.height;
  }
  const buffer = await sharp({
    create: {
      width,
      height: totalHeight,
      channels: 3,
      background: "#ffffff",
    },
  })
    .composite(composites)
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
  return { buffer, width, height: totalHeight };
}

function finalSeamlessJoinPlan(plan: JoinPlan): JoinPlan {
  if (
    (plan.decision === "designed_separator" || plan.decision === "bridge_regen") &&
    plan.metrics.canFindLowEnergySeam &&
    plan.metrics.textCrossingRisk <= 0.35 &&
    plan.metrics.subjectCrossingRisk <= 0.4
  ) {
    return {
      ...plan,
      decision: "seam_search_blend",
      fallback: undefined,
      reason: [
        ...plan.reason,
        "Final seamless stitch used low-energy seam search to avoid a visible separator or bridge band.",
      ],
    };
  }

  return plan;
}

async function stitchSeamlessImages(
  urls: string[],
  images: StitchImageBuffer[],
  options: StitchLongPageOptions
) {
  const sections = urls.map((url, index) => ({
    sectionId: index + 1,
    imageUrl: url,
    boundaryContract: options.boundaryContracts?.find((contract) => contract.sectionId === index + 1),
  }));
  const joinPlans = options.joinPlans?.length ? options.joinPlans : await analyzeJoinFeasibility(sections);
  let current = images[0];

  for (let index = 1; index < images.length; index += 1) {
    const pair: [number, number] = [index, index + 1];
    const joinPlan = finalSeamlessJoinPlan(joinPlans.find((plan) => plan.pair[0] === pair[0] && plan.pair[1] === pair[1]) || {
      pair,
      metrics: {
        overlapSSIM: 0,
        featureMatchCount: 0,
        lineContinuityScore: 0,
        textCrossingRisk: 0,
        subjectCrossingRisk: 0,
        brightnessDelta: 0,
        colorTemperatureDelta: 0,
        backgroundSmoothnessScore: 0,
        objectOcclusionRisk: 0,
        canFindLowEnergySeam: false,
      },
      decision: "designed_separator" as const,
      reason: ["Missing join plan; inserted designed separator instead of fake seamless stitch."],
      overlapPx: 0,
      fallback: "designed_separator_applied" as const,
    });
    current = await mergeImagesWithJoinPlan(current, images[index], joinPlan);
  }

  return current;
}

export async function stitchLongPageImages(imageUrls: string[], options: StitchLongPageOptions = {}) {
  const urls = imageUrls.filter(Boolean);
  if (urls.length === 0) return "";

  const inputs = await Promise.all(urls.map((url) => readImage(url)));
  const targetWidth = Math.min(...inputs.map((input) => input.width));
  const images = await Promise.all(inputs.map((input) => normalizeImage(input, targetWidth)));
  const result = options.pageType === "seamless_scene_longpage"
    ? await stitchSeamlessImages(urls, images, options)
    : await hardStackImages(images);

  await mkdir(PUBLIC_LONGPAGE_DIR, { recursive: true });
  const filename = `longpage-${Date.now()}-${randomUUID()}.jpg`;
  await sharp(result.buffer, { limitInputPixels: false })
    .jpeg({ quality: 92, mozjpeg: true })
    .toFile(join(PUBLIC_LONGPAGE_DIR, filename));

  return `${PUBLIC_LONGPAGE_URL_PREFIX}/${filename}`;
}
