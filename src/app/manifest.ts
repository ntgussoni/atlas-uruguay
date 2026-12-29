import type { MetadataRoute } from "next";
import { siteDescription, siteName, siteTagline } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${siteName} · ${siteTagline}`,
    short_name: "Atlas",
    description: siteDescription,
    lang: "es-UY",
    id: "/",
    start_url: "/",
    scope: "/",
    categories: ["navigation", "utilities"],
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#174FE4",
    shortcuts: [{ name: "Cargadores libres cerca", short_name: "Cargadores", url: "/cargadores", icons: [{ src: "/icons/app-192.png", sizes: "192x192", type: "image/png" }] }],
    // Android shows them before adding the app.
    screenshots: [
      { src: "/capturas/cargadores.webp", sizes: "824x1678", type: "image/webp", form_factor: "narrow", label: "Los cargadores libres más cerca" },
      { src: "/capturas/mapa.webp", sizes: "824x1678", type: "image/webp", form_factor: "narrow", label: "El mapa de Uruguay con datos oficiales" },
    ],
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png" },
      // Android cuts this one with the shape of the phone.
      { src: "/icons/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
