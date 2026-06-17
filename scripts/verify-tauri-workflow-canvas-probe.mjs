import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const repoRoot = process.cwd();
const probeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-workflow-canvas-probe");
const entryPath = path.join(probeRoot, "workflow-canvas-entry.tsx");
const outDir = path.join(probeRoot, "dist");

const entrySource = `import React from "react";
import { createRoot } from "react-dom/client";
import WorkflowCanvas from "../../src/components/workflow/WorkflowCanvas";

const navigation = {
  push: (href: string) => {
    window.history.pushState(null, "", href);
  },
  back: () => {
    window.history.back();
  },
};

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <WorkflowCanvas projectId="tauri-workflow-probe" navigation={navigation} />
  </React.StrictMode>
);
`;

await mkdir(probeRoot, { recursive: true });
await rm(outDir, { recursive: true, force: true });
await writeFile(entryPath, entrySource, "utf8");

// This is a compile-only desktop boundary check. It proves the static Tauri/Vite
// shell can bundle the shared canvas entry without mounting it in the real UI yet.
await build({
  configFile: false,
  logLevel: "warn",
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.join(repoRoot, "src"),
    },
  },
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
  build: {
    emptyOutDir: true,
    outDir,
    rollupOptions: {
      input: entryPath,
    },
    chunkSizeWarningLimit: 1500,
  },
});

console.log(`Tauri WorkflowCanvas compile probe passed: ${pathToFileURL(outDir).href}`);
