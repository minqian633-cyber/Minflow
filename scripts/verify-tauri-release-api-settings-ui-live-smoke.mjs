// Final EXE API-settings live smoke.
// This test drives the real Tauri/WebView2 UI with isolated APPDATA and a
// temporary live provider credential supplied through MINFLOW_LIVE_* env vars.
// It verifies the user-facing settings panel, model fetch, connection test,
// key redaction, save, and restart restore path without touching local data.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import net from "node:net";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const releaseExe = path.join(repoRoot, "src-tauri", "target", "release", "minflow.exe");
const smokeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-release-api-settings-ui-live-smoke");
const runRoot = path.join(smokeRoot, `run-${Date.now()}`);
const roamingRoot = path.join(runRoot, "Roaming");
const localAppDataRoot = path.join(runRoot, "Local");
const appDataRoot = path.join(roamingRoot, "MinflowTauriSpike");
const settingsPath = path.join(appDataRoot, "settings", "api-settings.json");
const projectId = "release-api-settings-ui-live-project";
const projectName = "Release API Settings UI Live Smoke";
const providerId = "release-api-settings-ui-live-provider";
const providerName = "Release API Settings Live Provider";
const projectPath = path.join(appDataRoot, "projects", `${projectId}.json`);
const keepRunRoot = process.argv.includes("--keep");
const requiredEnv = [
  "MINFLOW_LIVE_API_BASE",
  "MINFLOW_LIVE_API_KEY",
  "MINFLOW_LIVE_IMAGE_MODEL",
  "MINFLOW_LIVE_REASON_MODEL",
];

if (process.platform !== "win32") {
  throw new Error("Tauri release API settings UI live smoke is Windows-only because it starts minflow.exe.");
}

for (const name of requiredEnv) {
  if (!String(process.env[name] ?? "").trim()) {
    throw new Error(`${name} is required for release API settings UI live smoke validation.`);
  }
}

const liveApiBase = String(process.env.MINFLOW_LIVE_API_BASE).trim();
const liveApiKey = String(process.env.MINFLOW_LIVE_API_KEY).trim();
const liveImageModel = String(process.env.MINFLOW_LIVE_IMAGE_MODEL).trim();
const liveReasonModel = String(process.env.MINFLOW_LIVE_REASON_MODEL).trim();

assertFile(releaseExe, 5 * 1024 * 1024, "Tauri release executable");
prepareSeedData();
logStep("Seeded isolated project and API settings");

const { chromium } = await loadPlaywright();
let browser = null;
let app = null;
let smokePassed = false;
const launchWarnings = [];

