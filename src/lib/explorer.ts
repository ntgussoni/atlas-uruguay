export type SourceEntry = {
  id: string;
  title: string;
  group: string;
  publisher: string;
  url: string;
  license: string | null;
  reuseTerms?: string;
  resourceUrl?: string;
  fetchedAt?: string;
  sha256?: string;
  description: string;
  /** Technical hint: the MCP tool call that returns this source. */
  mcp?: string;
  file: string | null;
  from: string | null;
  date: string | null;
};

type Snapshot = {
  version: number;
  generatedAt: string;
  inputs: { file: string; sha256: string }[];
};

export type SourceCatalog = Snapshot & { sources: SourceEntry[] };

export type GraphNeighborhood = {
  id: string;
  name: string;
  assets: Record<string, number>;
  reports: Record<string, number>;
};

export type GraphRoute = { id: string; name?: string; stops: Record<string, string[]> };

export type AtlasGraph = Snapshot & {
  neighborhoods: GraphNeighborhood[];
  inventories: { id: string; label: string; date: string; count: number; unmatched: number; categories: Record<string, Record<string, number>> }[];
  indicators: { id: string; label: string; source: string; periods: string[] }[];
  routes: GraphRoute[];
};

export const compareNames = new Intl.Collator("es-UY", { numeric: true }).compare;

export function routesAt(graph: AtlasGraph, area: string) {
  return graph.routes.flatMap((route) => route.stops[area] ? [{ id: route.id, stops: route.stops[area] }] : []);
}
