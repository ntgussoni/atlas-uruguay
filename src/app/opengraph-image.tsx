import { ogCard, ogSize } from "@/lib/og-card";

export const alt = "Atlas Uruguay: datos abiertos de Montevideo";
export const size = ogSize;
export const contentType = "image/png";

export default function Image() {
  return ogCard({
    eyebrow: "Atlas Uruguay",
    title: "Datos abiertos de Montevideo",
    subtitle: "Denuncias, reclamos, ómnibus, catastro y población en los 62 barrios, con fuentes oficiales.",
  });
}
