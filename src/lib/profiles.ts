import type { SourceEntry } from "./explorer";
import { MONTHS, normalizeName } from "./data";
import { residentPopulation } from "./population";

export const profileDataPath = "/data/profiles.json";
export const cityLabel = "Montevideo · 62 barrios";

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
  source: string;
  unit: string;
  periods: string[];
  values: Record<string, number[]>;
};

export type ProfileSnapshot = Omit<ProfileReport, "periods" | "values"> & {
  date: string;
  values: Record<string, number>;
  total: number;
  unmatched: number | null;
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
    id: report.id, label: report.label, source: report.source, group: report.group, unit: report.unit, year,
    periods, count, previous, city, denominator, cityDenominator, rate, cityRate,
    change: changePercent(count, previous), differenceFromCity: changePercent(rate, cityRate), rows,
  };
}

export type ProfileSeries = ReturnType<typeof profileSeries>;

export function snapshotForArea(snapshot: ProfileSnapshot, area: string) {
  const { values, ...metadata } = snapshot;
  return { ...metadata, count: values[area] };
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

export function snapshotCsv(data: ProfileData, areas: ProfileArea[]) {
  const header = ["barrio_id", "barrio", "indicador", "fecha", "unidad", "conteo", "conteo_62_barrios", "puntos_sin_barrio", "fuente"];
  const rows = areas.flatMap((area) => data.snapshots.map((item) => [
    area.id, area.name, item.id, item.date, item.unit, item.values[area.id], item.total, item.unmatched,
    data.sources.find((source) => source.id === item.source)?.url,
  ]));
  return csvDownload([header, ...rows]);
}

function csvDownload(rows: (string | number | null | undefined)[][]) {
  return "data:text/csv;charset=utf-8," + encodeURIComponent(rows
    .map((row) => row.map((field) => `"${String(field ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n"));
}
