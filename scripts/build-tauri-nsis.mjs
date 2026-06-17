import { spawn } from "node:child_process";
import { existsSync, openSync, closeSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";
const releaseExe = path.join(repoRoot, "src-tauri", "target", "release", process.platform === "win32" ? "minflow.exe" : "minflow");
const lockWarningPattern = /Failed to add bundler type to the binary|os error 32|另一个程序正在使用此文件/;

// Tauri can race with Windows file scanners when it patches the freshly built exe
// for NSIS metadata. Split compile and bundle so the exe has time to be released.
await run(npxCommand, ["tauri", "build", "--no-bundle"]);
await waitForWritableFile(releaseExe, 20_000);
const bundleOutput = await run(npxCommand, ["tauri", "bundle", "--bundles", "nsis"]);

if (lockWarningPattern.test(bundleOutput)) {
  throw new Error("Tauri bundle type patch warning was still emitted. The installer was not accepted as a clean build.");
}

async function run(command, args) {
  return new Promise((resolve, reject) => {
    const commandArgs = process.platform === "win32" ? ["/d", "/s", "/c", command, ...args] : args;
    const child = spawn(process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : command, commandArgs, {
      cwd: repoRoot,
      env: process.env,
      shell: false,
    });

    let output = "";
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      output += text;
      process.stdout.write(text);
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      output += text;
      process.stderr.write(text);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(output);
        return;
      }

      reject(new Error(`${command} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

async function waitForWritableFile(filePath, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (existsSync(filePath) && canOpenForWrite(filePath)) {
      return;
    }

    await sleep(500);
  }

  throw new Error(`Timed out waiting for writable Tauri executable: ${filePath}`);
}

function canOpenForWrite(filePath) {
  try {
    const fd = openSync(filePath, "r+");
    closeSync(fd);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
