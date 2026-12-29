import { ogSize } from "@/lib/og-card";
import { summaryCard } from "@/lib/summary-card";

export const alt = "Atlas Uruguay: el mapa de datos públicos de Uruguay";
export const size = ogSize;
export const contentType = "image/png";

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

/** The address of the image comes from the text of this file. Raise the number when the drawing changes, so the apps that kept the old one ask again: 2. */
export default function Image() {
  return summaryCard({
    eyebrow: "Datos abiertos",
    title: "Uruguay en un mapa",
    subtitle: "Seguridad, servicios, hogares, catastro y ómnibus de los 19 departamentos, con fuentes oficiales.",
    division: "departamento",
  });
}
