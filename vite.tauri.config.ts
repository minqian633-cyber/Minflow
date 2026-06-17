import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Separate Vite config for the Tauri feasibility spike.
// The existing Next.js and Electron entry points keep using their own build paths.
export default defineConfig({
  root: "src-tauri-ui",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
  },
  build: {
    outDir: "../dist/tauri-spike",
    emptyOutDir: true,
  },
});
