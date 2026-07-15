import { LoadingManager, type Object3D } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";

import {
  DEFAULT_MODEL3D_DECODER_PATHS,
  Model3DError,
  type Model3DBundleData,
  type Model3DDecoderPaths,
  type Model3DLoadOptions,
  type Model3DLoadResult,
  type Model3DLoadWarning,
} from "./model3d-types";
import {
  getModel3DPathBaseName,
  inferModel3DMimeType,
  isModel3DDataUri,
  isModel3DRemoteOrExternalUrl,
  model3DVirtualUrlToPath,
  resolveModel3DBundleLimits,
  resolveModel3DBundleReference,
  toModel3DVirtualDirectory,
} from "./model3d-paths";
import {
  getModel3DObjMaterialLibraryPaths,
  inspectModel3DBundle,
  rewriteModel3DMtlTextureReferences,
  validateModel3DDataUri,
} from "./model3d-security";

const ROOT_LOAD_TOKEN = "minflow-model-root";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return Uint8Array.from(bytes).buffer;
}

function normalizeDecoderDirectory(path: string): string {
  const normalized = path.trim().replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (
    normalized.length === 0 ||
    normalized.startsWith("//") ||
    isModel3DDataUri(normalized) ||
    isModel3DRemoteOrExternalUrl(normalized) ||
    segments.includes("..")
  ) {
    throw new Model3DError("invalid_decoder_path", "Model decoder path must be local and relative.");
  }
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

function resolveDecoderPaths(options: Model3DLoadOptions): Model3DDecoderPaths {
  return {
    draco: normalizeDecoderDirectory(
      options.decoderPaths?.draco ?? DEFAULT_MODEL3D_DECODER_PATHS.draco
    ),
    ktx2: normalizeDecoderDirectory(
      options.decoderPaths?.ktx2 ?? DEFAULT_MODEL3D_DECODER_PATHS.ktx2
    ),
  };
}

function isTrustedDecoderRequest(url: string, decoderPaths: Model3DDecoderPaths): boolean {
  return url.startsWith(decoderPaths.draco) || url.startsWith(decoderPaths.ktx2);
}

function clearObjectAnimations(object: Object3D): number {
  let ignoredAnimationCount = 0;
  object.traverse((child) => {
    ignoredAnimationCount += child.animations.length;
    child.animations = [];
  });
  return ignoredAnimationCount;
}

function createLoadingManager(
  bundle: Model3DBundleData,
  decoderPaths: Model3DDecoderPaths,
  options: Model3DLoadOptions,
  warnings: Model3DLoadWarning[]
): {
  idle: Promise<void>;
  manager: LoadingManager;
  release: () => void;
} {
  const manager = new LoadingManager();
  const limits = resolveModel3DBundleLimits(options.limits);
  const mimeTypesByPath = new Map(
    bundle.manifest.files.map((file) => [file.path, file.mimeType])
  );
  const loaderGeneratedBlobUrls = new Set<string>();
  const objectUrlsByPath = new Map<string, string>();
  const pathsByObjectUrl = new Map<string, string>();
  let resolveIdle: (() => void) | null = null;
  const idle = new Promise<void>((resolve) => {
    resolveIdle = resolve;
  });

  manager.onLoad = () => {
    resolveIdle?.();
  };
  manager.onError = (url) => {
    const resourcePath = pathsByObjectUrl.get(url) ?? getModel3DPathBaseName(url);
    warnings.push({
      code: "resource_load_failed",
      message: "A model resource could not be loaded.",
      resourcePath,
    });
  };
  manager.setURLModifier((url) => {
    if (isTrustedDecoderRequest(url, decoderPaths)) {
      return url;
    }
    if (url.startsWith("blob:")) {
      loaderGeneratedBlobUrls.add(url);
      return url;
    }
    if (isModel3DDataUri(url)) {
      validateModel3DDataUri(url, options.limits);
      return url;
    }

    let bundlePath = model3DVirtualUrlToPath(url, limits);
    if (!bundlePath) {
      if (isModel3DRemoteOrExternalUrl(url) || url.startsWith("/")) {
        throw new Model3DError(
          "remote_resource_blocked",
          "Remote or external model resources are not allowed."
        );
      }
      bundlePath = resolveModel3DBundleReference(bundle.manifest.mainFile, url, limits);
    }

    const bytes = bundle.files.get(bundlePath);
    if (!bytes) {
      throw new Model3DError("missing_dependency", "Model dependency is missing from its bundle.", {
        resource: bundlePath,
      });
    }
    const existingUrl = objectUrlsByPath.get(bundlePath);
    if (existingUrl) {
      return existingUrl;
    }

    const objectUrl = URL.createObjectURL(
      new Blob([toArrayBuffer(bytes)], {
        type: mimeTypesByPath.get(bundlePath) ?? inferModel3DMimeType(bundlePath),
      })
    );
    objectUrlsByPath.set(bundlePath, objectUrl);
    pathsByObjectUrl.set(objectUrl, bundlePath);
    return objectUrl;
  });

  return {
    idle,
    manager,
    release: () => {
      for (const objectUrl of objectUrlsByPath.values()) {
        URL.revokeObjectURL(objectUrl);
      }
      for (const objectUrl of loaderGeneratedBlobUrls) {
        URL.revokeObjectURL(objectUrl);
      }
      loaderGeneratedBlobUrls.clear();
      objectUrlsByPath.clear();
      pathsByObjectUrl.clear();
    },
  };
}

async function loadGltfOrGlb(
  bundle: Model3DBundleData,
  manager: LoadingManager,
  decoderPaths: Model3DDecoderPaths,
  options: Model3DLoadOptions,
  usesKtx2: boolean
): Promise<{ ignoredAnimationCount: number; object: Object3D; disposeDecoders: () => void }> {
  if (usesKtx2 && !options.renderer) {
    throw new Model3DError(
      "decoder_renderer_required",
      "KTX2 model textures require an initialized WebGL renderer."
    );
  }

  const dracoLoader = new DRACOLoader(manager).setDecoderPath(decoderPaths.draco);
  let ktx2Loader: KTX2Loader | null = null;
  try {
    const gltfLoader = new GLTFLoader(manager)
      .setDRACOLoader(dracoLoader)
      .setMeshoptDecoder(MeshoptDecoder);
    if (options.renderer) {
      ktx2Loader = new KTX2Loader(manager)
        .setTranscoderPath(decoderPaths.ktx2)
        .detectSupport(options.renderer);
      gltfLoader.setKTX2Loader(ktx2Loader);
    }

    const mainBytes = bundle.files.get(bundle.manifest.mainFile);
    if (!mainBytes) {
      throw new Model3DError("missing_main_file", "Model bundle main file is missing.");
    }
    const data =
      bundle.manifest.sourceFormat === "gltf"
        ? new TextDecoder().decode(mainBytes)
        : toArrayBuffer(mainBytes);
    const gltf = await gltfLoader.parseAsync(
      data,
      toModel3DVirtualDirectory(bundle.manifest.mainFile)
    );
    const ignoredAnimationCount = gltf.animations.length + clearObjectAnimations(gltf.scene);

    return {
      ignoredAnimationCount,
      object: gltf.scene,
      disposeDecoders: () => {
        dracoLoader.dispose();
        ktx2Loader?.dispose();
      },
    };
  } catch (error) {
      dracoLoader.dispose();
      ktx2Loader?.dispose();
    throw error;
  }
}

function loadFbx(bundle: Model3DBundleData, manager: LoadingManager): Model3DLoadResult {
  const mainBytes = bundle.files.get(bundle.manifest.mainFile);
  if (!mainBytes) {
    throw new Model3DError("missing_main_file", "Model bundle main file is missing.");
  }
  const object = new FBXLoader(manager).parse(
    toArrayBuffer(mainBytes),
    toModel3DVirtualDirectory(bundle.manifest.mainFile)
  );
  return {
    ignoredAnimationCount: clearObjectAnimations(object),
    object,
    sourceFormat: "fbx",
    warnings: [],
  };
}

function loadObj(
  bundle: Model3DBundleData,
  manager: LoadingManager,
  options: Model3DLoadOptions
): Model3DLoadResult {
  const mainBytes = bundle.files.get(bundle.manifest.mainFile);
  if (!mainBytes) {
    throw new Model3DError("missing_main_file", "Model bundle main file is missing.");
  }
  const objLoader = new OBJLoader(manager);
  const materialLibraryPaths = getModel3DObjMaterialLibraryPaths(bundle, options.limits);
  if (materialLibraryPaths.length > 0) {
    const combinedMtl = materialLibraryPaths
      .map((path) => rewriteModel3DMtlTextureReferences(bundle, path, options.limits))
      .join("\n");
    const materials = new MTLLoader(manager).parse(combinedMtl, "");
    materials.preload();
    objLoader.setMaterials(materials);
  }
  const object = objLoader.parse(new TextDecoder().decode(mainBytes));
  return {
    ignoredAnimationCount: clearObjectAnimations(object),
    object,
    sourceFormat: "obj",
    warnings: [],
  };
}

function wrapLoadError(error: unknown): Model3DError {
  if (error instanceof Model3DError) {
    return error;
  }
  return new Model3DError("load_failed", "Model could not be parsed or loaded.");
}

export async function loadModel3DBundle(
  bundle: Model3DBundleData,
  options: Model3DLoadOptions = {}
): Promise<Model3DLoadResult> {
  const inspection = inspectModel3DBundle(bundle, options.limits);
  const decoderPaths = resolveDecoderPaths(options);
  const warnings: Model3DLoadWarning[] = [];
  const runtime = createLoadingManager(bundle, decoderPaths, options, warnings);
  let disposeDecoders = (): void => undefined;
  let result: Model3DLoadResult | null = null;
  let loadError: unknown = null;

  runtime.manager.itemStart(ROOT_LOAD_TOKEN);
  try {
    switch (bundle.manifest.sourceFormat) {
      case "glb":
      case "gltf": {
        const loaded = await loadGltfOrGlb(
          bundle,
          runtime.manager,
          decoderPaths,
          options,
          inspection.usesKtx2
        );
        disposeDecoders = loaded.disposeDecoders;
        result = {
          ignoredAnimationCount: loaded.ignoredAnimationCount,
          object: loaded.object,
          sourceFormat: bundle.manifest.sourceFormat,
          warnings,
        };
        break;
      }
      case "fbx":
        result = { ...loadFbx(bundle, runtime.manager), warnings };
        break;
      case "obj":
        result = { ...loadObj(bundle, runtime.manager, options), warnings };
        break;
      default:
        throw new Model3DError("unsupported_format", "Model format is not supported.");
    }
  } catch (error) {
    loadError = error;
  } finally {
    runtime.manager.itemEnd(ROOT_LOAD_TOKEN);
  }

  try {
    await runtime.idle;
    if (loadError) {
      throw wrapLoadError(loadError);
    }
    if (!result) {
      throw new Model3DError("load_failed", "Model loader returned no scene.");
    }
    if (result.ignoredAnimationCount > 0) {
      warnings.push({
        code: "animations_ignored",
        message: `${result.ignoredAnimationCount} model animation clip(s) were ignored.`,
      });
    }
    return result;
  } finally {
    disposeDecoders();
    runtime.release();
  }
}
