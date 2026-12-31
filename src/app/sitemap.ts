import type { MetadataRoute } from "next";
import { loadCatalog, loadProfiles, readPublicData } from "@/lib/public-data";
import { placePath, towns } from "@/lib/lugares";
import { nationalPath, type National } from "@/lib/pais";
import { absoluteUrl } from "@/lib/site";

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [catalog, profiles, national] = await Promise.all([loadCatalog(), loadProfiles(), readPublicData<National>(nationalPath)]);
  const data = new Date(catalog.generatedAt);
  const fichas = new Date(profiles.generatedAt);
  const page = (path: string, lastModified: Date, priority: number, changeFrequency: "weekly" | "monthly" = "weekly") =>
    ({ url: absoluteUrl(path), lastModified, changeFrequency, priority });

  return [
    page("/", data, 1),
    page("/barrios", fichas, 0.9),
    page("/calor", data, 0.8),
    page("/hechos", data, 0.8),
    page("/accion", data, 0.8),
    page("/cargadores", data, 0.8),
    page("/humedad", data, 0.8),
    page("/comparar", fichas, 0.7),
    page("/grafo", data, 0.7),
    page("/fuentes", data, 0.6),
    page("/barrios/metodo", fichas, 0.4, "monthly"),
    page("/lugares", data, 0.9),
    ...national.areas.departamento.flatMap(({ id }) => [
      page(placePath(national, { division: "departamento", id })!, data, 0.8),
      // A neighborhood already has its own page in /barrios.
      ...(id === "MO" ? [] : towns(national, id)).map((town) => page(placePath(national, { division: "localidad", id: town.id })!, data, 0.6)),
    ]),
    ...profiles.areas.map((area) => page(`/barrios/${area.slug}`, fichas, 0.8)),
  ];
}
