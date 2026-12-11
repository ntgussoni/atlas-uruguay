import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";

export type NeighborhoodProperties = { id: string; name: string; center: [number, number] };
export type Neighborhoods = FeatureCollection<Polygon | MultiPolygon, NeighborhoodProperties>;
export type Layer = { id: string; label: string; subtitle: string; sourceId: string; color: string; periods: string[]; unit: string; category?: string; parentId?: string | null; completeCoverage?: boolean; scope?: string; snapshotTotal?: number; recordedFrom?: string; filters?: Record<string, string> };
export type Source = { id: string; name: string; url: string; frequency: string; description: string; license: string; observedFrom: string; observedThrough: string; periods: string[]; diagnostics?: Record<string, number> };
export type Values = Record<string, Record<string, Record<string, number>>>;
export type ContextOverlay = { id: string; label: string; url: string; count: number; description: string; sourceUrl: string; observedAt: string; fetchedAt: string; color: string };
export type ContextPoints = FeatureCollection<Point, { title: string; detail: string; color: string }>;
export type Dataset = {
  version: number; generatedAt: string; geography: string; layers: Layer[]; sources: Source[]; values: Values; openValues?: Values;
  overlays?: ContextOverlay[];
  boundaries: { name: string; url: string; license: string };
};
export type LayerSetting = { enabled: boolean; weight: number };
export type Settings = Record<string, LayerSetting>;
export type Area = { id: string; name: string; center: [number, number]; score: number | null; total: number; counts: Record<string, number | null>; coverage: number };

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const formatCount = (value: number) => new Intl.NumberFormat("en-US").format(value);
export const normalizeName = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

export function defaultSettings(layers: Layer[]): Settings {
  return Object.fromEntries(layers.map((layer) => [layer.id, { enabled: ["theft", "waste", "lighting"].includes(layer.id), weight: 1 }]));
}

export function sharedPeriods(layers: Layer[], settings: Settings, year: string, month = "all") {
  const active = layers.filter((layer) => settings[layer.id]?.enabled && settings[layer.id].weight > 0);
  if (!active.length) return [];
  return active[0].periods.filter((period) => period.startsWith(`${year}-`) && (month === "all" || period.endsWith(`-${month}`)) && active.every((layer) => layer.periods.includes(period))).sort();
}

export function periodLabel(periods: string[], year: string) {
  if (!periods.length) return `No shared dates in ${year}`;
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
  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  row.push(cell.trim());
  if (row.some(Boolean)) result.push(row);
  return result;
}

export function importLayer(text: string, title: string, geo: Neighborhoods, id: string): { layer: Layer; values: Values[string] } {
  if (!title.trim() || title.trim().length > 40) throw new Error("Use a layer name between 1 and 40 characters.");
  const [header, ...rows] = parseCSV(text);
  if (!header || !["neighborhood", "date", "value"].every((field) => header.includes(field))) throw new Error("The CSV needs neighborhood,date,value columns.");
  if (!rows.length) throw new Error("The CSV has no data rows.");
  const names = new Map(geo.features.map((feature) => [normalizeName(feature.properties.name), feature.properties.id]));
  const ids = new Set(geo.features.map((feature) => feature.properties.id));
  const values: Values[string] = {};
  for (let i = 0; i < rows.length; i++) {
    const name = rows[i][header.indexOf("neighborhood")] ?? "";
    const neighborhood = names.get(normalizeName(name)) ?? (ids.has(name) ? name : undefined);
    const rawDate = rows[i][header.indexOf("date")] ?? "";
    const rawValue = rows[i][header.indexOf("value")] ?? "";
    const value = Number(rawValue);
    if (!neighborhood) throw new Error(`Row ${i + 2}: unknown neighborhood “${name}”. Use an INE neighborhood name or ID.`);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawDate)) throw new Error(`Row ${i + 2}: date must use YYYY-MM.`);
    if (!rawValue || !Number.isFinite(value) || value < 0) throw new Error(`Row ${i + 2}: value must be a nonnegative number.`);
    values[rawDate] ??= {};
    values[rawDate][neighborhood] = (values[rawDate][neighborhood] ?? 0) + value;
  }
  return { layer: { id, label: title.trim(), subtitle: "Your CSV · this session only", sourceId: "local", color: "#458bb4", periods: Object.keys(values).sort(), unit: "units" }, values };
}
