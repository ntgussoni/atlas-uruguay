/** Parcels of the whole country, split by department. A host other than the site can serve the files. */
export const parcelsBase = process.env.NEXT_PUBLIC_CATASTRO_URL || "/data/catastro";
export type ParcelKind = "urbano" | "rural";
export type ParcelFiles = { padrones: number; conRegistro: number; limites: [number, number, number, number]; archivo: string };
export type ParcelsManifest = {
  version: number; /** Folder of the files. It changes when the cadastre does. */ edicion: string; actualizado: string; mapaActualizado: string; periodo: string; total: number; zoom: Record<ParcelKind, number>; valores: Record<ParcelKind, string[]>;
  departamentos: Record<string, Record<ParcelKind, ParcelFiles>>; localidades: Record<string, Record<string, string>>;
  fuente: string; mapa: string; licencia: string; organismo: string;
};
/** What the tiles say about a parcel. Values that the register does not have are missing. */
export type Parcel = {
  padron: number; loc?: string; reg?: string; terreno?: number; edificado?: number; vterreno?: number; vtotal?: number; anio?: number; unidades?: number;
  sec?: number; ha?: number;
};
/** Department, code of the locality or 0 for rural, longitude and latitude. */
export type ParcelHit = [departamento: string, loc: string | 0, lon: number, lat: number, ...valores: (number | null)[]];
export const parcelShard = ({ edicion }: Pick<ParcelsManifest, "edicion">, padron: number) => `${parcelsBase}/${edicion}/buscar/${padron % 1000}.json`;
/** The places that share a parcel number. A parcel cut in several pieces shows once. */
export function parcelHits(shard: Record<string, ParcelHit[]>, padron: number) {
  const seen = new Set<string>();
  return (shard[padron] ?? []).filter(([department, locality]) => {
    const key = `${department}-${locality}`;
    return !seen.has(key) && seen.add(key);
  });
}
export async function findParcels(manifest: ParcelsManifest, padron: number, signal?: AbortSignal): Promise<ParcelHit[]> {
  const response = await fetch(parcelShard(manifest, padron), { signal });
  if (!response.ok) throw new Error("No se pudo buscar el padrón.");
  return parcelHits(await response.json(), padron);
}
/** Names the values that a search entry lists after its place. */
export const hitValues = (manifest: ParcelsManifest, [, loc, , , ...values]: ParcelHit): Record<string, number> =>
  Object.fromEntries(manifest.valores[loc ? "urbano" : "rural"].flatMap((name, i) => values[i] == null ? [] : [[name, values[i]!]]));
export const localityName = (manifest: ParcelsManifest, departamento: string, loc: string | 0 | undefined) =>
  loc ? manifest.localidades[departamento]?.[loc] ?? "Localidad sin nombre" : "zona rural";
