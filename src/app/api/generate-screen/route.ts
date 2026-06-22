/* eslint-disable @typescript-eslint/no-explicit-any */

// 生成详情页单屏图片，并把结果尽量落成本地可访问资源。
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import sharp from "sharp";
import { resolveApiSettingsRuntimeConfig } from "@/lib/api-settings-resolver";

const PROMPT_ROOT = process.env.MINFLOW_DETAIL_PROMPT_ROOT || join(process.cwd(), "tishici");
const PUBLIC_ASSET_DIR = join(process.cwd(), "public", "minflow-assets");
const PUBLIC_ASSET_URL_PREFIX = "/minflow-assets";

const screenNames = [
  "首屏海报/母版",
  "痛点/需求页",
  "卖点拆解A",
  "卖点拆解B",
  "材质/成分/结构页",
  "场景/人群/使用状态页",
  "细节/质地/工艺页",
  "对比页",
  "使用方法/操作步骤页",
  "适用说明/选择指南页",
  "包装清单/到手展示页",
  "信任背书页",
  "收尾成交页",
];

function normalizeAspectRatio(aspectRatio: string) {
  const validRatios = new Set(["1:1", "3:4", "4:3", "2:3", "3:2", "16:9", "9:16"]);

  return validRatios.has(aspectRatio) ? aspectRatio : "3:4";
}

function getOutputSize(aspectRatio: string, resolution: string) {
  const ratio = normalizeAspectRatio(aspectRatio);
  const normalizedResolution = ["1K", "2K", "4K"].includes(resolution) ? resolution : "1K";
  const sizeMap: Record<string, Record<string, string>> = {
    "1K": {
      "1:1": "1024x1024",
      "3:4": "896x1200",
      "4:3": "1200x896",
      "2:3": "848x1264",
      "3:2": "1264x848",
      "16:9": "1376x768",
      "9:16": "768x1376",
    },
    "2K": {
      "1:1": "2048x2048",
      "3:4": "1792x2400",
      "4:3": "2400x1792",
      "2:3": "1696x2528",
      "3:2": "2528x1696",
      "16:9": "2752x1536",
      "9:16": "1536x2752",
    },
    "4K": {
      "1:1": "4096x4096",
      "3:4": "3584x4800",
      "4:3": "4800x3584",
      "2:3": "3392x5056",
      "3:2": "5056x3392",
      "16:9": "5504x3072",
      "9:16": "3072x5504",
    },
  };

  return sizeMap[normalizedResolution][ratio];
}

function getPromptDir(hasSellingPoint: boolean, hasDesignReq: boolean) {
  if (hasSellingPoint && hasDesignReq) return "有-2";
  if (hasSellingPoint) return "有卖点";
  if (hasDesignReq) return "有设计";
  return "空-1";
}

function alignPromptReferenceOrder(prompt: string, screenIndex: number) {
  if (screenIndex === 1) {
    return prompt
      .replace("请基于我上传的详情页第一屏母版，继续生成下一张电商详情页。", "请基于我上传的产品白底图，生成第1张电商详情页。")
      .replace("- 第一张参考图：详情页第一屏母版，用于延续整体视觉风格", "- 第一张参考图：产品白底图，用于确保产品外观、结构、比例、材质和品牌信息准确一致")
      .replace("- 第二张参考图：产品白底图，用于确保产品外观、结构、比例、材质和品牌信息准确一致", "")
      .replace("生成一张新的详情页页面，延续第一屏建立的整体视觉体系，但这是一张全新的页面，不是简单重复首屏内容。", "生成详情页第1屏页面，建立整套详情页的视觉体系，同时准确呈现产品本身。")
      .replace(/- 虽然要延续母版风格，但本页布局要与上一页有明显区别/g, "- 作为第1屏，需要建立清晰的主视觉风格")
      .replace(/- 不要做成首屏的翻版\n?/g, "")
      .replace(/- 不要重复首屏已经表达过的主标题结构\n?/g, "");
  }

  return prompt
    .replace("请基于我上传的详情页第一屏母版，继续生成下一张电商详情页。", "请基于我上传的产品白底图和详情页第一屏母版，继续生成下一张电商详情页。")
    .replace("- 第一张参考图：详情页第一屏母版，用于延续整体视觉风格", "- 第一张参考图：产品白底图，用于确保产品外观、结构、比例、材质和品牌信息准确一致")
    .replace("- 第二张参考图：产品白底图，用于确保产品外观、结构、比例、材质和品牌信息准确一致", "- 第二张参考图：详情页第一屏母版，用于延续整体视觉风格")
    .replace(/虽然要延续母版风格/g, "虽然要延续第1屏母版风格");
}