try {
  logStep("Launching final release EXE");
  app = await launchReleaseExe();
  logStep("Connecting to final EXE WebView2");
  browser = await connectToWebView(app.debugPort);
  const page = await getFirstWebViewPage(browser);
  const diagnostics = collectPageDiagnostics(page);

  logStep("Opening seeded project and API settings panel");
  await openSeedProject(page);
  await assertCanvasReady(page);
  await openApiSettings(page);
  await assertNoLiveKeyInDom(page, "initial API settings mount");
  await selectProvider(page);
  await assertSeededProviderVisible(page);
  await assertNoLiveKeyInDom(page, "seeded provider selected");

  logStep("Testing provider connection from the real settings UI");
  await clickSettingsButtonByText(page, "验证地址");
  const verifyMessage = await waitForSettingsResult(page, { label: "provider connection test" });

  logStep("Fetching provider models from the real settings UI");
  await clickSettingsButtonByText(page, "拉取模型");
  await waitForFetchedModels(page);
  await ensurePickerModelSelected(page, liveImageModel, "image");
  await ensurePickerModelSelected(page, liveReasonModel, "chat");
  await clickBodyButtonByText(page, "应用");
  await waitForPickerClosed(page);

  logStep("Saving settings through the real settings UI");
  await clickSettingsButtonByText(page, "保存");
  await waitForSettingsSaved();
  await assertPersistedSettings();
  await assertNoLiveKeyInDom(page, "after applying fetched models");

  logStep("Restarting final EXE to verify settings restore");
  await browser.close().catch(() => undefined);
  browser = null;
  await stopProcess(app.pid);
  app = null;

  app = await launchReleaseExe();
  browser = await connectToWebView(app.debugPort);
  const restoredPage = await getFirstWebViewPage(browser);
  collectPageDiagnostics(restoredPage, diagnostics);
  await openSeedProject(restoredPage);
  await assertCanvasReady(restoredPage);
  await openApiSettings(restoredPage);
  await selectProvider(restoredPage);
  await assertSeededProviderVisible(restoredPage);
  await assertNoLiveKeyInDom(restoredPage, "after restart settings restore");

  assert(
    diagnostics.errors.length === 0,
    `Page errors during release API settings UI live smoke:\n${diagnostics.errors.join("\n")}`,
  );

  smokePassed = true;
  console.log("Tauri release API settings UI live smoke passed:");
  console.log(`- executable: ${releaseExe}`);
  console.log(`- provider: ${providerName}`);
  console.log(`- baseUrl: ${liveApiBase}`);
  console.log(`- imageModel: ${liveImageModel}`);
  console.log(`- reasonModel: ${liveReasonModel}`);
  console.log(`- verifyMessage: ${sanitizeDiagnostic(verifyMessage)}`);
  console.log(`- launchWarnings: ${launchWarnings.length}`);
  for (const warning of launchWarnings.slice(0, 4)) {
    console.log(`  - ${warning}`);
  }
  console.log(`- warnings: ${diagnostics.warnings.length}`);
} catch (error) {
  console.error(`Tauri release API settings UI live smoke failed. Redacted isolated data was kept at: ${runRoot}`);
  throw error;
} finally {
  await browser?.close().catch(() => undefined);
  if (app?.pid) {
    await stopProcess(app.pid);
  }

  if (smokePassed && !keepRunRoot) {
    const removed = await removeRunRootWithRetries(runRoot);
    if (!removed) {
      redactSettingsFile();
      console.warn(`Tauri release API settings UI live smoke passed, but cleanup was kept for inspection: ${runRoot}`);
    }
  } else {
    redactSettingsFile();
  }
}

function prepareSeedData() {
  mkdirSync(path.dirname(settingsPath), { recursive: true });
  mkdirSync(path.dirname(projectPath), { recursive: true });
  writeJson(settingsPath, createLiveApiSettings());
  writeJson(projectPath, createSeedProject());
}

function createLiveApiSettings() {
  return {
    version: 1,
    global: {
      baseUrl: "",
      apiKey: "",
    },
    selectedModelIds: {
      chat: "",
      image: "",
      video: "",
    },
    models: {
      chat: {},
      image: {},
      video: {},
    },
    providers: [
      {
        id: providerId,
        name: providerName,
        mark: "RL",
        enabled: true,
        primary: false,
        baseUrl: liveApiBase,
        protocol: "openai",
        keyLabel: "API Key",
        tags: ["Image", "Chat"],
        capabilities: ["image", "chat"],
        modelGroups: {
          chat: [],
          image: [],
          video: [],
        },
        modelProtocols: {},
        loras: [],
        runningHub: {
          apps: [],
          workflows: [],
        },
        volcengine: {
          projectName: "",
          region: "",
        },
        jimeng: {
          localSession: false,
        },
        source: "custom",
      },
    ],
    providerCredentials: {
      [providerId]: {
        apiKey: liveApiKey,
        walletApiKey: "",
        accessKeyId: "",
        secretAccessKey: "",
      },
    },
    updatedAt: String(Date.now()),
  };
}

function createSeedProject() {
  const now = new Date().toISOString();
  const document = {
    version: 1,
    id: projectId,
    name: projectName,
    updatedAt: now,
    nodes: [
      {
        id: "image-release-api-settings-ui-live",
        type: "workflowNode",
        position: { x: 280, y: 150 },
        data: {
          kind: "image",
          title: "Image",
          eyebrow: "Image",
          status: "idle",
          params: {
            prompt: "API settings UI live smoke seed node.",
            model: liveImageModel,
            providerId,
            aspectRatio: "1:1",
            quality: "high",
            resolution: "2k",
            cameraControl: false,
            panorama: false,
            multiplier: "1x",
          },
          references: [],
          suggestions: [],
          inputs: [
            {
              id: "upstream",
              label: "Reference",
              kind: "any",
              multiple: true,
              required: false,
              sourceNodeIds: [],
            },
          ],
          outputs: [
            {
              id: "image",
              label: "Image result",
              kind: "image",
              artifactIds: [],
            },
          ],
          artifacts: [],
          history: [],
        },
      },
    ],
    edges: [],
    canvasGroups: [],
    canvasAssetRefs: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  };

  return {
    meta: {
      id: projectId,
      name: projectName,
      createdAt: now,
      updatedAt: now,
    },
    document,
  };
}

