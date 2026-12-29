import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ageText, directions, distance, distanceText, filterChargers, isFree, momentText, nearest, noFilter, powerSteps, savedChargers, otherConnectors, savedFilter, saveChargers, saveFilter, seenWith, type Charger } from "./chargers";

vi.mock("./charger-sites", () => ({ loadSites: async () => ({ addresses: [{ coordenadas: [-56.1802, -34.9], direccion: "18 de Julio y Ejido" }], placeOf: () => "Centro, Montevideo" }) }));
/** Like the shared cache: one answer per period, whichever instance asks, and no failures. */
const { shared, kept } = vi.hoisted(() => {
  const kept = new Map<number, unknown>();
  return { kept, shared: async (period: number, ask: () => Promise<unknown>) => { if (!kept.has(period)) kept.set(period, await ask()); return kept.get(period); } };
});
vi.mock("./charger-cache", () => ({ dailyTraits: (ask: () => unknown) => ask(), sharedStates: shared }));

const station = { id: 1, name: " Plaza  Uno ", lat: -34.9, lng: -56.18, chargeNetworkName: "PUBLIC", status: 0, statusDetails: "Available", source: "CargaME", countryCode: "UY" };
const row = (patch: Partial<Charger>): Charger => ({ id: "ute-1", nombre: "Uno", coordenadas: [-56.18, -34.9], red: "PUBLIC", estado: "libre", direccion: null, lugar: null, conectores: ["CCS2"], porConector: null, potencia: 60, cable: "incluido", ...patch });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => { kept.clear(); vi.resetModules(); vi.useFakeTimers({ now: Date.parse("2026-12-29T12:00:00Z") }); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** Answers like UTE. `stations` can change between calls. */
function upstream(stations: (only: string[], power: number, cables: string[], states: string[]) => Response) {
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/token")) return json({ access_token: "secret-token", expires_in: 3600 });
    const { connectorTypes, connectorPowers, connectorCables, connectorStatuses } = JSON.parse(String(init.body)) as Record<string, { text: string; selected: boolean }[]>;
    const on = (options: { text: string; selected: boolean }[]) => options.filter((item) => item.selected).map((item) => item.text);
    return stations(on(connectorTypes), Number(connectorPowers[0].text), on(connectorCables), on(connectorStatuses));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
const ok = (data: unknown[]) => json({ data, success: true, messages: [], errors: [], result: 0 });

describe("state of the chargers", () => {
  it("reads the states and rejects rows it does not know", async () => {
    const { parseChargers } = await import("./chargers-api");
    const data = parseChargers([station, station, { ...station, id: 2, status: 1 }, { ...station, id: 3, status: 9 }, { ...station, id: 4, lat: 40 }, { ...station, source: "EMSP" }, { ...station, id: 5, name: "semi-public test" }, null]);
    expect(data.cargadores.map(({ id, estado, nombre }) => [id, estado, nombre])).toEqual([["ute-1", "libre", "Plaza Uno"], ["ute-2", "ocupado", "Plaza Uno"], ["emsp-1", "libre", "Plaza Uno"]]);
    expect(data.descartados).toBe(5);
    expect(() => parseChargers([])).toThrow();
  });

  it("asks UTE once for everyone and adds connectors and addresses", async () => {
    const fetcher = upstream((only, power, cables, states) => ok((only.length > 1 || only[0] === "CCS2") && power <= 60 && cables.includes("Sin cable") && states.includes("Disponible") ? [station] : []));
    const { loadLiveChargers } = await import("./chargers-api");
    const [first, second] = await Promise.all([loadLiveChargers(), loadLiveChargers()]);
    expect(first).toEqual(second);
    expect(first.cargadores[0]).toMatchObject({ conectores: ["CCS2"], porConector: { CCS2: "libre" }, potencia: 60, cable: "propio", direccion: "18 de Julio y Ejido", lugar: "Centro, Montevideo" });
    // A token, the states, two per connector, and once a day a question per connector, power and cable.
    expect(fetcher).toHaveBeenCalledTimes(1 + 1 + 8 + 4 + powerSteps.length + 2);
    fetcher.mockClear();
    vi.advanceTimersByTime(60_000);
    await loadLiveChargers();
    // Only about the connectors that exist.
    expect(fetcher).toHaveBeenCalledTimes(3);
    // Another instance of the server finds the answer of this period.
    vi.resetModules();
    await (await import("./chargers-api")).loadLiveChargers();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(first)).not.toContain("secret-token");
  });

  it("tells the state of each connector unless it contradicts the station", async () => {
    const { connectorStates } = await import("./chargers-api");
    const asked = { CCS2: { libres: new Set(["b"]), enUso: new Set(["a", "b"]) }, "Tipo 2": { libres: new Set(["a"]), enUso: new Set<string>() } };
    expect(connectorStates({ id: "a", estado: "libre" }, ["Tipo 2", "CCS2"], asked)).toEqual({ "Tipo 2": "libre", CCS2: "ocupado" });
    expect(connectorStates({ id: "b", estado: "libre" }, ["CCS2"], asked)).toEqual({ CCS2: "parcial" });
    expect(connectorStates({ id: "c", estado: "con-falla" }, ["CCS2"], asked)).toEqual({ CCS2: "no-disponible" });
    expect(connectorStates({ id: "a", estado: "ocupado" }, ["Tipo 2"], asked)).toBeNull();
    expect(connectorStates({ id: "c", estado: "libre" }, ["CCS2"], asked)).toBeNull();
    expect(connectorStates({ id: "a", estado: "libre" }, ["CCS2", "GB/T"], asked)).toBeNull();
    expect(connectorStates({ id: "a", estado: "libre" }, ["CCS2"], null)).toBeNull();
  });

  it("still shows the stations when the questions about connectors fail", async () => {
    upstream((only, power, cables, states) => states.length === 1 ? new Response("", { status: 500 }) : ok([station]));
    const { loadLiveChargers } = await import("./chargers-api");
    expect((await loadLiveChargers()).cargadores[0]).toMatchObject({ estado: "libre", porConector: null, cable: "algunos" });
  });

  it("renews a rejected token once", async () => {
    let calls = 0;
    const fetcher = upstream(() => ++calls === 1 ? new Response("", { status: 401 }) : ok([station]));
    const { loadLiveChargers } = await import("./chargers-api");
    expect((await loadLiveChargers()).cargadores).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/token"))).toHaveLength(2);
  });

  it("repeats the last answer with its own time for a while, then fails", async () => {
    let down = false;
    upstream(() => down ? new Response("", { status: 500 }) : ok([station]));
    const { loadLiveChargers } = await import("./chargers-api");
    const { actualizado } = await loadLiveChargers();
    down = true;
    vi.advanceTimersByTime(2 * 60_000);
    expect((await loadLiveChargers()).actualizado).toBe(actualizado);
    vi.advanceTimersByTime(10 * 60_000);
    await expect(loadLiveChargers()).rejects.toThrow();
  });
});

describe("finding a charger", () => {
  it("sorts by distance and leaves taxi chargers out unless asked", () => {
    const rows = [row({ id: "1", coordenadas: [-56.3, -34.9] }), row({ id: "2", estado: "ocupado" }), row({ id: "3", red: "TAXI" }), row({ id: "4", conectores: null, potencia: 22, cable: "propio" })];
    expect(nearest(filterChargers(rows, noFilter), [-56.18, -34.9]).map(({ id }) => id)).toEqual(["2", "4", "1"]);
    expect(filterChargers(rows, { ...noFilter, libres: true, conector: "CCS2", taxis: true }).map(({ id }) => id)).toEqual(["1", "3"]);
    expect(filterChargers(rows, { ...noFilter, rapidos: true }).map(({ id }) => id)).toEqual(["1", "2"]);
  });

  it("counts a station as free only for the connectors that are", () => {
    const mixed = row({ conectores: ["Tipo 2", "CCS2"], porConector: { "Tipo 2": "parcial", CCS2: "ocupado" } });
    expect([isFree(mixed), isFree(mixed, { conector: "Tipo 2" }), isFree(mixed, { conector: "CCS2" }), isFree(mixed, { rapidos: true }), isFree(row({}), { conector: "CCS2" }), isFree(row({ estado: "ocupado" }))]).toEqual([true, true, false, false, true, false]);
    expect(filterChargers([mixed], { ...noFilter, libres: true, conector: "CCS2" })).toEqual([]);
    expect(otherConnectors(mixed)).toEqual([{ tipo: "CCS2", estado: "ocupado" }]);
    // The page shows the station with the state of the chosen connector.
    expect([{}, { conector: "Tipo 2" as const }, { conector: "CCS2" as const }, { rapidos: true }, { conector: "GB/T" as const }].map((patch) => seenWith(mixed, { ...noFilter, ...patch }).estado))
      .toEqual(["libre", "libre", "ocupado", "ocupado", "libre"]);
    expect(otherConnectors(seenWith(mixed, { ...noFilter, conector: "CCS2" }))).toEqual([{ tipo: "Tipo 2", estado: "parcial" }]);
    expect(seenWith(row({ conectores: ["CCS2", "GB/T"], porConector: { CCS2: "no-disponible", "GB/T": "libre" } }), { ...noFilter, conector: "CCS2" }).estado).toBe("no-disponible");
    expect(filterChargers([row({ cable: "propio" }), row({ cable: "algunos" }), row({ cable: null })], { ...noFilter, cable: true })).toHaveLength(1);
  });

  it("writes distances and ages the way people read them", () => {
    expect(distance([-56.18, -34.9], [-56.18, -34.91])).toBeCloseTo(1112, -1);
    expect([distanceText(12), distanceText(430), distanceText(990), distanceText(1240), distanceText(128_400)]).toEqual(["50 m", "450 m", "1 km", "1,2 km", "128 km"]);
    expect([ageText(3_000), ageText(40_000), ageText(130_000), ageText(3 * 3_600_000), ageText(30 * 3_600_000), ageText(75 * 3_600_000)])
      .toEqual(["recién", "hace 40 s", "hace 2 min", "hace 3 h", "hace 1 día", "hace 3 días"]);
    const now = Date.parse("2026-12-29T15:00:00Z");
    expect(momentText("2026-12-29T14:05:09Z", now)).toBe("11:05:09");
    expect(momentText("2026-12-28T14:05:09Z", now)).toBe("28 de diciembre, 11:05:09");
  });

  it("keeps the last answer in the device with its own time", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
    expect(savedChargers()).toBeNull();
    const live = { actualizado: "2026-12-29T14:05:09Z", cargadores: [row({ id: "1" })], descartados: 0 };
    saveChargers(live);
    expect(savedChargers()).toEqual(live);
    for (const key of store.keys()) store.set(key, "{broken");
    expect(savedChargers()).toBeNull();
    vi.unstubAllGlobals();
  });

  it("remembers what describes the car, not that it wants a free one now", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
    expect(savedFilter()).toEqual(noFilter);
    saveFilter({ libres: true, conector: "CCS2", rapidos: true, cable: true, taxis: false });
    expect(savedFilter()).toEqual({ libres: false, conector: "CCS2", rapidos: true, cable: true, taxis: false });
    for (const key of store.keys()) store.set(key, JSON.stringify({ conector: "Otro", rapidos: "si" }));
    expect(savedFilter()).toEqual(noFilter);
    for (const key of store.keys()) store.set(key, "{broken");
    expect(savedFilter()).toEqual(noFilter);
    vi.unstubAllGlobals();
  });

  it("opens the way in each app with latitude first", () => {
    const links = directions(row({ nombre: "Plaza (Centro)" }));
    expect(new URL(links.google).searchParams.get("destination")).toBe("-34.9,-56.18");
    expect(new URL(links.waze).searchParams.get("ll")).toBe("-34.9,-56.18");
    expect(new URL(links.apple).searchParams.get("daddr")).toBe("-34.9,-56.18");
    expect(links.geo).toContain("geo:-34.9,-56.18?q=-34.9,-56.18(");
  });
});
