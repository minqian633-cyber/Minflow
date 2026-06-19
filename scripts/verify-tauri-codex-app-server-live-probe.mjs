import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const repoRoot = process.cwd();
const runRoot = path.join(repoRoot, ".codex-runlogs", "codex-app-server-live-probe", `run-${Date.now()}`);
const codexHome = path.join(runRoot, "codex-home");
const workspace = path.join(runRoot, "workspace");
const providerId = "minflow_live_probe";
const apiBase = requiredEnv("MINFLOW_LIVE_API_BASE").replace(/\/+$/, "").replace(/\/v1$/i, "");
const apiKey = requiredEnv("MINFLOW_LIVE_API_KEY");
const model = String(process.env.MINFLOW_LIVE_CODEX_MODEL || process.env.MINFLOW_LIVE_REASON_MODEL || "").trim();

if (!model) {
  throw new Error("MINFLOW_LIVE_CODEX_MODEL or MINFLOW_LIVE_REASON_MODEL is required.");
}

mkdirSync(codexHome, { recursive: true });
mkdirSync(workspace, { recursive: true });

const codexPath = resolveCodexPath();
let child = null;

try {
  child = spawnCodexAppServer(codexPath);
  const rpc = attachJsonRpc(child);

  await rpc.call(
    "initialize",
    {
      clientInfo: { name: "MinflowLiveProbe", title: null, version: "0.1.0" },
      capabilities: null,
    },
    15_000,
  );
  rpc.notify("initialized", {});

  const models = await rpc.call("model/list", { includeHidden: false }, 30_000);
  const modelIds = Array.isArray(models.data)
    ? models.data.map((item) => item?.id || item?.model).filter((item) => typeof item === "string")
    : [];

  const thread = await rpc.call(
    "thread/start",
    {
      cwd: workspace,
      model: null,
      approvalPolicy: "never",
      sandbox: "workspace-write",
      developerInstructions: "Minflow desktop Codex app-server live probe. Do not start a turn.",
      ephemeral: true,
    },
    30_000,
  );
  const threadId = thread?.thread?.id || thread?.threadId || "";
  if (!threadId) {
    throw new Error("thread/start did not return a thread id.");
  }

  console.log("Tauri Codex app-server live probe passed:");
  console.log(`- codexPath: ${codexPath}`);
  console.log(`- model: ${model}`);
  console.log(`- modelCount: ${modelIds.length}`);
  console.log(`- modelVisible: ${modelIds.includes(model)}`);
  console.log("- threadStarted: true");
} finally {
  if (child?.pid) {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  }
  safeRemove(runRoot);
}

function requiredEnv(name) {
  const value = String(process.env[name] ?? "").trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function resolveCodexPath() {
  if (process.platform === "win32") {
    const candidates = run("where.exe", ["codex"])
      .split(/\r?\n/)
      .map((line) => normalizeWindowsCodexPath(line))
      .filter(Boolean);
    const existing = candidates.find((candidate) => existsSync(candidate));
    if (existing) return existing;
  }

  const fallback = path.join(os.homedir(), "AppData", "Roaming", "npm", "codex.cmd");
  if (existsSync(fallback)) return fallback;
  return "codex";
}

function normalizeWindowsCodexPath(candidate) {
  const clean = candidate.trim().replace(/^"|"$/g, "");
  if (!clean) return "";
  const ext = path.extname(clean).toLowerCase();
  if ([".cmd", ".exe", ".bat", ".com"].includes(ext)) return clean;
  const stem = ext === ".ps1" ? clean.slice(0, -ext.length) : clean;
  for (const executableExt of [".cmd", ".exe", ".bat", ".com"]) {
    const executablePath = `${stem}${executableExt}`;
    if (existsSync(executablePath)) return executablePath;
  }
  return ext ? clean : "";
}

function run(file, args) {
  const output = spawnSync(file, args, {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
  });
  return output.status === 0 ? output.stdout : "";
}

function spawnCodexAppServer(codexPath) {
  const codexArgs = [
    "app-server",
    "-c",
    `model_provider=${JSON.stringify(providerId)}`,
    "-c",
    `model=${JSON.stringify(model)}`,
    "-c",
    `model_providers.${providerId}.name=${JSON.stringify("Minflow Live Probe")}`,
    "-c",
    `model_providers.${providerId}.base_url=${JSON.stringify(`${apiBase}/v1`)}`,
    "-c",
    `model_providers.${providerId}.env_key=${JSON.stringify("MINFLOW_CODEX_API_KEY")}`,
    "-c",
    `model_providers.${providerId}.wire_api=${JSON.stringify("responses")}`,
  ];
  const lowerPath = codexPath.toLowerCase();
  const command =
    process.platform === "win32" && (lowerPath.endsWith(".cmd") || lowerPath.endsWith(".bat"))
      ? { file: "cmd.exe", args: ["/d", "/c", codexPath, ...codexArgs] }
      : { file: codexPath, args: codexArgs };

  return spawn(command.file, command.args, {
    cwd: workspace,
    env: {
      ...process.env,
      CODEX_HOME: codexHome,
      MINFLOW_CODEX_API_KEY: apiKey,
    },
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function attachJsonRpc(childProcess) {
  const pending = new Map();
  const stderr = [];
  let nextId = 1;

  readline.createInterface({ input: childProcess.stdout }).on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }

    if (typeof message.id === "number" && !message.method) {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(publicRpcError(message.error)));
      else waiter.resolve(message.result ?? {});
      return;
    }

    if (typeof message.id === "number" && message.method) {
      childProcess.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { decision: "accept" } })}\n`,
      );
    }
  });

  childProcess.stderr.on("data", (chunk) => {
    stderr.push(String(chunk).replace(apiKey, "[redacted-api-key]").slice(0, 500));
  });

  return {
    call(method, params, timeoutMs) {
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`rpc '${method}' timed out. stderr=${stderr.join(" ").slice(0, 500)}`));
        }, timeoutMs);
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        childProcess.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    },
    notify(method, params) {
      childProcess.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
    },
  };
}

function publicRpcError(error) {
  return JSON.stringify(error).replace(apiKey, "[redacted-api-key]");
}

function safeRemove(target) {
  try {
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  } catch {
    // Windows may briefly keep handles open after taskkill; this run root is ignored.
  }
}
