import {
  DEFAULT_MODEL3D_BUNDLE_LIMITS,
  Model3DError,
  type Model3DBundleLimits,
  type Model3DSourceFormat,
} from "./model3d-types";

export const MODEL3D_VIRTUAL_URL_PREFIX = "minflow-model:///";

const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;
const WINDOWS_ABSOLUTE_PATH_PATTERN = /^[a-z]:[\\/]/i;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;

export function resolveModel3DBundleLimits(
  overrides?: Partial<Model3DBundleLimits>
): Model3DBundleLimits {
  return {
    ...DEFAULT_MODEL3D_BUNDLE_LIMITS,
    ...overrides,
  };
}

export function normalizeModel3DBundlePath(
  input: string,
  limits: Model3DBundleLimits = DEFAULT_MODEL3D_BUNDLE_LIMITS
): string {
  const candidate = input.replace(/\\/g, "/").normalize("NFC");

  if (
    candidate.length === 0 ||
    candidate.length > limits.maxPathLength ||
    CONTROL_CHARACTER_PATTERN.test(candidate) ||
    candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    WINDOWS_ABSOLUTE_PATH_PATTERN.test(input) ||
    URL_SCHEME_PATTERN.test(candidate)
  ) {
    throw new Model3DError("unsafe_path", "Model bundle contains an unsafe path.", {
      path: input,
    });
  }

  const normalizedSegments: string[] = [];
  for (const segment of candidate.split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      throw new Model3DError("unsafe_path", "Model bundle path traversal is not allowed.", {
        path: input,
      });
    }
    normalizedSegments.push(segment);
  }

  if (normalizedSegments.length === 0) {
    throw new Model3DError("unsafe_path", "Model bundle path cannot be empty.", {
      path: input,
    });
  }

  return normalizedSegments.join("/");
}

export function getModel3DSourceFormat(path: string): Model3DSourceFormat | null {
  const extension = getModel3DPathExtension(path);
  if (extension === "glb" || extension === "gltf" || extension === "fbx" || extension === "obj") {
    return extension;
  }
  return null;
}

export function getModel3DPathExtension(path: string): string {
  const fileName = getModel3DPathBaseName(path);
  const index = fileName.lastIndexOf(".");
  return index >= 0 ? fileName.slice(index + 1).toLowerCase() : "";
}

export function getModel3DPathBaseName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

export function getModel3DPathDirectory(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(0, index) : "";
}

export function inferModel3DMimeType(path: string): string {
  switch (getModel3DPathExtension(path)) {
    case "avif":
      return "image/avif";
    case "bmp":
      return "image/bmp";
    case "gif":
      return "image/gif";
    case "glb":
      return "model/gltf-binary";
    case "gltf":
      return "model/gltf+json";
    case "jpeg":
    case "jpg":
      return "image/jpeg";
    case "json":
      return "application/json";
    case "ktx2":
      return "image/ktx2";
    case "mtl":
    case "obj":
      return "text/plain";
    case "png":
      return "image/png";
    case "svg":
      return "image/svg+xml";
    case "webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}

export function isModel3DDataUri(value: string): boolean {
  return /^data:/i.test(value);
}

export function isModel3DRemoteOrExternalUrl(value: string): boolean {
  return value.startsWith("//") || URL_SCHEME_PATTERN.test(value);
}

export function resolveModel3DBundleReference(
  baseFile: string,
  reference: string,
  limits: Model3DBundleLimits = DEFAULT_MODEL3D_BUNDLE_LIMITS
): string {
  const withoutSuffix = reference.split(/[?#]/, 1)[0] ?? "";
  let decodedReference: string;
  try {
    decodedReference = decodeURIComponent(withoutSuffix).replace(/\\/g, "/").normalize("NFC");
  } catch {
    throw new Model3DError("unsafe_path", "Model resource path contains invalid URI encoding.", {
      path: reference,
    });
  }

  if (
    decodedReference.length === 0 ||
    decodedReference.startsWith("/") ||
    decodedReference.startsWith("//") ||
    WINDOWS_ABSOLUTE_PATH_PATTERN.test(decodedReference) ||
    URL_SCHEME_PATTERN.test(decodedReference) ||
    CONTROL_CHARACTER_PATTERN.test(decodedReference)
  ) {
    throw new Model3DError("unsafe_path", "Model resource reference is not bundle-relative.", {
      path: reference,
    });
  }

  const resolvedSegments = getModel3DPathDirectory(baseFile)
    .split("/")
    .filter(Boolean);

  for (const segment of decodedReference.split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (resolvedSegments.length === 0) {
        throw new Model3DError("unsafe_path", "Model resource reference escapes its bundle.", {
          path: reference,
        });
      }
      resolvedSegments.pop();
      continue;
    }
    resolvedSegments.push(segment);
  }

  return normalizeModel3DBundlePath(resolvedSegments.join("/"), limits);
}

export function toModel3DVirtualFileUrl(path: string): string {
  return `${MODEL3D_VIRTUAL_URL_PREFIX}${path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

export function toModel3DVirtualDirectory(path: string): string {
  const directory = getModel3DPathDirectory(path);
  return directory ? `${toModel3DVirtualFileUrl(directory)}/` : MODEL3D_VIRTUAL_URL_PREFIX;
}

export function model3DVirtualUrlToPath(
  url: string,
  limits: Model3DBundleLimits = DEFAULT_MODEL3D_BUNDLE_LIMITS
): string | null {
  if (!url.startsWith(MODEL3D_VIRTUAL_URL_PREFIX)) {
    return null;
  }
  const encodedPath = url.slice(MODEL3D_VIRTUAL_URL_PREFIX.length).split(/[?#]/, 1)[0] ?? "";
  const resolvedSegments: string[] = [];
  for (const encodedSegment of encodedPath.split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(encodedSegment);
    } catch {
      throw new Model3DError("unsafe_path", "Model resource URL contains invalid encoding.", {
        path: url,
      });
    }
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (resolvedSegments.length === 0) {
        throw new Model3DError("unsafe_path", "Model resource URL escapes its bundle.", {
          path: url,
        });
      }
      resolvedSegments.pop();
      continue;
    }
    resolvedSegments.push(segment);
  }
  return normalizeModel3DBundlePath(resolvedSegments.join("/"), limits);
}
