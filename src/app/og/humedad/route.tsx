import { moistureHeadline, moistureInfo, moisturePath, weekText, type Moisture } from "@/lib/humedad";
import { ogCard } from "@/lib/og-card";
import { readPublicData } from "@/lib/public-data";

export const dynamic = "force-static";
/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export async function GET() {
  const data = await readPublicData<Moisture>(moisturePath).catch(() => null);
  if (!data) return ogCard({ eyebrow: "Humedad del suelo", title: "¿Qué tan seco está el suelo?", map: { division: "departamento" } });
  return ogCard({ eyebrow: `Suelo · ${weekText(data.semana)}`, title: moistureHeadline(data.departamentos), subtitle: "Frente a las mismas fechas de otros años.",
    map: { division: "departamento", colors: Object.fromEntries(data.departamentos.map((row) => [row.id, moistureInfo[row.clase].color])) } });
}
