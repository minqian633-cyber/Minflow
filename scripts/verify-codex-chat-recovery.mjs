import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src/lib/codex-sidecar/codex-chat-recovery.ts");
const source = readFileSync(sourcePath, "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText;
const cjsModule = { exports: {} };
vm.runInNewContext(output, {
  module: cjsModule,
  exports: cjsModule.exports,
  Date,
}, { filename: sourcePath });

const { recoverInterruptedCodexMessages } = cjsModule.exports;
const recoveredAt = 1_700_000_010_000;
const result = recoverInterruptedCodexMessages([
  {
    id: "assistant-1",
    role: "assistant",
    content: "正在处理请求。",
    createdAt: new Date(recoveredAt - 10_000).toISOString(),
    processBlocks: [
      { id: "thinking-1", type: "thinking", text: "分析中", active: true, startedAt: recoveredAt - 8_000 },
      { id: "tool-1", type: "tool", toolUseId: "tool-1", name: "ImageGeneration", status: "running" },
    ],
    attachments: [
      { id: "image-1", type: "image", label: "生成图", status: "generating", placeholderId: "placeholder-1" },
    ],
    processMeta: { startedAt: recoveredAt - 9_000, collapsed: false },
  },
  {
    id: "assistant-2",
    role: "assistant",
    content: "已完成。",
    createdAt: new Date(recoveredAt - 20_000).toISOString(),
    processMeta: { startedAt: recoveredAt - 19_000, completedAt: recoveredAt - 18_000 },
  },
], recoveredAt);

assert.equal(result.changed, true);
const [interrupted, completed] = result.messages;
assert.equal(interrupted.processMeta?.completedAt, recoveredAt);
assert.equal(interrupted.processMeta?.collapsed, true);
assert.equal(interrupted.processBlocks?.[0]?.type, "thinking");
assert.equal(interrupted.processBlocks?.[0]?.active, false);
assert.equal(interrupted.processBlocks?.[0]?.durationMs, 8_000);
assert.equal(interrupted.processBlocks?.[1]?.type, "tool");
assert.equal(interrupted.processBlocks?.[1]?.status, "cancelled");
assert.equal(interrupted.attachments?.[0]?.status, "cancelled");
assert.equal(completed.processMeta?.completedAt, recoveredAt - 18_000);

const stable = recoverInterruptedCodexMessages(result.messages, recoveredAt + 1_000);
assert.equal(stable.changed, false);
assert.deepEqual(stable.messages, result.messages);

console.log("Codex chat orphaned process recovery verification passed.");
