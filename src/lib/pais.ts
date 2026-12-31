import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import type { DatasetIconName } from "./dataset-icons";

export const nationalPath = "/data/pais/mapa.json";
export const zonesPath = "/data/pais/zonas.json";
export const squaresPath = "/data/pais/cuadros.json";
export const cardsPath = "/data/pais/fichas.json";
export const divisions = ["departamento", "seccional", "barrio", "localidad", "zona", "cuadro", "agro"] as const;
export const measures = ["tasa", "total"] as const;
export type Division = typeof divisions[number];
export type Measure = typeof measures[number];
export const divisionNames: Record<Division, { singular: string; plural: string }> = {
  departamento: { singular: "departamento", plural: "departamentos" },
  seccional: { singular: "seccional policial", plural: "seccionales" },
  barrio: { singular: "barrio", plural: "barrios" },
  localidad: { singular: "localidad", plural: "localidades" },
  zona: { singular: "zona censal", plural: "zonas censales" },
  cuadro: { singular: "cuadrado de 250 m", plural: "cuadrados de 250 m" },
  agro: { singular: "área rural del censo", plural: "áreas rurales del censo" },
};
/** Census zones and squares are many, so each department has its own outlines. */
export function shapesPath(division: Division, departamento?: string | null) {
  if (division === "zona" || division === "cuadro") {
    if (!departamento) throw new Error(`Los contornos de ${divisionNames[division].plural} se piden por departamento`);
    return `/data/pais/${division}s-${departamento.toLowerCase()}.geojson`;
  }
  return `/data/pais/${{ departamento: "departamentos", seccional: "seccionales", barrio: "barrios", localidad: "localidades", agro: "areas-agro" }[division]}.geojson`;
}
/** Fewer residents than this make a rate jump with a single case. */
export const minResidents = 500;

export type NationalArea = { id: string; nombre: string; departamento: string; km2: number; poblacion: number;
  centro?: [number, number]; seccional?: string; barrio?: string; localidad?: string; zona?: string; padrones?: number;
  /** The areas of the agricultural census have farms and their land. Nobody counted their residents, so they come without `poblacion`. */
  explotaciones?: number; hectareas?: number };
type Period = { id: string; desde: string; hasta: string };
export type NationalIndicator = {
  id: string; tema: string; fuente: string; etiqueta: string; unidad: string; por: number | null; nota: string | null;
  /** It also has values in squares of 250 m, which travel in their own file. */
  cuadros?: boolean;
  periodos: Period[]; valores: Partial<Record<Division, Record<string, (number | null)[]>>>;
};
export type PlaceLayer = {
  id: string; grupo: string; etiqueta: string; icono: DatasetIconName; color: string; fuente: string; total: number;
  sinUbicacion: number; sinDepartamento: number; sinSeccional: number; archivo: string; nota: string | null;
};
export type National = {
  version: number; generatedAt: string; release: string; temas: Record<string, string>; por: Record<string, string>;
  areas: Record<Exclude<Division, "zona" | "cuadro" | "agro">, NationalArea[]> & { zona?: NationalArea[]; cuadro?: NationalArea[]; agro?: NationalArea[] };
  calidad: { denunciasSinSeccional: number; poblacionRepartida: number; poblacionSinSeccional: number };
  indicadores: NationalIndicator[]; lugares: PlaceLayer[];
  /** The official map of planted forests, in its own files. The first editions had none. */
  montes?: { anio: string };
  fuentes: { id: string; titulo: string; organismo: string; url: string; licencia: string; limites: string | null; revisado: string; actualizado: string }[];
};
export type NationalShapes = FeatureCollection<Polygon | MultiPolygon, { id: string; name: string; department: string; km2: number; center: [number, number] }>;
export type NationalPlaces = FeatureCollection<Point | Polygon | MultiPolygon, {
  id: string; title: string; detail: string; center: [number, number]; departamento: string | null; seccional: string | null;
}>;
export type NationalZones = { areas: NationalArea[]; valores: Record<string, Record<string, (number | null)[]>> };
export type NationalSquares = {
  lado: number; minimo: number; valores: NationalZones["valores"];
  areas: { id: string; padrones: number; centro: [number, number]; seccional?: string; barrio?: string; localidad?: string; zona?: string }[];
};
export type NationalCards = {
  horas: { anio: number; valores: Record<string, Record<string, number[]>> };
};
export type NationalFilters = { departamento?: string; indicador?: string; division?: Division; medida?: Measure; periodo?: string };
export type NationalRow = { id: string; nombre: string; departamento: string; poblacion: number; total: number | null; valor: number | null; puesto: number | null;
  /** Only the squares have them. */
  padrones?: number; centro?: [number, number] };

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
const monthName = (value: string) => `${MONTHS[Number(value.slice(5, 7)) - 1]} de ${value.slice(0, 4)}`;
export function periodName({ id, desde, hasta }: Period) {
  if (id === "12m") return `Últimos 12 meses, hasta ${monthName(hasta)}`;
  return id === "actual" ? /^\d{4}-\d{2}/.test(hasta) ? `Consultado en ${monthName(hasta)}` : hasta : id;
}

