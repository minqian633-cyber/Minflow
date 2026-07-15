import {
  Model3DError,
  type Model3DBundleData,
  type Model3DBundleLimits,
  type Model3DFeatureInspection,
} from "./model3d-types";
import {
  getModel3DPathExtension,
  isModel3DDataUri,
  isModel3DRemoteOrExternalUrl,
  resolveModel3DBundleLimits,
  resolveModel3DBundleReference,
  toModel3DVirtualFileUrl,
} from "./model3d-paths";

const GLB_MAGIC = 0x46546c67;
const GLB_JSON_CHUNK = 0x4e4f534a;
const GLB_VERSION = 2;
const FBX_BINARY_MAGIC = "Kaydara FBX Binary  \u0000\u001a\u0000";
const MTL_TEXTURE_DIRECTIVES = new Set([
  "bump",
  "disp",
  "map_bump",
  "map_d",
  "map_ke",
  "map_kd",
  "map_ks",
  "norm",
]);

const MTL_OPTION_ARITY = new Map<string, number>([
  ["-blendu", 1],
  ["-blendv", 1],
  ["-bm", 1],
  ["-boost", 1],
  ["-cc", 1],
  ["-clamp", 1],
  ["-imfchan", 1],
  ["-mm", 2],
  ["-o", 3],
  ["-s", 3],
  ["-t", 3],
  ["-texres", 1],
  ["-type", 1],
]);

const THREE_SUPPORTED_MTL_OPTIONS = new Set(["-bm", "-mm", "-o", "-s"]);

interface ParsedMtlTextureValue {
  resource: string;
  threeOptions: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function containsExternalFbxResourceReference(bytes: Uint8Array): boolean {
  const chunkSize = 1024 * 1024;
  const overlap = 1024;
  const externalReferencePattern =
    /(?:relativefilename|filename)[\s\S]{0,512}(?:https?:\/\/|blob:|file:)/i;
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const start = Math.max(0, offset - overlap);
    const end = Math.min(bytes.byteLength, offset + chunkSize);
    const chunk = decodeText(bytes.subarray(start, end));
    if (externalReferencePattern.test(chunk)) {
      return true;
    }
  }
  return false;
}

function getRequiredMainFile(bundle: Model3DBundleData): Uint8Array {
  const mainFile = bundle.files.get(bundle.manifest.mainFile);
  if (!mainFile) {
    throw new Model3DError("missing_main_file", "Model bundle main file is missing.", {
      path: bundle.manifest.mainFile,
    });
  }
  return mainFile;
}

function estimateBase64DecodedBytes(payload: string): number {
  const compact = payload.replace(/\s/g, "");
  const remainder = compact.length % 4;
  if (
    !/^[a-z0-9+/]*={0,2}$/i.test(compact) ||
    remainder === 1 ||
    (compact.includes("=") && remainder !== 0)
  ) {
    throw new Model3DError("invalid_bundle", "Model contains an invalid base64 data URI.");
  }
  const padding = compact.endsWith("==") ? 2 : compact.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((compact.length * 3) / 4) - padding);
}

export function validateModel3DDataUri(
  uri: string,
  limitsOverrides?: Partial<Model3DBundleLimits>
): void {
  const limits = resolveModel3DBundleLimits(limitsOverrides);
  const separator = uri.indexOf(",");
  if (separator < 5) {
    throw new Model3DError("invalid_bundle", "Model contains a malformed data URI.");
  }

  const metadata = uri.slice(5, separator);
  const payload = uri.slice(separator + 1);
  let decodedBytes: number;

  if (/(?:^|;)base64(?:;|$)/i.test(metadata)) {
    decodedBytes = estimateBase64DecodedBytes(payload);
  } else {
    try {
      decodedBytes = new TextEncoder().encode(decodeURIComponent(payload)).byteLength;
    } catch {
      throw new Model3DError("invalid_bundle", "Model contains an invalid escaped data URI.");
    }
  }

  if (decodedBytes > limits.maxDataUriBytes) {
    throw new Model3DError("data_uri_too_large", "Embedded model resource exceeds the data URI limit.", {
      bytes: decodedBytes,
      limit: limits.maxDataUriBytes,
    });
  }
}

