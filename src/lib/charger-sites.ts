import type { FeatureCollection, Point } from "geojson";
import { boundsOf, contains } from "./explorar";
import { shapesPath, type NationalShapes } from "./pais";
import { readPublicData } from "./public-data";

/** What Atlas already knows about where a charger is: the addresses of the Ruta Eléctrica and the outlines of the places. */
export async function loadSites() {
  const [inventory, ...outlines] = await Promise.all([
    readPublicData<FeatureCollection<Point, { detail: string }>>("/data/pais/cargadores.geojson"),
    ...(["barrio", "localidad", "departamento"] as const).map((division) => readPublicData<NationalShapes>(shapesPath(division))),
  ]);
  const addresses = inventory.features.flatMap(({ geometry, properties }) => {
    // The first part says who can use it.
    const direccion = properties.detail.split(" · ").slice(1).join(", ");
    return direccion ? [{ coordenadas: geometry.coordinates as [number, number], direccion }] : [];
  });
  const departments = new Map(outlines[2].features.map(({ properties }) => [properties.id, properties.name]));
  return { addresses, placeOf(at: [number, number]): string | null {
    let key = known.get(inventory);
    if (!key) known.set(inventory, key = new Map());
    const id = at.join();
    if (!key.has(id)) key.set(id, find(at));
    return key.get(id)!;
  } };
  function find(at: [number, number]) {
    for (const { features } of outlines) for (const { geometry, properties } of features) {
      const [west, south, east, north] = boundsOf(geometry);
      if (at[0] < west || at[0] > east || at[1] < south || at[1] > north || !contains(geometry, at)) continue;
      const department = departments.get(properties.department);
      return !department || department === properties.name ? properties.name : `${properties.name}, ${department}`;
    }
    return null;
  }
}
/** Kept for as long as the files come from the same edition. */
const known = new WeakMap<object, Map<string, string | null>>();
