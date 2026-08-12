import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const orchestratorPath = path.join(repoRoot, "src/lib/workflow-agent/agent-orchestrator.ts");
const orchestrator = readFileSync(orchestratorPath, "utf8");

assert.ok(existsSync(orchestratorPath), "orchestrator source must exist");
assert.ok(
  orchestrator.includes('return result.schemaIssueCodes.includes("unknown_reference_id");'),
  "Brain parse failures must fall through to semantic/gateway planning"
);
assert.ok(
  orchestrator.includes('"unknown_reference_id"'),
  "unknown Brain reference ids must retain the execution safety guard"
);
assert.ok(
  orchestrator.includes("buildGatewayNormalChatPlan("),
  "normal-chat fallback must remain available after Brain degradation"
);
assert.ok(
  orchestrator.includes("planSemanticTurn("),
  "semantic planning must remain available after Brain degradation"
);

console.log("Workflow Agent Phase 6 GPT-first degradation verification passed.");
