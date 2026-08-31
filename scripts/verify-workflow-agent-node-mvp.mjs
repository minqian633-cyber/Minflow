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
      { id: "reference-media", sourceNodeIds: [] },
    ],
  },
};
const imageNode = {
  ...textNode,
  id: "image-source",
  type: "workflowNode",
  data: {
    ...textNode.data,
    kind: "image",
    params: {
      sourceImageUrl: "/api/asset-media/assets/originals/reference.png",
      sourceImageName: "reference.png",
      sourceImageArtifactId: "artifact-image-source",
    },
    artifacts: [{ id: "artifact-image-source", kind: "image", url: "/api/asset-media/assets/originals/reference.png" }],
  },
};
const systemEdge = { id: "edge-system", source: systemTextNode.id, target: targetAgent.id, targetHandle: "system-prompt" };
const userTextEdge = { id: "edge-user-text", source: textNode.id, target: targetAgent.id, targetHandle: "user-request" };
const userAgentEdge = { id: "edge-user-agent", source: upstreamAgent.id, target: targetAgent.id, targetHandle: "user-request" };
const mediaEdge = { id: "edge-media", source: imageNode.id, target: targetAgent.id, targetHandle: "reference-media" };

const syncedNodes = referenceSync.syncNodeReferencesWithEdges(
  [systemTextNode, textNode, upstreamAgent, imageNode, targetAgent],
  [systemEdge, userTextEdge, userAgentEdge, mediaEdge]
);
const syncedTarget = syncedNodes.find((node) => node.id === targetAgent.id);
assert.deepEqual(
  syncedTarget.data.references.map((reference) => [reference.sourceNodeId, reference.targetInputId]),
  [[systemTextNode.id, "system-prompt"], [textNode.id, "user-request"], [upstreamAgent.id, "user-request"], [imageNode.id, "reference-media"]],
  "Agent references should preserve the two independent input slots"
);
assert.deepEqual(
  syncedTarget.data.inputs.map((input) => input.sourceNodeIds),
  [[systemTextNode.id], [textNode.id, upstreamAgent.id], [imageNode.id]],
  "Agent input metadata should stay synchronized with slot-specific references"
);
assert.equal(
  referenceSync.validateEdgeReferenceConsistency(syncedNodes, [systemEdge, userTextEdge, userAgentEdge, mediaEdge]).issueCount,
  0,
  "slot-specific Agent edges and references should remain consistent"
);

const resolvedInputs = runtime.resolveAgentNodeInputs(syncedTarget, [systemTextNode, textNode, upstreamAgent, imageNode, syncedTarget], [systemEdge, userTextEdge, userAgentEdge, mediaEdge]);
assert.equal(resolvedInputs.systemPrompt, "你是一名资深编辑");
assert.equal(resolvedInputs.userRequest, "请输出中文内容\n\n写一份产品介绍\n\n补充三条卖点");
assert.deepEqual(resolvedInputs.inputArtifactIds, ["artifact-agent-source-text-current", "artifact-image-source"]);
assert.deepEqual(resolvedInputs.imageUrls, ["/api/asset-media/assets/originals/reference.png"]);
assert.deepEqual(runtime.buildAgentMessages(resolvedInputs), [
  { role: "system", content: "你是一名资深编辑" },
  {
    role: "user",
    content: [
      { type: "text", text: "请输出中文内容\n\n写一份产品介绍\n\n补充三条卖点" },
      { type: "image_url", image_url: { url: "/api/asset-media/assets/originals/reference.png" } },
    ],
  },
]);

const outputArtifact = runtime.buildAgentOutputArtifact(targetAgent, "新结果", "2026-08-29T00:00:00.000Z");
assert.equal(outputArtifact.id, "artifact-agent-target-text-current", "Agent output artifact should use a stable current-result id");
assert.equal(outputArtifact.text, "新结果");

const agentNodeSource = readSource("src/components/workflow/agent/AgentNode.tsx");
const runnerSource = readSource("src/components/workflow/canvas-operations/use-workflow-agent-node-runner.ts");
const clientSource = readSource("src/components/workflow/ai-runtime/ai-reason-client.ts");
const dataSource = readSource("src/components/workflow/workflow-data.ts");
const generationContextSource = readSource("src/lib/workflow-agent/generation-context-collector.ts");
assert.match(agentNodeSource, /useApiSettingsModelOptions/);
assert.match(agentNodeSource, /AGENT_SYSTEM_INPUT_ID/);
assert.match(agentNodeSource, /AGENT_USER_INPUT_ID/);
assert.match(agentNodeSource, /AGENT_MEDIA_INPUT_ID/);
assert.match(agentNodeSource, /id=\{id\}/);
assert.match(agentNodeSource, /outputText/);
assert.match(agentNodeSource, /id=\{AGENT_OUTPUT_HANDLE_ID\}/);
assert.match(agentNodeSource, /NodeResizeControl/);
assert.match(agentNodeSource, /ResizeControlVariant\.Handle/);
assert.match(agentNodeSource, /mf-agent-resize-control/);
assert.match(agentNodeSource, /collapsed/);
assert.match(runnerSource, /outputText: responseText/);
assert.match(runnerSource, /controllersRef/);
assert.match(runnerSource, /controller\.signal\.aborted/);
assert.match(clientSource, /const \{ signal, \.\.\.requestInput \} = input/);
assert.match(clientSource, /run_desktop_ai_reason/);
assert.match(clientSource, /fetch\("\/api\/ai\/reason"/);
assert.match(dataSource, /kind === "agent"/);
assert.match(dataSource, /targetInputId/);
assert.match(dataSource, /sourceNode\?\.data\.kind === "image" \? AGENT_MEDIA_INPUT_ID : AGENT_USER_INPUT_ID/);
assert.match(dataSource, /targetNode\?\.data\.kind === "agent"/);
assert.match(generationContextSource, /node\.data\.kind === "agent"/);
assert.match(generationContextSource, /WorkflowAgentParams/);

console.log("workflow Agent node MVP verification passed");
