import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { loadBucket } from "./bucket";
import { currentEdition } from "./edition";
import type { AtlasGraph, SourceCatalog } from "./explorer";
import { profileDataPath, type ProfileData } from "./profiles";

const unpack = promisify(gunzip);
const folder = join(/*turbopackIgnore: true*/ process.cwd(), "public", "data");
/** A working copy in `public/data` answers first. The published site has none and reads the current edition from the bucket. */
const local = existsSync(/*turbopackIgnore: true*/ join(folder, "catalog.json"));

const snapshots = new Map<string, Promise<unknown>>();
let edition = "";

export async function readPublicData<T>(path: string, cache = true): Promise<T> {
  if (!/^\/data\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\.(?:json|geojson)$/.test(path)) {
    throw new Error("Ruta de datos públicos inválida");
  }
  const name = path.slice("/data/".length);
  let key = name;
  if (!local) {
    const current = await currentEdition();
    if (current.edition !== edition) {
      edition = current.edition;
      const used = new Set(Object.values(current.files).map((file) => file.key));
      for (const old of snapshots.keys()) if (!used.has(old)) snapshots.delete(old);
    }
    const file = Object.hasOwn(current.files, name) ? current.files[name] : undefined;
    if (!file) throw new Error(`La edición ${current.edition} no tiene ${name}`);
    key = file.key;
  }
  const cached = snapshots.get(key);
  if (cache && cached) return cached as Promise<T>;
  const body = local ? readFile(/*turbopackIgnore: true*/ join(folder, name)) : loadBucket(key).then((packed) => unpack(packed));
  const result = body.then((bytes) => JSON.parse(bytes.toString("utf8")) as T)
    .catch((error: unknown) => {
      if (cache) snapshots.delete(key);
      throw error;
    });
  if (cache) snapshots.set(key, result);
  return result;
}

export const loadCatalog = () => readPublicData<SourceCatalog>("/data/catalog.json");
export const loadGraph = () => readPublicData<AtlasGraph>("/data/graph.json");
export const loadProfiles = () => readPublicData<ProfileData>(profileDataPath);
