import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const helper = readSource("src/lib/api-settings-image-profiles.ts");
const imageRoute = readSource("src/app/api/ai/image/route.ts");
const providers = readSource("src/lib/api-settings-providers.ts");
const resolver = readSource("src/lib/api-settings-resolver.ts");
const apiSettingsWorkspace = readSource("src/components/workflow/api-settings/ApiSettingsWorkspace.tsx");
const modelOptions = readSource("src/components/workflow/api-settings/use-api-settings-model-options.ts");
const bottomPromptBar = readSource("src/components/workflow/BottomPromptBar.tsx");
const comfly = readSource("src/lib/comfly.ts");
const tauriAiImage = readSource("src-tauri/src/ai_image.rs");

assert(
  packageJson.scripts?.["verify:api-image-profiles"] === "node scripts/verify-api-image-profiles.mjs",
  "package.json must expose verify:api-image-profiles"
);

assertIncludes(helper, "export type ImageGenerationProfileId", "image profile id type");
assertIncludes(helper, "export function resolveImageGenerationProfile", "image profile resolver");
assertIncludes(helper, "export function resolveImageGenerationLayout", "image layout resolver");
assertIncludes(helper, "normalizeImageGenerationAspectRatio", "shared image ratio normalizer");
assertIncludes(helper, "normalizeImageGenerationResolution", "shared image resolution normalizer");
assertIncludes(helper, "normalizeImageGenerationQuality", "shared image quality normalizer");
assertIncludes(helper, "ImageGenerationCustomSizeMap", "shared custom size map type");
assertIncludes(helper, "normalizeImageGenerationCustomSizeMap", "shared custom size map normalizer");
assertIncludes(helper, "normalizeImageGenerationProfileId", "shared image profile id normalizer");
assertIncludes(helper, "imageGenerationProfileOptions", "shared image profile options");
assertIncludes(helper, "openai_size", "OpenAI image profile");
assertIncludes(helper, "openai_compatible_size", "OpenAI-compatible image profile");
assertIncludes(helper, "gemini_image_config", "Gemini image config profile");
assertIncludes(helper, "grsai_gpt_image", "GrsAI GPT image profile");
assertIncludes(helper, "volcengine_size", "Volcengine image size profile");
assertIncludes(helper, "grsai_nano_banana", "GrsAI image generate protocol profile");
assertIncludes(helper, "supportsQuality: false", "non-GPT profile quality gating");
assertIncludes(helper, '"3:4": "896x1200"', "Gemini/Banana 1K 3:4 reference size");
assertIncludes(helper, '"21:9": "3168x1344"', "Gemini/Banana 2K 21:9 reference size");
assertIncludes(helper, '"1:1": "4096x4096"', "Gemini/Banana 4K square reference size");
assertIncludes(helper, "grsaiGptImageSizeByResolutionAndRatio", "GrsAI GPT image dedicated size table");
assertIncludes(helper, '"16:9": "2048x1152"', "GrsAI GPT image 2K 16:9 size");
assertIncludes(helper, '"21:9": "3840x1648"', "GrsAI GPT image 4K 21:9 size");

assertIncludes(imageRoute, "@/lib/api-settings-image-profiles", "image route uses shared image profiles");
assertIncludes(imageRoute, "resolveImageGenerationLayout({", "image route resolves profile layout");
assertIncludes(imageRoute, "normalizeImageGenerationAspectRatio(body.ratio)", "image route uses shared ratio normalization");
assertIncludes(imageRoute, "normalizeImageGenerationResolution(body.resolution)", "image route uses shared resolution normalization");
assertIncludes(imageRoute, "normalizeImageGenerationQuality(body.quality)", "image route uses shared quality normalization");
assertIncludes(imageRoute, "profileId: providerRuntimeConfig.imageProfileId", "image route threads provider image profile override");
assertIncludes(imageRoute, "customSizeMap: providerRuntimeConfig.imageSizeOverrides", "image route threads provider image size overrides");
assertIncludes(imageRoute, "quality: layout.supportsQuality ? quality : undefined", "image route omits quality for unsupported profiles");
assertIncludes(imageRoute, "profileId: layout.profileId", "image route logs resolved profile id");
assertIncludes(imageRoute, "sizeSource: layout.sizeSource", "image route logs resolved size source");
assertIncludes(imageRoute, "supportsQuality: layout.supportsQuality", "image route logs resolved quality support");
assertNotIncludes(imageRoute, "const defaultSizeByResolutionAndRatio", "image route should not own default size table");
assertNotIncludes(imageRoute, "const referenceSizeByResolutionAndRatio", "image route should not own reference size table");
assertNotIncludes(imageRoute, "function isReferenceSizeImageModel", "image route should not own profile detection");

assertIncludes(providers, "imageModelProfiles: ApiSettingsProviderImageModelProfiles", "provider settings persist image model profiles");
assertIncludes(providers, "imageModelSizeOverrides: ApiSettingsProviderImageModelSizeOverrides", "provider settings persist image model size overrides");
assertIncludes(providers, "normalizeImageModelProfiles", "provider settings normalize image model profiles");
assertIncludes(providers, "normalizeImageModelSizeOverrides", "provider settings normalize image model size overrides");
assertIncludes(providers, "normalizeImageGenerationProfileId", "provider settings validate profile ids");
assertIncludes(resolver, "imageProfileId?: ImageGenerationProfileId", "runtime config exposes image profile id");
assertIncludes(resolver, "imageSizeOverrides?: ImageGenerationCustomSizeMap", "runtime config exposes image size overrides");
assertIncludes(resolver, "provider.imageModelProfiles[modelId]", "runtime resolver reads provider image profile override");
assertIncludes(resolver, "provider.imageModelSizeOverrides[modelId]", "runtime resolver reads provider image size override");
assertIncludes(apiSettingsWorkspace, "imageGenerationProfileOptions", "API settings UI renders image profile choices");
assertIncludes(apiSettingsWorkspace, "pruneImageModelProfiles", "API settings UI prunes removed model profiles");
assertIncludes(apiSettingsWorkspace, "ImageModelSizeOverrideEditor", "API settings UI renders image model size override editor");
assertIncludes(apiSettingsWorkspace, "pruneImageModelSizeOverrides", "API settings UI prunes removed model size overrides");
assertIncludes(modelOptions, "supportsImageQuality", "canvas model options expose image quality support");
assertIncludes(bottomPromptBar, "selectedOption?.supportsImageQuality", "prompt bar uses profile quality support when available");