/** The census zones travel in their own file. This joins them with the rest of the country. */
export function withZones(data: National, { areas, valores }: NationalZones): National {
  return { ...data, areas: { ...data.areas, zona: areas }, indicadores: data.indicadores.map((item) =>
    valores[item.id] ? { ...item, valores: { ...item.valores, zona: valores[item.id] } } : item) };
}

/** The first editions of the data had no squares. */
export const hasSquares = (data: National) => data.indicadores.some((item) => item.cuadros);
/** Joins the squares, named after the town or the neighborhood where they are. Nobody counted their residents. */
export function withSquares(data: National, { lado, areas, valores }: NationalSquares): National {
  const names = new Map((["departamento", "barrio", "localidad"] as const).flatMap((division) => data.areas[division].map(({ id, nombre }) => [`${division}.${id}`, nombre])));
  const cuadro = areas.map((area): NationalArea => {
    const departamento = area.id.slice(0, 2);
    const where = names.get(`barrio.${area.barrio}`) ?? names.get(`localidad.${area.localidad}`) ?? names.get(`departamento.${departamento}`);
    return { ...area, departamento, nombre: `Cuadrado en ${where}`, km2: lado * lado / 1e6, poblacion: 0 };
  });
  return { ...data, areas: { ...data.areas, cuadro }, indicadores: data.indicadores.map((item) =>
    valores[item.id] ? { ...item, valores: { ...item.valores, cuadro: valores[item.id] } } : item) };
}

/** Indicators that also have values by census zone, known before that file loads. */
export const zoneIndicators = (id: string) => id === "poblacion" || id === "densidad" || id === "servicios-15" || id.startsWith("a-pie-") || id === "valor-terreno" || id === "anio-construccion";
/** Divisions to choose from in a place, from the finest to the widest. */
export function divisionsAt(indicator: NationalIndicator, departamento?: string | null): Division[] {
  const has = (division: Division) => division === "cuadro" ? !!departamento && !!indicator.cuadros : division === "zona" ? !!departamento && zoneIndicators(indicator.id)
    : !!indicator.valores[division] && (division !== "barrio" || departamento === "MO") && (division !== "localidad" || departamento !== "MO");
  return (["cuadro", "zona", "barrio", "seccional", "localidad", "agro", "departamento"] as const).filter(has);
}
/** From this zoom on, a square is large enough to tell it from its neighbors. */
const squareZoom = 10;
/** The division that the map shows until someone chooses one. It gets finer as the map comes closer. */
export const divisionFor = (options: Division[], zoom: number): Division => options.find((division) => division !== "cuadro" || zoom >= squareZoom) ?? "departamento";
/** What the whole country shows until someone chooses. The countryside is not split by towns, so its areas are clear from afar. */
export const countryDivision = (options: Division[]): Division => options.includes("agro") ? "agro" : "departamento";
/** The finest detail of an indicator anywhere, as a reader would say it. */
export function detailOf(indicator: NationalIndicator) {
  if (indicator.id === "valor-terreno" || indicator.id === "anio-construccion") return "hasta padrón";
  if (zoneIndicators(indicator.id)) return "hasta zona censal";
  if (indicator.valores.seccional) return "hasta seccional";
  if (indicator.valores.agro) return "hasta área rural";
  return indicator.valores.localidad ? "hasta localidad" : "por departamento";
}

