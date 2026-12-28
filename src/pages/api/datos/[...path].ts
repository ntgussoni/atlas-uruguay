import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import type { NextApiRequest, NextApiResponse } from "next";
import { hasBucket, readBucket } from "@/lib/bucket";
import { currentEdition, editionTag } from "@/lib/edition";

/**
 * Every public file at `/data/...`, from the current edition in the bucket. next.config.ts sends those addresses here
 * when there is no working copy in `public/data`.
 *
 * It lives in `pages` because the files are already compressed, and a route handler of `app` removes Content-Encoding.
 */
export const config = { api: { responseLimit: false } };
const types: Record<string, string> = { json: "application/json; charset=utf-8", geojson: "application/geo+json", pmtiles: "application/octet-stream" };
const ranges = /^bytes=\d{1,12}-\d{1,12}$/;

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
  const fail = (status: number, message: string) => { response.setHeader("Cache-Control", "no-store"); response.status(status).send(message); };
  response.setHeader("Access-Control-Allow-Origin", "*");
  if (request.method !== "GET" && request.method !== "HEAD") { response.setHeader("Allow", "GET, HEAD"); return fail(405, "Método no permitido"); }
  if (!hasBucket()) return fail(404, "No encontrado");
  const edition = await currentEdition().catch(() => null);
  if (!edition) return fail(502, "El almacenamiento no responde");

  // Browsers ask every time and usually get a 304. The hosting network keeps the file until /api/edicion announces a new edition, or a day if nobody does.
  const cache = () => {
    response.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    response.setHeader("Vercel-CDN-Cache-Control", "public, max-age=86400, stale-while-revalidate=86400, stale-if-error=604800");
    response.setHeader("Vercel-Cache-Tag", editionTag);
  };
  const name = [request.query.path].flat().join("/");
  // The list of files, for whoever wants a copy of everything. See scripts/pull-data.mjs.
  if (name === "edicion.json") {
    cache();
    return response.json({ edicion: edition.edition, publicada: edition.published_at,
      archivos: Object.fromEntries(Object.entries(edition.files).map(([file, { sha256, bytes }]) => [file, { sha256, bytes }])) });
  }
  const file = Object.hasOwn(edition.files, name) ? edition.files[name] : undefined;
  if (!file) return fail(404, "No encontrado");

  const mark = file.sha256.slice(0, 32), packed = file.key.endsWith(".gz");
  const range = packed ? undefined : request.headers.range;
  if (range && !ranges.test(range)) return fail(416, "Pedí un rango de bytes");
  response.setHeader("ETag", `"${mark}"`);
  response.setHeader("Content-Type", types[name.split(".").at(-1)!] ?? "application/octet-stream");
  if (packed) response.setHeader("Vary", "Accept-Encoding");
  else response.setHeader("Accept-Ranges", "bytes");
  if (request.headers["if-none-match"]?.includes(mark)) { cache(); return response.status(304).end(); }

  const stop = new AbortController();
  response.on("close", () => stop.abort());
  const answer = await readBucket(file.key, range, stop.signal).catch(() => null);
  if (!answer?.ok || !answer.body) return fail(502, "El almacenamiento no responde");
  cache();
  response.status(answer.status);
  const compressed = packed && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));
  if (compressed) response.setHeader("Content-Encoding", "gzip");
  if (!packed || compressed) for (const header of ["content-length", "content-range"]) if (answer.headers.has(header)) response.setHeader(header, answer.headers.get(header)!);
  const body = Readable.fromWeb(answer.body as Parameters<typeof Readable.fromWeb>[0]);
  if (request.method === "HEAD") { body.destroy(); return response.end(); }
  // When the reader leaves halfway there is nobody to answer.
  await (packed && !compressed ? pipeline(body, createGunzip(), response) : pipeline(body, response)).catch(() => response.destroy());
}
