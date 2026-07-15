import assert from "node:assert/strict";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import JSZip from "jszip";
import ts from "typescript";

if (typeof globalThis.ProgressEvent === "undefined") {
  globalThis.ProgressEvent = class ProgressEvent {
    constructor(type, init = {}) {
      this.lengthComputable = init.lengthComputable ?? false;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
      this.type = type;
    }
  };
}

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "model3d");
const outputDir = path.join(repoRoot, ".codex-runlogs", "model3d-foundation");
const moduleNames = [
  "model3d-types",
  "model3d-paths",
  "model3d-security",
  "model3d-bundle",
  "model3d-loaders",
];

await mkdir(outputDir, { recursive: true });
for (const moduleName of moduleNames) {
  const source = await readFile(path.join(sourceDir, `${moduleName}.ts`), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: `${moduleName}.ts`,
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, `${moduleName} should transpile without syntax errors`);
  const nodeCompatibleSource = transpiled.outputText.replace(
    /from "(\.\/model3d-[^"]+)";/g,
    'from "$1.mjs";'
  );
  await writeFile(path.join(outputDir, `${moduleName}.mjs`), nodeCompatibleSource, "utf8");
}

const bundleModule = await import(
  `${pathToFileURL(path.join(outputDir, "model3d-bundle.mjs")).href}?v=${Date.now()}`
);
const loaderModule = await import(
  `${pathToFileURL(path.join(outputDir, "model3d-loaders.mjs")).href}?v=${Date.now()}`
);
const pathsModule = await import(
  `${pathToFileURL(path.join(outputDir, "model3d-paths.mjs")).href}?v=${Date.now()}`
);
const securityModule = await import(
  `${pathToFileURL(path.join(outputDir, "model3d-security.mjs")).href}?v=${Date.now()}`
);

const {
  createModel3DBundle,
  createModel3DBundleFromZip,
  readModel3DBundle,
} = bundleModule;
const { loadModel3DBundle } = loaderModule;
const { normalizeModel3DBundlePath, resolveModel3DBundleReference } = pathsModule;
const { inspectModel3DBundle, validateModel3DDataUri } = securityModule;

const createdAt = "2026-07-15T00:00:00.000Z";
const textEncoder = new TextEncoder();

function createTriangleBinary() {
  const buffer = new ArrayBuffer(44);
  new Float32Array(buffer, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  new Uint16Array(buffer, 36, 3).set([0, 1, 2]);
  return new Uint8Array(buffer);
}

function createTriangleGltf(bufferUri = "triangle.bin") {
  return JSON.stringify({
    asset: { version: "2.0", generator: "Minflow model3d verifier" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: "Triangle" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        max: [1, 1, 0],
        min: [0, 0, 0],
        type: "VEC3",
      },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 36, byteOffset: 0, target: 34962 },
      { buffer: 0, byteLength: 6, byteOffset: 36, target: 34963 },
    ],
    buffers: [{ byteLength: 44, uri: bufferUri }],
  });
}

function padToFour(bytes, paddingByte) {
  const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
  padded.fill(paddingByte);
  padded.set(bytes);
  return padded;
}

function createTriangleGlb() {
  const json = JSON.parse(createTriangleGltf());
  json.buffers[0] = { byteLength: 44 };
  const jsonChunk = padToFour(textEncoder.encode(JSON.stringify(json)), 0x20);
  const binaryChunk = padToFour(createTriangleBinary(), 0);
  const totalLength = 12 + 8 + jsonChunk.byteLength + 8 + binaryChunk.byteLength;
  const glb = new Uint8Array(totalLength);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);
  view.setUint32(12, jsonChunk.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.set(jsonChunk, 20);
  const binaryHeader = 20 + jsonChunk.byteLength;
  view.setUint32(binaryHeader, binaryChunk.byteLength, true);
  view.setUint32(binaryHeader + 4, 0x004e4942, true);
  glb.set(binaryChunk, binaryHeader + 8);
  return glb;
}