async function openSeedProject(page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => undefined);

  if (await isCanvasVisible(page, 2_000)) {
    return;
  }

  await page.locator(".mf-project-home-surface").first().waitFor({
    state: "visible",
    timeout: 30_000,
  });

  const projectArticle = page.locator("article").filter({ hasText: projectName }).first();
  await projectArticle.waitFor({ state: "visible", timeout: 30_000 });
  await projectArticle.locator("button").first().click();
  await assertCanvasReady(page);
}

async function assertCanvasReady(page) {
  const canvasRoot = page.getByTestId("workflow-canvas-root");
  await canvasRoot.waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 30_000 });
  const rootBox = await canvasRoot.boundingBox();
  assert(rootBox && rootBox.width > 900 && rootBox.height > 520, "Workflow canvas root should fill the desktop viewport.");
}

async function openApiSettings(page) {
  await page.locator('aside[data-canvas-studio-sidebar="true"]').waitFor({
    state: "visible",
    timeout: 30_000,
  });
  await page.evaluate(() => {
    const sidebar = document.querySelector('aside[data-canvas-studio-sidebar="true"]');
    if (!sidebar) throw new Error("Missing canvas studio sidebar.");
    const apiButton = Array.from(sidebar.querySelectorAll("button")).find((button) => {
      const text = `${button.getAttribute("title") ?? ""} ${button.textContent ?? ""}`;
      return text.includes("API");
    });
    if (!(apiButton instanceof HTMLButtonElement)) {
      throw new Error("Missing API settings sidebar button.");
    }
    apiButton.click();
  });
  await page.locator(".mf-api-settings-surface").waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('.mf-api-settings-surface [role="dialog"]').waitFor({
    state: "visible",
    timeout: 30_000,
  });
}

async function selectProvider(page) {
  await page.evaluate((name) => {
    const surface = document.querySelector(".mf-api-settings-surface");
    if (!surface) throw new Error("Missing API settings surface.");
    const providerButton = Array.from(surface.querySelectorAll("button")).find((button) =>
      (button.textContent ?? "").includes(name),
    );
    if (!(providerButton instanceof HTMLButtonElement)) {
      throw new Error(`Missing provider button for ${name}.`);
    }
    providerButton.click();
  }, providerName);
  await page.waitForFunction(
    (name) => {
      const surface = document.querySelector(".mf-api-settings-surface");
      return Boolean(surface && (surface.textContent ?? "").includes(name));
    },
    providerName,
    { timeout: 30_000 },
  );
}

async function assertSeededProviderVisible(page) {
  const state = await page.evaluate(({ name, baseUrl, key }) => {
    const surface = document.querySelector(".mf-api-settings-surface");
    if (!surface) return { ok: false, reason: "missing settings surface" };
    const inputs = Array.from(surface.querySelectorAll("input"));
    const baseUrlInput = inputs.find((input) => input.value === baseUrl);
    const keyInput = inputs.find((input) => (input.getAttribute("aria-label") ?? "").includes(name) && input.type === "password");
    const rawKeyVisible = surface.innerHTML.includes(key) || inputs.some((input) => input.value.includes(key));
    return {
      ok: Boolean((surface.textContent ?? "").includes(name) && baseUrlInput && keyInput && keyInput.value === "" && !rawKeyVisible),
      reason: JSON.stringify({
        hasName: (surface.textContent ?? "").includes(name),
        hasBaseUrl: Boolean(baseUrlInput),
        hasKeyInput: Boolean(keyInput),
        keyInputValueLength: keyInput ? keyInput.value.length : null,
        rawKeyVisible,
      }),
    };
  }, { name: providerName, baseUrl: liveApiBase, key: liveApiKey });

  assert(state.ok, `Seeded provider is not correctly visible in API settings UI: ${state.reason}`);
}

async function assertNoLiveKeyInDom(page, label) {
  const leak = await page.evaluate((key) => {
    const htmlIncludesKey = document.documentElement.innerHTML.includes(key);
    const inputLeak = Array.from(document.querySelectorAll("input, textarea")).some((input) => input.value.includes(key));
    return htmlIncludesKey || inputLeak;
  }, liveApiKey);

  assert(!leak, `${label}: live API key leaked into the WebView DOM.`);
}

