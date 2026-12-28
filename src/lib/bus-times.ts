import { normalizeName } from "./data";
import { normalizeBusLine, type LiveBus } from "./transit";

export const busIndexPath = "/data/stm/index.json";
export const busLinePath = (line: string) => `/data/stm/${line.toLowerCase()}.json`;

type Point = [number, number];
/** [stop ID, name, longitude, latitude, lines] */
export type BusStopRow = [string, string, number, number, string[]];
export type BusIndex = {
  date: string; sourceUrl: string; description: string; dayCodes: string[];
  lines: { line: string; destinations: string[] }[]; stops: BusStopRow[];
};
/** [departure code, day code, first minute, first stop position, profile] */
type Trip = [number, number, number, number, number];
export type BusVariant = {
  id: string; destination: string; direction: string; stops: string[]; shape: Point[]; profiles: number[][]; trips: Trip[];
};
export type BusLineTimes = { line: string; variants: BusVariant[] };
/** `minute` counts from 00:00 of the first day requested and can exceed 1440. */
export type Pass = { line: string; variant: BusVariant; trip: Trip; position: number; minute: number };
export type DepartureGroup = { line: string; destination: string; passes: Pass[] };

const DAY = 1440;
/** After midnight, the previous day's service is still running until this minute. */
const SERVICE_END = 4 * 60;
// Published day codes: Mon–Fri, Tue–Fri before dawn, Saturday, Sunday, Monday before dawn.
const activeCodes = [[0, 4], [0, 1], [0, 1], [0, 1], [0, 1], [2], [3]];
const holidays: Record<string, string> = {
  "01-01": "1 de enero", "05-01": "1 de mayo", "07-18": "18 de julio", "08-25": "25 de agosto",
  "12-24": "24 de diciembre", "12-25": "25 de diciembre", "12-31": "31 de diciembre",
};

/** Uruguay has used UTC-3 all year since 2015. Weekday 0 is Monday. */
export function montevideoTime(now: number) {
  const local = new Date(now - 3 * 3_600_000);
  return { weekday: (local.getUTCDay() + 6) % 7, minute: local.getUTCHours() * 60 + local.getUTCMinutes(),
    holiday: holidays[local.toISOString().slice(5, 10)] };
}

