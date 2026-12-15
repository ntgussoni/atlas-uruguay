import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import type { DatasetIconName } from "./dataset-icons";

export type NeighborhoodProperties = { id: string; name: string; center: [number, number] };
export type Neighborhoods = FeatureCollection<Polygon | MultiPolygon, NeighborhoodProperties>;
export type Layer = { id: string; label: string; subtitle: string; description?: string; sourceId: string; color: string; periods: string[]; unit: string; category?: string; parentId?: string | null; completeCoverage?: boolean; scope?: string; snapshotTotal?: number; recordedFrom?: string; filters?: Record<string, string> };
export type Source = { id: string; name: string; url: string; frequency: string; description: string; license: string; observedFrom: string; observedThrough: string; periods: string[]; diagnostics?: Record<string, number> };
export type Values = Record<string, Record<string, Record<string, number>>>;
export type ContextOverlay = { id: string; label: string; url: string; count: number; description: string; sourceUrl: string; observedAt: string; fetchedAt: string; color: string; publisher?: string; license?: string | null; reuseTerms?: string; resourceUrl?: string };
export type ContextPoints = FeatureCollection<Point, { title: string; detail: string; color: string; icon?: DatasetIconName; marker?: string }>;
export type Dataset = {
  version: number; generatedAt: string; geography: string; layers: Layer[]; sources: Source[]; values: Values; openValues?: Values;
  overlays?: ContextOverlay[];
  boundaries: { name: string; url: string; license: string };
};
export type LayerSetting = { enabled: boolean; weight: number };
export type Settings = Record<string, LayerSetting>;
export type Area = { id: string; name: string; center: [number, number]; score: number | null; total: number; counts: Record<string, number | null>; coverage: number };

export const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
export const formatCount = (value: number) => new Intl.NumberFormat("es-UY").format(value);
const singularUnits: Record<string, string> = { denuncias: "denuncia", reclamos: "reclamo", unidades: "unidad" };
export const countUnit = (unit: string, value: number) => value === 1 ? (singularUnits[unit] ?? unit) : unit;
export const normalizeName = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

export function defaultSettings(layers: Layer[]): Settings {
  return Object.fromEntries(layers.map((layer) => [layer.id, { enabled: layer.id === "waste", weight: 1 }]));
}

export function sharedPeriods(layers: Layer[], settings: Settings, year: string, month = "all") {
  const active = layers.filter((layer) => settings[layer.id]?.enabled && settings[layer.id].weight > 0);
  if (!active.length) return [];
  return active[0].periods.filter((period) => period.startsWith(`${year}-`) && (month === "all" || period.endsWith(`-${month}`)) && active.every((layer) => layer.periods.includes(period))).sort();
}

export function periodLabel(periods: string[], year: string) {
  if (!periods.length) return `Sin fechas en común en ${year}`;
  const months = periods.map((p) => MONTHS[Number(p.slice(5)) - 1]);
  if (months.length === 1) return `${months[0]} ${year}`;
  const continuous = periods.every((p, index) => !index || Number(p.slice(5)) === Number(periods[index - 1].slice(5)) + 1);
  return continuous ? `${months[0]}–${months[months.length - 1]} ${year}` : `${months.join(", ")} ${year}`;
}

export function activateLayer(layers: Layer[], settings: Settings, id: string, enabled: boolean): Settings {
  const result = { ...settings, [id]: { weight: settings[id]?.weight ?? 1, enabled } };
  if (!enabled) return result;
  const parents = new Map(layers.map((layer) => [layer.id, layer.parentId]));
  function isAncestor(ancestor: string, child: string) {
    const seen = new Set<string>();
    let parent = parents.get(child);
    while (parent && !seen.has(parent)) { if (parent === ancestor) return true; seen.add(parent); parent = parents.get(parent); }
    return false;
  }
  for (const layer of layers) if (layer.id !== id && (isAncestor(id, layer.id) || isAncestor(layer.id, id))) result[layer.id] = { weight: result[layer.id]?.weight ?? 1, enabled: false };
  return result;
}

