import { chargerSourceUrl, periodOf, untilRefresh } from "@/lib/chargers";
import { loadLiveChargers } from "@/lib/chargers-api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await loadLiveChargers(), now = Date.now();
    // The CDN repeats it until the period ends, without asking this server. An older answer, kept because UTE failed, is tried again soon.
    const seconds = periodOf(Date.parse(data.actualizado)) === periodOf(now) ? Math.max(1, Math.floor(untilRefresh(now) / 1000)) : 5;
    return Response.json({ ...data, fuente: chargerSourceUrl }, { headers: { "Cache-Control": `public, max-age=0, s-maxage=${seconds}` } });
  } catch {
    // Never return upstream bodies or tokens.
    return Response.json({ error: "UTE no está informando el estado de los cargadores. Reintentamos solos." }, {
      status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } });
  }
}
