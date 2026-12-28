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


export const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
export const formatCount = (value: number) => new Intl.NumberFormat("es-UY").format(value);


export const normalizeName = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();


