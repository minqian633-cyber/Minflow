import { spawn } from "node:child_process";
import path from "node:path";

const checks = [
  "verify-workflow-agent-brain-action-compiler.mjs",
  "verify-workflow-agent-image-batch.mjs",
  "verify-workflow-agent-gpt-first-mvp.mjs",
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

console.log(`Workflow Agent Phase 4 verification passed: ${checks.length} checks.`);
