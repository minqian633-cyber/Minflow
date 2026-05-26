import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = process.cwd();
const require = createRequire(import.meta.url);

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} missing expected text: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include text: ${needle}`);
}

function loadDecisionModule() {
  const source = read("src/lib/workflow-agent/web-search-decision.ts");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  vm.runInNewContext(output, {
    exports: cjsModule.exports,
    module: cjsModule,
    require,
  });
  return cjsModule.exports;
}

const composer = read("src/components/workflow/agent/agent-composer.tsx");
const hook = read("src/components/workflow/agent/use-workflow-agent.ts");
const schemas = read("src/lib/workflow-agent/agent-schemas.ts");
const types = read("src/lib/workflow-agent/agent-types.ts");
const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const gateway = read("src/lib/workflow-agent/visual-task-gateway.ts");
const planner = read("src/lib/workflow-agent/web-assisted-chat-planner.ts");
const provider = read("src/lib/workflow-agent/web-search-provider.ts");

assertIncludes(composer, "WEB_SEARCH_STORAGE_KEY", "UI web search localStorage");
assertIncludes(composer, "webSearchEnabled", "UI web search state");
assertIncludes(composer, "webSearchEnabled,", "UI payload option");
assertIncludes(hook, "webSearchEnabled: args.webSearchEnabled === true", "hook request payload");
assertIncludes(schemas, "webSearchEnabled: z.boolean().optional()", "backend schema option");
assertIncludes(types, "webSearchEnabled?: boolean", "backend request type");

assertIncludes(types, "| \"web_assisted_chat\"", "agent web-assisted intent");
assertIncludes(gateway, "| \"web_assisted_chat\"", "gateway web-assisted route");
assertIncludes(orchestrator, "decideWebAssistedChatEligibility", "web-assisted eligibility decision");
assertIncludes(orchestrator, "web_assisted_chat_fallback_normal_chat", "web-assisted fallback diagnostic");
assertIncludes(orchestrator, "buildImageWebComboUnsupportedResponse", "image plus web limitation response");
assertIncludes(orchestrator, "planWebAssistedChatAnswer", "web-assisted planner integration");
assertIncludes(orchestrator, "webAssistedChatAttempted", "web-assisted attempted diagnostic");
assertIncludes(orchestrator, "webSearchToolUsed", "web search tool-used diagnostic");
assertIncludes(orchestrator, "if (webAssistedFailed) {", "web-assisted failures fall back to normal chat");
assertIncludes(orchestrator, "...webDiagnostics", "provider failure diagnostics preserved for fallback");
assertIncludes(orchestrator, "...diagnostics", "thrown web-search failures preserve diagnostics for fallback");
assertNotIncludes(
  orchestrator,
  "!webSearchEligibility.explicitFreshIntent",
  "explicit fresh web-search failures must not bypass normal chat fallback"
);
assertNotIncludes(
  orchestrator,
  "联网搜索服务暂时不可用，已保持普通回答模式。",
  "web-search failure notice must not be the final assistant answer"
);
assertIncludes(provider, "web_search_preview", "Responses API web search tool");
assertIncludes(provider, "tool_choice: \"auto\"", "Responses API lets model decide tool usage");
assertIncludes(provider, "getWebSearchProviderHealth", "provider health cache");
assertIncludes(provider, "provider_circuit_open", "provider circuit breaker category");
assertIncludes(provider, "MINFLOW_WEB_SEARCH_TIMEOUT_MS", "provider timeout override");
assertIncludes(provider, "当前中转 API 不支持联网搜索工具", "unsupported friendly fallback");
assertIncludes(planner, "formatSources", "sources formatting");
assertIncludes(planner, "result.searchToolUsed", "planner distinguishes provider success from actual search");

assert(
  !read("src/lib/workflow-agent/visual-task-planner.ts").includes("webSearch"),
  "visual-task-planner should not receive web search context"
);
assert(
  !read("src/lib/workflow-agent/visual-brief-planner.ts").includes("webSearch"),
  "visual-brief-planner should not receive web search context"
);

const {
  decideAgentWebSearch,
  decideWebAssistedChatEligibility,
} = loadDecisionModule();

const disabledCurrency = decideWebAssistedChatEligibility({
  message: "人民币兑换美元汇率",
  webSearchEnabled: false,
});
assert.equal(disabledCurrency.eligible, false, "disabled currency request should never enter web-assisted chat");
assert.equal(disabledCurrency.reason, "disabled", "disabled currency request should be disabled");
assert.equal(disabledCurrency.explicitFreshIntent, true, "currency request should be explicit fresh intent");
assertIncludes(
  orchestrator,
  "normalChatWebDiagnostics",
  "disabled fresh requests should fall through to ordinary normal chat diagnostics"
);
assert(
  !orchestrator.includes("return buildWebSearchDisabledResponse(input.message);"),
  "disabled web search must not hard-deny ordinary questions"
);

const enabledCurrency = decideWebAssistedChatEligibility({
  message: "人民币兑换美元汇率",
  webSearchEnabled: true,
});
assert.equal(enabledCurrency.eligible, true, "enabled currency request should enter web-assisted chat");
assert.equal(enabledCurrency.reason, "eligible_non_visual_chat", "currency request should be eligible non-visual chat");

const greeting = decideWebAssistedChatEligibility({
  message: "你好",
  webSearchEnabled: true,
});
assert.equal(greeting.eligible, true, "enabled greeting should enter web-assisted chat");
assert.equal(greeting.explicitFreshIntent, false, "greeting should not be explicit fresh intent");

const copywriting = decideWebAssistedChatEligibility({
  message: "帮我写一段产品文案",
  webSearchEnabled: true,
});
assert.equal(copywriting.eligible, true, "enabled copywriting should enter web-assisted chat");

const poster = decideWebAssistedChatEligibility({
  message: "今天帮我生成一张紫色风扇海报",
  webSearchEnabled: true,
  routeCandidate: "text_to_image",
});
assert.equal(poster.eligible, false, "text-to-image route should not enter web-assisted chat");
assert.equal(poster.reason, "visual_route", "text-to-image route should be protected as visual route");

const imageQuestion = decideWebAssistedChatEligibility({
  message: "分析下这张图",
  webSearchEnabled: true,
  routeCandidate: "image_question",
});
assert.equal(imageQuestion.eligible, false, "image question route should not enter web-assisted chat");

const imageWebCombo = decideWebAssistedChatEligibility({
  message: "查一下这张图里产品的官网价格",
  webSearchEnabled: true,
  hasImageContext: true,
});
assert.equal(imageWebCombo.eligible, false, "image plus external web query should be unsupported this phase");
assert.equal(
  imageWebCombo.reason,
  "image_web_combo_unsupported",
  "image plus web query should get explicit limitation"
);

const legacyGreeting = decideAgentWebSearch({
  message: "你好",
  webSearchEnabled: true,
});
assert.equal(legacyGreeting.shouldSearch, true, "legacy decision now means web-assisted eligible");

const legacyDisabledCurrency = decideAgentWebSearch({
  message: "人民币兑换美元汇率",
  webSearchEnabled: false,
});
assert.equal(legacyDisabledCurrency.shouldDenyWhenDisabled, false, "disabled web search should not block normal chat");

console.log("verify-web-search-toggle passed");
