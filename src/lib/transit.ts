import type { ContextPoints } from "./data";
import type { FeatureCollection, LineString } from "geojson";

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
  properties: { stopId: string; lines: string[] };
};

export function isBusStop(point: ContextPoint): point is BusStop {
  return "stopId" in point.properties && "lines" in point.properties;
}
