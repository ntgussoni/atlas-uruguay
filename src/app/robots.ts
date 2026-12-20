import type { MetadataRoute } from "next";
import { absoluteUrl, indexable, siteUrl } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  if (!indexable) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    // The MCP endpoint and live APIs are for programmatic clients, not search results.
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/mcp"] },
    sitemap: absoluteUrl("/sitemap.xml"),
    host: siteUrl,
  };
}