export function aggregate(dataset: Dataset, geo: Neighborhoods, settings: Settings, periods: string[], status: "all" | "open" = "all"): Area[] {
  const active = dataset.layers.filter((layer) => settings[layer.id]?.enabled && settings[layer.id].weight > 0);
  const areas = geo.features.map(({ properties }) => {
    const counts: Record<string, number | null> = {};
    for (const layer of active) {
      const sourceValues = status === "open" && layer.sourceId === "sur" ? dataset.openValues : dataset.values;
      const observations = periods.map((period) => {
        const value = sourceValues?.[layer.id]?.[period]?.[properties.id];
        return value ?? (layer.completeCoverage && layer.periods.includes(period) && sourceValues?.[layer.id] ? 0 : undefined);
      });
      counts[layer.id] = observations.length && observations.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0) ? observations.reduce<number>((sum, v) => sum + (v ?? 0), 0) : null;
    }
    return { ...properties, counts, score: null as number | null, total: Object.values(counts).reduce<number>((sum, value) => sum + (value ?? 0), 0), coverage: Object.values(counts).filter((value) => value !== null).length };
  });
  const maxima = Object.fromEntries(active.map((layer) => [layer.id, Math.max(0, ...areas.map((area) => area.counts[layer.id] ?? 0))]));
  const totalWeight = active.reduce((sum, layer) => sum + settings[layer.id].weight, 0);
  for (const area of areas) {
    if (!active.length || !periods.length || area.coverage !== active.length) continue;
    area.score = active.reduce((sum, layer) => sum + (maxima[layer.id] ? area.counts[layer.id]! / maxima[layer.id] : 0) * settings[layer.id].weight, 0) / totalWeight * 100;
  }
  return areas;
}

// Small RFC-4180 parser, shared by browser imports and tests. No network upload.
export function parseCSV(text: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ",") { row.push(cell.trim()); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(Boolean)) result.push(row);
      row = []; cell = "";
    } else cell += char;
  }
  if (quoted) throw new Error("The El CSV contiene un campo con comillas sin cerrar.");
  row.push(cell.trim());
  if (row.some(Boolean)) result.push(row);
  return result;
}

export function importLayer(text: string, title: string, geo: Neighborhoods, id: string): { layer: Layer; values: Values[string] } {
  if (!title.trim() || title.trim().length > 40) throw new Error("Ingresá un nombre de capa de 1 a 40 caracteres.");
  const [header, ...rows] = parseCSV(text);
  const column = (es: string, en: string) => header?.includes(es) ? header.indexOf(es) : header?.indexOf(en) ?? -1;
  const neighborhoodColumn = column("barrio", "neighborhood");
  const dateColumn = column("fecha", "date");
  const valueColumn = column("valor", "value");
  if ([neighborhoodColumn, dateColumn, valueColumn].includes(-1)) throw new Error("El CSV debe tener las columnas barrio, fecha y valor.");
  if (!rows.length) throw new Error("El CSV no tiene filas de datos.");
  const names = new Map(geo.features.map((feature) => [normalizeName(feature.properties.name), feature.properties.id]));
  const ids = new Set(geo.features.map((feature) => feature.properties.id));
  const values: Values[string] = {};
  for (let i = 0; i < rows.length; i++) {
    const name = rows[i][neighborhoodColumn] ?? "";
    const neighborhood = names.get(normalizeName(name)) ?? (ids.has(name) ? name : undefined);
    const rawDate = rows[i][dateColumn] ?? "";
    const rawValue = rows[i][valueColumn] ?? "";
    const value = Number(rawValue);
    if (!neighborhood) throw new Error(`Fila ${i + 2}: barrio desconocido «${name}». Usá un nombre o código del INE.`);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawDate)) throw new Error(`Fila ${i + 2}: la fecha debe tener formato AAAA-MM.`);
    if (!rawValue || !Number.isFinite(value) || value < 0) throw new Error(`Fila ${i + 2}: el valor debe ser un número no negativo.`);
    values[rawDate] ??= {};
    values[rawDate][neighborhood] = (values[rawDate][neighborhood] ?? 0) + value;
  }
  return { layer: { id, label: title.trim(), subtitle: "Tu CSV · solo en esta sesión", sourceId: "local", color: "#458bb4", periods: Object.keys(values).sort(), unit: "unidades" }, values };
}
