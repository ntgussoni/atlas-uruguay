import { chargerSourceUrl } from "@/lib/chargers";
import { loadLiveChargers } from "@/lib/chargers-api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json({ ...await loadLiveChargers(), fuente: chargerSourceUrl }, { headers: { "Cache-Control": "public, max-age=0, s-maxage=45, stale-while-revalidate=60" } });
  } catch {
    // Never return upstream bodies or tokens.
    return Response.json({ error: "UTE no está informando el estado de los cargadores. Reintentamos solos." }, {
      status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } });
  }
}
