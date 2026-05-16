import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src", "components", "workflow", "clipboard-images.ts");
const outputDir = path.join(repoRoot, ".codex-runlogs", "clipboard-images");
const outputPath = path.join(outputDir, "clipboard-images.mjs");

const source = await readFile(sourcePath, "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});

await mkdir(outputDir, { recursive: true });
await writeFile(outputPath, transpiled.outputText, "utf8");

const clipboard = await import(pathToFileURL(outputPath).href);

function imageFile(name, type = "image/png", size = 4) {
  return new File([new Uint8Array(size)], name, { type });
}

function clipboardData({ items = [], files = [], html = "", text = "" } = {}) {
  return {
    items,
    files,
    getData(format) {
      if (format === "text/html") return html;
      if (format === "text/plain") return text;
      return "";
    },
  };
}

const pngFile = imageFile("copied.png", "image/png");
let payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    items: [{ type: "image/png", getAsFile: () => pngFile }],
    text: "https://example.com/not-used.jpg",
  })
);
assert.equal(payload.sources.length, 1, "image file item should create one source");
assert.equal(payload.sources[0].kind, "file");
assert.equal(payload.sources[0].file.name, "copied.png");

const namelessFile = new File([new Uint8Array(4)], "", { type: "image/png" });
payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    items: [{ type: "image/png", getAsFile: () => namelessFile }],
  })
);
assert.match(payload.sources[0].file.name, /^pasted-image-\d{8}-\d{6}\.png$/, "nameless clipboard blobs should get generated names");

payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    html: '<p>copy</p><img src="https://cdn.example.com/image.webp?x=1"><img src="javascript:alert(1)">',
  })
);
assert.deepEqual(
  payload.sources.map((source) => source.kind === "url" ? source.url : ""),
  ["https://cdn.example.com/image.webp?x=1"],
  "HTML image fallback should extract safe image URLs only"
);

payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    text: "https://example.com/photo.jpg",
  })
);
assert.equal(payload.sources.length, 1, "plain image URL fallback should create a URL source");
assert.equal(payload.sources[0].kind, "url");

payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    text: "hello ordinary text",
  })
);
assert.equal(payload.sources.length, 0, "ordinary text paste should not be handled by canvas");
assert.equal(payload.errors.length, 0, "ordinary text paste should not show errors");

payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    items: [{ type: "image/svg+xml", getAsFile: () => imageFile("unsafe.svg", "image/svg+xml") }],
  })
);
assert.equal(payload.sources.length, 0, "unsupported image MIME types should not be inserted");
assert.ok(payload.errors.includes("暂不支持该图片格式"));

payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    items: [{ type: "image/png", getAsFile: () => imageFile("large.png", "image/png", clipboard.CLIPBOARD_IMAGE_MAX_BYTES + 1) }],
  })
);
assert.equal(payload.sources.length, 0, "oversized images should not be inserted");
assert.ok(payload.errors.includes("图片过大，无法粘贴"));

payload = clipboard.getClipboardImagePastePayload(
  clipboardData({
    items: Array.from({ length: 12 }, (_, index) => ({
      type: "image/png",
      getAsFile: () => imageFile(`image-${index}.png`, "image/png"),
    })),
  })
);
assert.equal(payload.sources.length, clipboard.CLIPBOARD_IMAGE_MAX_COUNT, "multi-image paste should be capped");
assert.ok(payload.errors.includes(`一次最多粘贴 ${clipboard.CLIPBOARD_IMAGE_MAX_COUNT} 张图片`));

console.log("clipboard image verification passed");
