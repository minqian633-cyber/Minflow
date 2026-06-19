import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = process.cwd();
const args = process.argv.slice(2);
const argSet = new Set(args);
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const startedAt = Date.now();
const releaseDir = path.join(repoRoot, "release");
const kitRoot = resolveKitRoot();
const summaryPath = path.join(releaseDir, `tauri-release-gate-${formatTimestamp(new Date())}.json`);
const steps = [];

assert(process.platform === "win32", "Tauri release gate is currently Windows-only.");
mkdirSync(releaseDir, { recursive: true });

if (argSet.has("--build")) {
  runStep("Build Tauri release artifacts", npmCommand, ["run", "tauri:build"]);
}

runStep("Verify Tauri release artifacts", npmCommand, ["run", "verify:tauri-release"]);
runStep("Launch final release EXE", npmCommand, ["run", "verify:tauri-release-launch"]);
runStep("Run workflow UI smoke", npmCommand, ["run", "verify:tauri-workflow-ui-smoke"]);
runStep("Package clean Windows acceptance kit", npmCommand, [
  "run",
  "package:tauri-clean-windows",
  "--",
  "--out",
  path.relative(repoRoot, kitRoot),
  "--force",
]);
runStep("Verify clean Windows acceptance kit", npmCommand, [
  "run",
  "verify:tauri-clean-windows-kit",
  "--",
  "--kit",
  path.relative(repoRoot, kitRoot),
]);

if (argSet.has("--live")) {
  assert(process.env.MINFLOW_LIVE_API_BASE, "MINFLOW_LIVE_API_BASE is required for --live.");
  assert(process.env.MINFLOW_LIVE_API_KEY, "MINFLOW_LIVE_API_KEY is required for --live.");
  runStep("Run live provider release smoke", npmCommand, ["run", "verify:tauri-release-live-smoke"]);
} else {
  steps.push({
    name: "Run live provider release smoke",
    status: "skipped",
    reason: "Pass --live with temporary MINFLOW_LIVE_* environment variables to run this paid/network check.",
  });
}

const needsFinalExeUiLive =
  argSet.has("--ui-live") ||
  argSet.has("--reference-ui-live") ||
  argSet.has("--api-settings-ui-live") ||
  argSet.has("--asset-history-ui");

if (needsFinalExeUiLive) {
  runStep("Run final EXE CDP launch preflight", npmCommand, ["run", "verify:tauri-release-cdp-launch"]);
} else {
  steps.push({
    name: "Run final EXE CDP launch preflight",
    status: "skipped",
    reason:
      "Pass --ui-live, --reference-ui-live, --api-settings-ui-live, or --asset-history-ui to prove Playwright can attach to the final EXE WebView2 before UI smoke.",
  });
}

if (argSet.has("--ui-live")) {
  assert(process.env.MINFLOW_LIVE_API_BASE, "MINFLOW_LIVE_API_BASE is required for --ui-live.");
  assert(process.env.MINFLOW_LIVE_API_KEY, "MINFLOW_LIVE_API_KEY is required for --ui-live.");
  assert(process.env.MINFLOW_LIVE_IMAGE_MODEL, "MINFLOW_LIVE_IMAGE_MODEL is required for --ui-live.");
  assert(process.env.MINFLOW_LIVE_REASON_MODEL, "MINFLOW_LIVE_REASON_MODEL is required for --ui-live.");
  runStep("Run final EXE UI live smoke", npmCommand, ["run", "verify:tauri-release-ui-live-smoke"], {
    attempts: 2,
    retryDelayMs: 5_000,
  });
} else {
  steps.push({
    name: "Run final EXE UI live smoke",
    status: "skipped",
    reason:
      "Pass --ui-live with temporary MINFLOW_LIVE_* environment variables to click the final EXE UI and run a paid/network image generation.",
  });
}

if (argSet.has("--reference-ui-live")) {
  assert(process.env.MINFLOW_LIVE_API_BASE, "MINFLOW_LIVE_API_BASE is required for --reference-ui-live.");
  assert(process.env.MINFLOW_LIVE_API_KEY, "MINFLOW_LIVE_API_KEY is required for --reference-ui-live.");
  assert(process.env.MINFLOW_LIVE_IMAGE_MODEL, "MINFLOW_LIVE_IMAGE_MODEL is required for --reference-ui-live.");
  assert(process.env.MINFLOW_LIVE_REASON_MODEL, "MINFLOW_LIVE_REASON_MODEL is required for --reference-ui-live.");
  runStep("Run final EXE reference-image UI live smoke", npmCommand, [
    "run",
    "verify:tauri-release-reference-ui-live-smoke",
  ], {
    attempts: 2,
    retryDelayMs: 5_000,
  });
} else {
  steps.push({
    name: "Run final EXE reference-image UI live smoke",
    status: "skipped",
    reason:
      "Pass --reference-ui-live with temporary MINFLOW_LIVE_* environment variables to seed a desktop mediaRef reference image, click the final EXE UI, and run a paid/network image-to-image generation.",
  });
}

