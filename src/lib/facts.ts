import { MONTHS } from "./data";

export const decimal = new Intl.NumberFormat("es-UY", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

export const correlation = (rho: number | null) =>
  rho === null ? "No calculable" : decimal.format(rho);
export const signedCorrelation = (rho: number) =>
  `${rho >= 0.005 ? "+" : ""}${correlation(rho)}`;

export function describeStrength(rho: number) {
  const magnitude = Math.abs(rho);
  if (magnitude < 0.2) return "Casi sin tendencia";
  const strength =
    magnitude < 0.5 ? "Leve" : magnitude < 0.8 ? "Moderada" : "Marcada";
  return `${strength} · ${rho > 0 ? "mismo sentido" : "sentido opuesto"}`;
}

export const factPath = "/data/facts.json";
export const factTopics = { todos: "Todos", servicios: "Servicios urbanos", seguridad: "Seguridad", noche: "Alumbrado de noche" };
export type FactTopic = keyof typeof factTopics;

type Source = {
  name: string;
  url: string;
  observedFrom: string;
  observedThrough: string;
  diagnostics: Record<string, number>;
};
type Metric = {
  id: string;
  label: string;
  source: string;
  filters: Record<string, string>;
};
type SpatialComparison = {
  rho: number | null;
  rawRho: number | null;
  periods: string[];
  counts: [string, number, number, number][];
};
export type Comparison = {
  id: string;
  category: string;
  question: string;
  hypothesis: { cross: string; monthly?: string };
  purpose: string;
  note: string;
  layers: [Metric, Metric];
  cross: SpatialComparison & { previous?: SpatialComparison };
  securityMap?: string;
  allHours?: SpatialComparison;
  monthly?: {
    periods: string[];
    series: Record<
      string,
      { rho: number | null; counts: [number, number, number, number][] }
    >;
  };
};
export type Release = {
  methodVersion: number;
  dataUpdatedAt: string;
  sources: Record<string, Source>;
  neighborhoods: Record<string, string>;
  boundaries: string;
  census: string;
  inputs: { file: string; sha256: string }[];
  comparisons: Comparison[];
};
export type Observation = {
  label: string;
  x: number;
  y: number;
  raw: [string, ...number[]];
};

export function filterFacts(release: Release, topic: FactTopic, scope: string) {
  return release.comparisons.filter(item => {
    if (scope !== "comparar" && !item.monthly) return false;
    if (topic === "noche") return item.layers.some(layer => layer.filters.franja === "noche");
    if (topic === "seguridad") return item.layers.some(layer => layer.source === "crime");
    if (topic === "servicios") return item.layers.every(layer => layer.source === "sur");
    return true;
  });
}

// Keep the chart, CSV and MCP on the same observations and axis order.
export function factView(item: Comparison, release: Release, scope: string, previous = false) {
  if (scope === "comparar") {
    const spatial = previous ? item.cross.previous : item.cross;
    if (!spatial) throw new Error("Esta comparación no tiene período anterior.");
    const observations: Observation[] = spatial.counts.map(([id, pop, a, b]) => ({
      label: release.neighborhoods[id], x: a * 1000 / pop, y: b * 1000 / pop,
      raw: [id, pop, a, b],
    }));
    return { hypothesis: item.hypothesis.cross, allHours: item.allHours,
      rho: spatial.rho, rawRho: spatial.rawRho, periods: spatial.periods,
      unit: "registros por 1.000 hab.", observations };
  }
  const series = item.monthly?.series[scope];
  if (!item.monthly || !series || !item.hypothesis.monthly) throw new Error("Sin serie mensual para esta comparación.");
  const { periods } = item.monthly;
  const observations: Observation[] = series.counts.map(([a, a0, b, b0], i) => ({
    label: MONTHS[Number(periods[i].slice(5)) - 1] + " " + periods[i].slice(0, 4),
    x: a - a0, y: b - b0, raw: [periods[i], a, a0, b, b0],
  }));
  return { hypothesis: item.hypothesis.monthly, rho: series.rho, periods, unit: "cambio interanual de registros", observations };
}
