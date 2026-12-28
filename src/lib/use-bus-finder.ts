"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { ContextPoints } from "./data";
import { approachingBus, isOnLine, mainVariants, busIndexPath, busLinePath, departuresAt, montevideoTime, nearbyStops, splitRoute, stopPoint, type BusIndex, type BusLineTimes, type BusStopRow, type DepartureGroup, type SearchPlace } from "./bus-times";
import { normalizeBusLine, type LiveBus, type LiveBuses } from "./transit";

type Point = [number, number];
/** Where a saved link opens the map. */
export type BusStart = { stopId: string | null; route: BusRoute | null };
export type BusRoute = { line: string; destination: string | null };
export type BusMapData = { stops: FeatureCollection; route: FeatureCollection; buses: FeatureCollection; stopId: string | null; focus: Point[]; focusKey: string };
export type Approaching = Map<DepartureGroup, { bus: LiveBus; meters: number }>;

async function read<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error("No se pudieron cargar los horarios.");
  return response.json();
}
const collection = (features: FeatureCollection["features"]): FeatureCollection => ({ type: "FeatureCollection", features });

export function useBusFinder(start: BusStart) {
  const [index, setIndex] = useState<BusIndex | null>(null);
  const [lines, setLines] = useState<ReadonlyMap<string, BusLineTimes>>(new Map());
  const [stopId, setStopId] = useState(start.stopId);
  const [origin, setOrigin] = useState<{ point: Point; label: string } | null>(null);
  const [route, setRoute] = useState(start.route);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    update();
    const timer = setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);

  useEffect(() => {
    if (index) return;
    let active = true;
    read<BusIndex>(busIndexPath).then(data => { if (active) setIndex(data); })
      .catch((reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [index, attempt]);

  const stops = useMemo(() => new Map(index?.stops.map(stop => [stop[0], stop])), [index]);
  const stop = stopId ? stops.get(stopId) : undefined;
  const needed = useMemo(() => [...new Set([...(stop?.[4] ?? []), ...(route && index?.lines.some(({ line }) => line === route.line) ? [route.line] : [])])],
    [stop, route, index]);
  const missing = needed.filter(line => !lines.has(line)).join(",");
  useEffect(() => {
    if (!missing) return;
    let active = true;
    Promise.all(missing.split(",").map(line => read<BusLineTimes>(busLinePath(line))))
      .then(records => { if (active) setLines(current => new Map([...current, ...records.map(record => [record.line, record] as const)])); })
      .catch((reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [missing, attempt]);

  const minuteKey = Math.floor(now / 60_000);
  const groups = useMemo(() => stop && !missing
    ? departuresAt(stop[4].map(line => lines.get(line)!), stop[0], minuteKey * 60_000) : null, [stop, missing, lines, minuteKey]);
  const nearby = useMemo(() => index && stop
    ? nearbyStops(index.stops, origin?.point ?? stopPoint(stop)).filter(item => item.stop[0] !== stop[0]) : [], [index, stop, origin]);
  // A line reached from a link or the search opens in its next direction at this stop.
  const group = route && groups ? groups.find(item => item.line === route.line && (route.destination === null || item.destination === route.destination)) : undefined;

  const chooseStop = useCallback((id: string, keepOrigin = false) => {
    setStopId(id);
    setRoute(null);
    if (!keepOrigin) setOrigin(null);
  }, []);
  const choosePlace = useCallback((point: Point, label: string): boolean => {
    const closest = index && nearbyStops(index.stops, point, 1)[0];
    if (!closest || closest.meters > 2_000) return false;
    setOrigin({ point, label });
    setStopId(closest.stop[0]);
    setRoute(null);
    return true;
  }, [index]);
  const chooseLine = useCallback((line: string, destination: string | null = null, from?: string) => {
    const label = normalizeBusLine(line);
    if (from) { setStopId(from); setOrigin(null); }
    setRoute({ line: label, destination });
  }, []);
  const clear = useCallback(() => { setStopId(null); setOrigin(null); setRoute(null); }, []);
  const retry = useCallback(() => { setError(""); setAttempt(value => value + 1); }, []);

  return { index, lines, stops, stop, stopId, origin, route, setRoute, group, groups, nearby, error, retry,
    time: montevideoTime(now), chooseStop, choosePlace, chooseLine, clear };
}
export type BusFinderState = ReturnType<typeof useBusFinder>;

export function approachingBuses({ stop, groups }: BusFinderState, live: LiveBuses | null): Approaching {
  const result: Approaching = new Map();
  if (stop && groups && live) for (const group of groups) {
    const found = approachingBus(group, stop, live.features);
    if (found) result.set(group, found);
  }
  return result;
}

/** `live` has every bus. The map shows the ones of the chosen line, the ones that approach the chosen stop, or all with `fleet`. */
export function busMapData({ index, stop, origin, group, stops, route, lines }: BusFinderState, approaching: Approaching, live: LiveBuses | null, fleet: boolean): BusMapData {
  const variant = group?.passes[0].variant;
  // A line without a stop shows both directions whole.
  const both = route && !stop ? mainVariants(lines.get(route.line)) : [];
  const drawn = variant ? [variant] : both;
  const visible: BusStopRow[] = drawn.length ? [...new Set(drawn.flatMap(item => item.stops))].flatMap(id => { const row = stops.get(id); return row ? [row] : []; }) : index?.stops ?? [];
  const parts = variant && stop && splitRoute(variant.shape, stopPoint(stop));
  const line = (part: string, coordinates: Point[]) => ({ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates }, properties: { part } });
  const near = new Set([...approaching].filter(([item]) => !group || item === group).map(([, { bus }]) => bus));
  const buses = (live?.features ?? []).filter(bus => near.has(bus) || (route ? isOnLine(bus, route.line, group?.destination) : fleet));
  return {
    stopId: stop?.[0] ?? null,
    stops: collection([
      ...visible.map(row => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: stopPoint(row) }, properties: { id: row[0], name: row[1], lines: row[4].join(", "), onRoute: drawn.length > 0 } })),
      ...(origin ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: origin.point }, properties: { origin: true } }] : []),
    ]),
    route: collection(parts ? [line("before", parts.before), line("after", parts.after)] : both.map(item => line("after", item.shape))),
    buses: collection(buses.map(bus => ({ type: "Feature", geometry: bus.geometry, properties: { line: normalizeBusLine(bus.properties.line), main: Boolean(route) || near.has(bus) } }))),
    focus: parts ? parts.after : both.length ? both.flatMap(item => item.shape) : stop ? [stopPoint(stop), ...(origin ? [origin.point] : [])] : [],
    focusKey: parts ? `${variant.id}:${stop[0]}` : both.length ? `line:${route!.line}` : `${stop?.[0] ?? ""}:${origin?.point ?? ""}`,
  };
}

/** Places people name instead of a corner. Loaded only when someone searches. */
export async function loadSearchPlaces(): Promise<SearchPlace[]> {
  const sources = [["/data/health-centers.geojson", "Centro de salud"], ["/data/high-schools.geojson", "Liceo"], ["/data/public-spaces.geojson", "Espacio público"]];
  const loaded = await Promise.allSettled(sources.map(async ([path, kind]) => (await read<ContextPoints>(path)).features.map(({ properties, geometry }) => ({
    name: properties.title === properties.title.toUpperCase() ? properties.title.toLowerCase().replace(/(^|[\s(."-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
      .replace(/ (De|Del|La|Las|Los|El|Y) (?=\S)/g, word => word.toLowerCase()) : properties.title,
    kind, point: geometry.coordinates as Point,
  }))));
  return loaded.flatMap(result => result.status === "fulfilled" ? result.value : []);
}
