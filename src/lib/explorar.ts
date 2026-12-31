import { heatKeys, heatLabels, type HeatKey } from "./heatmaps";
import { forestTopic } from "./montes";
import { satelliteLabel, isSatellite, type SatelliteKey } from "./satelite";
import { areaOf, detailOf, divisions, hasSquares, type AreaRef, type Division, type National, type NationalIndicator } from "./pais";

/** One entry of the list of topics. `mvd` topics use data that only Montevideo publishes. */
export type Topic = { id: string; grupo: string; seccion: string; etiqueta: string; detalle: string } &
  ({ indicador: NationalIndicator; mvd?: never; satelite?: never; montes?: never } | { mvd: CityTopic; indicador?: never; satelite?: never; montes?: never }
    | { satelite: SatelliteKey; indicador?: never; mvd?: never; montes?: never } | { montes: true; indicador?: never; mvd?: never; satelite?: never });
export type CityTopic = HeatKey | "accion" | "omnibus" | "plan-veredas";

export const mvdId = (key: string) => `mvd-${key}`;
/** Every subject has one place in the list, by what a person wants to know and not by who publishes it. */
export const topicGroups: { nombre: string; corto: string; comparaciones?: string; secciones: [nombre: string, ids: string[]][] }[] = [
  { nombre: "Seguridad", corto: "Seguridad", comparaciones: "seguridad", secciones: [
    ["Denuncias en todo el país", ["hurtos", "rapinas", "lesiones", "violencia-domestica", "homicidios", "abigeato"]],
    ["Con más detalle", ["mvd-delitos", "mvd-arrebatos", "mvd-rapinas-peatones", "mvd-rapinas-motociclistas", "mvd-homicidios", "mvd-microzonas"]],
  ] },
  { nombre: "Cerca de casa", corto: "Cerca", secciones: [
    ["Todos los servicios juntos", ["servicios-15", "mvd-caminata", "mvd-servicios", "mvd-brechas", "mvd-inversion"]],
    ["Cuánto se camina hasta", ["a-pie-salud-asse", "a-pie-farmacias", "a-pie-escuelas", "a-pie-liceos", "a-pie-utu", "a-pie-caif", "a-pie-supermercados", "a-pie-espacios-publicos", "a-pie-comisarias", "a-pie-reciclaje"]],
    ["En línea recta", ["mvd-salud", "mvd-educacion", "mvd-caif", "mvd-espacios", "mvd-reciclaje"]],
  ] },
  { nombre: "Calles y reclamos", corto: "Calles", comparaciones: "servicios", secciones: [
    ["Veredas", ["mvd-plan-veredas", "mvd-veredas"]],
    ["Alumbrado y basura", ["mvd-alumbrado", "mvd-alumbrado-100m", "mvd-recoleccion"]],
    ["Agua", ["roturas-agua", "perdidas-agua", "falta-agua", "calidad-agua"]],
    ["Reclamos a la Intendencia", ["mvd-reclamos", "mvd-tendencias", "mvd-accion"]],
  ] },
  { nombre: "Transporte y tránsito", corto: "Transporte", comparaciones: "transito", secciones: [
    ["Ómnibus", ["mvd-omnibus", "omnibus-semana", "mvd-frecuencia", "mvd-nocturno", "mvd-lineas", "mvd-paradas", "mvd-transporte"]],
    ["Tránsito", ["muertes-transito", "mvd-fallecidos", "mvd-siniestros", "mvd-multas"]],
  ] },
  { nombre: "Vivienda y terrenos", corto: "Vivienda", secciones: [
    ["Terrenos y construcciones", ["valor-terreno", "mvd-suelo", "anio-construccion"]],
    ["Hogares", ["propia", "alquiler", "saneamiento", "agua-red", "internet", "computadora", "inundadas"]],
  ] },
  { nombre: "Campo", corto: "Campo", secciones: [
    ["Qué hay en la tierra", ["bosque-plantado", forestTopic, "campo-natural", "cultivos", "praderas", "monte-nativo"]],
    ["Ganado", ["vacunos", "ovinos", "ganaderas"]],
    ["Tamaño de las explotaciones", ["tamano-campo", "campos-grandes"]],
  ] },
  { nombre: "Población", corto: "Población", secciones: [
    ["Cuánta gente vive", ["poblacion", "densidad", "mvd-poblacion", "cambio-poblacion", "mvd-cambio"]],
    ["Quiénes viven", ["menores-15", "mayores-65", "nacidos-exterior"]],
    ["Estudio y trabajo", ["universidad", "desocupacion"]],
  ] },
  { nombre: "Desde el satélite", corto: "Satélite", secciones: [
    ["Imágenes", ["sat-radar", "sat-foto", "sat-luces"]],
    ["Agua y campo", ["sat-agua", "sat-humedad", "sat-vegetacion", "sat-temperatura", "sat-cambios"]],
  ] },
];
export const actionLabel = "Reclamos que se repiten";
/** Names that say what is different from the national subject beside them. */
const cityLabels: Partial<Record<CityTopic, string>> = {
  accion: actionLabel, omnibus: "Próximos ómnibus", "plan-veredas": "Plan Veredas", delitos: "Denuncias por barrio y mes", fallecidos: "Muertes en el tránsito por barrio",
  caminata: "Servicios a pie según la edad", poblacion: "Densidad por barrio, según el censo", cambio: "Cambio de población por barrio",
};
/** The same place names in the list and in the messages. */
export const mvdLabel = (key: CityTopic) => cityLabels[key] ?? heatLabels[key as HeatKey];

