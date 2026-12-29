import type { MetadataRoute } from "next";
import { siteDescription, siteName, siteTagline } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${siteName} · ${siteTagline}`,
    short_name: "Atlas",
    description: siteDescription,
    lang: "es-UY",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#174FE4",
    shortcuts: [{ name: "Cargadores libres cerca", short_name: "Cargadores", url: "/cargadores" }],
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
