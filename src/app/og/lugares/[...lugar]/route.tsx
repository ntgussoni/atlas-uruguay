import { placeFrom, placePath } from "@/lib/lugares";
import { nationalPath, type National } from "@/lib/pais";
import { placeCard } from "@/lib/place-card";
import { readPublicData } from "@/lib/public-data";

const load = () => readPublicData<National>(nationalPath);

/** The departments are drawn when the site is built. The other places are drawn once, when someone first shares them. */
export const dynamic = "force-static";
/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;
export async function generateStaticParams() {
  const data = await load();
  return data.areas.departamento.map(({ id }) => ({ lugar: placePath(data, { division: "departamento", id })!.split("/").slice(2) }));
}

export async function GET(_: Request, { params }: { params: Promise<{ lugar: string[] }> }) {
  const data = await load(), place = placeFrom(data, (await params).lugar);
  return place ? placeCard(data, place.ref) : new Response("Lugar desconocido", { status: 404 });
}
