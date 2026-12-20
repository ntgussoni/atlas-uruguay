import type { SourceEntry } from "./explorer";
import type { DatasetIconName } from "./dataset-icons";
import { MONTHS, normalizeName } from "./data";
import { residentPopulation } from "./population";

export const profileDataPath = "/data/profiles.json";
export const cityLabel = "Montevideo · 62 barrios";

export const profileTopics = [
  { id: "seguridad", label: "Seguridad", group: "Seguridad", icon: "shield", highlight: "robbery",
    description: "Rapiñas, hurtos, lesiones y violencia doméstica registradas por la Policía, más ubicaciones de comisarías y bomberos.",
    note: "Los desgloses de rapiñas y hurtos están incluidos en sus respectivos totales. La tasa divide las denuncias por los residentes de referencia, aunque entre los registros puede haber personas que estaban de paso." },
  { id: "servicios", label: "Servicios urbanos", group: "Servicios urbanos", icon: "services", highlight: "lighting",
    description: "Reclamos por residuos, baches, alumbrado y desagües, más los inventarios de contenedores y reciclaje.",
    note: "Cada cifra mensual cuenta ingresos al sistema de reclamos. Un mismo problema físico puede generar más de un registro. Los inventarios describen las ubicaciones publicadas en su fecha de referencia." },
  { id: "transporte", label: "Transporte", group: "Transporte", icon: "bus", highlight: "bus-stops",
    description: "Paradas, líneas y reclamos del servicio de ómnibus, además de puntos de carga para vehículos eléctricos.",
    note: "Cada línea cuenta una vez por barrio si tiene una parada STM identificada. El mapa del MIEM cubre parte de la red de UTE. Cada ubicación cuenta una vez aunque tenga varios conectores. El desglose indica cuáles son exclusivas para taxis." },
  { id: "ambiente", label: "Espacios y ambiente", group: "Ambiente", icon: "tree", highlight: "public-spaces",
    description: "Plazas, plazoletas, espacios libres y playas registrados por la Intendencia, además de reclamos de arbolado.",
    note: "Un espacio se ubica mediante un punto dentro de su polígono. El desglose cuenta registros por tipo. Los pluviómetros corresponden a estaciones con una lectura validada en el corte publicado." },
  { id: "salud", label: "Salud pública", group: "Salud", icon: "health", highlight: "health-centers",
    description: "Ubicaciones de la red ASSE, con un desglose por policlínicas, centros de salud, hospitales y otros tipos.",
    note: "La fuente es el inventario georreferenciado de ASSE. Dos unidades asistenciales pueden compartir predio. Para ubicación y tipo de atención, consultá el registro de la fuente." },
  { id: "educacion", label: "Educación y cuidados", group: "Educación", icon: "school", highlight: "schools",
    description: "Escuelas y jardines, liceos, sedes y anexos de UTU, formación docente de ANEP y centros CAIF.",
    note: "Los conteos representan locales de ANEP y centros CAIF del inventario SIG MIDES publicado por el MVOT. UTU conserva cada sede y anexo; varios registros pueden compartir dirección. Cada inventario conserva su fecha de referencia. No son cifras de matrícula ni de cupos disponibles." },
  { id: "poblacion", label: "Población y territorio", group: "Población", icon: "people", highlight: "census-2023",
    description: "Residentes en los censos de 2011 y 2023, superficie del barrio y densidad poblacional.",
    note: "La densidad divide los residentes ponderados del Censo 2023 por los kilómetros cuadrados del polígono de barrio publicado. El cambio entre censos usa los valores publicados para ambos años." },
] as const satisfies readonly { id: string; label: string; group: string; icon: DatasetIconName; highlight: string; description: string; note: string }[];

export type ProfileArea = {
  id: string;
  slug: string;
  name: string;
  areaM2: number;
  neighbors: { id: string; sharedMetres: number }[];
};

export type ProfileReport = {
  id: string;
  label: string;
  group: string;
  subgroup: string;
  description: string;
  icon: DatasetIconName;
  source: string;
  unit: string;
  periods: string[];
  values: Record<string, number[]>;
};

export type ProfileSnapshot = Pick<ProfileReport, "id" | "label" | "group" | "source" | "unit"> & {
  date: string;
  values: Record<string, number>;
  total: number;
  unmatched: number | null;
  breakdown: { key: string; label: string; values: Record<string, number>; total: number }[];
};

export type ProfileData = {
  version: number;
  generatedAt: string;
  areas: ProfileArea[];
  reports: ProfileReport[];
  snapshots: ProfileSnapshot[];
  census: Record<string, Record<string, number>>;
  sources: SourceEntry[];
  boundaryMinimumMetres: number;
  inputs: { file: string; sha256: string }[];
};

export function topicIncludes(topic: (typeof profileTopics)[number], group: string) {
  return group === topic.group || (topic.id === "educacion" && group === "Cuidados");
}

export function availableProfileTopics(data: ProfileData) {
  return profileTopics.filter((topic) => topic.id === "poblacion" ||
    [...data.reports, ...data.snapshots].some((item) => topicIncludes(topic, item.group)));
}

export function profileArea(data: ProfileData, query: string) {
  const name = normalizeName(query);
  return data.areas.find((area) => area.id === query || area.slug === query || normalizeName(area.name) === name);
}

export function profileYears(data: ProfileData) {
  return [...new Set(data.reports.flatMap((report) => report.periods.map((month) => Number(month.slice(0, 4)))))].sort((a, b) => b - a);
}

export function profileYear(data: ProfileData, requested?: string | number) {
  const years = profileYears(data);
  if (requested !== undefined && years.includes(Number(requested))) return Number(requested);
  return years.find((year) => data.reports.every((item) => item.periods.filter((month) => month.startsWith(`${year}-`)).length === 12)) ?? years[0];
}

