import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingIncludes: {
    "/mcp": ["./public/data/*.json", "./public/data/*.geojson", "./public/data/pais/*.json", "./public/data/pais/*.geojson", "./public/data/padrones/*.json", "./public/data/avaluos/*.json", "./public/data/stm/*.json"],
    "/accion": ["./public/data/action.json", "./public/data/neighborhoods.geojson", "./public/data/pais/mapa.json", "./public/data/pais/accion.json"],
    "/data/catastro/*": ["./public/data/pais/padrones.json"],
    "/lugares": ["./public/data/pais/mapa.json"],
    "/lugares/*": ["./public/data/pais/mapa.json", "./public/data/pais/omnibus.json"],
    "/barrios/*": ["./public/data/profiles.json"],
    "/comparar": ["./public/data/profiles.json"],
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