function assertBundleFileReference(
  bundle: Model3DBundleData,
  baseFile: string,
  reference: string,
  referencedFiles: Set<string>,
  limits: Model3DBundleLimits
): string | null {
  if (isModel3DDataUri(reference)) {
    validateModel3DDataUri(reference, limits);
    return null;
  }
  if (isModel3DRemoteOrExternalUrl(reference)) {
    throw new Model3DError(
      "remote_resource_blocked",
      "Remote or external model resources are not allowed.",
      { resource: reference }
    );
  }

  const resolved = resolveModel3DBundleReference(baseFile, reference, limits);
  if (!bundle.files.has(resolved)) {
    throw new Model3DError("missing_dependency", "Model dependency is missing from its bundle.", {
      resource: resolved,
    });
  }
  referencedFiles.add(resolved);
  return resolved;
}

function parseJsonObject(text: string, source: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Model3DError("invalid_main_file", "Model JSON cannot be parsed.", { path: source });
  }
  if (!isRecord(value)) {
    throw new Model3DError("invalid_main_file", "Model JSON root must be an object.", {
      path: source,
    });
  }
  return value;
}

function extractGlbJson(bytes: Uint8Array, source: string): Record<string, unknown> {
  if (bytes.byteLength < 20) {
    throw new Model3DError("invalid_main_file", "GLB file is too small.", { path: source });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  if (magic !== GLB_MAGIC || version !== GLB_VERSION || declaredLength !== bytes.byteLength) {
    throw new Model3DError("invalid_main_file", "GLB header is invalid or unsupported.", {
      path: source,
    });
  }

  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkLength;
    if (chunkEnd > bytes.byteLength) {
      throw new Model3DError("invalid_main_file", "GLB chunk exceeds the file boundary.", {
        path: source,
      });
    }
    if (chunkType === GLB_JSON_CHUNK) {
      const jsonText = decodeText(bytes.subarray(chunkStart, chunkEnd)).replace(/[\u0000\u0020]+$/g, "");
      return parseJsonObject(jsonText, source);
    }
    offset = chunkEnd;
  }

  throw new Model3DError("invalid_main_file", "GLB file does not contain a JSON chunk.", {
    path: source,
  });
}

function getStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function inspectGltfJson(
  json: Record<string, unknown>,
  bundle: Model3DBundleData,
  referencedFiles: Set<string>,
  limits: Model3DBundleLimits
): Omit<Model3DFeatureInspection, "referencedFiles"> {
  const asset = json.asset;
  if (!isRecord(asset) || typeof asset.version !== "string" || !asset.version.startsWith("2")) {
    throw new Model3DError("invalid_main_file", "Only glTF 2.x models are supported.", {
      path: bundle.manifest.mainFile,
    });
  }

  for (const collectionName of ["buffers", "images"] as const) {
    const collection = json[collectionName];
    if (!Array.isArray(collection)) {
      continue;
    }
    for (const entry of collection) {
      if (isRecord(entry) && typeof entry.uri === "string") {
        assertBundleFileReference(
          bundle,
          bundle.manifest.mainFile,
          entry.uri,
          referencedFiles,
          limits
        );
      }
    }
  }

  const extensions = new Set([
    ...getStringArray(json.extensionsUsed),
    ...getStringArray(json.extensionsRequired),
  ]);
  return {
    usesDraco: extensions.has("KHR_draco_mesh_compression"),
    usesKtx2: extensions.has("KHR_texture_basisu"),
    usesMeshopt: extensions.has("EXT_meshopt_compression"),
  };
}

function tokenizeMtlValue(value: string): string[] {
  const tokens: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const match of value.matchAll(pattern)) {
    tokens.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return tokens.filter(Boolean);
}