async function clickSettingsButtonByText(page, text) {
  await page.evaluate((buttonText) => {
    const surface = document.querySelector(".mf-api-settings-surface");
    if (!surface) throw new Error("Missing API settings surface.");
    const button = Array.from(surface.querySelectorAll("button")).find((candidate) =>
      (candidate.textContent ?? "").includes(buttonText),
    );
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error(`Missing API settings button containing text: ${buttonText}`);
    }
    if (button.disabled) {
      throw new Error(`API settings button is disabled: ${buttonText}`);
    }
    button.click();
  }, text);
}

async function clickBodyButtonByText(page, text) {
  await page.evaluate((buttonText) => {
    const button = Array.from(document.querySelectorAll("button")).find((candidate) =>
      (candidate.textContent ?? "").includes(buttonText),
    );
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error(`Missing button containing text: ${buttonText}`);
    }
    if (button.disabled) {
      throw new Error(`Button is disabled: ${buttonText}`);
    }
    button.click();
  }, text);
}

async function waitForSettingsResult(page, { label }) {
  const started = Date.now();
  while (Date.now() - started < 60_000) {
    const result = await page.evaluate(() => {
      const surface = document.querySelector(".mf-api-settings-surface");
      if (!surface) return { status: "pending", message: "" };
      const success = Array.from(surface.querySelectorAll("div.border-emerald-200")).find((node) =>
        (node.textContent ?? "").trim(),
      );
      const error = Array.from(surface.querySelectorAll("div.border-amber-200, div.border-red-200")).find((node) =>
        (node.textContent ?? "").trim(),
      );
      if (success) return { status: "success", message: success.textContent ?? "" };
      if (error) return { status: "error", message: error.textContent ?? "" };
      return { status: "pending", message: "" };
    });

    if (result.status === "success") {
      return result.message.trim();
    }
    if (result.status === "error") {
      throw new Error(`${label} failed: ${sanitizeDiagnostic(result.message)}`);
    }
    await sleep(500);
  }

  throw new Error(`Timed out waiting for ${label} result.`);
}

async function waitForFetchedModels(page) {
  const started = Date.now();
  while (Date.now() - started < 90_000) {
    const result = await page.evaluate(({ imageModel, reasonModel }) => {
      const modelTitles = Array.from(document.querySelectorAll("button[title]")).map((button) => button.getAttribute("title") ?? "");
      const hasImage = modelTitles.includes(imageModel);
      const hasReason = modelTitles.includes(reasonModel);
      if (hasImage && hasReason) {
        return { status: "success", message: "" };
      }
      const surface = document.querySelector(".mf-api-settings-surface");
      const error = surface
        ? Array.from(surface.querySelectorAll("div.border-amber-200, div.border-red-200")).find((node) => (node.textContent ?? "").trim())
        : null;
      if (error) {
        return { status: "error", message: error.textContent ?? "" };
      }
      return { status: "pending", message: "" };
    }, { imageModel: liveImageModel, reasonModel: liveReasonModel });

    if (result.status === "success") {
      return;
    }
    if (result.status === "error") {
      throw new Error(`provider model fetch failed: ${sanitizeDiagnostic(result.message)}`);
    }
    await sleep(500);
  }

  throw new Error(`Timed out waiting for fetched models: ${liveImageModel}, ${liveReasonModel}`);
}

