import type { Object3D, WebGLRenderer } from "three";

export const MODEL3D_BUNDLE_VERSION = 1;
export const MODEL3D_BUNDLE_ASSET_TYPE = "model3d-bundle";
export const MODEL3D_BUNDLE_MANIFEST_PATH = "manifest.json";
export const MODEL3D_BUNDLE_FILES_PREFIX = "files/";

export type Model3DSourceFormat = "glb" | "gltf" | "fbx" | "obj";

export type Model3DErrorCode =
  | "archive_too_large"
  | "data_uri_too_large"
  | "decoder_renderer_required"
  | "duplicate_file"
  | "extracted_data_too_large"
  | "file_count_exceeded"
  | "invalid_bundle"
  | "invalid_decoder_path"
  | "invalid_main_file"
  | "load_failed"
  | "malformed_manifest"
  | "missing_dependency"
  | "missing_main_file"
  | "remote_resource_blocked"
  | "unsafe_path"
  | "unsupported_format";

export class Model3DError extends Error {
  readonly code: Model3DErrorCode;
  readonly details?: Readonly<Record<string, boolean | number | string>>;

  constructor(
    code: Model3DErrorCode,
    message: string,
    details?: Readonly<Record<string, boolean | number | string>>
  ) {
    super(message);
    this.name = "Model3DError";
    this.code = code;
    this.details = details;
  }
}

export interface Model3DBundleLimits {
  maxArchiveBytes: number;
  maxDataUriBytes: number;
  maxExtractedBytes: number;
  maxFileCount: number;
  maxManifestBytes: number;
  maxPathLength: number;
  warningArchiveBytes: number;
}

const MEBIBYTE = 1024 * 1024;

export const DEFAULT_MODEL3D_BUNDLE_LIMITS: Readonly<Model3DBundleLimits> = {
  maxArchiveBytes: 256 * MEBIBYTE,
  maxDataUriBytes: 64 * MEBIBYTE,
  maxExtractedBytes: 512 * MEBIBYTE,
  maxFileCount: 512,
  maxManifestBytes: 256 * 1024,
  maxPathLength: 1024,
  warningArchiveBytes: 50 * MEBIBYTE,
};

export type Model3DInputData = ArrayBuffer | Blob | Uint8Array;

export interface Model3DInputFile {
  data: Model3DInputData;
  mimeType?: string;
  path: string;
}

export interface Model3DBundleManifestFile {
  mimeType: string;
  path: string;
  size: number;
}

export interface Model3DBundleManifest {
  bundleVersion: typeof MODEL3D_BUNDLE_VERSION;
  createdAt: string;
  files: Model3DBundleManifestFile[];
  mainFile: string;
  originalFileName: string;
  sourceFormat: Model3DSourceFormat;
}

export interface Model3DBundleData {
  files: ReadonlyMap<string, Uint8Array>;
  manifest: Model3DBundleManifest;
}

export interface CreateModel3DBundleOptions {
  createdAt?: string;
  limits?: Partial<Model3DBundleLimits>;
  mainFile?: string;
  originalFileName?: string;
}

export interface CreateModel3DBundleResult extends Model3DBundleData {
  bytes: Uint8Array;
  shouldWarnAboutSize: boolean;
}

export interface ReadModel3DBundleOptions {
  limits?: Partial<Model3DBundleLimits>;
}

export interface Model3DDecoderPaths {
  draco: string;
  ktx2: string;
}

export const DEFAULT_MODEL3D_DECODER_PATHS: Readonly<Model3DDecoderPaths> = {
  draco: "/workflow-model-decoders/draco/",
  ktx2: "/workflow-model-decoders/basis/",
};

export interface Model3DLoadOptions {
  decoderPaths?: Partial<Model3DDecoderPaths>;
  limits?: Partial<Model3DBundleLimits>;
  renderer?: WebGLRenderer;
}

export type Model3DLoadWarningCode = "animations_ignored" | "resource_load_failed";

export interface Model3DLoadWarning {
  code: Model3DLoadWarningCode;
  message: string;
  resourcePath?: string;
}

export interface Model3DLoadResult {
  ignoredAnimationCount: number;
  object: Object3D;
  sourceFormat: Model3DSourceFormat;
  warnings: Model3DLoadWarning[];
}

export interface Model3DFeatureInspection {
  referencedFiles: ReadonlySet<string>;
  usesDraco: boolean;
  usesKtx2: boolean;
  usesMeshopt: boolean;
}
