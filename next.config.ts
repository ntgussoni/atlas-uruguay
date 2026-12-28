import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Link previews read the head of the page. Every reader gets the tags there, not only the crawlers that Next.js knows by name.
  htmlLimitedBots: /.*/,
  // The engine of the MCP queries is a native library.
  serverExternalPackages: ["@duckdb/node-api"],
  outputFileTracingIncludes: {
    "/mcp": ["./.duckdb/**", "./node_modules/@duckdb/node-bindings-linux-x64/**"],
    "/opengraph-image*": ["./src/assets/og/*.ttf"],
    "/og/**": ["./src/assets/og/*.ttf"],
    "/barrios/*": ["./src/assets/og/*.ttf"],
  },
  async rewrites() {
    // After the files in public and the routes in app, such as /data/catastro.
    return { beforeFiles: [], afterFiles: [], fallback: [{ source: "/data/:path*", destination: "/api/datos/:path*" }] };
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
      ],
    }];
  },
};

export default nextConfig;
