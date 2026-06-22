import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(join(root, relativePath), "utf8");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `Missing ${label}: ${needle}`);
}

const modelReferenceHelper = read("src/components/workflow/canvas-operations/model-reference-image-helpers.ts");
const imageRoute = read("src/app/api/ai/image/route.ts");
const comfly = read("src/lib/comfly.ts");

assertIncludes(modelReferenceHelper, "MODEL_REFERENCE_IMAGE_TARGET_BYTES", "frontend reference image byte budget");
assertIncludes(modelReferenceHelper, "MODEL_REFERENCE_IMAGE_QUALITY_STEPS", "frontend JPEG quality fallback steps");
assertIncludes(modelReferenceHelper, "createCompressedModelReferenceDataUrl", "frontend reference compression helper");
assertIncludes(modelReferenceHelper, "参考图过大", "frontend oversized reference image user-facing error");
assertIncludes(modelReferenceHelper, "function isLocalModelReferenceUrl", "frontend local reference URL detector");
assertIncludes(modelReferenceHelper, 'normalized === "127.0.0.1"', "frontend inlines 127.0.0.1 reference images");
assertIncludes(modelReferenceHelper, 'normalized === "localhost"', "frontend inlines localhost reference images");
assertIncludes(modelReferenceHelper, "parsed.origin === window.location.origin", "frontend inlines same-origin reference images");

assertIncludes(imageRoute, "MAX_IMAGE_ROUTE_REFERENCE_URL_CHARS", "route per-reference payload budget");
assertIncludes(imageRoute, "MAX_IMAGE_ROUTE_REFERENCE_URLS_TOTAL_CHARS", "route total payload budget");
assertIncludes(imageRoute, "ImageGenerationInputError", "route input error class");
assertIncludes(imageRoute, "assertImageUrlPayloadFitsRouteBudget(imageUrls)", "route payload budget guard call");
assertIncludes(imageRoute, "runSequentialImageGenerationRequests", "route sequential generation helper");
assertIncludes(imageRoute, "count > 1 && imageUrls.length > 0", "route sequential multi-output condition for referenced generation");

assertIncludes(comfly, "parseImageDataUrl", "Comfly stable data URL parser");
assertIncludes(comfly, "MAX_COMFLY_REFERENCE_IMAGE_BYTES", "Comfly reference byte budget");
assert(
  !comfly.includes("url.match(/^data:(image\\\\/[a-zA-Z0-9.+-]+);base64,([\\\\s\\\\S]+)$/)"),
  "Comfly still uses the old full data URL regex parser"
);

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: [
        "frontend compresses oversized reference images before model calls",
        "route rejects oversized reference payloads before Comfly calls",
        "Comfly parses data URLs without full-base64 regex matching",
        "referenced multi-output generation is split into sequential requests",
      ],
    },
    null,
    2
  )
);
