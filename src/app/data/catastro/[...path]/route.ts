import type { NextRequest } from "next/server";
import type { ParcelsManifest } from "@/lib/catastro";
import { hasBucket, readBucket } from "@/lib/bucket";
import { readPublicData } from "@/lib/public-data";

/** The parcel files live in the bucket. A file in `public/data/catastro` answers first, so a local copy needs no bucket. */
const file = /^[0-9a-f]{12}\/(?:buscar\/\d{1,3}\.json|[a-z]{2}-(?:urbano|rural)\.pmtiles)$/;
const ranges = /^bytes=\d{1,12}-\d{1,12}$/;
const missing = () => new Response("No encontrado", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  // Without a bucket there is no index, and the map leaves the parcels out.
  if (path === "manifest.json") return hasBucket()
    ? Response.json(await readPublicData<ParcelsManifest>("/data/pais/padrones.json"), { headers: { "Cache-Control": "public, max-age=300, s-maxage=3600" } })
    : missing();
  if (!file.test(path)) return missing();
  const range = request.headers.get("range");
  // Whole archives weigh several megabytes. The map only asks for pieces.
  if (path.endsWith(".pmtiles") && !(range && ranges.test(range))) return new Response("Pedí un rango de bytes", { status: 416 });
  const answer = await readBucket(`catastro/${path}`, path.endsWith(".pmtiles") ? range : null, request.signal).catch(() => null);
  if (!answer) return new Response("El almacenamiento no responde", { status: 502, headers: { "Cache-Control": "no-store" } });
  if (!answer.ok) return missing();
  const headers = new Headers({ "Content-Type": path.endsWith(".json") ? "application/json" : "application/octet-stream", "Accept-Ranges": "bytes",
    // Each edition has its own folder, so a file never changes.
    "Cache-Control": "public, max-age=31536000, immutable" });
  for (const name of ["content-length", "content-range", "etag"]) if (answer.headers.has(name)) headers.set(name, answer.headers.get(name)!);
  return new Response(answer.body, { status: answer.status, headers });
}
