import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) throw new Error(`Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) throw new Error(`${label} is missing: ${needle}`);
}

const adapterSource = readSource("src/components/workflow/canvas-persistence/desktop-project-package-export.ts");
const actionsSource = readSource("src/components/workflow/canvas-persistence/use-canvas-project-actions.ts");
const rustSource = readSource("src-tauri/src/project_package_export.rs");
const mainSource = readSource("src-tauri/src/main.rs");
const cargoSource = readSource("src-tauri/Cargo.toml");

assertIncludes(adapterSource, '"__TAURI_INTERNALS__" in window', "desktop runtime guard");
assertIncludes(adapterSource, '"prepare_desktop_project_package_export"', "desktop save dialog command");
assertIncludes(adapterSource, '"write_desktop_project_package", bytes', "raw project package writer");
assertIncludes(adapterSource, "new Uint8Array(await blob.arrayBuffer())", "binary ZIP transfer");
assertIncludes(adapterSource, "x-minflow-project-package-export-token", "one-time export token header");

assertIncludes(actionsSource, "canUseDesktopProjectPackageExport()", "desktop project package branch");
assertIncludes(actionsSource, "saveDesktopProjectPackage(result.blob, result.fileName, {", "desktop project package save");
assertIncludes(adapterSource, 'onPhaseChange?.("selecting-location")', "desktop save dialog progress phase");
assertIncludes(adapterSource, 'onPhaseChange?.("writing-file")', "desktop file write progress phase");
assertIncludes(actionsSource, "URL.createObjectURL(result.blob)", "Web download fallback");
assertIncludes(actionsSource, "项目包已导出到 ${savedPackage.filePath}", "desktop exact path notice");

assertIncludes(rustSource, ".blocking_save_file()", "native save dialog");
assertIncludes(rustSource, "InvokeBody::Raw(bytes)", "raw binary request handling");
assertIncludes(rustSource, "pending_paths", "one-time selected path storage");
assertIncludes(rustSource, "fs::write(path, bytes)", "selected path write");
assertIncludes(rustSource, 'add_filter("Minflow 项目包", &["zip"])', "ZIP save filter");

assertIncludes(mainSource, ".plugin(tauri_plugin_dialog::init())", "Tauri dialog plugin registration");
assertIncludes(mainSource, "DesktopProjectPackageExportState::default()", "desktop export state registration");
assertIncludes(mainSource, "prepare_desktop_project_package_export", "save dialog command registration");
assertIncludes(mainSource, "write_desktop_project_package", "binary write command registration");
assertIncludes(cargoSource, 'tauri-plugin-dialog = "2"', "Tauri dialog dependency");

console.log("Tauri project package export adapter verification passed.");
