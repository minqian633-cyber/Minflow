import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright";

const repoRoot = process.cwd();
const probeRoot = path.join(repoRoot, ".codex-runlogs", "agent-chat-model-selector");
const screenshotRoot = path.join(probeRoot, "output", "playwright");
await mkdir(screenshotRoot, { recursive: true });

// Only public, synthetic settings: no provider secrets or user project data.
const settings = {
  selectedModelIds: { chat: "chat-gpt-5-5" },
  models: { chat: {
    "chat-gemini-3-1-pro": { modelId: "gemini-3.1-pro-preview", enabled: true },
    "chat-gpt-5-4": { modelId: "gpt-5.4", enabled: true },
    "chat-gpt-5-5": { modelId: "gpt-5.5", enabled: true },
  } },
  providers: [{
    id: "probe-provider", name: "Custom Provider 2", protocol: "openai", enabled: true,
    baseUrl: "https://example.invalid", source: "custom", capabilities: ["chat", "image"],
    modelGroups: { chat: ["gpt-5.6-sol", "gpt-6-astra"], image: ["gpt-image-2"], video: [] },
  }],
  providerCredentials: { "probe-provider": { apiKey: "__minflow_saved_provider_credential__" } },
};

await writeFile(path.join(probeRoot, "index.html"), '<html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>');
await writeFile(path.join(probeRoot, "entry.tsx"), `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import AssistantPanel from '@/components/workflow/AssistantPanel';
import { useWorkflowAgent } from '@/components/workflow/agent/use-workflow-agent';
import { useApiSettingsModelOptions } from '@/components/workflow/api-settings/use-api-settings-model-options';
import '@/app/globals.css';
const noop = () => {};
function Probe() {
  const [open, setOpen] = useState(true);
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const llmOptions = useApiSettingsModelOptions();
  const agent = useWorkflowAgent({
    workflowName: 'isolated-chat-model-probe', nodes, edges, setNodes, setEdges,
    selectedNodeIds: [], selectedEdgeIds: [], focusedNodeId: null,
    viewport: { x: 0, y: 0, zoom: 1 }, addNotice: noop,
    runImageGeneration: noop, runVisualReverse: noop,
  });
  return <div className="mf-theme-root" data-theme="dark" style={{height:'100vh'}}>
    <button aria-label="Open probe panel" onClick={() => setOpen(true)}>Open panel</button>
    <select aria-label="LLM Chat models" data-loaded={llmOptions.loaded}>
      {llmOptions.textModels.map(option => <option key={option.providerId + ':' + option.model}
        value={option.model} data-provider={option.providerId} data-provider-name={option.providerName}>{option.label}</option>)}
    </select>
    <select aria-label="LLM Image models">
      {llmOptions.imageModels.map(option => <option key={option.providerId + ':' + option.model}
        value={option.model} data-provider={option.providerId} data-profile={option.imageProfileId}>{option.label}</option>)}
    </select>
    <AssistantPanel open={open} onToggle={() => setOpen(v => !v)} agent={agent}/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Probe/>);
`);
await writeFile(path.join(probeRoot, "tauri-core-mock.ts"), `
export async function invoke(command: string) {
  if (command === 'read_desktop_api_settings') {
    window.__probeSettingsReads = (window.__probeSettingsReads ?? 0) + 1;
    const response = await fetch('/__probe/settings');
    if (!response.ok) throw new Error('synthetic unavailable');
    return response.json();
  }
  throw new Error('Unexpected desktop command: ' + command);
}
`);

