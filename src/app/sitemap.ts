import type { MetadataRoute } from "next";
import { loadCatalog, loadProfiles } from "@/lib/public-data";
import { absoluteUrl } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [catalog, profiles] = await Promise.all([loadCatalog(), loadProfiles()]);
  const data = new Date(catalog.generatedAt);
  const fichas = new Date(profiles.generatedAt);
  const page = (path: string, lastModified: Date, priority: number, changeFrequency: "weekly" | "monthly" = "weekly") =>
    ({ url: absoluteUrl(path), lastModified, changeFrequency, priority });

  return [
    page("/", data, 1),
    page("/pais", data, 0.9),
    page("/barrios", fichas, 0.9),
    page("/montevideo", data, 0.8),
    page("/calor", data, 0.8),
    page("/hechos", data, 0.8),
    page("/accion", data, 0.8),
    page("/comparar", fichas, 0.7),
    page("/grafo", data, 0.7),
    page("/fuentes", data, 0.6),
    page("/barrios/metodo", fichas, 0.4, "monthly"),
    ...profiles.areas.map((area) => page(`/barrios/${area.slug}`, fichas, 0.8)),
  ];
}