export function topics(data: National): Topic[] {
  const indicators = new Map(data.indicadores.map((item) => [item.id, item]));
  const national = (indicador: NationalIndicator, grupo: string, seccion: string): Topic =>
    ({ id: indicador.id, grupo, seccion, etiqueta: indicador.etiqueta, detalle: detailOf(indicador), indicador });
  const list = topicGroups.flatMap(({ nombre: grupo, secciones }) => secciones.flatMap(([seccion, ids]) => ids.flatMap((id): Topic[] => {
    if (id.startsWith("mvd-")) {
      const mvd = id.slice(4) as CityTopic;
      // The squares of the whole country include the ones of Montevideo.
      return mvd === "suelo" && hasSquares(data) ? [] : [{ id, grupo, seccion, etiqueta: mvdLabel(mvd), detalle: "solo Montevideo", mvd }];
    }
    if (isSatellite(id)) return [{ id, grupo, seccion, etiqueta: satelliteLabel(id), detalle: "imágenes de satélite", satelite: id }];
    if (id === forestTopic) return data.montes ? [{ id, grupo, seccion, etiqueta: "Montes plantados, uno por uno", detalle: "contorno de cada monte", montes: true }] : [];
    const indicador = indicators.get(id);
    return indicador ? [national(indicador, grupo, seccion)] : [];
  })));
  // How many places there are has no button of its own. A new edition can also bring something that nobody has put in a group yet.
  const placed = new Set(list.map(({ id }) => id));
  return [...list, ...data.indicadores.filter(({ id }) => !placed.has(id)).map((item) => national(item, "Lugares", "Cantidad de lugares"))];
}

/** The land value of Montevideo was a subject of its own. Its links open the same squares in the national one. */
export const currentPlace = (data: National, place: Place): Place => place.mapa === mvdId("suelo") && hasSquares(data)
  ? { ...place, mapa: "valor-terreno", lugar: place.lugar ?? "MO", filtros: { division: "cuadro" } } : place;

export type ParcelRef = { departamento: string; loc: string | 0; padron: number };
export type Tab = "datos" | "conexiones";
export type Place = {
  mapa: string; lugar: string | null; area: AreaRef | null; padron: ParcelRef | null;
  lugares: string[]; ver: Tab; ampliar: boolean; barrio?: string; tema?: string; linea?: string;
  /** Filters of the topic itself, such as the period or the hour. */
  filtros: Record<string, string>;
};