export function clock(minute: number) {
  const value = ((minute % DAY) + DAY) % DAY;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function minuteAt(variant: BusVariant, trip: Trip, position: number): number | undefined {
  const profile = variant.profiles[trip[4]];
  const steps = position - trip[3];
  if (steps < 0 || steps > profile.length) return;
  let minute = trip[2];
  for (let i = 0; i < steps; i++) minute += profile[i];
  return minute;
}

/** Boardings at one stop on one calendar day. The last stop of a route is an arrival only. */
export function passesOn({ line, variants }: BusLineTimes, stopId: string, weekday: number): Pass[] {
  return variants.flatMap(variant => variant.stops.flatMap((stop, position) => stop !== stopId || position === variant.stops.length - 1 ? []
    : variant.trips.flatMap(trip => {
      if (!activeCodes[weekday].includes(trip[1])) return [];
      const minute = minuteAt(variant, trip, position);
      return minute === undefined ? [] : [{ line, variant, trip, position, minute }];
    }))).sort((a, b) => a.minute - b.minute);
}

/** Passes from now through the next 24 hours, by line and destination, soonest first. */
export function departuresAt(lines: BusLineTimes[], stopId: string, now: number): DepartureGroup[] {
  const { weekday, minute } = montevideoTime(now);
  const groups = new Map<string, DepartureGroup>();
  for (const line of lines) for (const day of [0, 1]) for (const pass of passesOn(line, stopId, (weekday + day) % 7)) {
    const at = pass.minute + day * DAY;
    if (at < minute || at >= minute + DAY) continue;
    const key = `${line.line}:${pass.variant.destination}`;
    const group = groups.get(key) ?? { line: line.line, destination: pass.variant.destination, passes: [] };
    group.passes.push({ ...pass, minute: at });
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.passes[0].minute - b.passes[0].minute || a.line.localeCompare(b.line, "es-UY", { numeric: true }));
}

/** The minute at which tonight's service ends, on the same scale as `Pass.minute`. */
export const serviceEnd = (minute: number) => minute < SERVICE_END ? SERVICE_END : DAY + SERVICE_END;
export const isTomorrow = (at: number, minute: number) => at >= serviceEnd(minute);

/** Times at the stops after a pass. A trip that crosses midnight continues under the next day's code. */
export function followingStops(pass: Pass, weekday: number): { id: string; minute?: number }[] {
  const { variant, trip, position } = pass;
  const day = Math.floor(pass.minute / DAY);
  const next = activeCodes[(weekday + day + 1) % 7];
  const start = minuteAt(variant, trip, position)!;
  const last = trip[3] + variant.profiles[trip[4]].length;
  const tail = last < variant.stops.length - 1
    ? variant.trips.find(other => other[0] === trip[0] && next.includes(other[1]) && other[3] === last + 1 && other[2] < SERVICE_END) : undefined;
  return variant.stops.slice(position).map((id, i) => {
    const own = minuteAt(variant, trip, position + i);
    if (own !== undefined) return { id, minute: pass.minute + own - start };
    const later = tail && minuteAt(variant, tail, position + i);
    return { id, minute: later === undefined ? undefined : (day + 1) * DAY + later };
  });
}

const metersPerDegree = 111_320;
const planar = ([lng, lat]: Point, [lng0, lat0]: Point): Point =>
  [(lng - lng0) * metersPerDegree * Math.cos(lat0 * Math.PI / 180), (lat - lat0) * metersPerDegree];
export const distance = (a: Point, b: Point) => Math.hypot(...planar(a, b));
export const stopPoint = (stop: BusStopRow): Point => [stop[2], stop[3]];

/** Closest place on a route: meters from its start, meters away from it and the segment it falls on. */
export function alongRoute(shape: Point[], point: Point) {
  let best = { along: 0, away: Infinity, segment: 0 }, travelled = 0;
  let [ax, ay] = planar(shape[0], point);
  for (let i = 1; i < shape.length; i++) {
    const [bx, by] = planar(shape[i], point);
    const length = Math.hypot(bx - ax, by - ay);
    const t = length ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / length ** 2)) : 0;
    const away = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
    if (away < best.away) best = { along: travelled + t * length, away, segment: i - 1 };
    travelled += length;
    [ax, ay] = [bx, by];
  }
  return best;
}

/** Splits a route at a stop, for drawing what is still ahead. */
export function splitRoute(shape: Point[], point: Point): { before: Point[]; after: Point[] } {
  const { segment } = alongRoute(shape, point);
  return { before: [...shape.slice(0, segment + 1), point], after: [point, ...shape.slice(segment + 1)] };
}

/** The usual route of each direction of a line. */
export const mainVariants = (record?: BusLineTimes) => !record ? [] : [...new Set(record.variants.map(variant => variant.direction))].map(direction =>
  record.variants.filter(variant => variant.direction === direction).sort((a, b) => b.trips.length - a.trips.length)[0]);

const destinationKey = (value: string) => normalizeName(value).replace(/ Y /g, " ");
const APPROACHING = 3_000, OFF_ROUTE = 120;

/** Whether a bus runs a line and, if given, towards a destination. */
export const isOnLine = ({ properties }: LiveBus, line: string, destination?: string) => normalizeBusLine(properties.line) === line
  && (destination === undefined || destinationKey(properties.destination) === destinationKey(destination));

