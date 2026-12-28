import { normalizeName, type Dataset } from "./data";
import type { ProfileReport } from "./profiles";
import { localizeDataset } from "./spanish";

/** One type of police report or municipal request. `ultimo` is the last month that has any. */
export type ReportType = { id: string; nombre: string; grupo: string; detalle?: string; total: number; ultimo?: string; resumen: boolean };
export type ReportSource = "crime" | "sur";

/** The query of the list of types, and the address of the monthly counts of one. */
export const typesPath = (source: ReportSource) => `/api/denuncias?fuente=${source}`;
export const typePath = (id: string) => `/api/denuncias/${id}`;
export const isTypeId = (id: string | undefined): id is string => !!id && /^[a-z0-9-]+$/.test(id);

const crimeGroups: Record<string, string> = { robbery: "Rapiñas", theft: "Hurtos" };
/** The complete areas, next to their own types. */
const summaries: Record<string, string> = { waste: "Limpieza · total", robbery: "Rapiñas · total", theft: "Hurtos · total" };

export function reportTypes(atlas: Dataset, source: ReportSource): ReportType[] {
  const types = localizeDataset(atlas).layers.filter((layer) => layer.sourceId === source).map((layer): ReportType => {
    const months = Object.entries(atlas.values[layer.id]).map(([month, areas]) => [month, Object.values(areas).reduce((sum, n) => sum + n, 0)] as const);
    return {
      id: layer.id, nombre: summaries[layer.id] ?? layer.label, resumen: layer.scope === "summary",
      grupo: source === "crime" ? crimeGroups[layer.parentId ?? layer.id] ?? "Otros delitos" : layer.category!,
      detalle: layer.filters?.groupLabel, total: months.reduce((sum, [, n]) => sum + n, 0),
      ultimo: months.filter(([, n]) => n > 0).map(([month]) => month).sort().at(-1),
    };
  });
  // The source repeats some names, such as Varios. Only those need the group that the source gives them.
  const names = new Map<string, number>();
  const nameOf = (type: ReportType) => normalizeName(`${type.grupo} ${type.nombre}`);
  for (const type of types) names.set(nameOf(type), (names.get(nameOf(type)) ?? 0) + 1);
  return types.map(({ detalle, ...type }) => ({ ...type, ...(names.get(nameOf(type))! > 1 && { detalle }) }))
    .sort((a, b) => Number(b.resumen) - Number(a.resumen) || b.total - a.total);
}

/** The monthly counts of one type, with the shape that the maps read. */
export function reportOf(atlas: Dataset, id: string, areaIds: string[]): ProfileReport | undefined {
  const source = atlas.layers.find((layer) => layer.id === id)?.sourceId;
  if (source !== "crime" && source !== "sur") return;
  const type = reportTypes(atlas, source).find((item) => item.id === id)!;
  const periods = atlas.layers.find((layer) => layer.id === id)!.periods.toSorted();
  const months = atlas.values[id];
  return {
    id, source, label: type.nombre, group: type.grupo, subgroup: type.detalle ?? "", description: "", icon: source === "crime" ? "shield" : "services",
    unit: source === "crime" ? "denuncias" : "reclamos", periods,
    values: Object.fromEntries(areaIds.map((area) => [area, periods.map((month) => months[month]?.[area] ?? 0)])),
  };
}

const found = (report: ProfileReport, index: number) => Object.values(report.values).some((series) => series[index] > 0);
/** The month to open: the requested one if it has reports, or the last one that does. */
export function monthOf(report: ProfileReport, wanted?: string) {
  if (wanted && found(report, report.periods.indexOf(wanted))) return wanted;
  return report.periods.findLast((_, index) => found(report, index)) ?? report.periods.at(-1)!;
}