const server = await createServer({
  configFile: false, root: probeRoot, envFile: false, logLevel: "error", plugins: [react()],
  resolve: { alias: {
    "@": path.join(repoRoot, "src"),
    "@tauri-apps/api/core": path.join(probeRoot, "tauri-core-mock.ts"),
  } },
  css: { postcss: path.join(repoRoot, "postcss.config.mjs") },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repoRoot] } },
});
await server.listen();
const browser = await chromium.launch({ headless: true });
const url = server.resolvedUrls.local[0];
try {
  for (const desktop of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 960, height: 720 } });
    await context.addInitScript(({ desktop }) => {
      if (desktop) window.__TAURI_INTERNALS__ = {};
    }, { desktop });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    let settingsFail = false;
    let currentSettings = structuredClone(settings);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/__probe/settings", (route) => route.fulfill({
      status: settingsFail ? 503 : 200, json: settingsFail ? {} : { settings: currentSettings },
    }));
    await page.route("**/api/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === "/api/api-settings") {
        assert.equal(desktop, false, "Desktop must read settings through its bridge");
        return route.fulfill({ status: settingsFail ? 503 : 200, json: settingsFail ? {} : { settings: currentSettings } });
      }
      if (pathname === "/api/workflow-agent/run") {
        const request = route.request().postDataJSON();
        requests.push(request);
        const id = `probe-run-${requests.length}`;
        return route.fulfill({ json: {
          assistantMessage: { id: `${id}-reply`, role: "assistant", content: `Synthetic model routing reply ${requests.length}`, createdAt: new Date().toISOString() },
          run: { id, status: "completed", steps: [], summary: "Synthetic reply", startedAt: new Date().toISOString(), completedAt: new Date().toISOString() },
          plan: { intent: "answer", summary: "Synthetic reply", patches: [], toolCalls: [] },
          patches: [], toolCalls: [], requiresConfirmation: false,
        } });
      }
      // Sidecar detection / optional lists stay isolated too.
      return route.fulfill({ json: { ok: true, available: false, models: [], sessions: [] } });
    });
    await page.goto(url);
    const trigger = page.getByRole("button", { name: "选择 Agent Chat 模型", exact: true });
    const menu = page.getByRole("menu", { name: "Agent Chat 模型", exact: true });
    const llmSelect = page.getByRole("combobox", { name: "LLM Chat models", exact: true });
    const imageSelect = page.getByRole("combobox", { name: "LLM Image models", exact: true });
    const initialChoices = [
      { model: "gpt-5.6-sol", providerId: "probe-provider", providerName: "Custom Provider 2" },
      { model: "gpt-6-astra", providerId: "probe-provider", providerName: "Custom Provider 2" },
    ];
    async function assertParity(expected) {
      await page.waitForFunction((choices) => {
        const select = document.querySelector('[aria-label="LLM Chat models"]');
        const actual = Array.from(select?.querySelectorAll("option") ?? []).map(option => ({
          model: option.value, providerId: option.dataset.provider, providerName: option.dataset.providerName,
        }));
        return select?.getAttribute("data-loaded") === "true" && JSON.stringify(actual) === JSON.stringify(choices);
      }, expected);
      if (await menu.count() === 0) await trigger.click();
      const labels = expected.map(option => `${option.model}\n${option.providerName}`);
      await page.waitForFunction((expectedLabels) => {
        const items = document.querySelectorAll('[aria-label="Agent Chat 模型"] [role="menuitemradio"]');
        return JSON.stringify(Array.from(items).map(item => item.innerText)) === JSON.stringify(expectedLabels);
      }, labels);
      assert.deepEqual(await menu.getByRole("menuitemradio").allInnerTexts(), labels, "Agent must match the real LLM model hook, not legacy defaults");
      await page.keyboard.press("Escape");
    }
    async function changeSettings(nextSettings) {
      currentSettings = structuredClone(nextSettings);
      await page.evaluate(() => window.postMessage({ type: "providers-changed" }, "*"));
    }
    async function choose(model, providerName) {
      await trigger.click();
      await menu.getByRole("menuitemradio", { name: `${model} ${providerName}`, exact: true }).click();
    }
    async function send(message) {
      const nextCount = requests.length + 1;
      await page.getByRole("textbox", { name: "Agent 输入", exact: true }).fill(message);
      await page.getByRole("button", { name: "发送 Agent 指令", exact: true }).click();
      await page.getByText(`Synthetic model routing reply ${nextCount}`, { exact: true }).waitFor();
      return requests[nextCount - 1].options;
    }

    await trigger.filter({ hasText: "gpt-5.6-sol" }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("minflow.agent.chatModel")), null, "Implicit defaults must not become permanent preferences");
    await assertParity(initialChoices);
    const originalImages = await imageSelect.locator("option").evaluateAll(options => options.map(option => ({
      model: option.value, providerId: option.dataset.provider, profile: option.dataset.profile,
    })));
    assert.deepEqual(originalImages, [{ model: "gpt-image-2", providerId: "probe-provider", profile: "openai_size" }]);
    await trigger.click();
    assert.equal(await menu.getByRole("menuitemradio").count(), 2, "The screenshot fixture has only two configured models despite three enabled legacy defaults");
    const headerBounds = await trigger.boundingBox();
    const panelBounds = await page.locator(".mf-agent-panel").boundingBox();
    assert(headerBounds.x >= panelBounds.x && headerBounds.x + headerBounds.width <= panelBounds.x + panelBounds.width, "Selector must fit the minimum-width header");
    await page.screenshot({ path: path.join(screenshotRoot, `${desktop ? "desktop" : "web"}-dark.png`) });
    await page.keyboard.press("Escape");
    assert.equal(await menu.count(), 0);
    assert(await trigger.evaluate(el => el === document.activeElement));
    await choose("gpt-6-astra", "Custom Provider 2");
    assert.equal(await page.evaluate(() => localStorage.getItem("minflow.agent.chatModel")), "probe-provider:gpt-6-astra");
    const firstRequest = await send("你好，聊聊今天的设计方向");
    assert.equal(firstRequest.plannerModel, "gpt-6-astra");
    assert.equal(firstRequest.plannerProviderId, "probe-provider");
    assert.equal(firstRequest.plannerModelConfigId, undefined);
    await page.reload();
    await trigger.filter({ hasText: "gpt-6-astra" }).waitFor();
    await assertParity(initialChoices);
    await page.locator(".mf-theme-root").evaluate(el => el.setAttribute("data-theme", "light"));
    await trigger.click();
    await page.screenshot({ path: path.join(screenshotRoot, `${desktop ? "desktop" : "web"}-light.png`) });
    assert.equal(await menu.getByRole("menuitemradio", { checked: true }).innerText(), "gpt-6-astra\nCustom Provider 2");
    await page.getByRole("button", { name: "Open probe panel" }).click();
    assert.equal(await menu.count(), 0, "Outside click closes the popup");

    await page.evaluate(() => localStorage.setItem("minflow.agent.chatModel", "model:chat-gpt-5-5"));
    await page.reload();
    await trigger.filter({ hasText: "gpt-5.6-sol" }).waitFor();
    await assertParity(initialChoices);
    const legacyRequest = await send("旧偏好失效后继续聊天");
    assert.equal(legacyRequest.plannerModel, "gpt-5.6-sol");
    assert.equal(legacyRequest.plannerProviderId, "probe-provider");
    assert.equal(legacyRequest.plannerModelConfigId, undefined, "Obsolete preset preferences must not leak into requests");

    const secondProvider = { ...structuredClone(settings.providers[0]), id: "probe-secondary", name: "Second Provider",
      modelGroups: { chat: ["gpt-5.6-sol"], image: [], video: [] } };
    const unconfiguredProvider = { ...secondProvider, id: "no-credential", name: "No Credential",
      modelGroups: { chat: ["must-not-be-visible"], image: [], video: [] } };
    currentSettings.providers.push(secondProvider, unconfiguredProvider);
    currentSettings.providerCredentials[secondProvider.id] = { apiKey: "__minflow_saved_provider_credential__" };
    await changeSettings(currentSettings);
    const duplicateChoices = [...initialChoices, { model: "gpt-5.6-sol", providerId: "probe-secondary", providerName: "Second Provider" }];
    await assertParity(duplicateChoices);
    await choose("gpt-5.6-sol", "Second Provider");
    const secondRequest = await send("选择另一个服务商的同名模型");
    assert.equal(secondRequest.plannerModel, "gpt-5.6-sol");
    assert.equal(secondRequest.plannerProviderId, "probe-secondary");
    assert.equal(secondRequest.plannerModelConfigId, undefined);
    assert.deepEqual(secondRequest.imageGenerationSettings, firstRequest.imageGenerationSettings, "Chat selection must not mutate image settings");
    assert.deepEqual(await imageSelect.locator("option").evaluateAll(options => options.map(option => ({
      model: option.value, providerId: option.dataset.provider, profile: option.dataset.profile,
    }))), originalImages, "LLM image model metadata remains unchanged");

    const longModels = Array.from({ length: 15 }, (_, i) => `probe-long-chat-model-${i}`);
    currentSettings.providers[0].modelGroups.chat.push(...longModels);
    await changeSettings(currentSettings);
    await assertParity([...initialChoices, ...longModels.map(model => ({ model, providerId: "probe-provider", providerName: "Custom Provider 2" })), duplicateChoices[2]]);
    await trigger.click();
    assert(await menu.evaluate(el => el.scrollHeight > el.clientHeight), "Long configured model lists must scroll");
    await page.keyboard.press("Home");
    await page.keyboard.press("End");
    assert(await menu.getByRole("menuitemradio", { name: "gpt-5.6-sol Second Provider", exact: true }).evaluate(el => el === document.activeElement));
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    assert((await trigger.innerText()).includes("probe-long-chat-model-14"));
    const longBounds = await trigger.boundingBox();
    const actionsBounds = await page.getByRole("button", { name: "历史会话", exact: true }).boundingBox();
    assert(longBounds.x + longBounds.width <= actionsBounds.x, "Long model names must not overlap header actions");
    await page.screenshot({ path: path.join(screenshotRoot, `${desktop ? "desktop" : "web"}-long-name.png`) });

    // A failing refresh must preserve the visible selection, then reopen must recover.
    settingsFail = true;
    await page.evaluate(() => window.postMessage({ type: "providers-changed" }, "*"));
    await page.waitForFunction(() => document.querySelector('[aria-label="选择 Agent Chat 模型"]')?.getAttribute("title")?.includes("暂时无法读取"));
    assert((await trigger.innerText()).includes("probe-long-chat-model-14"));
    settingsFail = false;
    currentSettings = structuredClone(settings);
    await page.getByRole("button", { name: "关闭 Workflow Agent", exact: true }).click();
    await page.getByRole("button", { name: "Open probe panel" }).click();
    await trigger.filter({ hasText: "gpt-5.6-sol" }).waitFor();
    await changeSettings(currentSettings);
    await assertParity(initialChoices);
    // Removing a configured choice must never submit its stale provider/model id.
    await choose("gpt-6-astra", "Custom Provider 2");
    currentSettings.providers[0].modelGroups.chat = ["gpt-5.6-sol"];
    await changeSettings(currentSettings);
    await trigger.filter({ hasText: "gpt-5.6-sol" }).waitFor();
    await assertParity(initialChoices.slice(0, 1));
    const removedRequest = await send("删除选中模型后继续聊天");
    assert.equal(removedRequest.plannerModel, "gpt-5.6-sol");
    assert.equal(removedRequest.plannerProviderId, "probe-provider");
    currentSettings.providers.push(secondProvider);
    currentSettings.providerCredentials[secondProvider.id] = { apiKey: "__minflow_saved_provider_credential__" };
    currentSettings.providers[0].enabled = false;
    await changeSettings(currentSettings);
    await assertParity([duplicateChoices[2]]);
    const disabledRequest = await send("服务商禁用后继续聊天");
    assert.equal(disabledRequest.plannerProviderId, "probe-secondary");

    currentSettings.providers = [];
    await changeSettings(currentSettings);
    await trigger.filter({ hasText: "未配置 Chat 模型" }).waitFor();
    assert(await trigger.isDisabled(), "Enabled legacy presets must not fabricate Agent options when all providers are removed");
    await page.waitForFunction(() => document.querySelector('[aria-label="LLM Chat models"] option')?.value === "全能语言模型G3");
    assert.deepEqual(await llmSelect.locator("option").allTextContents(), ["全能语言模型G3", "Gemini 3.1 Pro", "品牌文案模型", "短视频脚本模型"], "Keep the LLM hook's existing empty-provider fallback unchanged");

    settingsFail = true;
    await page.reload();
    await trigger.filter({ hasText: "模型列表不可用" }).waitFor();
    assert(await trigger.isDisabled(), "Initial read failure must not invent a default choice");
    settingsFail = false;
    await changeSettings(settings);
    await assertParity(initialChoices);
    if (desktop) assert(await page.evaluate(() => window.__probeSettingsReads > 0), "Desktop settings must use the real client bridge");
    assert.equal(errors.length, 0, errors.join("\n"));
    console.log(`${desktop ? "Desktop settings bridge + shared UI" : "Web UI + request"}: two-model screenshot + real LLM parity, legacy preference, no credentials, same-name providers, payload, unchanged images, persistence, scrolling, keyboard, theme, retry, removed/disabled choices and empty state passed`);
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
