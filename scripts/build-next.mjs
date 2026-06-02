import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const repoRoot = process.cwd();
const nextBin = path.join(repoRoot, "node_modules", "next", "dist", "bin", "next");

function normalizeForCompare(value) {
  return path.resolve(value).toLowerCase();
}

function sanitizeBuildPath(value) {
  const home = normalizeForCompare(os.homedir());
  const entries = String(value || "")
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  return entries
    .filter((entry) => {
      const resolved = normalizeForCompare(entry);
      if (resolved === home || resolved.startsWith(`${home}${path.sep}`)) return false;
      return true;
    })
    .join(path.delimiter);
}

const buildPath = sanitizeBuildPath(process.env.PATH || process.env.Path || "");
const env = {
  ...process.env,
  PATH: buildPath,
  Path: buildPath,
};

const child = spawn(process.execPath, [nextBin, "build", "--webpack"], {
  cwd: repoRoot,
  env,
  stdio: "inherit",
  windowsHide: true,
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`next build exited by signal ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
