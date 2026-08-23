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
  vm.runInNewContext(output, { module: cjsModule, exports: cjsModule.exports, require: localRequire, Date }, { filename: relativePath });
  return cjsModule.exports;
}

const ledger = loadTsRuntime("src/lib/workflow-agent/agent-task-ledger.ts");

function brainTurn({ decision, lineageMode, references = [], targetNodeId, usePendingPlan = false }) {
  return {
    version: 1,
    decision,
    ...(decision === "propose" ? { planId: "plan-natural-language" } : {}),
    contextUsage: {
      useMessageImages: references.length > 0,
      useSelectedImage: false,
      usePreviousGeneratedImage: lineageMode === "refine_latest",
      usePendingPlan,
      orderedReferenceNodeIds: references,
      ...(targetNodeId ? { targetNodeId } : {}),
      lineageMode,
      reason: "语义回归 fixture。",
    },
    ...(decision === "propose"
      ? {
          pendingPlan: {
            type: "generate_images",
            candidatePrompt: "根据用户目标生成更高级的画面。",
            orderedReferenceNodeIds: references,
            lineageMode,
          },
        }
      : {}),
    createdAt: "2026-08-23T02:00:00.000Z",
  };
}

const cases = [
  {
    label: "按分析方案生成",
    message: "根据刚才的优化建议生成一张新的图片",
    activeTaskId: "task-analysis",
    brain: brainTurn({ decision: "execute", lineageMode: "refine_latest", references: ["result-1"], targetNodeId: "result-1", usePendingPlan: true }),
    expected: "refine_latest",
  },
  {
    label: "上一版提亮",
    message: "让上一版更亮一点",
    activeTaskId: "task-refine",
    brain: brainTurn({ decision: "propose", lineageMode: "refine_latest", references: ["result-2"], targetNodeId: "result-2" }),
    expected: "refine_latest",
  },
  {
    label: "完全不满意回原参考",
    message: "这版完全不行，按原参考图重新做",
    activeTaskId: "task-references",
    brain: brainTurn({ decision: "execute", lineageMode: "reuse_original_references", references: ["ref-1", "ref-2"] }),
    expected: "regenerate_from_original",
  },
  {
    label: "纯文字全新生成",
    message: "重新生成一张完全不同的星空图",
    brain: brainTurn({ decision: "execute", lineageMode: "fresh" }),
    expected: "new_task",
  },
  {
    label: "三张图有序合成",
    message: "把图1、图2、图3按顺序作为参考生成",
    brain: brainTurn({ decision: "execute", lineageMode: "explicit_references", references: ["ref-1", "ref-2", "ref-3"] }),
    expected: "new_task",
  },
];

for (const [index, testCase] of cases.entries()) {
  const decision = ledger.createAgentContextDecisionFromBrainTurn({
    turnId: `turn-natural-${index}`,
    brainTurn: testCase.brain,
    activeTaskId: testCase.activeTaskId,
    createdAt: "2026-08-23T02:00:00.000Z",
  });
  assert.equal(decision.taskRelation, testCase.expected, testCase.label);
  if (testCase.label === "三张图有序合成") {
    assert.deepEqual(Array.from(decision.orderedReferenceCandidateIds), ["ref-1", "ref-2", "ref-3"]);
  }
}

const webRunClient = readFileSync(path.join(repoRoot, "src/components/workflow/agent/workflow-agent-run-client.ts"), "utf8");
const webRoute = readFileSync(path.join(repoRoot, "src/app/api/workflow-agent/run/route.ts"), "utf8");
const desktopRunClient = readFileSync(path.join(repoRoot, "src-tauri-ui/src/workflow-agent-run-client.desktop.ts"), "utf8");
assert.match(webRunClient, /fetch\("\/api\/workflow-agent\/run"/);
assert.match(webRoute, /runWorkflowAgentOrchestrator/);
assert.match(desktopRunClient, /runWorkflowAgentOrchestrator/);
assert.match(desktopRunClient, /parseWorkflowAgentRunRequest/);
assert.match(webRunClient, /options/);

console.log("Workflow Agent natural-language context verification passed: 5 semantic cases and Web/Tauri contract checks.");
