export type ParcelManifest = {
  url: string;
  lookupBase: string;
  prefixes: string[];
  count: number;
  uniquePadrones: number;
  minZoom: number;
  bounds: [number, number, number, number];
  sourceUrl: string;
  sourceRevision: string | null;
  fetchedAt: string;
  license: string;
  attribution: string;
};
export type ParcelSelection = {
  padron: string;
  areatot?: number;
  areacat?: number;
  ph?: number;
  carpeta_ph?: number;
  multiple?: boolean;
};
export type ParcelTarget = {
  selection: ParcelSelection;
  bounds: [number, number, number, number];
};
export type ParcelLookup = Record<
  string,
  [
    ParcelTarget["bounds"],
    [number | null, number | null, number | null, number | null] | null,
  ]
>;

export type CadastralValues = [
  land: number,
  improvements: number,
  total: number,
];
export type ValuationManifest = {
  period: string;
  count: number;
  eligible: number;
  prefixes: string[];
  lookupBase: string;
  sourceUrl: string;
  attribution: string;
};
export type ValuationShard = {
  period: string;
  values: Record<string, CadastralValues>;
};

export function parcelNumber(query: string): string | null {
  const match = query.trim().match(/^(?:padr[oó]n\s*#?\s*)?(\d{1,9})$/i);
  return match ? String(Number(match[1])) : null;
}
