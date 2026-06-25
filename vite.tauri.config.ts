import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const desktopWorkflowAgentRunClientPath = path.resolve(
  __dirname,
  "src-tauri-ui/src/workflow-agent-run-client.desktop.ts"
);

// Separate Vite config for the Tauri desktop shell.
// The existing Next.js and Electron entry points keep using their own build paths.
export default defineConfig({
  root: "src-tauri-ui",
  // Tauri loads bundled files from its custom protocol, so production assets must be relative.
  base: "./",
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: "@/components/workflow/agent/workflow-agent-run-client",
        replacement: desktopWorkflowAgentRunClientPath,
      },
      {
        find: "@",
        replacement: path.resolve(__dirname, "src"),
      },
    ],
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: {
      allow: [path.resolve(__dirname)],
    },
  },
  build: {
    outDir: "../dist/tauri",
    emptyOutDir: true,
  },
});