async function parseApiResponse(response: Response) {
  const text = await response.text();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function extractText(payload: any) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") return item;
        if (typeof item?.text === "string") return item.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  if (typeof payload?.raw === "string") return payload.raw;
  if (typeof payload?.error?.message === "string") return payload.error.message;
  if (typeof payload?.message === "string") return payload.message;

  return "";
}

function imageFromString(value: string) {
  const dataUrl = value.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\r\n]+/)?.[0]?.replace(/\s/g, "");
  if (dataUrl) return dataUrl;

  const markdownUrl = value.match(/!\[[^\]]*]\((https?:\/\/[^)\s]+)\)/)?.[1];
  if (markdownUrl) return markdownUrl;

  const imageUrl = value.match(/https?:\/\/[^\s"'<>)]*\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>)]*)?/i)?.[0];
  if (imageUrl) return imageUrl;

  return "";
}

function extractImageUrl(payload: any): string {
  const direct = payload?.data?.[0];
  if (typeof direct?.url === "string") return direct.url;
  if (typeof direct?.b64_json === "string") return `data:image/png;base64,${direct.b64_json}`;

  const message = payload?.choices?.[0]?.message;
  if (typeof message?.content === "string") {
    const image = imageFromString(message.content);
    if (image) return image;
  }

  if (Array.isArray(message?.content)) {
    for (const item of message.content) {
      if (typeof item === "string") {
        const image = imageFromString(item);
        if (image) return image;
      }
      if (typeof item?.image_url?.url === "string") return item.image_url.url;
      if (typeof item?.url === "string") return item.url;
      if (typeof item?.b64_json === "string") return `data:image/png;base64,${item.b64_json}`;
    }
  }

  const image = imageFromString(JSON.stringify(payload));
  return image;
}

function parseOutputSize(outputSize: string) {
  const match = outputSize.match(/^(\d+)x(\d+)$/);
  if (!match) return null;

  return {
    width: Number(match[1]),
    height: Number(match[2]),
  };
}

async function getImageDimensions(imageUrl: string) {
  let buffer: Buffer;

  if (imageUrl.startsWith("data:image/")) {
    const base64 = imageUrl.split(",")[1];
    if (!base64) throw new Error("Generated image data is empty");
    buffer = Buffer.from(base64, "base64");
  } else {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`Failed to load generated image for size check: ${response.status}`);
    }
    buffer = Buffer.from(await response.arrayBuffer());
  }

  const metadata = await sharp(buffer).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Unable to read generated image dimensions");
  }

  return {
    width: metadata.width,
    height: metadata.height,
  };
}

async function assertGeneratedSize(imageUrl: string, outputSize: string) {
  const expected = parseOutputSize(outputSize);
  if (!expected) return null;

  const actual = await getImageDimensions(imageUrl);
  if (actual.width !== expected.width || actual.height !== expected.height) {
    throw new Error(
      `Generated image size mismatch: expected ${expected.width}x${expected.height}, got ${actual.width}x${actual.height}`
    );
  }

  return actual;
}

function mimeToExtension(mimeType: string) {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  return "png";
}

async function saveGeneratedImageLocally(imageUrl: string, screenIndex: number) {
  if (imageUrl.startsWith(`${PUBLIC_ASSET_URL_PREFIX}/`)) return imageUrl;

  try {
    let buffer: Buffer;
    let mimeType = "image/png";

    if (imageUrl.startsWith("data:image/")) {
      const match = imageUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) throw new Error("Generated image is not a valid data URL");
      mimeType = match[1];
      buffer = Buffer.from(match[2], "base64");
    } else {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error(`Failed to download generated image: ${response.status}`);
      mimeType = response.headers.get("content-type") || mimeType;
      buffer = Buffer.from(await response.arrayBuffer());
    }

    await mkdir(PUBLIC_ASSET_DIR, { recursive: true });
    const extension = mimeToExtension(mimeType);
    const filename = `detail-screen-${Date.now()}-${screenIndex}-${randomUUID()}.${extension}`;
    await writeFile(join(PUBLIC_ASSET_DIR, filename), buffer);
    return `${PUBLIC_ASSET_URL_PREFIX}/${filename}`;
  } catch (error) {
    console.warn("[generate-screen] 保存生成图片到本地失败，继续使用原始地址", error);
    return imageUrl;
  }
}

function extensionToMime(filePath: string) {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/png";
}

