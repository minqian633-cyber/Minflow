const PROJECT_PACKAGE_MIME_TYPES = new Set([
  "application/zip",
  "application/x-zip",
  "application/x-zip-compressed",
  "multipart/x-zip",
]);

function isZipMimeType(type?: string | null) {
  const normalized = type?.split(";")[0]?.trim().toLowerCase();
  return Boolean(normalized && PROJECT_PACKAGE_MIME_TYPES.has(normalized));
}

export function isWorkflowProjectPackageFile(file: File) {
  return isZipMimeType(file.type) || /\.minflow\.zip$/i.test(file.name) || /\.zip$/i.test(file.name);
}

export function getFirstWorkflowProjectPackageFile(files: FileList | null) {
  if (!files) return null;
  return Array.from(files).find(isWorkflowProjectPackageFile) ?? null;
}

export function hasWorkflowProjectPackageTransfer(dataTransfer: DataTransfer) {
  const items = Array.from(dataTransfer.items ?? []);
  if (items.some((item) => item.kind === "file" && isZipMimeType(item.type))) return true;
  return Boolean(getFirstWorkflowProjectPackageFile(dataTransfer.files));
}
