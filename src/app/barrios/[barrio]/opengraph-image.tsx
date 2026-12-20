import { formatCount } from "@/lib/data";
import { ogCard, ogSize } from "@/lib/og-card";
import { profileArea } from "@/lib/profiles";
import { loadProfiles } from "@/lib/public-data";

export const alt = "Ficha de barrio de Montevideo en Atlas Uruguay";
export const size = ogSize;
export const contentType = "image/png";

export async function generateStaticParams() {
  const data = await loadProfiles();
  return data.areas.map((area) => ({ barrio: area.slug }));
}

export default async function Image({ params }: { params: Promise<{ barrio: string }> }) {
  const [data, { barrio }] = await Promise.all([loadProfiles(), params]);
  const area = profileArea(data, barrio);
  const residents = area ? data.census[2023]?.[area.id] : undefined;
  return ogCard({
    eyebrow: "Barrio de Montevideo",
    title: area?.name ?? "Barrios de Montevideo",
    subtitle: residents
      ? `${formatCount(residents)} residentes (Censo 2023). Seguridad, servicios, transporte y población.`
      : "Seguridad, servicios, transporte y población con datos públicos oficiales.",
  });
}