const own = new Set(["mapa", "lugar", "area", "padron", "lugares", "ver", "ampliar", "barrio", "tema", "linea"]);

export function parsePlace(params: Record<string, string>): Place {
  const [division, id] = (params.area ?? "").split(/\.(.*)/s);
  const area = divisions.includes(division as Division) && id ? { division: division as Division, id } : null;
  const parcel = /^([A-Z]{2})\.([A-Z0-9]+)\.(\d{1,9})$/i.exec(params.padron ?? "");
  const padron = parcel ? { departamento: parcel[1].toUpperCase(), loc: parcel[2] === "r" ? 0 as const : parcel[2], padron: Number(parcel[3]) } : null;
  const inside = area && (area.division === "barrio" ? "MO" : area.id.slice(0, 2));
  const mapa = /^[a-z0-9-]+$/.test(params.mapa ?? "") ? params.mapa : "hurtos";
  return {
    mapa, area: area?.division === "departamento" ? null : area, padron,
    lugar: padron?.departamento ?? inside ?? (/^[A-Z]{2}$/.test(params.lugar ?? "") ? params.lugar : null),
    lugares: (params.lugares ?? "").split(",").filter(Boolean), ver: params.ver === "conexiones" ? "conexiones" : "datos", ampliar: params.ampliar === "1",
    barrio: params.barrio, tema: params.tema, linea: params.linea,
    filtros: Object.fromEntries(Object.entries(params).filter(([key]) => !own.has(key))),
  };
}

export function placeUrl(place: Place) {
  const params = new URLSearchParams({ mapa: place.mapa });
  if (place.lugar) params.set("lugar", place.lugar);
  if (place.area) params.set("area", `${place.area.division}.${place.area.id}`);
  if (place.padron) params.set("padron", `${place.padron.departamento}.${place.padron.loc || "r"}.${place.padron.padron}`);
  if (place.lugares.length) params.set("lugares", place.lugares.join(","));
  if (place.ver !== "datos") params.set("ver", place.ver);
  if (place.ampliar) {
    params.set("ampliar", "1");
    for (const key of ["barrio", "tema", "linea"] as const) if (place[key]) params.set(key, place[key]);
  }
  for (const [key, value] of Object.entries(place.filtros)) if (!own.has(key)) params.set(key, value);
  return `/?${params}`;
}

/** A place and the wider ones around it, from the finest. A census zone or a square belongs to a neighborhood or a town, and to a precinct. */
export function around(data: National, { area, lugar }: Pick<Place, "area" | "lugar">): AreaRef[] {
  const found = area && areaOf(data, area);
  const parents = found && (area.division === "zona" || area.division === "cuadro") ? (["zona", "barrio", "localidad", "seccional"] as const).flatMap((division): AreaRef[] =>
    found[division] && !(division === "localidad" && found.barrio) ? [{ division, id: found[division] }] : []) : [];
  return [...(area ? [area] : []), ...parents, ...(lugar ? [{ division: "departamento" as const, id: lugar }] : [])];
}

/** What the bus map keeps in the address. `recorrido` is the chosen line and `vivo` shows every bus. */
export type BusFilters = { parada?: string; recorrido?: string; destino?: string; vivo?: string };
export const busesUrl = (filters: BusFilters = {}) => `/?${new URLSearchParams({ mapa: mvdId("omnibus"), lugar: "MO", ...filters })}`;

/** The point layers of the first map of Montevideo, and the subject that has them now. */
const earlierLayers: Record<string, string> = {
  "bus-stops": "mvd-omnibus", containers: "mvd-recoleccion", collection: "mvd-recoleccion", recycling: "lugares-reciclaje", "public-spaces": "lugares-espacios-publicos",
  "health-centers": "lugares-salud-asse", schools: "lugares-escuelas", "high-schools": "lugares-liceos", utu: "lugares-utu", "teacher-training": "lugares-formacion-docente",
  caif: "lugares-caif", "fire-stations": "lugares-bomberos", "police-stations": "lugares-comisarias", "domestic-violence-units": "lugares-violencia-domestica-unidades",
  "ev-chargers": "lugares-cargadores",
};
/** Nothing for the layers that no subject shows, such as the rain stations. */
export const layerTopic = (layer: string): string | undefined => earlierLayers[layer];

