import { describe, expect, it } from "vitest";
import { alongRoute, approachingBus, clock, departuresAt, followingStops, montevideoTime, nearbyStops, passesOn, returnTrip, searchBuses, serviceEnd, type BusIndex, type BusLineTimes, type BusStopRow } from "./bus-times";
import type { LiveBus } from "./transit";

const stops: BusStopRow[] = [
  ["1", "Av 18 de Julio y Ejido", -56.2, -34.9, ["183"]], ["2", "Bv Gral Artigas y Palmar", -56.19, -34.9, ["183"]],
  ["3", "Paso Molino", -56.18, -34.9, ["183"]], ["4", "Pocitos", -56.17, -34.9, []],
];
const line: BusLineTimes = { line: "183", variants: [
  { id: "10", destination: "Pocitos", direction: "0", stops: ["1", "2", "3", "4"], shape: [[-56.2, -34.9], [-56.17, -34.9]], profiles: [[5, 5, 5], [5], [6]],
    // Monday to Friday at 10:00 and a trip that leaves at 23:50 and crosses midnight.
    trips: [[10000, 0, 600, 0, 0], [23500, 0, 1430, 0, 1], [23500, 1, 0, 2, 2], [23500, 2, 0, 2, 2], [300, 1, 30, 0, 0], [300, 4, 40, 0, 0], [9000, 2, 540, 0, 0], [8000, 3, 480, 0, 0]] },
  { id: "11", destination: "Paso Molino", direction: "1", stops: ["4", "2", "1"], shape: [[-56.17, -34.9], [-56.2, -34.9]], profiles: [[5, 5]], trips: [[7000, 0, 420, 0, 0]] },
] };
const at = (iso: string) => Date.parse(`${iso}-03:00`);
const times = (weekday: number, stop = "1") => passesOn(line, stop, weekday).filter(pass => pass.variant.id === "10").map(pass => clock(pass.minute));

describe("bus times", () => {
  it("applies each published day code to its calendar days", () => {
    expect(times(0)).toEqual(["00:40", "10:00", "23:50"]);
    expect(times(1)).toEqual(["00:30", "10:00", "23:50"]);
    expect(times(5)).toEqual(["09:00"]);
    expect(times(6)).toEqual(["08:00"]);
    expect(times(1, "4")).toEqual([]);
  });

  it("looks past midnight and follows a trip into the next day", () => {
    const now = at("2026-12-22T23:45:00");
    const [group] = departuresAt([line], "1", now);
    expect(group.passes.slice(0, 2).map(pass => pass.minute)).toEqual([1430, 1440 + 30]);
    expect(followingStops(group.passes[0], montevideoTime(now).weekday).map(stop => stop.minute)).toEqual([1430, 1435, 1440, 1446]);
    // Friday's last trip continues under Saturday's code.
    const friday = at("2026-12-25T23:45:00");
    expect(followingStops(departuresAt([line], "1", friday)[0].passes[0], montevideoTime(friday).weekday).at(-1)?.minute).toBe(1446);
    expect(serviceEnd(60)).toBe(240);
    expect(serviceEnd(600)).toBe(1680);
  });

  it("uses Montevideo's clock and flags special days", () => {
    expect(montevideoTime(Date.parse("2026-12-26T02:30:00Z"))).toEqual({ weekday: 4, minute: 23 * 60 + 30, holiday: "25 de diciembre" });
    expect(montevideoTime(Date.parse("2026-12-26T03:30:00Z")).holiday).toBeUndefined();
  });

  it("measures only buses that are still on the way", () => {
    const [group] = departuresAt([line], "3", at("2026-12-22T09:00:00"));
    const bus = (lng: number, lat = -34.9, destination = "POCITOS") => ({ type: "Feature", id: `${lng}`, geometry: { type: "Point", coordinates: [lng, lat] },
      properties: { line: "183", destination, timestamp: "", title: "", detail: "", color: "" } }) as unknown as LiveBus;
    expect(approachingBus(group, stops[2], [bus(-56.2), bus(-56.19), bus(-56.175)])?.meters).toBeCloseTo(913, -1);
    expect(approachingBus(group, stops[2], [bus(-56.175), bus(-56.19, -34.91), bus(-56.19, -34.9, "PASO MOLINO")])).toBeUndefined();
    expect(alongRoute(line.variants[0].shape, [-56.19, -34.901]).away).toBeCloseTo(111, 0);
  });

  it("finds nearby stops, the return trip and spelled-out street names", () => {
    expect(nearbyStops(stops, [-56.2, -34.9]).map(({ stop }) => stop[0])).toEqual(["1"]);
    expect(returnTrip(line, line.variants[0], new Map(stops.map(stop => [stop[0], stop])), stops[0])).toMatchObject({ destination: "Paso Molino", stop: stops[1] });
    const index = { lines: [{ line: "183", destinations: [] }], stops } as unknown as BusIndex;
    const found = (query: string) => searchBuses(index, [], query).map(result => result.type === "stop" ? result.stop[0] : result.type);
    expect(found("Ejido y 18 de julio")).toEqual(["1"]);
    expect(found("bulevar artigas")).toEqual(["2"]);
    expect(found("línea 183")).toEqual(["line"]);
    expect(found("parada 3")).toEqual(["3"]);
    expect(found("aeropuerto")).toEqual([]);
  });
});
