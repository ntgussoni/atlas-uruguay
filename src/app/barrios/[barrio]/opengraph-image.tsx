import { ogSize } from "@/lib/og-card";
import { nationalPath, type National } from "@/lib/pais";
import { placeCard } from "@/lib/place-card";
import { profileArea } from "@/lib/profiles";
import { loadProfiles, readPublicData } from "@/lib/public-data";
import { summaryCard } from "@/lib/summary-card";
import { ogPages } from "@/lib/og-pages";

export const alt = "Ficha de barrio de Montevideo en Atlas Uruguay";
export const size = ogSize;
export const contentType = "image/png";

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export async function generateStaticParams() {
  const data = await loadProfiles();
  return data.areas.map((area) => ({ barrio: area.slug }));
}

export default async function Image({ params }: { params: Promise<{ barrio: string }> }) {
  const [profiles, national, { barrio }] = await Promise.all([loadProfiles(), readPublicData<National>(nationalPath), params]);
  const area = profileArea(profiles, barrio);
  return area ? placeCard(national, { division: "barrio", id: area.id }) : summaryCard(ogPages.barrios);
}