function createAsciiFbx() {
  return `${";".repeat(256)}
; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXHeaderVersion: 1003
	FBXVersion: 7400
	Creator: "Minflow model3d verifier"
}
Objects:  {
	Geometry: 1000, "Geometry::Triangle", "Mesh" {
		GeometryVersion: 124
		Vertices: *9 {
			a: 0,0,0,1,0,0,0,1,0
		}
		PolygonVertexIndex: *3 {
			a: 0,1,-3
		}
	}
	Model: 2000, "Model::Triangle", "Mesh" {
		Version: 232
		Shading: T
		Culling: "CullingOff"
	}
}
Connections:  {
	C: "OO",1000,2000
}
`;
}

function countMeshes(object) {
  let count = 0;
  object.traverse((child) => {
    if (child.isMesh === true) {
      count += 1;
    }
  });
  return count;
}

async function expectModelError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error?.code, code);
    return true;
  });
}

assert.equal(normalizeModel3DBundlePath("models\\chair.glb"), "models/chair.glb");
assert.equal(
  resolveModel3DBundleReference("models/main/model.gltf", "../textures/base color.png"),
  "models/textures/base color.png"
);
assert.throws(() => normalizeModel3DBundlePath("../outside.glb"), { code: "unsafe_path" });
assert.throws(() => normalizeModel3DBundlePath("C:\\private\\model.fbx"), {
  code: "unsafe_path",
});

const gltfBundle = await createModel3DBundle(
  [
    {
      data: textEncoder.encode(createTriangleGltf("../triangle.bin")),
      path: "models/main/triangle.gltf",
    },
    { data: createTriangleBinary(), path: "models/triangle.bin" },
  ],
  { createdAt, mainFile: "models/main/triangle.gltf" }
);
assert.equal(gltfBundle.manifest.sourceFormat, "gltf");
assert.equal(gltfBundle.manifest.files.length, 2);
const restoredGltfBundle = await readModel3DBundle(gltfBundle.bytes);
assert.equal(restoredGltfBundle.manifest.mainFile, "models/main/triangle.gltf");
const gltfLoad = await loadModel3DBundle(restoredGltfBundle);
assert.equal(countMeshes(gltfLoad.object), 1, "GLTF loader should produce one mesh");

const glbBundle = await createModel3DBundle(
  [{ data: createTriangleGlb(), path: "triangle.glb" }],
  { createdAt }
);
const glbLoad = await loadModel3DBundle(glbBundle);
assert.equal(countMeshes(glbLoad.object), 1, "GLB loader should produce one mesh");

const objBundle = await createModel3DBundle(
  [
    {
      data: textEncoder.encode(
        "mtllib triangle.mtl\no Triangle\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl Matte\nf 1 2 3\n"
      ),
      path: "obj/triangle.obj",
    },
    { data: textEncoder.encode("newmtl Matte\nKd 0.7 0.7 0.7\n"), path: "obj/triangle.mtl" },
  ],
  { createdAt, mainFile: "obj/triangle.obj" }
);
const objLoad = await loadModel3DBundle(objBundle);
assert.equal(countMeshes(objLoad.object), 1, "OBJ loader should produce one mesh");

const fbxBundle = await createModel3DBundle(
  [{ data: textEncoder.encode(createAsciiFbx()), path: "triangle.fbx" }],
  { createdAt }
);
const fbxLoad = await loadModel3DBundle(fbxBundle);
assert.equal(countMeshes(fbxLoad.object), 1, "FBX loader should produce one mesh");
const binaryFbxFixturePath = process.env.MINFLOW_MODEL3D_BINARY_FBX_FIXTURE;
if (binaryFbxFixturePath) {
  const binaryFbxBundle = await createModel3DBundle(
    [{ data: await readFile(binaryFbxFixturePath), path: "binary-fixture.fbx" }],
    { createdAt }
  );
  const binaryFbxLoad = await loadModel3DBundle(binaryFbxBundle);
  assert.equal(
    binaryFbxLoad.object.children.length > 0,
    true,
    "Binary FBX loader should produce scene content"
  );
}
await expectModelError(
  createModel3DBundle(
    [
      {
        data: textEncoder.encode(`${createAsciiFbx()}\nFilename: "https://example.com/texture.png"`),
        path: "remote.fbx",
      },
    ],
    { createdAt }
  ),
  "remote_resource_blocked"
);

