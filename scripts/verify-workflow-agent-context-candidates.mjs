import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const nodeRequire = createRequire(import.meta.url);
const cache = new Map();

function loadTsRuntime(relativePath) {
  if (cache.has(relativePath)) return cache.get(relativePath).exports;
  const filePath = path.join(repoRoot, relativePath);
  assert.ok(existsSync(filePath), `Missing required file: ${relativePath}`);
  const output = ts.transpileModule(readFileSync(filePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const cjsModule = { exports: {} };
  cache.set(relativePath, cjsModule);
  const localRequire = (specifier) => {
    if (!specifier.startsWith(".")) return nodeRequire(specifier);
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relativePath), specifier));
    return loadTsRuntime(resolved.endsWith(".ts") ? resolved : `${resolved}.ts`);
  };
  vm.runInNewContext(output, { module: cjsModule, exports: cjsModule.exports, require: localRequire }, { filename: relativePath });
  return cjsModule.exports;
}

const candidatesModule = loadTsRuntime("src/lib/workflow-agent/agent-context-candidates.ts");
const candidates = candidatesModule.buildAgentContextCandidates({
  activeTaskContext: {
    version: 1,
    taskId: "task-1",
    kind: "refine_latest",
    status: "completed",
    stage: "completed",
    originalUserGoal: "优化科技感城市夜景。",
    goalSummary: "提高画面高级感和亮度",
    sourceTurnId: "turn-1",
    originalReferenceNodeIds: ["ref-1"],
    latestGeneratedNodeIds: ["result-1"],
    acceptedGeneratedNodeIds: [],
    rejectedGeneratedNodeIds: [],
    updatedAt: "2026-08-23T01:00:00.000Z",
  },
  turnEnvelope: {
    version: 1,
    turnId: "turn-2",
    userMessage: "使用这张图作为参考生成一张更亮的版本。",
    explicitNodeReferenceIds: ["ref-1"],
    explicitAttachmentIds: [],
    selectedNodeIds: ["ambient-1"],
    createdAt: "2026-08-23T01:01:00.000Z",
  },
  visualTaskContextPack: {
    userMessage: "使用这张图作为参考生成一张更亮的版本。",
    messageImages: [],
    selectedImages: [
      {
        imageId: "node:ambient-1",
        nodeId: "ambient-1",
        label: "无关选中图",
        imageUrl: "https://example.com/ambient.png",
        source: "selected_node",
      },
    ],
    currentImageCandidates: [
      {
        imageId: "node:ref-1",
        nodeId: "ref-1",
        label: "参考图",
        imageUrl: "https://example.com/ref.png",
        source: "recent_generated",
        isGenerated: false,
        priority: 1,
        reason: "活动任务原始参考图",
      },
    ],
    recentVisualBriefTasks: [],
    capabilities: {
      canUseMaskEdit: false,
      canUseInPlaceEdit: false,
      overwritesExistingImage: false,
      executionMode: "controlled_regenerate_new_node",
    },
  },
});

const byId = new Map(candidates.map((candidate) => [candidate.candidateId, candidate]));
assert.equal(byId.get("task:task-1")?.authority, "task");
assert.equal(byId.get("ref-1")?.authority, "explicit");
assert.equal(byId.get("ref-1")?.readable, true);
assert.equal(byId.get("ambient-1")?.authority, "selected");
assert.equal(byId.get("ambient-1")?.source, "selected_canvas_image");
assert.equal(candidates.length, 4);
console.log("Workflow Agent context candidate verification passed.");