if (argSet.has("--api-settings-ui-live")) {
  assert(process.env.MINFLOW_LIVE_API_BASE, "MINFLOW_LIVE_API_BASE is required for --api-settings-ui-live.");
  assert(process.env.MINFLOW_LIVE_API_KEY, "MINFLOW_LIVE_API_KEY is required for --api-settings-ui-live.");
  assert(process.env.MINFLOW_LIVE_IMAGE_MODEL, "MINFLOW_LIVE_IMAGE_MODEL is required for --api-settings-ui-live.");
  assert(process.env.MINFLOW_LIVE_REASON_MODEL, "MINFLOW_LIVE_REASON_MODEL is required for --api-settings-ui-live.");
  runStep("Run final EXE API settings UI live smoke", npmCommand, [
    "run",
    "verify:tauri-release-api-settings-ui-live-smoke",
  ], {
    attempts: 2,
    retryDelayMs: 5_000,
  });
} else {
  steps.push({
    name: "Run final EXE API settings UI live smoke",
    status: "skipped",
    reason:
      "Pass --api-settings-ui-live with temporary MINFLOW_LIVE_* environment variables to click API settings, fetch models, and test provider connection in the final EXE.",
  });
}

if (argSet.has("--asset-history-ui")) {
  runStep("Run final EXE asset/history UI smoke", npmCommand, [
    "run",
    "verify:tauri-release-asset-history-ui-smoke",
  ], {
    attempts: 2,
    retryDelayMs: 2_000,
  });
} else {
  steps.push({
    name: "Run final EXE asset/history UI smoke",
    status: "skipped",
    reason:
      "Pass --asset-history-ui to seed mediaRef-backed asset/history records, open the final EXE UI, and verify display plus desktop downloads.",
  });
}

if (argSet.has("--codex-live")) {
  runStep("Run Codex app-server live smoke", npmCommand, ["run", "verify:tauri-codex-app-server-live"]);
} else {
  steps.push({
    name: "Run Codex app-server live smoke",
    status: "skipped",
    reason: "Pass --codex-live on a machine with Codex CLI available.",
  });
}

const summary = {
  status: "passed",
  startedAt,
  finishedAt: Date.now(),
  durationMs: Date.now() - startedAt,
  kitRoot,
  kitZip: `${kitRoot}.zip`,
  steps,
};

writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

console.log("Tauri release gate passed:");
console.log(`- kit: ${kitRoot}`);
console.log(`- zip: ${kitRoot}.zip`);
console.log(`- summary: ${summaryPath}`);

function resolveKitRoot() {
  const explicitOut = getArgValue("--out");
  if (explicitOut) {
    return path.isAbsolute(explicitOut) ? explicitOut : path.join(repoRoot, explicitOut);
  }

  return path.join(releaseDir, `minflow-tauri-release-gate-${formatTimestamp(new Date())}`);
}

function runStep(name, command, commandArgs, options = {}) {
  const attempts = Math.max(1, options.attempts ?? 1);
  let lastStep = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const step = runStepAttempt(name, command, commandArgs, { attempt, attempts });
    lastStep = step;
    if (step.status === "passed") return;

    if (attempt < attempts) {
      const delayMs = Math.max(0, options.retryDelayMs ?? 0);
      console.warn(`${name} failed on attempt ${attempt}/${attempts}; retrying after ${delayMs}ms.`);
      sleepSync(delayMs);
    }
  }

  writeFailureSummary(lastStep);
  throw new Error(`${name} failed with exit code ${lastStep?.exitCode ?? "unknown"}.`);
}

function runStepAttempt(name, command, commandArgs, attemptInfo) {
  const stepStartedAt = Date.now();
  const displayCommand = [command, ...commandArgs];
  const spawnCommand = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : command;
  const spawnArgs = process.platform === "win32" ? ["/d", "/s", "/c", command, ...commandArgs] : commandArgs;

  console.log("");
  console.log(`==> ${attemptInfo.attempts > 1 ? `${name} (attempt ${attemptInfo.attempt}/${attemptInfo.attempts})` : name}`);
  console.log(`$ ${displayCommand.join(" ")}`);

  const result = spawnSync(spawnCommand, spawnArgs, {
    cwd: repoRoot,
    env: process.env,
    stdio: "inherit",
  });

  const step = {
    name,
    attempt: attemptInfo.attempt,
    attempts: attemptInfo.attempts,
    command: displayCommand,
    status: result.status === 0 ? "passed" : "failed",
    exitCode: result.status,
    durationMs: Date.now() - stepStartedAt,
    error: result.error ? String(result.error) : null,
    signal: result.signal,
  };
  steps.push(step);

  return step;
}

function sleepSync(ms) {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function writeFailureSummary(failedStep) {
  const summary = {
    status: "failed",
    startedAt,
    finishedAt: Date.now(),
    durationMs: Date.now() - startedAt,
    kitRoot,
    kitZip: existsSync(`${kitRoot}.zip`) ? `${kitRoot}.zip` : null,
    failedStep,
    steps,
  };

  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.error(`Tauri release gate failed. Summary written to: ${summaryPath}`);
}

function getArgValue(name) {
  const index = args.indexOf(name);
  if (index < 0) return null;

  const value = args[index + 1];
  assert(value && !value.startsWith("--"), `Missing value for ${name}.`);
  return value;
}

function formatTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
