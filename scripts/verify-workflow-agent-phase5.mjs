import { spawn } from "node:child_process";
import path from "node:path";

const checks = [
  "verify-codex-chat-recovery.mjs",
  "verify-workflow-agent-context-candidates.mjs",
  "verify-workflow-agent-canvas-image-reference.mjs",
  "verify-workflow-agent-gpt-first-mvp.mjs",
  "verify-workflow-agent-phase4.mjs",
  "verify-workflow-agent-lifecycle.mjs",
  "verify-workflow-agent-run-client.mjs",
  "verify-tauri-workflow-agent-run-adapter.mjs",
  "verify-tauri-workflow-agent-run-smoke.mjs",
  "verify-tauri-workflow-agent-image-question-smoke.mjs",
];

function runCheck(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join("scripts", script)], {
      stdio: "inherit",
      windowsHide: true,
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${script} failed${signal ? ` with signal ${signal}` : ` with exit code ${code}`}`));
    });
  });
}

for (const check of checks) {
  await runCheck(check);
}

console.log(`Workflow Agent Phase 5 verification passed: ${checks.length} checks.`);
