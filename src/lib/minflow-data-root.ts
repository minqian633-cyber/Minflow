import path from "node:path";

const DEFAULT_DATA_ROOT_DIR = ".minflow-data";
const PROJECTS_DIR = "projects";

function readPathEnv(name: string) {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function getMinflowDataRoot() {
  const explicitDataRoot = readPathEnv("MINFLOW_DATA_ROOT");
  if (explicitDataRoot) return path.resolve(explicitDataRoot);

  return path.join(process.cwd(), DEFAULT_DATA_ROOT_DIR);
}

export function getMinflowProjectStoreDir() {
  const explicitProjectStoreDir = readPathEnv("MINFLOW_PROJECT_STORE_DIR");
  if (explicitProjectStoreDir) return path.resolve(explicitProjectStoreDir);

  return path.join(getMinflowDataRoot(), PROJECTS_DIR);
}
