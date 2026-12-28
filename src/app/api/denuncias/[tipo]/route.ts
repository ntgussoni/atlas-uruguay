import type { Dataset } from "@/lib/data";
import { editionHeaders } from "@/lib/edition-headers";
import { loadProfiles, readPublicData } from "@/lib/public-data";
import { reportOf } from "@/lib/report-types";

/** The monthly counts of one type in every neighborhood. The complete file has all of them and is much larger. */
export async function GET(_: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const [{ tipo }, atlas, { areas }] = await Promise.all([params, readPublicData<Dataset>("/data/atlas.json"), loadProfiles()]);
  const report = reportOf(atlas, tipo, areas.map(({ id }) => id));
  if (!report) return Response.json({ error: "Tipo desconocido." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(report, { headers: editionHeaders });
}