const decimalsOf = (indicator: NationalIndicator, medida: Measure) => indicator.id === "valor-terreno" || indicator.id === "anio-construccion" ? 0
  : medida === "tasa" || indicator.unidad.startsWith("%") || indicator.id === "densidad" || indicator.id === "servicios-15" || indicator.id.startsWith("a-pie-") ? 1 : 0;
const unitOf = (data: National, indicator: NationalIndicator, medida: Measure) =>
  medida === "tasa" ? `${indicator.unidad} ${data.por[String(indicator.por)]}` : indicator.unidad;
const rate = (indicator: NationalIndicator, medida: Measure, total: number | null, poblacion: number) =>
  medida === "total" || total === null ? total : poblacion < minResidents ? null : total * indicator.por! / poblacion;

export type AreaRef = { division: Division; id: string };
export const areaOf = (data: National, { division, id }: AreaRef) => data.areas[division]?.find((area) => area.id === id);
/** The value of a place, or of the closest wider place that has one. The ranking compares areas of the same department. */
export function reading(data: National, indicador: string, places: AreaRef[], filters: { periodo?: string; medida?: Measure } = {}) {
  const indicator = data.indicadores.find((item) => item.id === indicador);
  if (!indicator) return;
  const medida: Measure = indicator.por ? filters.medida ?? "tasa" : "total";
  const periodo = indicator.periodos.find((item) => item.id === filters.periodo) ?? indicator.periodos[0];
  for (const place of places) {
    const { division } = place, areas = data.areas[division], values = indicator.valores[division]?.[periodo.id];
    const index = areas?.findIndex((area) => area.id === place.id) ?? -1;
    if (!areas || !values || index < 0) continue;
    const area = areas[index], valor = rate(indicator, medida, values[index], area.poblacion);
    // A wider place can still have the value.
    if (valor === null && place !== places.at(-1)) continue;
    const others = areas.flatMap((item, i) => {
      const value = division === "departamento" || item.departamento === area.departamento ? rate(indicator, medida, values[i], item.poblacion) : null;
      return value === null ? [] : [value];
    });
    return { indicador: indicator, area, division, periodo, medida, total: values[index], valor, de: others.length,
      puesto: valor === null ? null : 1 + others.filter((value) => value > valor).length,
      unidad: unitOf(data, indicator, medida), decimales: decimalsOf(indicator, medida) };
  }
}
export type Reading = NonNullable<ReturnType<typeof reading>>;

/** The total of the whole country, for what can be added up. */
export function countryReading(data: National, indicador: string, filters: { periodo?: string; medida?: Measure } = {}) {
  const indicator = data.indicadores.find((item) => item.id === indicador);
  if (!indicator?.por) return;
  const medida: Measure = filters.medida ?? "tasa", periodo = indicator.periodos.find((item) => item.id === filters.periodo) ?? indicator.periodos[0];
  const total = indicator.valores.departamento![periodo.id].reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const people = data.areas.departamento.reduce((sum, area) => sum + area.poblacion, 0);
  return { indicador: indicator, periodo, medida, total, valor: rate(indicator, medida, total, people), unidad: unitOf(data, indicator, medida), decimales: decimalsOf(indicator, medida) };
}

/** Full years of a series, from the earliest. The last twelve months and the year under way are left out. */
export function yearsOf(data: National, indicator: NationalIndicator, place?: AreaRef, count = 8) {
  const division = place?.division ?? "departamento", series = indicator.valores[division];
  if (!series) return [];
  const index = place ? data.areas[division]?.findIndex((area) => area.id === place.id) ?? -1 : -1;
  return indicator.periodos.filter((item) => /^\d{4}$/.test(item.id) && item.hasta.slice(5, 7) === "12").sort((a, b) => a.id.localeCompare(b.id)).slice(-count)
    .map(({ id }) => ({ id, valor: place ? series[id][index] ?? 0 : series[id].reduce<number>((sum, value) => sum + (value ?? 0), 0) }));
}

