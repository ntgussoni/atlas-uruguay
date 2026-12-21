import type { ContextPoints } from "./data";
import type { FeatureCollection, LineString, Polygon } from "geojson";

export const transitApiDocs = "https://api.montevideo.gub.uy/apidocs/publictransport";
export const maxBusAgeMs = 5 * 60 * 1000;
export type LiveBus = ContextPoints["features"][number] & {
  properties: { line: string; timestamp: string; destination: string };
};
export type LiveBuses = Omit<ContextPoints, "features"> & {
  features: LiveBus[];
  fetchedAt: string;
  rejected: number;
};
export type TransitRoutes = FeatureCollection<LineString, { lines: string[]; routeIds: string[] }> & {
  compiledAt?: string;
  feed?: { publisher?: string; version?: string; validFrom?: string; validThrough?: string };
};

export const transitModes = ["recorridos", "corredores", "frecuencia", "envivo"] as const;
export type TransitMode = typeof transitModes[number];
export const transitColors = ["#1261ae", "#e04e39", "#15803d", "#8e45ad", "#aa6800"];
export const transitDensityColors = ["#cedcdf", "#9acdc4", "#5eacaa", "#237d91", "#24517e", "#37276d"];
export const transitDensityThresholds = [1, 3, 6, 12, 24];
export type TransitSelection = { line: string; color: string; visible: boolean; variant: number | null };
export type GtfsStop = { id: string; name: string; coordinates: [number, number] };
export type TransitVariant = {
  routeId: string; name: string; direction: string; destination: string;
  originIds: string[]; terminalIds: string[]; stopIds: string[]; shapeIds: string[]; departures: number[];
};
export type TransitLine = { line: string; variants: TransitVariant[]; stopIds: string[]; departures: number[] };
type GtfsMetadata = { sourceUrl: string; compiledAt: string; sha256: string; feed: TransitRoutes["feed"]; description: string };
export type GtfsManifest = GtfsMetadata & { routes: { id: string; line: string; name: string }[]; stops: GtfsStop[] };
export type TransitLineDetails = GtfsMetadata & { lines: TransitLine[] };
export type TransitCorridors = GtfsMetadata & FeatureCollection<Polygon, { lines: string[]; count: number }>;
export type TransitFrequency = GtfsMetadata & { stops: (GtfsStop & { departures: number[] })[] };
export type TransitMapHit = { lines: string[]; cellId?: string; count?: number; stopId?: string; stop?: string; departures?: number; bus?: { title: string; detail: string } };

export function newTransitSelection(line: string, selections: TransitSelection[]): TransitSelection | undefined {
  const color = transitColors.find((candidate) => !selections.some((selection) => selection.color === candidate));
  const normalized = normalizeBusLine(line);
  if (!color || !normalized || selections.some((selection) => selection.line === normalized)) return;
  return { line: normalized, color, visible: true, variant: null };
}

export function transitSelectionLines(selections: TransitSelection[]) {
  return selections.filter((selection) => selection.visible).map((selection) => selection.line);
}

export function selectedRoutes(routes: TransitRoutes, selections: TransitSelection[], details: TransitLineDetails | null) {
  const visible = selections.filter((selection) => selection.visible);
  const lines = new Map(details?.lines.map((record) => [record.line, record]));
  return visible.flatMap((selection, index) => {
    const variant = selection.variant === null ? undefined : lines.get(selection.line)?.variants[selection.variant];
    const shapes = variant && new Set(variant.shapeIds);
    return routes.features.filter((feature) => hasBusLine(feature.properties.lines, selection.line) &&
      (!shapes || shapes.has(String(feature.id)))).map((feature) => {
      const coordinates = feature.geometry.coordinates;
      const first = coordinates[0], last = coordinates.at(-1)!;
      // Orient comparisons consistently so opposing GTFS shapes use the same offset.
      const reverse = first[0] > last[0] || (first[0] === last[0] && first[1] > last[1]);
      return { ...feature, id: `${selection.line}:${feature.id}`,
        geometry: { ...feature.geometry, coordinates: reverse ? [...coordinates].reverse() : coordinates },
        properties: { ...feature.properties, lines: [selection.line], color: selection.color,
          // Unique offset distances keep comparisons apart even when two shapes travel a shared segment in opposite directions.
          offset: index * 5 } };
    });
  });
}

export function selectedTransitStops(manifest: GtfsManifest | null, details: TransitLineDetails | null, selections: TransitSelection[]): BusStop[] {
  if (!manifest || !details) return [];
  const stopLines = new Map<string, TransitSelection[]>();
  const allLines = new Map<string, string[]>();
  const byLine = new Map(details.lines.map((record) => [record.line, record]));
  for (const record of details.lines) {
    for (const stopId of record.stopIds) {
      const values = allLines.get(stopId) ?? [];
      values.push(record.line);
      allLines.set(stopId, values);
    }
  }
  for (const selection of selections.filter((item) => item.visible)) {
    const record = byLine.get(selection.line);
    if (!record) continue;
    const variant = selection.variant === null ? undefined : record.variants[selection.variant];
    for (const stopId of variant?.stopIds ?? record.stopIds) {
      const values = stopLines.get(stopId) ?? [];
      values.push(selection);
      stopLines.set(stopId, values);
    }
  }
  return manifest.stops.flatMap((stop): BusStop[] => {
    const values = stopLines.get(stop.id);
    if (!values) return [];
    return [{ type: "Feature", id: `gtfs-stop:${stop.id}`, geometry: { type: "Point", coordinates: stop.coordinates },
      properties: { title: stop.name, detail: `Parada STM ${stop.id} · ${allLines.get(stop.id)!.join(", ")}`,
        color: values.length === 1 ? values[0].color : "#34485d", stopId: stop.id,
        lines: allLines.get(stop.id)!, stopSource: "gtfs" } }];
  });
}

export function normalizeBusLine(line: string) {
  return line.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
}

export function hasBusLine(lines: readonly string[], line: string) {
  const target = normalizeBusLine(line);
  return lines.some((candidate) => normalizeBusLine(candidate) === target);
}

export function livePositionStatus(data: LiveBuses, line = "") {
  const count = data.features.filter((bus) => !line || hasBusLine([bus.properties.line], line)).length;
  const time = new Date(data.fetchedAt).toLocaleTimeString("es-UY", { timeZone: "America/Montevideo" });
  return `${count} ${count === 1 ? "bus" : "buses"}${line ? ` de línea ${normalizeBusLine(line)}` : ""} con posición de los últimos 5 min · consulta ${time} (Uruguay)`;
}

export function recentBuses(data: LiveBuses, now = Date.now()): LiveBuses {
  return { ...data, features: data.features.filter(({ properties }) => {
    const age = now - Date.parse(properties.timestamp);
    return age >= -60_000 && age <= maxBusAgeMs;
  }) };
}

export const busStopsOverlayId = "bus-stops";
export const transitPlannerUrl =
  "https://montevideo.gub.uy/tipo/area-tematica/sistema-de-transporte-metropolitano/como-ir";

type ContextPoint = ContextPoints["features"][number];
export type BusStop = ContextPoint & {
  properties: { stopId: string; lines: string[]; stopSource?: "gtfs" };
};

export function isBusStop(point: ContextPoint): point is BusStop {
  return "stopId" in point.properties && "lines" in point.properties;
}
