import { ogCard, ogSize } from "@/lib/og-card";

export const alt = "Atlas Uruguay: datos abiertos de Uruguay";
export const size = ogSize;
export const contentType = "image/png";

export default function Image() {
  return ogCard({
    eyebrow: "Atlas Uruguay",
    title: "Datos abiertos de Uruguay",
    subtitle: "Denuncias, servicios a pie, padrones y población de los 19 departamentos, con fuentes oficiales.",
  });
}