/** Meters along the route to the closest bus that has not reached the stop yet. */
export function approachingBus(group: DepartureGroup, stop: BusStopRow, buses: LiveBus[]): { bus: LiveBus; meters: number } | undefined {
  const { shape } = group.passes[0].variant;
  const target = alongRoute(shape, stopPoint(stop)).along;
  let closest: { bus: LiveBus; meters: number } | undefined;
  for (const bus of buses) {
    if (!isOnLine(bus, group.line, group.destination)) continue;
    const { along, away } = alongRoute(shape, bus.geometry.coordinates as Point);
    const meters = target - along;
    if (away <= OFF_ROUTE && meters > 0 && meters <= APPROACHING && (!closest || meters < closest.meters)) closest = { bus, meters };
  }
  return closest;
}

export function nearbyStops(stops: BusStopRow[], origin: Point, limit = 6, radius = 500) {
  const sorted = stops.map(stop => ({ stop, meters: distance(origin, stopPoint(stop)) })).sort((a, b) => a.meters - b.meters);
  return sorted.filter(({ meters }, i) => i === 0 || meters <= radius).slice(0, limit);
}

/** The opposite direction of a line, at its closest stop. */
export function returnTrip({ line, variants }: BusLineTimes, current: BusVariant, stops: Map<string, BusStopRow>, from: BusStopRow) {
  const main = variants.filter(variant => variant.direction !== current.direction).sort((a, b) => b.trips.length - a.trips.length)[0];
  const closest = main?.stops.slice(0, -1).flatMap(id => {
    const stop = stops.get(id);
    return stop ? [{ stop, meters: distance(stopPoint(from), stopPoint(stop)) }] : [];
  }).sort((a, b) => a.meters - b.meters)[0];
  return closest && { line, destination: main.destination, ...closest };
}

export const formatMeters = (meters: number) => meters < 95 ? `${Math.max(10, Math.round(meters / 10) * 10)} m`
  : meters < 950 ? `${Math.round(meters / 50) * 50} m` : `${(meters / 1000).toLocaleString("es-UY", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

const synonyms: Record<string, string> = { AVENIDA: "AV", BULEVAR: "BV", BOULEVARD: "BV", BVAR: "BV", BR: "BV", CAMINO: "CNO", GENERAL: "GRAL", DOCTOR: "DR",
  RAMBLA: "RBLA", INGENIERO: "ING", PRESIDENTE: "PTE" };
const ignored = new Set(["Y", "E", "DE", "DEL", "ESQUINA", "ESQ", "PARADA"]);
const words = (value: string) => normalizeName(value).split(" ").filter(word => word && !ignored.has(word)).map(word => synonyms[word] ?? word);

export type SearchPlace = { name: string; kind: string; point: Point };
export type SearchResult = { type: "line"; line: string; destinations: string[] } | { type: "stop"; stop: BusStopRow } | { type: "place"; place: SearchPlace };

export function searchBuses(index: BusIndex, places: SearchPlace[], query: string, limit = 8): SearchResult[] {
  const wanted = words(query);
  if (!wanted.length) return [];
  const code = normalizeBusLine(query.replace(/^\s*l[ií]nea\s+/i, ""));
  const lines = index.lines.filter(({ line }) => line === code || (code.length > 1 && line.startsWith(code))).slice(0, 4)
    .map(({ line, destinations }) => ({ type: "line" as const, line, destinations }));
  const matches = (name: string) => { const parts = words(name); return wanted.every(word => parts.some(part => part.startsWith(word))); };
  const digits = query.replace(/^\s*parada\s+/i, "").trim();
  const found = places.filter(place => matches(place.name)).sort((a, b) => a.name.length - b.name.length)
    .slice(0, 3).map(place => ({ type: "place" as const, place }));
  const stops = index.stops.filter(stop => stop[0] === digits || matches(stop[1]))
    .sort((a, b) => Number(b[0] === digits) - Number(a[0] === digits) || b[4].length - a[4].length)
    .map(stop => ({ type: "stop" as const, stop }));
  return [...lines, ...found, ...stops].slice(0, limit);
}
