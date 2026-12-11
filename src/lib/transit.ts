import type { ContextPoints } from "./data";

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