async function ensurePickerModelSelected(page, modelId, category) {
  await page.evaluate(({ modelId: targetModelId, category: targetCategory }) => {
    const modelButton = Array.from(document.querySelectorAll("button[title]")).find((button) => button.getAttribute("title") === targetModelId);
    if (!(modelButton instanceof HTMLButtonElement)) {
      throw new Error(`Missing fetched model row for ${targetModelId}.`);
    }
    const row = modelButton.closest(".grid");
    if (!row) {
      throw new Error(`Missing fetched model row container for ${targetModelId}.`);
    }
    const select = row.querySelector("select");
    if (select instanceof HTMLSelectElement && select.value !== targetCategory) {
      select.value = targetCategory;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const checkbox = Array.from(row.querySelectorAll("button")).find((button) =>
      (button.getAttribute("aria-label") ?? "").includes(targetModelId),
    );
    if (!(checkbox instanceof HTMLButtonElement)) {
      throw new Error(`Missing model checkbox for ${targetModelId}.`);
    }
    const label = checkbox.getAttribute("aria-label") ?? "";
    if (!label.includes("取消") && !label.toLowerCase().includes("cancel")) {
      checkbox.click();
    }
  }, { modelId, category });
}

async function waitForPickerClosed(page) {
  await page.waitForFunction(
    ({ imageModel, reasonModel }) =>
      !Array.from(document.querySelectorAll("button[title]")).some((button) => {
        const title = button.getAttribute("title");
        return title === imageModel || title === reasonModel;
      }),
    { imageModel: liveImageModel, reasonModel: liveReasonModel },
    { timeout: 30_000 },
  );
}

async function waitForSettingsSaved() {
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    const settings = readStoredSettings();
    const imageModels = settings.providers?.find?.((provider) => provider?.id === providerId)?.modelGroups?.image ?? [];
    const chatModels = settings.providers?.find?.((provider) => provider?.id === providerId)?.modelGroups?.chat ?? [];
    if (
      imageModels.includes(liveImageModel) &&
      chatModels.includes(liveReasonModel)
    ) {
      return;
    }
    await sleep(500);
  }

  throw new Error("Timed out waiting for API settings to be saved with fetched models.");
}

async function assertPersistedSettings() {
  const settings = readStoredSettings();
  const provider = settings.providers?.find?.((item) => item?.id === providerId);
  assert(provider, "Saved API settings should keep the live provider.");
  assert(provider.baseUrl === liveApiBase, "Saved provider base URL should be preserved.");
  assert(provider.modelGroups?.image?.includes(liveImageModel), `Saved provider image models should include ${liveImageModel}.`);
  assert(provider.modelGroups?.chat?.includes(liveReasonModel), `Saved provider chat models should include ${liveReasonModel}.`);
  assert(settings.providerCredentials?.[providerId]?.apiKey === liveApiKey, "Saved provider credential should stay in the desktop settings file.");

  const projectPayload = JSON.parse(readFileSync(projectPath, "utf8"));
  assert(
    !JSON.stringify(projectPayload).includes(liveApiKey),
    "Project file must not contain the live API key.",
  );
}

async function isCanvasVisible(page, timeoutMs) {
  try {
    await page.getByTestId("workflow-canvas-root").waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function launchReleaseExe() {
  const debugPort = await getFreePort();
  const child = spawn(releaseExe, [], {
    cwd: path.dirname(releaseExe),
    env: {
      ...process.env,
      APPDATA: roamingRoot,
      LOCALAPPDATA: localAppDataRoot,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
      WEBVIEW2_USER_DATA_FOLDER: path.join(localAppDataRoot, "WebView2UserData"),
    },
    windowsHide: false,
    stdio: "ignore",
  });

  let exitStatus = null;
  child.on("exit", (code, signal) => {
    exitStatus = { code, signal };
  });

  const devToolsState = await waitForDevTools(debugPort, 60_000, () => exitStatus);
  const windowState = await waitForWindow(child.pid, 10_000, () => exitStatus).catch((error) => {
    launchWarnings.push(`window probe unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  return {
    child,
    pid: child.pid,
    debugPort,
    devToolsState,
    windowState,
    getExitStatus: () => exitStatus,
  };
}

async function connectToWebView(debugPort) {
  const endpoint = `http://127.0.0.1:${debugPort}`;
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < 30_000) {
    try {
      return await chromium.connectOverCDP(endpoint);
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }

  throw lastError ?? new Error(`Timed out connecting to WebView2 DevTools at ${endpoint}.`);
}

async function getFirstWebViewPage(connectedBrowser) {
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    for (const context of connectedBrowser.contexts()) {
      const pages = context.pages();
      if (pages.length > 0) {
        const page = pages[0];
        await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => undefined);
        return page;
      }
    }
    await sleep(250);
  }

  throw new Error("Timed out waiting for the WebView2 page from the final EXE.");
}

function collectPageDiagnostics(page, existing = { warnings: [], errors: [] }) {
  page.on("console", (message) => {
    if (message.type() !== "error" && message.type() !== "warning") return;
    const text = sanitizeDiagnostic(message.text());
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    if (message.type() === "error") {
      existing.errors.push(`console: ${text}`.slice(0, 900));
    } else {
      existing.warnings.push(`console: ${text}`.slice(0, 900));
    }
  });
  page.on("pageerror", (error) => {
    const text = sanitizeDiagnostic(error.message);
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    existing.errors.push(`pageerror: ${text}`.slice(0, 900));
  });
  return existing;
}

async function waitForWindow(pid, timeoutMs, getExitStatus) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const exitStatus = getExitStatus?.();
    if (exitStatus) {
      throw new Error(
        `minflow.exe exited before opening a window: code=${exitStatus.code}, signal=${exitStatus.signal}`,
      );
    }

    const state = await readWindowState(pid);
    if (state?.mainWindowTitle === "Minflow" && state.responding === true) {
      return state;
    }
    await sleep(500);
  }

  throw new Error(`Timed out waiting for a responsive Minflow window for pid ${pid}.`);
}

async function waitForDevTools(debugPort, timeoutMs, getExitStatus) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const exitStatus = getExitStatus?.();
    if (exitStatus) {
      throw new Error(
        `minflow.exe exited before WebView2 DevTools became available: code=${exitStatus.code}, signal=${exitStatus.signal}`,
      );
    }

    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // WebView2 is still starting.
    }
    await sleep(250);
  }

  throw new Error(`Timed out waiting for WebView2 DevTools on port ${debugPort}.`);
}

