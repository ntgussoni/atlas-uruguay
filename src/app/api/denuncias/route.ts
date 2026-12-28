import type { NextRequest } from "next/server";
import type { Dataset } from "@/lib/data";
import { editionHeaders } from "@/lib/edition-headers";
import { readPublicData } from "@/lib/public-data";
import { reportTypes } from "@/lib/report-types";

/** Every type of police report (`crime`) or municipal request (`sur`), without its counts. */
export async function GET(request: NextRequest) {
  const source = request.nextUrl.searchParams.get("fuente");
  if (source !== "crime" && source !== "sur") return Response.json({ error: "Elegí una fuente: crime o sur." }, { status: 400 });
  return Response.json(reportTypes(await readPublicData<Dataset>("/data/atlas.json"), source), { headers: editionHeaders });
}
