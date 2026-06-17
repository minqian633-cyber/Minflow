import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Separate Vite config for the Tauri feasibility spike.
// The existing Next.js and Electron entry points keep using their own build paths.
export default defineConfig({
  root: "src-tauri-ui",
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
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
    outDir: "../dist/tauri-spike",
    emptyOutDir: true,
  },
});