function bufferToArrayBuffer(buffer: Buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

function isPathInsideDirectory(root: string, targetPath: string) {
  const relativePath = relative(root, targetPath);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

async function imageUrlToBlob(url: string, index: number) {
  if (url.startsWith("data:image/")) {
    const match = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error(`Reference image ${index + 1} is not a valid data URL`);

    const mimeType = match[1];
    const buffer = Buffer.from(match[2], "base64");
    return {
      blob: new Blob([bufferToArrayBuffer(buffer)], { type: mimeType }),
      filename: `reference-${index + 1}.${mimeToExtension(mimeType)}`,
    };
  }

  if (url.startsWith("/")) {
    const publicRoot = resolve(process.cwd(), "public");
    const publicPath = resolve(publicRoot, url.split(/[?#]/)[0].replace(/^\/+/, ""));
    if (!isPathInsideDirectory(publicRoot, publicPath)) {
      throw new Error(`Reference image ${index + 1} path is not allowed`);
    }

    const buffer = readFileSync(publicPath);
    const mimeType = extensionToMime(publicPath);
    return {
      blob: new Blob([bufferToArrayBuffer(buffer)], { type: mimeType }),
      filename: `reference-${index + 1}.${mimeToExtension(mimeType)}`,
    };
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load reference image ${index + 1}: ${response.status}`);
  }

  const contentType = response.headers.get("content-type") || "image/png";
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    blob: new Blob([bufferToArrayBuffer(buffer)], { type: contentType }),
    filename: `reference-${index + 1}.${mimeToExtension(contentType)}`,
  };
}

async function postImageEdit(baseUrl: string, apiKey: string, formData: FormData) {
  const response = await fetch(`${baseUrl}/v1/images/edits`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: formData,
  });

  const payload = await parseApiResponse(response);
  if (!response.ok) {
    throw new Error(extractText(payload) || `Comfly image edit failed: ${response.status}`);
  }

  return payload;
}

async function generateImageWithReferencesByEditApi(prompt: string, referenceImages: string[], outputSize: string) {
  const runtimeConfig = await resolveApiSettingsRuntimeConfig({ capability: "image", allowEnvFallback: true });
  if (!runtimeConfig.ok) {
    throw new Error(runtimeConfig.message);
  }

  const formData = new FormData();
  formData.set("model", runtimeConfig.modelId);
  formData.set("prompt", prompt);
  formData.set("size", outputSize);
  formData.set("quality", "high");

  const imageFiles = await Promise.all(referenceImages.map((url, index) => imageUrlToBlob(url, index)));
  for (const image of imageFiles) {
    formData.append("image[]", image.blob, image.filename);
  }

  const payload = await postImageEdit(runtimeConfig.baseUrl, runtimeConfig.apiKey, formData);

  const imageUrl = extractImageUrl(payload);
  if (!imageUrl) {
    const text = extractText(payload);
    throw new Error(text ? `Comfly returned text but no edited image: ${text.slice(0, 300)}` : "Comfly returned no edited image");
  }

  await assertGeneratedSize(imageUrl, outputSize);

  return { imageUrl, raw: payload };
}

export async function POST(req: NextRequest) {
  try {
    let body;
    try {
      body = await req.json();
    } catch (e) {
      console.error("[generate-screen] Failed to parse request body:", e);
      return NextResponse.json({ success: false, error: "请求体解析失败" }, { status: 400 });
    }

    if (process.env.NODE_ENV === "development") {
      const rawReferenceImages = Array.isArray(body.referenceImages) ? body.referenceImages : [];
      const firstReferenceImage = rawReferenceImages[0];
      console.info("[generate-screen] request received", {
        screenIndex: body.screenIndex,
        hasProductName: typeof body.productName === "string" && body.productName.trim().length > 0,
        productNameLength: typeof body.productName === "string" ? body.productName.length : undefined,
        referenceImagesCount: rawReferenceImages.length,
        firstReferenceImageLength: typeof firstReferenceImage === "string" ? firstReferenceImage.length : undefined,
      });
    }

    const {
      screenIndex,
      productName,
      referenceImages,
      aspectRatio,
      resolution,
      imageCount,
      language,
      productDesc,
      designReq,
      screenTitle,
      screenCopy,
      longPage,
    } = body;

    if (process.env.NODE_ENV === "development") {
      console.info("[generate-screen] normalized request", {
        screenIndex,
        hasProductName: typeof productName === "string" && productName.trim().length > 0,
        referenceImagesCount: Array.isArray(referenceImages) ? referenceImages.length : undefined,
      });
    }

    if (!screenIndex || screenIndex < 1 || screenIndex > screenNames.length) {
      return NextResponse.json({ success: false, error: `screenIndex 必须在 1-${screenNames.length} 之间` }, { status: 400 });
    }

    const screenSellingPoint = typeof screenCopy === "string" ? screenCopy.trim() : "";
    const productSellingPoint = typeof productDesc === "string" ? productDesc.trim() : "";
    const sellingPointText = [screenSellingPoint, productSellingPoint].filter(Boolean).join("\n");
    const hasSellingPoint = !!sellingPointText;
    const hasDesignReq = !!designReq?.trim();
    const promptDir = getPromptDir(hasSellingPoint, hasDesignReq);
    const promptPath = join(PROMPT_ROOT, promptDir, `${screenIndex}.txt`);

    let promptTemplate: string;
    try {
      promptTemplate = readFileSync(promptPath, "utf-8");
    } catch {
      return NextResponse.json({ success: false, error: `找不到第${screenIndex}屏提示词文件` }, { status: 500 });
    }

    // 构建场景提示词
    const scenePrompt = alignPromptReferenceOrder(promptTemplate, screenIndex)
      .replace(/\[产品名称\]/g, productName || "")
      .replace(/\{productName\}/g, productName || "")
      .replace(/{{图片比例}}/g, aspectRatio || "3:4")
      .replace(/{{图片分辨率}}/g, resolution || "1K")
      .replace(/{{图片数量}}/g, String(imageCount || screenNames.length))
      .replace(/{{当前屏号}}/g, String(screenIndex || "1"))
      .replace(/{{设计风格}}/g, designReq || "无特殊要求")
      .replace(/{{卖点A}}/g, sellingPointText || screenTitle || "")
      .replace(/{{卖点B}}/g, sellingPointText || screenTitle || "")
      .replace(/中文内容需要自然、工整、美观/g, `${language || "中文"}内容需要自然、工整、美观`);

    const validRefImages = Array.isArray(referenceImages) ? referenceImages.filter((url: string) => typeof url === "string" && url.length > 0) : [];

    if (validRefImages.length === 0) {
      return NextResponse.json({ success: false, error: "缺少商品白底参考图，请先上传商品图" }, { status: 400 });
    }

    const normalizedAspectRatio = normalizeAspectRatio(aspectRatio);
    const outputSize = getOutputSize(aspectRatio, resolution);
    const referenceRule =
      screenIndex === 1
        ? "参考图1是白底产品图，是产品外观的最高优先级约束。必须严格保持产品的形状、结构、颜色、材质、配件数量和关键细节。"
        : "参考图1是白底产品图，是产品外观的最高优先级约束；参考图2是第1屏生成的海报图，只用于延续版式、光影、字体氛围和整体风格，不得用参考图2替代或改变产品本身。";
    const longPageInstruction = longPage?.sectionPayload
      ? `Long-page strategy route:
- page_type: ${longPage.pageType}
- strategyName: ${longPage.strategyName}
- lockType: ${longPage.sectionPayload.lock?.lockType}
- sectionGenerationPayload: ${JSON.stringify(longPage.sectionPayload)}
If page_type is seamless_scene_longpage, use the lock to maintain anchor continuity, product identity, lighting, typography, graphic language, and soft stitch edges.
If page_type is reference_replicate_longpage, do not force background seamlessness; keep clear module boundaries, shared cards, icons, fonts, margins, and design-system rhythm.
Do not copy reference brand, original copy, original product parameters, original materials, people, logos, certifications, or platform badges.`
      : "";
    const generationPrompt = `Generate exactly one high-end Chinese e-commerce product-detail-page image.

Use the uploaded reference image(s) as real visual inputs, not just inspiration.
Reference rule:
${referenceRule}

Hard product lock:
- The product in reference image 1 is the exact product to use.
- Do not redesign, replace, simplify, or convert it into another product in the same category.
- Preserve the visible silhouette, proportions, color blocks, material, accessories, label/brand text, cap/lid/handle/strap position, and key details.
- Only the background, layout, lighting, typography, decorative elements, and detail-page information modules may change.

Page task:
- Product name: ${productName || "the product in reference image 1"}
- Screen: ${screenIndex} / ${screenNames[screenIndex - 1]}
- Aspect ratio: ${normalizedAspectRatio}
- Resolution preference: ${resolution || "1K"}
- Exact output size: ${outputSize}
- Language: ${language || "Chinese"}
- Selling points: ${sellingPointText || "Infer from the product reference image."}
- Design requirement: ${designReq || "Clean, premium, professional e-commerce detail page."}

Concise template guidance:
${scenePrompt.replace(/\s+/g, " ").slice(0, 900)}

${longPageInstruction}

Return only the generated image. Do not return explanation text.`;

    let generated: { imageUrl: string; raw: any };
    try {
      generated = await generateImageWithReferencesByEditApi(generationPrompt, validRefImages, outputSize);
    } catch (e: any) {
      return NextResponse.json(
        {
          success: false,
          error: `Comfly 图片生成失败：${e.message || "未知错误"}`,
        },
        { status: 500 }
      );
    }

    const localImageUrl = await saveGeneratedImageLocally(generated.imageUrl, screenIndex);
    const result: Record<string, unknown> = {
      success: true,
      screenIndex,
      screenName: screenNames[screenIndex - 1],
    };

    if (localImageUrl.startsWith("data:image/")) {
      result.dataUrl = localImageUrl;
      result.base64 = localImageUrl.split(",")[1];
    } else {
      result.url = localImageUrl;
    }

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "生成图片失败" }, { status: 500 });
  }
}
