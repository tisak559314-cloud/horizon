import type { NextConfig } from "next";

// Aniq runs as a long-lived Node server (SQLite + in-process jobs + reminder scheduler).
// Cache Components are intentionally off: all data is per-user and dynamic.
const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "web-push", "unpdf", "mammoth"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
