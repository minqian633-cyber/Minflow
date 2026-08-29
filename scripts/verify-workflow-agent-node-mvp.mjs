import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "workflow-agent-node-mvp");
const require = createRequire(import.meta.url);

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  assert.ok(existsSync(filePath), `missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function transpile(relativePath) {
  const source = readSource(relativePath);
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: path.basename(relativePath),
    reportDiagnostics: true,
  });
  assert.equal(transpiled.diagnostics?.length ?? 0, 0, `${relativePath} should transpile without diagnostics`);
  const outputPath = path.join(outputDir, relativePath.replace(/^src[\\/]/, "" ).replaceAll("\\", "/").replace(/\.tsx?$/, ".js"));
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, transpiled.outputText, "utf8");
  return outputPath;
}

rmSync(outputDir, { recursive: true, force: true });
const runtime = require(transpile("src/components/workflow/canvas-operations/agent-node-runtime.ts"));
const referenceSync = require(transpile("src/components/workflow/workflow-reference-sync.ts"));

const textNode = {
  id: "text-source",
  type: "workflowNode",
  position: { x: 0, y: 0 },
  data: {
    kind: "text",
    title: "Text",
    params: { prompt: "写一份产品介绍" },
    artifacts: [],
    references: [],
    inputs: [],
    outputs: [],
    history: [],
  },
};
const systemTextNode = {
  ...textNode,
  id: "system-source",
  data: { ...textNode.data, params: { prompt: "你是一名资深编辑" } },
};
const upstreamAgent = {
  ...textNode,
  id: "agent-source",
  type: "agentNode",
  data: {
    ...textNode.data,
    kind: "agent",
    params: { outputText: "补充三条卖点" },
    artifacts: [{ id: "artifact-agent-source-text-current", kind: "text", sourceOutputId: "text" }],
  },
};
const targetAgent = {
  ...textNode,
  id: "agent-target",
  type: "agentNode",
  data: {
    ...textNode.data,
    kind: "agent",
    params: { systemPrompt: "", userRequest: "请输出中文内容", outputText: "旧结果" },
    inputs: [
      { id: "system-prompt", sourceNodeIds: [] },
      { id: "user-request", sourceNodeIds: [] },
    ],
  },
};
const systemEdge = { id: "edge-system", source: systemTextNode.id, target: targetAgent.id, targetHandle: "system-prompt" };
const userTextEdge = { id: "edge-user-text", source: textNode.id, target: targetAgent.id, targetHandle: "user-request" };
const userAgentEdge = { id: "edge-user-agent", source: upstreamAgent.id, target: targetAgent.id, targetHandle: "user-request" };

const syncedNodes = referenceSync.syncNodeReferencesWithEdges(
  [systemTextNode, textNode, upstreamAgent, targetAgent],
  [systemEdge, userTextEdge, userAgentEdge]
);
const syncedTarget = syncedNodes.find((node) => node.id === targetAgent.id);
assert.deepEqual(
  syncedTarget.data.references.map((reference) => [reference.sourceNodeId, reference.targetInputId]),
  [[systemTextNode.id, "system-prompt"], [textNode.id, "user-request"], [upstreamAgent.id, "user-request"]],
  "Agent references should preserve the two independent input slots"
);
assert.deepEqual(
  syncedTarget.data.inputs.map((input) => input.sourceNodeIds),
  [[systemTextNode.id], [textNode.id, upstreamAgent.id]],
  "Agent input metadata should stay synchronized with slot-specific references"
);
assert.equal(
  referenceSync.validateEdgeReferenceConsistency(syncedNodes, [systemEdge, userTextEdge, userAgentEdge]).issueCount,
  0,
  "slot-specific Agent edges and references should remain consistent"
);

const resolvedInputs = runtime.resolveAgentNodeInputs(targetAgent, [systemTextNode, textNode, upstreamAgent, targetAgent], [systemEdge, userTextEdge, userAgentEdge]);
assert.equal(resolvedInputs.systemPrompt, "你是一名资深编辑");
assert.equal(resolvedInputs.userRequest, "请输出中文内容\n\n写一份产品介绍\n\n补充三条卖点");
assert.deepEqual(resolvedInputs.inputArtifactIds, ["artifact-agent-source-text-current"]);
assert.deepEqual(runtime.buildAgentMessages(resolvedInputs), [
  { role: "system", content: "你是一名资深编辑" },
  { role: "user", content: "请输出中文内容\n\n写一份产品介绍\n\n补充三条卖点" },
]);

const outputArtifact = runtime.buildAgentOutputArtifact(targetAgent, "新结果", "2026-08-29T00:00:00.000Z");
assert.equal(outputArtifact.id, "artifact-agent-target-text-current", "Agent output artifact should use a stable current-result id");
assert.equal(outputArtifact.text, "新结果");

const agentNodeSource = readSource("src/components/workflow/agent/AgentNode.tsx");
const runnerSource = readSource("src/components/workflow/canvas-operations/use-workflow-agent-node-runner.ts");
const clientSource = readSource("src/components/workflow/ai-runtime/ai-reason-client.ts");
const dataSource = readSource("src/components/workflow/workflow-data.ts");
assert.match(agentNodeSource, /useApiSettingsModelOptions/);
assert.match(agentNodeSource, /id="system-prompt"/);
assert.match(agentNodeSource, /id="user-request"/);
assert.match(agentNodeSource, /outputText/);
assert.match(runnerSource, /outputText: responseText/);
assert.match(runnerSource, /controllersRef/);
assert.match(runnerSource, /controller\.signal\.aborted/);
assert.match(clientSource, /const \{ signal, \.\.\.requestInput \} = input/);
assert.match(clientSource, /run_desktop_ai_reason/);
assert.match(clientSource, /fetch\("\/api\/ai\/reason"/);
assert.match(dataSource, /kind === "agent"/);
assert.match(dataSource, /targetInputId/);

console.log("workflow Agent node MVP verification passed");
