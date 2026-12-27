import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import type { DatasetIconName } from "./dataset-icons";

export const nationalPath = "/data/pais/mapa.json";
export const divisions = ["departamento", "seccional"] as const;
export const measures = ["tasa", "total"] as const;
export type Division = typeof divisions[number];
export type Measure = typeof measures[number];
export const divisionNames: Record<Division, { plural: string; archivo: string }> = {
  departamento: { plural: "departamentos", archivo: "/data/pais/departamentos.geojson" },
  seccional: { plural: "seccionales", archivo: "/data/pais/seccionales.geojson" },
};
/** Fewer residents than this make a rate jump with a single case. */
export const minResidents = 500;

export type NationalArea = { id: string; nombre: string; departamento: string; km2: number; poblacion: number };
type Period = { id: string; desde: string; hasta: string };
export type NationalIndicator = {
  id: string; tema: string; fuente: string; etiqueta: string; unidad: string; por: number | null; nota: string | null;
  periodos: Period[]; valores: Partial<Record<Division, Record<string, (number | null)[]>>>;
};
export type PlaceLayer = {
  id: string; grupo: string; etiqueta: string; icono: DatasetIconName; color: string; fuente: string; total: number;
  sinUbicacion: number; sinDepartamento: number; sinSeccional: number; archivo: string; nota: string | null;
};
export type National = {
  version: number; generatedAt: string; release: string; temas: Record<string, string>; por: Record<string, string>;
  areas: Record<Division, NationalArea[]>;
  calidad: { denunciasSinSeccional: number; poblacionRepartida: number; poblacionSinSeccional: number };
  indicadores: NationalIndicator[]; lugares: PlaceLayer[];
  fuentes: { id: string; titulo: string; organismo: string; url: string; licencia: string; limites: string | null; revisado: string; actualizado: string }[];
};
export type NationalShapes = FeatureCollection<Polygon | MultiPolygon, { id: string; name: string; department: string; km2: number; center: [number, number] }>;
export type NationalPlaces = FeatureCollection<Point | Polygon | MultiPolygon, {
  id: string; title: string; detail: string; center: [number, number]; departamento: string | null; seccional: string | null;
}>;
export type NationalFilters = { indicador?: string; division?: Division; medida?: Measure; periodo?: string };
export type NationalRow = { id: string; nombre: string; departamento: string; poblacion: number; total: number | null; valor: number | null; puesto: number | null };

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
const monthName = (value: string) => `${MONTHS[Number(value.slice(5, 7)) - 1]} de ${value.slice(0, 4)}`;
export function periodName({ id, desde, hasta }: Period) {
  if (id === "12m") return `Últimos 12 meses, hasta ${monthName(hasta)}`;
  return id === "actual" ? /^\d{4}-\d{2}/.test(hasta) ? `Consultado en ${monthName(hasta)}` : hasta : id;
}

/** One map of the country. Unknown filters throw. A division the indicator lacks falls back to departments. */
export function nationalView(data: National, filters: NationalFilters = {}) {
  const indicator = data.indicadores.find((item) => item.id === (filters.indicador ?? data.indicadores[0].id));
  if (!indicator) throw new Error("Indicador desconocido");
  const wanted = filters.division ?? "departamento";
  const division: Division = indicator.valores[wanted] ? wanted : "departamento";
  const periodo = indicator.periodos.find((item) => item.id === (filters.periodo ?? indicator.periodos[0].id));
  if (!periodo) throw new Error("Período fuera de cobertura");
  const medida: Measure = indicator.por ? filters.medida ?? "tasa" : "total";
  const values = indicator.valores[division]![periodo.id];
  const rows: NationalRow[] = data.areas[division].map(({ id, nombre, departamento, poblacion }, i) => {
    const total = values[i];
    const valor = medida === "total" || total === null ? total
      : poblacion < minResidents ? null : total * indicator.por! / poblacion;
    return { id, nombre, departamento, poblacion, total, valor, puesto: null };
  }).sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || a.nombre.localeCompare(b.nombre, "es-UY", { numeric: true }));
  const decimales = medida === "tasa" || indicator.unidad.startsWith("%") || indicator.id === "densidad" ? 1 : 0;
  let place = 0;
  rows.forEach((row, i) => {
    if (row.valor === null) return;
    if (!i || rows[i - 1].valor !== row.valor) place = i + 1;
    row.puesto = place;
  });
  return { indicador: indicator, division, medida, periodo, filas: rows, decimales,
    cortes: cuts(rows.flatMap((row) => row.valor === null ? [] : shownValue(row.valor, decimales))),
    unidad: medida === "tasa" ? `${indicator.unidad} ${data.por[String(indicator.por)]}` : indicator.unidad };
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
export const classOf = ({ cortes, decimales }: Pick<NationalView, "cortes" | "decimales">, value: number) =>
  cortes.filter((bound) => shownValue(value, decimales) >= bound).length - 1;

/** The same crime in the neighborhood map of Montevideo. */
const neighborhoodLayers: Record<string, string> = { hurtos: "theft", rapinas: "robbery", lesiones: "injuries", "violencia-domestica": "domestic-violence" };
export function neighborhoodUrl({ indicador, periodo }: NationalView) {
  const layer = neighborhoodLayers[indicador.id];
  if (!layer) return indicador.id === "poblacion" ? "/calor?mapa=poblacion" : "/";
  return `/?layers=${layer}:1&year=${periodo.hasta.slice(0, 4)}`;
}
