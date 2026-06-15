import { existsSync, statSync } from "node:fs";
import { cp, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = process.cwd();
const args = new Set(process.argv.slice(2));

function getArgValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

function toAbsolute(inputPath) {
  return path.isAbsolute(inputPath) ? inputPath : path.join(repoRoot, inputPath);
}

async function findUnpackedAppDir() {
  const sourceArg = getArgValue("--source");
  if (sourceArg) {
    const sourcePath = toAbsolute(sourceArg);
    if (!existsSync(sourcePath)) {
      throw new Error(`Unpacked app folder not found: ${sourcePath}`);
    }
    if (!statSync(sourcePath).isDirectory()) {
      throw new Error(`Expected an unpacked app folder, not a file: ${sourcePath}`);
    }
    if (!existsSync(path.join(sourcePath, "Minflow.exe"))) {
      throw new Error(`Unpacked app folder is missing Minflow.exe: ${sourcePath}`);
    }

    return sourcePath;
  }

  const candidates = ["release", "dist-electron"]
    .map((item) => path.join(repoRoot, item, "win-unpacked"))
    .filter((candidate) => existsSync(path.join(candidate, "Minflow.exe")));

  const unpackedCandidate = candidates
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0];

  if (unpackedCandidate) return unpackedCandidate;

  throw new Error("No unpacked app folder found. Run `npm run desktop:pack` first, or pass `--source <win-unpacked>`.");
}

async function assertEmptyProjectsDir(projectsDir) {
  await mkdir(projectsDir, { recursive: true });
  const entries = await readdir(projectsDir);
  if (entries.length === 0) return;

  throw new Error(
    `Refusing to package existing project data from ${projectsDir}. ` +
      "Remove those files from the output folder first, then copy selected project json files manually after packaging."
  );
}

function quotePowerShellPath(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

function zipPortableFolder(portableRoot) {
  if (process.platform !== "win32") {
    throw new Error("--zip currently uses Windows PowerShell Compress-Archive.");
  }

  const zipPath = path.join(repoRoot, "Minflow-portable.zip");
  const command =
    `if (Test-Path -LiteralPath ${quotePowerShellPath(zipPath)}) { ` +
    `Remove-Item -LiteralPath ${quotePowerShellPath(zipPath)} -Force }; ` +
    `Compress-Archive -Path ${quotePowerShellPath(path.join(portableRoot, "*"))} ` +
    `-DestinationPath ${quotePowerShellPath(zipPath)} -Force`;

  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", command], {
    cwd: repoRoot,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    throw new Error(`Failed to create zip package: ${zipPath}`);
  }

  return zipPath;
}

const portableRoot = toAbsolute(getArgValue("--out") || "Minflow-portable");
const projectsDir = path.join(portableRoot, "data", "projects");
const readmePath = path.join(portableRoot, "README-使用说明.txt");
const sourceAppDir = await findUnpackedAppDir();

await mkdir(portableRoot, { recursive: true });
await assertEmptyProjectsDir(projectsDir);
await cp(sourceAppDir, portableRoot, { recursive: true, force: true });

await writeFile(
  readmePath,
  [
    "Minflow Windows portable 使用说明",
    "",
    "1. 双击 Minflow.exe 启动桌面版。",
    "2. portable 项目数据保存在本目录的 data/projects/ 下。",
    "3. 默认分发包不会包含开发环境里的 .minflow-data/projects。",
    "4. 如果要把已有项目发给别人，请手动复制指定的 project json 到 data/projects/。",
    "5. 更新程序时不要删除 data/projects/。",
    "6. API key 不应写死在程序里，后续应通过配置页或本地配置文件管理。",
    "",
  ].join("\r\n"),
  "utf8"
);

console.log(`Portable folder ready: ${portableRoot}`);
console.log(`Copied unpacked app from: ${sourceAppDir}`);

if (args.has("--zip")) {
  const zipPath = zipPortableFolder(portableRoot);
  console.log(`Portable zip ready: ${zipPath}`);
}
