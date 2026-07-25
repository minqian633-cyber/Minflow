import type { NextConfig } from "next";

const generatedPublicDirIgnores = [
  "**/public/minflow-jobs/**",
  "**/public/minflow-detail-results/**",
  "**/public/minflow-detail-longpages/**",
  "**/public/minflow-detail-reference-slices/**",
  "**/public/minflow-assets/**",
];

const runtimeDataTracingExcludes = [
  ".codex-runlogs/**/*",
  ".env*",
  ".minflow-data/**/*",
  "Minflow-portable/**/*",
  "data/**/*",
  "dist-electron/**/*",
  "logs/**/*",
  "release/**/*",
  "*.zip",
  "public/minflow-assets/**/*",
  "public/minflow-detail-reference-slices/**/*",
  "public/minflow-detail-results/**/*",
  "public/minflow-detail-longpages/**/*",
  "public/minflow-jobs/**/*",
  // Server-only runtime helpers can reference user-home paths; never trace those into the packaged app.
  "C:/Users/*/**/*",
  "/Users/*/**/*",
  "/home/*/**/*",
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  output: "standalone",
  outputFileTracingIncludes: {
    "/api/control-map/process": ["./services/control-map/runtime/control_map_worker.py"],
    "/api/control-map/runtime": ["./services/control-map/runtime/convert_lineart_to_onnx.py"],
  },
  outputFileTracingExcludes: {
    "/*": runtimeDataTracingExcludes,
  },
  webpack(config, { dev }) {
    if (dev) {
      const existingIgnored = config.watchOptions?.ignored;
      const ignored = Array.isArray(existingIgnored) ? existingIgnored.filter((item) => typeof item === "string") : [];

      config.watchOptions = {
        ...config.watchOptions,
        ignored: [...ignored, ...generatedPublicDirIgnores],
      };
    }

    return config;
  },
};

export default nextConfig;
