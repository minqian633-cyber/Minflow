import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadModule(filename, imports, env = {}) {
  const cjsModule = { exports: {} };
  const output = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(output, {
    module: cjsModule, exports: cjsModule.exports, process: { env },
    require: id => {
      assert(id in imports, `Unexpected runtime dependency: ${id}`);
      return imports[id];
    },
  }, { filename });
  return cjsModule.exports;
}

// The real resolver, with only its storage and environment replaced by fixtures.
const defaults = loadModule("src/lib/api-settings-defaults.ts", {});
const settings = {
  global: { baseUrl: "", apiKey: "" },
  selectedModelIds: { chat: "chat-gpt-5-5", image: "image-gpt-image-2", video: "" },
  models: { chat: { "chat-gpt-5-4": { modelId: "gpt-5.6", apiKey: "", baseUrl: "" } }, image: {}, video: {} },
  providers: [], providerCredentials: {},
};
const runtime = loadModule("src/lib/api-settings-resolver.ts", {
  "./api-settings-defaults": defaults,
  "./api-settings-store": {
    readApiSettingsFile: async () => ({ settings }),
    normalizeApiSettingsBaseUrl: value => value?.trim().replace(/\/+$/, "").replace(/\/v1$/i, "") ?? "",
  },
}, {
  COMFLY_API_BASE_URL: "https://example.invalid/v1",
  COMFLY_API_KEY: "synthetic-test-only",
  COMFLY_REASONING_MODEL: "env-chat-default",
  COMFLY_IMAGE_MODEL: "env-image-default",
});
const resolve = runtime.resolveApiSettingsRuntimeConfig;

for (const [configId, expectedModel] of [
  ["chat-gpt-5-4", "gpt-5.6"],
  ["chat-gpt-5-5", "gpt-5.5"],
  ["chat-gemini-3-1-pro", "gemini-3.1-pro"],
]) {
  const selected = await resolve({ capability: "chat", modelConfigId: configId, requestedModelId: expectedModel });
  assert.equal(selected.ok, true);
  assert.equal(selected.source, "env");
  assert.equal(selected.modelId, expectedModel, "Environment credentials must not override an explicitly selected Chat model");
  assert.equal(selected.modelConfigId, configId);
}
assert.equal((await resolve({ capability: "chat" })).modelId, "env-chat-default", "Unselected legacy Chat keeps its environment default");
assert.equal((await resolve({ capability: "chat", modelConfigId: "chat-gpt-5-4" })).modelId, "gpt-5.6", "Selected config alone must resolve its saved model");
assert.equal((await resolve({ capability: "chat", modelConfigId: "chat-gpt-5-4", requestedModelId: "different-request" })).modelId, "gpt-5.6", "Saved config takes precedence over a mismatched requested model");
assert.equal((await resolve({ capability: "image", modelConfigId: "image-gpt-image-2" })).modelId, "env-image-default", "Image fallback remains unchanged");
assert.equal((await resolve({ capability: "chat", requestedModelId: "custom-chat-model" })).modelId, "custom-chat-model");
assert.equal((await resolve({ capability: "chat", modelConfigId: "removed-config" })).status, "missing_model");
assert.equal((await resolve({ capability: "chat", modelConfigId: "chat-gpt-5-4", allowEnvFallback: false })).status, "missing_config");

settings.global = { baseUrl: "https://configured.invalid", apiKey: "synthetic-global-only" };
const configured = await resolve({ capability: "chat", modelConfigId: "chat-gpt-5-4" });
assert.equal(configured.source, "global");
assert.equal(configured.modelId, "gpt-5.6");
console.log("Chat model runtime selection passed: explicit selections, environment/global credentials, legacy defaults, image isolation and missing config");