assertIncludes(comfly, "function applyImageQualityPayloadField", "Comfly image helper gates quality payload fields");
assertIncludes(comfly, "createGrsaiImageGenerateBody", "Comfly GrsAI image generate payload builder");
assertIncludes(comfly, "isGrsaiGptImageModel", "Comfly GrsAI GPT image model detector");
assertIncludes(comfly, "getGrsaiGptImageAspectRatio", "Comfly GrsAI GPT image aspect ratio mapper");
assertIncludes(comfly, "isGrsaiGptImagePixelSizeModel", "Comfly treats GrsAI pixel-size GPT image models separately");
assertIncludes(comfly, '"vip", "flare", "sunburst"', "Comfly GrsAI pixel-size family covers vip/flare/sunburst");
assertIncludes(comfly, "generateGrsaiNanoBananaImage", "Comfly GrsAI native branch");
assertIncludes(comfly, "\"/v1/api/generate\"", "Comfly GrsAI native generate endpoint");
assertIncludes(comfly, "/v1/api/result?id=${encodeURIComponent", "Comfly GrsAI native result polling endpoint");
assertIncludes(comfly, "replyType: \"json\"", "Comfly GrsAI native request asks for JSON response");
assertIncludes(comfly, "body.imageSize = input.layout.imageSize", "Comfly GrsAI banana payload keeps imageSize");
assertIncludes(comfly, "if (isGrsaiGptImageModel(input.model))", "Comfly GrsAI GPT image payload omits imageSize branch");
assertIncludes(comfly, "if (input.quality) {\n    formData.set(\"quality\", input.quality);\n  }", "Comfly edit payload only sends explicit quality");
assertNotIncludes(comfly, "body.quality = input.quality || \"high\"", "Comfly chat payload should not force quality for unsupported profiles");
assertNotIncludes(comfly, "quality: input.quality || \"high\"", "Comfly generation payload should not force quality for unsupported profiles");

assertIncludes(tauriAiImage, "struct ImageModelProfile", "desktop image runtime has profile struct");
assertIncludes(tauriAiImage, "enum ImageSizeTable", "desktop image runtime has profile size table enum");
assertIncludes(tauriAiImage, "fn image_model_profile", "desktop image runtime has profile resolver");
assertIncludes(tauriAiImage, "image_profile_id", "desktop runtime reads image profile override");
assertIncludes(tauriAiImage, "image_size_overrides", "desktop runtime reads image size overrides");
assertIncludes(tauriAiImage, "fn image_model_profile_by_id", "desktop runtime maps explicit profile ids");
assertIncludes(tauriAiImage, "fn custom_size_for", "desktop runtime applies custom size overrides");
assertIncludes(tauriAiImage, "ImageSizeTable::Reference", "desktop profile controls reference size table");
assertIncludes(tauriAiImage, "ImageSizeTable::GrsaiGptImage", "desktop profile controls GrsAI GPT image size table");
assertIncludes(tauriAiImage, "supports_quality", "desktop profile controls quality support");
assertIncludes(tauriAiImage, "grsai_image_generate_body", "desktop GrsAI image generate payload builder");
assertIncludes(tauriAiImage, "grsai_gpt_image_aspect_ratio", "desktop GrsAI GPT image aspect ratio mapper");
assertIncludes(tauriAiImage, "generate_with_grsai_nano_banana_endpoint", "desktop GrsAI native branch");
assertIncludes(tauriAiImage, "\"/v1/api/generate\"", "desktop GrsAI native generate endpoint");
assertIncludes(tauriAiImage, "\"/v1/api/result?id={}\"", "desktop GrsAI native result polling endpoint");
assertIncludes(tauriAiImage, "\"replyType\": \"json\"", "desktop GrsAI native request asks for JSON response");
assertIncludes(tauriAiImage, "if image_model_profile(config).supports_quality", "desktop runtime gates quality payload fields by profile");
assertIncludes(tauriAiImage, 'Some("medium") => "medium"', "desktop image runtime preserves medium quality");
assertIncludes(tauriAiImage, '(ImageSizeTable::Reference, "1K", "3:4") => "896x1200"', "desktop reference 1K size matches web");
assertIncludes(tauriAiImage, '(ImageSizeTable::Reference, "2K", "21:9") => "3168x1344"', "desktop reference 2K wide size matches web");
assertIncludes(tauriAiImage, '(ImageSizeTable::Reference, "4K", "1:1") => "4096x4096"', "desktop reference 4K square size matches web");
assertIncludes(tauriAiImage, '(ImageSizeTable::GrsaiGptImage, "2K", "16:9") => "2048x1152"', "desktop GrsAI GPT image 2K size matches provider docs");
assertIncludes(tauriAiImage, '(ImageSizeTable::GrsaiGptImage, "4K", "21:9") => "3840x1648"', "desktop GrsAI GPT image 4K size matches provider docs");
assertIncludes(tauriAiImage, '("21:9", "2048x2048")', "desktop OpenAI profile 2K wide size matches web");

console.log("API image profile verification passed.");