const sourceZip = new JSZip();
sourceZip.file("package/triangle.gltf", createTriangleGltf());
sourceZip.file("package/triangle.bin", createTriangleBinary());
const sourceZipBytes = await sourceZip.generateAsync({ type: "uint8array" });
const normalizedZipBundle = await createModel3DBundleFromZip(sourceZipBytes, { createdAt });
assert.equal(normalizedZipBundle.manifest.mainFile, "package/triangle.gltf");
assert.equal(countMeshes((await loadModel3DBundle(normalizedZipBundle)).object), 1);

await expectModelError(
  createModel3DBundle(
    [
      {
        data: textEncoder.encode(createTriangleGltf("https://example.com/private.bin")),
        path: "remote.gltf",
      },
    ],
    { createdAt }
  ),
  "remote_resource_blocked"
);
await expectModelError(
  createModel3DBundle(
    [{ data: textEncoder.encode(createTriangleGltf("missing.bin")), path: "missing.gltf" }],
    { createdAt }
  ),
  "missing_dependency"
);

const unsafeZip = new JSZip();
unsafeZip.file("../escape.gltf", JSON.stringify({ asset: { version: "2.0" } }));
const unsafeZipBytes = await unsafeZip.generateAsync({ type: "uint8array" });
await expectModelError(createModel3DBundleFromZip(unsafeZipBytes, { createdAt }), "unsafe_path");

await expectModelError(
  createModel3DBundle(
    [
      { data: textEncoder.encode("v 0 0 0\n"), path: "one.obj" },
      { data: textEncoder.encode("newmtl A\n"), path: "one.mtl" },
    ],
    { createdAt, limits: { maxFileCount: 1 } }
  ),
  "file_count_exceeded"
);
await expectModelError(
  createModel3DBundle(
    [{ data: textEncoder.encode("v 0 0 0\n"), path: "large.obj" }],
    { createdAt, limits: { maxExtractedBytes: 4 } }
  ),
  "extracted_data_too_large"
);
assert.throws(
  () => validateModel3DDataUri("data:application/octet-stream;base64,AAAA", { maxDataUriBytes: 2 }),
  { code: "data_uri_too_large" }
);

const compressedFeatureJson = JSON.stringify({
  asset: { version: "2.0" },
  extensionsUsed: [
    "KHR_draco_mesh_compression",
    "EXT_meshopt_compression",
    "KHR_texture_basisu",
  ],
});
const featureBundle = await createModel3DBundle(
  [{ data: textEncoder.encode(compressedFeatureJson), path: "features.gltf" }],
  { createdAt }
);
const featureInspection = inspectModel3DBundle(featureBundle);
assert.equal(featureInspection.usesDraco, true);
assert.equal(featureInspection.usesMeshopt, true);
assert.equal(featureInspection.usesKtx2, true);
await expectModelError(loadModel3DBundle(featureBundle), "decoder_renderer_required");

const decoderFiles = [
  "public/workflow-model-decoders/draco/draco_decoder.js",
  "public/workflow-model-decoders/draco/draco_decoder.wasm",
  "public/workflow-model-decoders/draco/draco_wasm_wrapper.js",
  "public/workflow-model-decoders/basis/basis_transcoder.js",
  "public/workflow-model-decoders/basis/basis_transcoder.wasm",
  "public/workflow-model-decoders/THREE-LICENSE.txt",
];
for (const relativePath of decoderFiles) {
  const file = await stat(path.join(repoRoot, relativePath));
  assert.equal(file.isFile(), true, `${relativePath} should be a file`);
  assert.equal(file.size > 0, true, `${relativePath} should not be empty`);
}
for (const relativePath of decoderFiles.filter((file) => file.endsWith(".wasm"))) {
  const bytes = await readFile(path.join(repoRoot, relativePath));
  assert.deepEqual(
    [...bytes.subarray(0, 4)],
    [0x00, 0x61, 0x73, 0x6d],
    `${relativePath} should have a valid WebAssembly header`
  );
}

console.log("model3d foundation verification passed");
