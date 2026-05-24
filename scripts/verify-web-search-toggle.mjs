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
  assert(
    source.includes(needle),
    `${label} missing expected text: ${needle}`
  );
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
assertIncludes(orchestrator, "buildWebSearchDisabledResponse", "disabled hard-deny response");
assertIncludes(orchestrator, "web_search_disabled_hard_deny", "disabled hard-deny diagnostic");
assertIncludes(orchestrator, "planWebAssistedChatAnswer", "web-assisted planner integration");
assertIncludes(orchestrator, "webSearchAttempted: true", "web search attempted diagnostic");
assertIncludes(orchestrator, "webSearchAttempted: false", "web search not-attempted diagnostic");
assertIncludes(provider, "web_search_preview", "Responses API web search tool");
assertIncludes(provider, "当前中转 API 不支持联网搜索工具", "unsupported friendly fallback");
assertIncludes(planner, "formatSources", "sources formatting");

assert(
  !read("src/lib/workflow-agent/visual-task-planner.ts").includes("webSearch"),
  "visual-task-planner should not receive web search context"
);
assert(
  !read("src/lib/workflow-agent/visual-brief-planner.ts").includes("webSearch"),
  "visual-brief-planner should not receive web search context"
);

const { decideAgentWebSearch } = loadDecisionModule();

const disabledNews = decideAgentWebSearch({
  message: "联网查一下今天 AI 新闻",
  webSearchEnabled: false,
});
assert.equal(disabledNews.shouldSearch, false, "disabled search should never search");
assert.equal(disabledNews.shouldDenyWhenDisabled, true, "disabled latest-news request should hard deny");

const enabledNews = decideAgentWebSearch({
  message: "查一下今天 AI 新闻",
  webSearchEnabled: true,
});
assert.equal(enabledNews.shouldSearch, true, "enabled latest-news request should search");

const greeting = decideAgentWebSearch({
  message: "你好",
  webSearchEnabled: true,
});
assert.equal(greeting.shouldSearch, false, "greeting should stay normal_chat");

const poster = decideAgentWebSearch({
  message: "生成一张海报",
  webSearchEnabled: true,
});
assert.equal(poster.shouldSearch, false, "text_to_image-like prompt should not search");

const imageQuestion = decideAgentWebSearch({
  message: "分析下这张图",
  webSearchEnabled: true,
});
assert.equal(imageQuestion.shouldSearch, false, "image question should not search by default");

const trend = decideAgentWebSearch({
  message: "今年小红书海报趋势",
  webSearchEnabled: true,
});
assert.equal(trend.shouldSearch, true, "external trend research should search");

console.log("verify-web-search-toggle passed");