function parseMtlTextureValue(value: string): ParsedMtlTextureValue | null {
  const tokens = tokenizeMtlValue(value);
  const threeOptions: string[] = [];
  let index = 0;

  while (index < tokens.length && tokens[index]?.startsWith("-")) {
    const option = tokens[index]?.toLowerCase() ?? "";
    const arity = MTL_OPTION_ARITY.get(option);
    if (arity === undefined || index + arity >= tokens.length) {
      break;
    }
    if (THREE_SUPPORTED_MTL_OPTIONS.has(option)) {
      threeOptions.push(...tokens.slice(index, index + arity + 1));
    }
    index += arity + 1;
  }

  const resource = tokens.slice(index).join(" ").trim();
  return resource ? { resource, threeOptions } : null;
}

function extractObjMaterialLibraries(
  objText: string,
  bundle: Model3DBundleData,
  limits: Model3DBundleLimits
): string[] {
  const libraries: string[] = [];
  for (const line of objText.split(/\r?\n/)) {
    const match = /^\s*mtllib\s+(.+?)\s*$/i.exec(line);
    if (!match?.[1]) {
      continue;
    }
    const rawValue = match[1].trim();

    try {
      const exactPath = resolveModel3DBundleReference(bundle.manifest.mainFile, rawValue, limits);
      if (bundle.files.has(exactPath)) {
        libraries.push(rawValue);
        continue;
      }
    } catch {
      // Tokenized references below provide the final structured error.
    }

    libraries.push(...tokenizeMtlValue(rawValue));
  }

  if (libraries.length > limits.maxFileCount) {
    throw new Model3DError("file_count_exceeded", "OBJ material library count exceeds the model limit.");
  }
  return libraries;
}

function inspectObjBundle(
  bundle: Model3DBundleData,
  referencedFiles: Set<string>,
  limits: Model3DBundleLimits
): void {
  const mainBytes = getRequiredMainFile(bundle);
  const objText = decodeText(mainBytes);
  if (!/^\s*(?:v|o|g|f|l|p)\s+/m.test(objText)) {
    throw new Model3DError("invalid_main_file", "OBJ file does not contain recognizable geometry.", {
      path: bundle.manifest.mainFile,
    });
  }

  for (const libraryReference of extractObjMaterialLibraries(objText, bundle, limits)) {
    const libraryPath = assertBundleFileReference(
      bundle,
      bundle.manifest.mainFile,
      libraryReference,
      referencedFiles,
      limits
    );
    if (!libraryPath) {
      throw new Model3DError("invalid_main_file", "OBJ material libraries cannot use data URIs.");
    }
    const libraryBytes = bundle.files.get(libraryPath);
    if (!libraryBytes) {
      continue;
    }
    const mtlText = decodeText(libraryBytes);
    for (const line of mtlText.split(/\r?\n/)) {
      const match = /^\s*(\S+)\s+(.+?)\s*$/.exec(line);
      const directive = match?.[1]?.toLowerCase();
      if (!directive || !MTL_TEXTURE_DIRECTIVES.has(directive) || !match?.[2]) {
        continue;
      }
      const parsed = parseMtlTextureValue(match[2]);
      if (parsed) {
        assertBundleFileReference(
          bundle,
          libraryPath,
          parsed.resource,
          referencedFiles,
          limits
        );
      }
    }
  }
}

function validateFbxMainFile(bytes: Uint8Array, path: string): void {
  const header = decodeText(bytes.subarray(0, Math.min(bytes.byteLength, 4096)));
  const isBinary = header.startsWith(FBX_BINARY_MAGIC);
  const versionMatch = /FBXVersion\s*:\s*(\d+)/.exec(header);
  if (
    !isBinary &&
    (!header.includes("FBXHeaderExtension") ||
      !versionMatch?.[1] ||
      Number(versionMatch[1]) < 7000)
  ) {
    throw new Model3DError("invalid_main_file", "FBX file is invalid or older than version 7.x.", {
      path,
    });
  }

  if (containsExternalFbxResourceReference(bytes)) {
    throw new Model3DError(
      "remote_resource_blocked",
      "Remote or external FBX resources are not allowed."
    );
  }
}

