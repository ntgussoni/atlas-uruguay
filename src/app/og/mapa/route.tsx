import type { NextRequest } from "next/server";
import { signed } from "@/components/explorer/format";
import { ogCard } from "@/lib/og-card";
import { cardMapOf } from "@/lib/og-map";
import { forestLead } from "@/lib/montes";
import { areaOf, nationalPath, nationalView, periodName, type National } from "@/lib/pais";
import { placeCard } from "@/lib/place-card";
import { readPublicData } from "@/lib/public-data";
import { satelliteInfo } from "@/lib/satelite";
import { placeName, sharedView } from "@/lib/share";

/** The share card of a map link, such as /og/mapa?mapa=hurtos&lugar=SA. */
export async function GET(request: NextRequest) {
  const data = await readPublicData<National>(nationalPath);
  const shared = sharedView(data, Object.fromEntries(request.nextUrl.searchParams));
  if (!shared) return Response.redirect(new URL("/opengraph-image", request.url), 307);
  const { ref, item, own, topic } = shared, area = ref && areaOf(data, ref)!;
  const plain = !!ref && !item;
  const card = topic.mvd && !shared.query.has("ver") && !shared.query.has("padron")
    // The subjects of Montevideo have their own files, so their card names the subject over a plain map.
    ? await ogCard({ eyebrow: placeName(data, ref!), title: topic.etiqueta, subtitle: "En el mapa, con datos oficiales.", map: { division: "barrio", selected: ref!.division === "barrio" ? ref!.id : undefined } })
    : (topic.satelite || topic.montes) && !shared.query.has("ver") && !shared.query.has("padron")
    ? await ogCard({ eyebrow: ref ? placeName(data, ref) : "Uruguay", title: topic.etiqueta, subtitle: topic.satelite ? satelliteInfo[topic.satelite].lema : `${forestLead}.`, map: ref ? cardMapOf(ref, area!) : { division: "departamento" } })
    : !topic.indicador || plain ? await placeCard(data, ref!) : await (() => {
    const place = ref ? cardMapOf(ref, area!) : { division: "departamento" as const };
    // The areas are colored only where the subject has a value for each of them.
    const colored = topic.indicador.valores[place.division] && (!item || topic.indicador.periodos.some(({ id }) => id === item.periodo.id));
    const view = colored ? nationalView(data, { indicador: topic.indicador.id, division: place.division, periodo: item?.periodo.id, medida: item?.medida }) : undefined;
    return ogCard({
      eyebrow: ref ? placeName(data, ref) : "Uruguay",
      title: topic.etiqueta,
      subtitle: item ? periodName(item.periodo) : topic.indicador.unidad,
      stats: item ? [{ value: signed(item), label: `${item.unidad}${own && own.area.id !== ref!.id ? `, en todo ${own.area.nombre}` : ""}` }] : [],
      map: { ...place, view },
    });
  })();
  card.headers.set("Cache-Control", "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400");
  return card;
}
