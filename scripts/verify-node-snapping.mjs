import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src", "components", "workflow", "node-snapping.ts");
const outputDir = path.join(repoRoot, ".codex-runlogs", "node-snapping");
const outputPath = path.join(outputDir, "node-snapping.mjs");

const source = await readFile(sourcePath, "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});

await mkdir(outputDir, { recursive: true });
await writeFile(outputPath, transpiled.outputText, "utf8");

const snapping = await import(pathToFileURL(outputPath).href);

function node(id, x, y, width = 100, height = 80) {
  return {
    id,
    position: { x, y },
    size: { width, height },
  };
}

const target = node("target", 300, 200, 120, 90);
let result = snapping.calculateNodeSnap(
  node("moving", 294, 50, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  1
);
assert.equal(result.position.x, 300, "left edge should snap to target left edge");
assert.equal(result.guides[0]?.orientation, "vertical", "x snapping should show vertical guide");

result = snapping.calculateNodeSnap(
  node("moving", 20, 194, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  1
);
assert.equal(result.position.y, 200, "top edge should snap to target top edge");
assert.equal(result.guides[0]?.orientation, "horizontal", "y snapping should show horizontal guide");

result = snapping.calculateNodeSnap(
  node("moving", 309, 0, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  1
);
assert.equal(result.position.x, 310, "centerX should snap to target centerX");

result = snapping.calculateNodeSnap(
  node("moving", 0, 204, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  1
);
assert.equal(result.position.y, 205, "centerY should snap to target centerY");

result = snapping.calculateNodeSnap(
  node("moving", 294, 194, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  1
);
assert.deepEqual(result.position, { x: 300, y: 200 }, "x and y can snap at the same time");
assert.equal(result.guides.length, 2, "dual-axis snap should show two guides");

result = snapping.calculateNodeSnap(
  node("moving", 294, 0, 100, 80),
  snapping.createNodeSnapTargets([target, node("nearer", 296, 20, 100, 80)], new Set(["moving"])),
  1
);
assert.equal(result.position.x, 296, "nearest candidate should win");

result = snapping.calculateNodeSnap(
  node("moving", 294, 0, 100, 80),
  snapping.createNodeSnapTargets([node("moving", 300, 0), target], new Set(["moving"])),
  1
);
assert.equal(result.position.x, 300, "excluded self should not be a snapping target");

result = snapping.calculateNodeSnap(
  node("moving", 294, 194, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  1,
  { disabled: true }
);
assert.deepEqual(result.position, { x: 294, y: 194 }, "disabled snapping should not move node");
assert.equal(result.guides.length, 0, "disabled snapping should not show guides");

result = snapping.calculateNodeSnap(
  node("moving", 294, 0, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  2
);
assert.equal(result.position.x, 294, "zoom should reduce world-coordinate threshold");

result = snapping.calculateNodeSnap(
  node("moving", 297, 0, 100, 80),
  snapping.createNodeSnapTargets([target], new Set(["moving"])),
  2
);
assert.equal(result.position.x, 300, "snap should still trigger inside zoom-adjusted threshold");

console.log("node snapping verification passed");
