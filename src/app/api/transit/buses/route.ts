import { loadLiveBuses, transitConfigured } from "@/lib/transit-api";
import { transitApiDocs } from "@/lib/transit";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!transitConfigured()) return Response.json({
    configured: false, error: "Los buses en vivo todavía no están habilitados en Atlas.", sourceUrl: transitApiDocs,
  }, { status: 503, headers: { "Cache-Control": "no-store" } });
  try {
    return Response.json({ ...await loadLiveBuses(), sourceUrl: transitApiDocs }, {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=30" },
    });
  } catch {
    // Never return upstream bodies, tokens, or authentication details.
    return Response.json({ configured: true, error: "El servicio de buses no está disponible. Reintentaremos automáticamente." }, {
      status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" },
    });
  }
}
