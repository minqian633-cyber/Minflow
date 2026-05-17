import type { NextConfig } from "next";

const generatedPublicDirIgnores = [
  "**/public/minflow-jobs/**",
  "**/public/minflow-detail-results/**",
  "**/public/minflow-detail-longpages/**",
  "**/public/minflow-detail-reference-slices/**",
  "**/public/minflow-assets/**",
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  output: "standalone",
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