/** Most of the country has almost no planted forest. Classes of the same size would put 5 % and 70 % in one color. */
const forestCuts = [0, 1, 5, 15, 30];
/** Change of population: fell a lot, fell, about the same, grew, grew a lot. */
const changeCuts = [-100, -10, -2, 2, 10];
/** One map of the country. Unknown filters throw. A division the indicator lacks falls back to departments. */
export function nationalView(data: National, filters: NationalFilters = {}) {
  const indicator = data.indicadores.find((item) => item.id === (filters.indicador ?? data.indicadores[0].id));
  if (!indicator) throw new Error("Indicador desconocido");
  const wanted = filters.division ?? "departamento";
  const division: Division = indicator.valores[wanted] && data.areas[wanted] ? wanted : "departamento";
  const periodo = indicator.periodos.find((item) => item.id === (filters.periodo ?? indicator.periodos[0].id));
  if (!periodo) throw new Error("Período fuera de cobertura");
  const medida: Measure = indicator.por ? filters.medida ?? "tasa" : "total";
  const values = indicator.valores[division]![periodo.id];
  const all: NationalRow[] = data.areas[division]!.map(({ id, nombre, departamento, poblacion, padrones, centro }, i) => {
    const total = values[i];
    return { id, nombre, departamento, poblacion, total, valor: rate(indicator, medida, total, poblacion), puesto: null, ...(padrones !== undefined && { padrones, centro }) };
  });
  // Colors use the whole country, so two departments can be compared. The ranking stays inside the chosen one.
  const inside = filters.departamento && division !== "departamento" ? filters.departamento : null;
  const rows = all.filter((row) => !inside || row.departamento === inside).sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || a.nombre.localeCompare(b.nombre, "es-UY", { numeric: true }));
  const decimales = decimalsOf(indicator, medida);
  let place = 0;
  rows.forEach((row, i) => {
    if (row.valor === null) return;
    if (!i || rows[i - 1].valor !== row.valor) place = i + 1;
    row.puesto = place;
  });
  return { indicador: indicator, departamento: inside, division, medida, periodo, filas: rows, decimales,
    cortes: indicator.id === "cambio-poblacion" ? changeCuts : indicator.id === "bosque-plantado" ? forestCuts : division === "cuadro" ? parcelCuts(all) : cuts(all.flatMap((row) => row.valor === null ? [] : shownValue(row.valor, decimales))),
    unidad: unitOf(data, indicator, medida) };
}
export type NationalView = ReturnType<typeof nationalView>;

/** Classes use the value as it is written on screen, so a legend never contradicts a card. */
export const shownValue = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

/** Lower bounds of up to five classes with a similar number of areas. Many zeros get a class of their own. */
export function cuts(values: number[], classes = 5) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return [];
  const quantiles = (list: number[], count: number) => Array.from({ length: count }, (_, i) => list[Math.floor(i * list.length / count)]);
  const positive = sorted.filter((value) => value > 0);
  const zeros = sorted.length - positive.length;
  return [...new Set(positive.length && zeros >= sorted.length / classes ? [0, ...quantiles(positive, classes - 1)] : quantiles(sorted, classes))];
}
/** Lower bounds of five classes with a similar number of parcels. By squares, the many with a few parcels around the towns would leave a whole city in one color. */
function parcelCuts(rows: NationalRow[], classes = 5) {
  const sorted = rows.flatMap(({ valor, padrones }) => valor === null ? [] : [{ valor, padrones: padrones ?? 1 }]).sort((a, b) => a.valor - b.valor);
  const step = sorted.reduce((sum, { padrones }) => sum + padrones, 0) / classes, bounds: number[] = [];
  let seen = 0;
  for (const { valor, padrones } of sorted) {
    while (seen + padrones > bounds.length * step && bounds.length < classes) bounds.push(valor);
    seen += padrones;
  }
  return [...new Set(bounds)];
}
export const classOf = ({ cortes, decimales }: Pick<NationalView, "cortes" | "decimales">, value: number) =>
  cortes.filter((bound) => shownValue(value, decimales) >= bound).length - 1;