export function inspectModel3DBundle(
  bundle: Model3DBundleData,
  limitsOverrides?: Partial<Model3DBundleLimits>
): Model3DFeatureInspection {
  const limits = resolveModel3DBundleLimits(limitsOverrides);
  const mainBytes = getRequiredMainFile(bundle);
  const referencedFiles = new Set<string>([bundle.manifest.mainFile]);
  let features: Omit<Model3DFeatureInspection, "referencedFiles"> = {
    usesDraco: false,
    usesKtx2: false,
    usesMeshopt: false,
  };

  switch (bundle.manifest.sourceFormat) {
    case "glb":
      features = inspectGltfJson(
        extractGlbJson(mainBytes, bundle.manifest.mainFile),
        bundle,
        referencedFiles,
        limits
      );
      break;
    case "gltf":
      features = inspectGltfJson(
        parseJsonObject(decodeText(mainBytes), bundle.manifest.mainFile),
        bundle,
        referencedFiles,
        limits
      );
      break;
    case "obj":
      inspectObjBundle(bundle, referencedFiles, limits);
      break;
    case "fbx":
      validateFbxMainFile(mainBytes, bundle.manifest.mainFile);
      break;
    default:
      throw new Model3DError("unsupported_format", "Model format is not supported.");
  }

  return {
    ...features,
    referencedFiles,
  };
}

export function getModel3DObjMaterialLibraryPaths(
  bundle: Model3DBundleData,
  limitsOverrides?: Partial<Model3DBundleLimits>
): string[] {
  if (bundle.manifest.sourceFormat !== "obj") {
    return [];
  }
  const limits = resolveModel3DBundleLimits(limitsOverrides);
  const objText = decodeText(getRequiredMainFile(bundle));
  return extractObjMaterialLibraries(objText, bundle, limits).map((reference) =>
    resolveModel3DBundleReference(bundle.manifest.mainFile, reference, limits)
  );
}

export function rewriteModel3DMtlTextureReferences(
  bundle: Model3DBundleData,
  mtlPath: string,
  limitsOverrides?: Partial<Model3DBundleLimits>
): string {
  const limits = resolveModel3DBundleLimits(limitsOverrides);
  const bytes = bundle.files.get(mtlPath);
  if (!bytes) {
    throw new Model3DError("missing_dependency", "OBJ material library is missing.", {
      resource: mtlPath,
    });
  }

  return decodeText(bytes)
    .split(/\r?\n/)
    .map((line) => {
      const match = /^(\s*)(\S+)(\s+)(.+?)\s*$/.exec(line);
      const directive = match?.[2]?.toLowerCase();
      if (!directive || !MTL_TEXTURE_DIRECTIVES.has(directive) || !match?.[4]) {
        return line;
      }
      const parsed = parseMtlTextureValue(match[4]);
      if (!parsed) {
        return line;
      }
      if (isModel3DDataUri(parsed.resource)) {
        validateModel3DDataUri(parsed.resource, limits);
        return `${match[1]}${match[2]} ${[...parsed.threeOptions, parsed.resource].join(" ")}`;
      }
      if (isModel3DRemoteOrExternalUrl(parsed.resource)) {
        throw new Model3DError(
          "remote_resource_blocked",
          "Remote or external model resources are not allowed.",
          { resource: parsed.resource }
        );
      }
      const resolved = resolveModel3DBundleReference(mtlPath, parsed.resource, limits);
      if (!bundle.files.has(resolved)) {
        throw new Model3DError("missing_dependency", "OBJ texture is missing from its bundle.", {
          resource: resolved,
        });
      }
      return `${match[1]}${match[2]} ${[
        ...parsed.threeOptions,
        toModel3DVirtualFileUrl(resolved),
      ].join(" ")}`;
    })
    .join("\n");
}

export function isModel3DTexturePath(path: string): boolean {
  return ["avif", "bmp", "gif", "jpeg", "jpg", "ktx2", "png", "svg", "webp"].includes(
    getModel3DPathExtension(path)
  );
}
