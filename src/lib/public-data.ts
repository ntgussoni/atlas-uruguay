import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AtlasGraph, SourceCatalog } from "./explorer";
import { profileDataPath, type ProfileData } from "./profiles";

const snapshots = new Map<string, Promise<unknown>>();

export function readPublicData<T>(path: string, cache = true): Promise<T> {
  if (!/^\/data\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\.(?:json|geojson)$/.test(path)) {
    throw new Error("Ruta de datos públicos inválida");
  }
  const cached = snapshots.get(path);
  if (cache && cached) return cached as Promise<T>;
  // Each route lists its files in next.config.ts. Tracing this path would add all of public to every function.
  const result = readFile(join(/*turbopackIgnore: true*/ process.cwd(), "public", path.slice(1)), "utf8")
    .then((body) => JSON.parse(body) as T)
    .catch((error: unknown) => {
      if (cache) snapshots.delete(path);
      throw error;
    });
  if (cache) snapshots.set(path, result);
  return result;
}

export const loadCatalog = () => readPublicData<SourceCatalog>("/data/catalog.json");
export const loadGraph = () => readPublicData<AtlasGraph>("/data/graph.json");
export const loadProfiles = () => readPublicData<ProfileData>(profileDataPath);