const isBusLink = (params: Record<string, string>) => params.omnibus === "1" || params.gtfs === "1" || params.buses === "1" || !!params.parada
  || (!!params.linea && !params.ver && !params.ampliar);

/** The first map added up several colored layers. This opens the first one, as `theft:1`, in its month. */
function reportView(layers: string, year?: string, month?: string): Record<string, string> | undefined {
  const id = layers.split(",")[0].split(":")[0];
  if (!/^[a-z0-9-]+$/.test(id)) return;
  const mes = `${year}-${month}`;
  return { mapa: mvdId(/^(theft|cattle-theft|robbery|injuries|domestic-violence)/.test(id) ? "delitos" : "reclamos"), indicador: id, ...(/^\d{4}-\d{2}$/.test(mes) && { mes }) };
}

/** Turns the links of the earlier pages into a view of the single map. */
export function fromEarlier(page: "inicio" | "montevideo" | "calor" | "hechos" | "grafo" | "pais", params: Record<string, string>): Record<string, string> {
  if (page === "calor") {
    if (params.mapa?.startsWith("mvd-")) return params;
    return { ...params, mapa: mvdId(heatKeys.find((key) => key === params.mapa) ?? "frecuencia"), lugar: "MO" };
  }
  if (page === "hechos") return { mapa: "hurtos", lugar: "MO", ...params, ver: "datos", ampliar: "1", ...(/^\d+$/.test(params.barrio ?? "") && { area: `barrio.${params.barrio}` }) };
  if (page === "grafo") return { mapa: "hurtos", lugar: "MO", ...params, ver: "conexiones", ampliar: "1", ...(/^\d+$/.test(params.barrio ?? "") && { area: `barrio.${params.barrio}` }) };
  if (page === "pais") {
    const { indicador, zona, division, ...rest } = params;
    return { ...rest, ...(indicador && { mapa: indicador }), ...(division === "seccional" && { division }), ...(zona && (zona.includes("-") ? { area: `seccional.${zona}` } : { lugar: zona })) };
  }
  if (page === "montevideo") return { mapa: "hurtos", lugar: "MO", ...fromEarlier("inicio", params) };
  if (params.mapa) return params;
  const area = /^\d+$/.test(params.area ?? "") && { lugar: "MO", area: `barrio.${params.area}` };
  if (isBusLink(params)) {
    const { parada, linea, destino, buses } = params;
    return { mapa: mvdId("omnibus"), lugar: "MO", ...area, ...(parada && { parada }), ...(linea && { recorrido: linea }), ...(linea && destino && { destino }), ...(buses === "1" && { vivo: "1" }) };
  }
  const layer = params.cargadores === "todos" ? "ev-chargers" : (params.overlays ?? "").split(",").find(layerTopic);
  if (layer) return { mapa: layerTopic(layer)!, lugar: "MO", ...area };
  if (params.padrones === "1") return { mapa: "valor-terreno", lugar: "MO", ...area };
  const report = params.layers && reportView(params.layers, params.year, params.month);
  if (report) return { ...report, lugar: "MO", ...area };
  return area ? { mapa: "hurtos", ...area } : params;
}

type Ring = number[][];
type Shape = { type: "Polygon"; coordinates: Ring[] } | { type: "MultiPolygon"; coordinates: Ring[][] };
function inRing([x, y]: [number, number], ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function contains(shape: Shape, point: [number, number]) {
  const polygons = shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates;
  return polygons.some(([outer, ...holes]) => inRing(point, outer) && !holes.some((hole) => inRing(point, hole)));
}
export function boundsOf(shape: Shape): [number, number, number, number] {
  const points = (shape.type === "Polygon" ? shape.coordinates : shape.coordinates.flat()).flat();
  return points.reduce<[number, number, number, number]>(([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [180, 90, -180, -90]);
}
