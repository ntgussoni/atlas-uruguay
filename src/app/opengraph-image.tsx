import { ogSize } from "@/lib/og-card";
import { summaryCard } from "@/lib/summary-card";

export const alt = "Atlas Uruguay: el mapa de datos públicos de Uruguay";
export const size = ogSize;
export const contentType = "image/png";

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export default function Image() {
  return summaryCard({
    eyebrow: "Datos abiertos",
    title: "Uruguay en un mapa",
    subtitle: "Seguridad, servicios, hogares, catastro y ómnibus de los 19 departamentos, con fuentes oficiales.",
    division: "departamento",
  });
}
