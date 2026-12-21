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

type ContextPoint = ContextPoints["features"][number];
export type BusStop = ContextPoint & {
  properties: { stopId: string; lines: string[] };
};

export function isBusStop(point: ContextPoint): point is BusStop {
  return "stopId" in point.properties && "lines" in point.properties;
}