function sumMonth(report: ProfileReport, index: number | undefined, areas: string[]) {
  if (index === undefined) return null;
  return areas.reduce((total, area) => total + report.values[area][index], 0);
}

const changePercent = (current: number | null, base: number | null) =>
  current !== null && base !== null && base > 0 ? (current - base) / base * 100 : null;
const ratePerThousand = (count: number | null, population: number | null) =>
  count !== null && population ? count / population * 1000 : null;

export function profileSeries(data: ProfileData, report: ProfileReport, year: number, areaIds: string[]) {
  const indexes = new Map(report.periods.map((month, index) => [month, index]));
  const allIds = data.areas.map((area) => area.id);
  const denominator = residentPopulation(year, areaIds, data.census);
  const cityDenominator = residentPopulation(year, allIds, data.census);
  const rows = MONTHS.map((_, i) => {
    const month = String(i + 1).padStart(2, "0");
    const period = `${year}-${month}`;
    const index = indexes.get(period);
    const count = sumMonth(report, index, areaIds);
    return { period, count, city: sumMonth(report, index, allIds),
      previous: count === null ? null : sumMonth(report, indexes.get(`${year - 1}-${month}`), areaIds) };
  });
  const covered = rows.filter((row) => row.count !== null);
  const periods = covered.map((row) => row.period);
  const count = covered.length ? covered.reduce((total, row) => total + row.count!, 0) : null;
  const city = covered.length ? covered.reduce((total, row) => total + row.city!, 0) : null;
  const previous = covered.length && covered.every((row) => row.previous !== null)
    ? covered.reduce((total, row) => total + row.previous!, 0) : null;
  const rate = ratePerThousand(count, denominator?.residents ?? null);
  const cityRate = ratePerThousand(city, cityDenominator?.residents ?? null);
  return {
    id: report.id, label: report.label, source: report.source, group: report.group, subgroup: report.subgroup,
    description: report.description, icon: report.icon, unit: report.unit, year,
    periods, count, previous, city, denominator, cityDenominator, rate, cityRate,
    change: changePercent(count, previous), differenceFromCity: changePercent(rate, cityRate), rows,
  };
}

export type ProfileSeries = ReturnType<typeof profileSeries>;

export function snapshotForArea(snapshot: ProfileSnapshot, area: string) {
  const { values, breakdown, ...metadata } = snapshot;
  return { ...metadata, count: values[area], breakdown: breakdown.map(({ key, label, values, total }) => ({ key, label, count: values[area], total })) };
}

export function profilePopulation(data: ProfileData, area?: ProfileArea) {
  const areas = area ? [area] : data.areas;
  const censo2011 = areas.reduce((total, item) => total + data.census[2011][item.id], 0);
  const censo2023 = areas.reduce((total, item) => total + data.census[2023][item.id], 0);
  const superficieKm2 = areas.reduce((total, item) => total + item.areaM2, 0) / 1_000_000;
  return { censo2011, censo2023, superficieKm2, densidad2023: censo2023 / superficieKm2,
    cambioPorcentual: changePercent(censo2023, censo2011) };
}

export function seriesCoverage(series: ProfileSeries) {
  const { periods, year } = series;
  if (periods.length === 12) return `Enero a diciembre de ${year}`;
  if (!periods.length) return `Sin datos para ${year}`;
  const first = Number(periods[0].slice(5)) - 1;
  const last = Number(periods.at(-1)!.slice(5)) - 1;
  const format = (index: number) => MONTHS[index];
  if (periods.length === 1) return `${format(first)} de ${year} · 1 mes`;
  if (last - first + 1 === periods.length) return `${format(first)} a ${format(last)} de ${year} · ${periods.length} meses`;
  return `${periods.length} meses con datos en ${year}`;
}

export function profileCsv(seriesByArea: { area: ProfileArea; series: ProfileSeries[] }[], sources: SourceEntry[]) {
  const header = ["barrio_id", "barrio", "indicador", "unidad", "mes", "conteo", "conteo_mismo_mes_anterior",
    "conteo_62_barrios", "denominador_barrio", "denominador_62_barrios", "base_poblacional", "fuente"];
  const rows = seriesByArea.flatMap(({ area, series }) => series.flatMap((item) => item.rows.map((row) => [
    area.id, area.name, item.id, item.unit, row.period, row.count, row.previous, row.city,
    item.denominator?.residents, item.cityDenominator?.residents, item.denominator?.basis, sources.find((source) => source.id === item.source)?.url,
  ])));
  return csvDownload([header, ...rows]);
}

export function snapshotCsv(data: ProfileData, areas: ProfileArea[], snapshots = data.snapshots) {
  const header = ["barrio_id", "barrio", "indicador", "categoria_original", "fecha", "unidad", "conteo", "conteo_62_barrios", "puntos_sin_barrio", "fuente"];
  const rows = areas.flatMap((area) => snapshots.flatMap((item) => {
    const source = data.sources.find((entry) => entry.id === item.source)?.url;
    const base = [area.id, area.name, item.id];
    const total = [...base, "", item.date, item.unit, item.values[area.id], item.total, item.unmatched, source];
    return [total, ...item.breakdown.map((part) => [...base, part.key, item.date, item.unit, part.values[area.id], part.total, null, source])];
  }));
  return csvDownload([header, ...rows]);
}

function csvDownload(rows: (string | number | null | undefined)[][]) {
  return "data:text/csv;charset=utf-8," + encodeURIComponent(rows
    .map((row) => row.map((field) => `"${String(field ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n"));
}
