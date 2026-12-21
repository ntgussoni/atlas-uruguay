import { afterEach, describe, expect, it, vi } from "vitest";
import { parseBuses } from "./transit-api";
import { hasBusLine, livePositionStatus, maxBusAgeMs, newTransitSelection, normalizeBusLine, recentBuses, selectedRoutes, transitColors, type TransitRoutes } from "./transit";

const now = Date.parse("2026-12-12T12:00:00Z");
const bus = { id: "22", vehicleType: "bus", line: "522", destination: "Centro", timestamp: "2026-12-12T11:59:30",
  location: { type: "Point", coordinates: [-56.18, -34.9] } };

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

it("keeps selected lines distinct, alongside each other and independently visible", () => {
  const first = newTransitSelection("ce1", [])!;
  const second = newTransitSelection("121", [first])!;
  expect(newTransitSelection("CE1", [first])).toBeUndefined();
  const routes: TransitRoutes = { type: "FeatureCollection", features: [
    { type: "Feature", id: "a", geometry: { type: "LineString", coordinates: [[-56.2, -34.9], [-56.1, -34.8]] }, properties: { lines: ["Ce1"], routeIds: ["a"] } },
    { type: "Feature", id: "b", geometry: { type: "LineString", coordinates: [[-56.1, -34.8], [-56.2, -34.9]] }, properties: { lines: ["121"], routeIds: ["b"] } },
  ] };
  const comparison = selectedRoutes(routes, [first, second], null);
  expect(comparison.map(feature => feature.properties.color)).toEqual(transitColors.slice(0, 2));
  expect(comparison.map(feature => feature.properties.offset)).toEqual([0, 5]);
  expect(comparison[0].geometry.coordinates).toEqual(comparison[1].geometry.coordinates);
  expect(selectedRoutes(routes, [first, { ...second, visible: false }], null).map(feature => feature.properties.lines)).toEqual([["CE1"]]);
});

describe("official STM positions", () => {
  it("joins differently formatted line labels across the official sources", () => {
    expect(normalizeBusLine("124 Sd")).toBe("124SD");
    expect(hasBusLine(["Ce1", "Bt2"], "CE1")).toBe(true);
    expect(hasBusLine(["Ce1", "Bt2"], "BT2")).toBe(true);
    expect(hasBusLine(["124 Sd"], "124")).toBe(false);
    const data = parseBuses([bus], new Date(now).toISOString());
    expect(livePositionStatus(data, "522")).toContain("1 bus de línea 522");
    expect(livePositionStatus(data, "CE1")).toContain("0 buses de línea CE1");
  });
  it("preserves longitude/latitude and interprets the documented timestamp as UTC", () => {
    const data = parseBuses([bus], new Date(now).toISOString());
    expect(data.features[0].geometry.coordinates).toEqual([-56.18, -34.9]);
    expect(data.features[0].properties).toMatchObject({ line: "522", destination: "Centro", timestamp: "2026-12-12T11:59:30.000Z" });
    expect(data.features[0].properties.detail).toContain("Uruguay");
  });

  it("does not plot malformed, non-bus, repeated or out-of-area positions", () => {
    const data = parseBuses([bus, bus, { ...bus, id: "3", vehicleType: "taxi" },
      { ...bus, id: "4", location: { type: "Point", coordinates: [0, 0] } }, { id: "5" }]);
    expect(data.features).toHaveLength(1);
    expect(data.rejected).toBe(4);
    expect(() => parseBuses({ error: "upstream" })).toThrow();
    expect(() => parseBuses([{ token: "sensitive" }])).toThrow("No se reconocieron");
    expect(parseBuses([]).features).toEqual([]);
  });

  it("excludes old and future telemetry without substituting fetch time", () => {
    const data = parseBuses([
      bus, { ...bus, id: "old", timestamp: new Date(now - maxBusAgeMs - 1).toISOString() },
      { ...bus, id: "future", timestamp: new Date(now + 61_000).toISOString() },
    ]);
    expect(recentBuses(data, now).features.map((feature) => feature.id)).toEqual(["22"]);
    expect(recentBuses(data, now + maxBusAgeMs + 61_001).features).toEqual([]);
  });
});

async function setup(fetcher: ReturnType<typeof vi.fn>) {
  vi.resetModules();
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("MONTEVIDEO_CLIENT_ID", "test-client");
  vi.stubEnv("MONTEVIDEO_CLIENT_SECRET", "test-secret");
  vi.useFakeTimers();
  vi.setSystemTime(now);
  return await import("./transit-api");
}
const auth = () => Response.json({ access_token: "test-token", expires_in: 300 });

describe("STM server cache and OAuth", () => {
  it("shares simultaneous fleet requests and reuses the token after the fleet cache expires", async () => {
    const fetcher = vi.fn().mockImplementationOnce(async () => auth())
      .mockImplementation(async () => Response.json([bus]));
    const api = await setup(fetcher);
    const [a, b] = await Promise.all([api.loadLiveBuses(), api.loadLiveBuses()]);
    expect(a.features).toHaveLength(1);
    expect(a).toEqual(b);
    await api.loadLiveBuses();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][1].body.get("client_secret")).toBe("test-secret");
    expect(fetcher.mock.calls[1][1].headers.Authorization).toBe("Bearer test-token");
    vi.setSystemTime(now + 31_000);
    await api.loadLiveBuses();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[2][0]).toBe("https://api.montevideo.gub.uy/api/transportepublico/buses");
    expect(JSON.stringify(a)).not.toMatch(/test-secret|test-token/);
  });

  it("does not call upstream when credentials are missing", async () => {
    const fetcher = vi.fn();
    const api = await setup(fetcher);
    vi.stubEnv("MONTEVIDEO_CLIENT_SECRET", "");
    await expect(api.loadLiveBuses()).rejects.toThrow("pendiente");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("honors 429 cooldowns without turning a failure into an empty fleet", async () => {
    const fetcher = vi.fn().mockImplementationOnce(async () => auth())
      .mockImplementationOnce(async () => new Response("private upstream response", { status: 429, headers: { "Retry-After": "120" } }))
      .mockImplementation(async () => Response.json([bus]));
    const api = await setup(fetcher);
    await expect(api.loadLiveBuses()).rejects.toThrow("no está disponible");
    vi.setSystemTime(now + 31_000);
    await expect(api.loadLiveBuses()).rejects.toThrow("Reintentá");
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.setSystemTime(now + 121_000);
    await expect(api.loadLiveBuses()).resolves.toHaveProperty("type", "FeatureCollection");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("gets a new token after expiry", async () => {
    const fetcher = vi.fn().mockImplementation(async (url: string) => url.includes("openid-connect") ? auth() : Response.json([bus]));
    const api = await setup(fetcher);
    await api.loadLiveBuses();
    vi.setSystemTime(now + 301_000);
    await api.loadLiveBuses();
    expect(fetcher.mock.calls.filter(([url]) => url.includes("openid-connect"))).toHaveLength(2);
  });
});