async function readWindowState(pid) {
  const command = [
    "$ErrorActionPreference = 'Stop';",
    `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue;`,
    "if ($null -eq $p) {",
    "  '{\"exists\":false}'",
    "} else {",
    "  [PSCustomObject]@{",
    "    exists = $true;",
    "    id = $p.Id;",
    "    processName = $p.ProcessName;",
    "    mainWindowTitle = $p.MainWindowTitle;",
    "    responding = $p.Responding",
    "  } | ConvertTo-Json -Compress",
    "}",
  ].join(" ");

  const output = await runPowerShell(command);
  const trimmed = output.trim();
  return trimmed ? JSON.parse(trimmed) : null;
}

async function stopProcess(pid) {
  if (!pid) {
    return;
  }

  try {
    await runPowerShell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`);
  } catch {
    // The process may already have exited.
  }
}

async function removeRunRootWithRetries(targetPath) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      rmSync(targetPath, { recursive: true, force: true });
      return true;
    } catch {
      await sleep(500);
    }
  }

  return false;
}

async function runPowerShell(command) {
  return new Promise((resolve, reject) => {
    const childProcess = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
      {
        cwd: repoRoot,
        windowsHide: true,
      },
    );

    let stdout = "";
    let stderr = "";
    childProcess.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    childProcess.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    childProcess.on("error", reject);
    childProcess.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }

      reject(new Error(`PowerShell exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (!address || typeof address === "string") {
          reject(new Error("Unable to reserve a local debug port."));
          return;
        }
        resolve(address.port);
      });
    });
  });
}

async function loadPlaywright() {
  try {
    requireFromScript.resolve("playwright");
    return await import("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-release-api-settings-ui-live-smoke`.",
    );
  }
}

function readStoredSettings() {
  if (!existsSync(settingsPath)) {
    throw new Error(`API settings file is missing: ${settingsPath}`);
  }
  return JSON.parse(readFileSync(settingsPath, "utf8"));
}

function redactSettingsFile() {
  if (!existsSync(settingsPath)) {
    return;
  }

  try {
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    visitJson(settings, (value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      for (const key of ["apiKey", "walletApiKey", "accessKeyId", "secretAccessKey"]) {
        if (typeof value[key] === "string" && value[key]) {
          value[key] = "[redacted]";
        }
      }
    });
    writeJson(settingsPath, settings);
  } catch {
    // Do not mask the original smoke failure with cleanup errors.
  }
}

function visitJson(value, visitor) {
  visitor(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      visitJson(item, visitor);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      visitJson(item, visitor);
    }
  }
}

function writeJson(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function assertFile(filePath, minimumSizeBytes, label) {
  if (!existsSync(filePath)) {
    throw new Error(`${label} is missing: ${filePath}`);
  }

  const stats = statSync(filePath);
  if (!stats.isFile()) {
    throw new Error(`${label} is not a file: ${filePath}`);
  }
  if (stats.size < minimumSizeBytes) {
    throw new Error(`${label} is unexpectedly small: ${stats.size} bytes`);
  }
}

function logStep(message) {
  console.log(`[release-api-settings-ui-live] ${message}`);
}

function sanitizeDiagnostic(value) {
  return String(value).replaceAll(liveApiKey, "[redacted-api-key]");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
