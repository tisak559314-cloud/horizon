import type { NextConfig } from "next";

// Security headers for every response. No script CSP on purpose: Next injects inline bootstrap scripts, and a
// nonce-based policy would force every page to render dynamically. Framing is what we lock down here.
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
];
const PAGE_CSP = "frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

// Aniq runs as a long-lived Node server (SQLite + in-process jobs + reminder scheduler).
// Cache Components are intentionally off: all data is per-user and dynamic.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["better-sqlite3", "web-push", "unpdf", "mammoth"],
  experimental: {
    // src/proxy.ts makes Next buffer request bodies (default cap 10 MB, the rest is silently cut off).
    // Uploads go up to 20 MB (MAX_UPLOAD_BYTES) plus the multipart envelope.
    proxyClientMaxBodySize: "25mb",
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // CSP everywhere except the original-file route: config headers replace a route's own header of the same
      // name, and that route sets a stricter per-file CSP itself (sandbox for text/HTML, frame-ancestors 'self').
      { source: "/:path((?!api/documents/[^/]+/file$).*)", headers: [{ key: "Content-Security-Policy", value: PAGE_CSP }] },
      // The document viewer shows the original file in a same-origin <object>/<iframe>. Listed after the
      // catch-all so this value wins (later rules override the same key).
      { source: "/api/documents/:versionId/file", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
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
