import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ActionData } from "./action";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAtlasMcp } from "./atlas-mcp";
import { hasBusLine } from "./transit";
import { profileSeries, snapshotForArea, type ProfileData } from "./profiles";

const upstream = vi.hoisted(() => ({ loadLiveBuses: vi.fn() }));
vi.mock("./transit-api", () => upstream);

const manifest = JSON.parse(readFileSync("public/data/gtfs.json", "utf8"));
const geometry = JSON.parse(readFileSync("public/data/gtfs-routes.geojson", "utf8"));
let client: Client;
let server: ReturnType<typeof createAtlasMcp>;

beforeEach(async () => {
  upstream.loadLiveBuses.mockReset();
  server = createAtlasMcp();
  client = new Client({ name: "atlas-coverage-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});

afterEach(async () => { await client.close(); await server.close(); });

it("discovers Acción and matches public evidence, filters and pagination through MCP", async () => {
  const data: ActionData = JSON.parse(readFileSync("public/data/action.json", "utf8"));
  const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
  expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([
    expect.objectContaining({ id: "accion", file: "/data/action.json", date: data.through }),
  ]) });
  const first = data.cases[0];
  const page = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "accion", limite: 1 } });
  expect(page.structuredContent).toMatchObject({ total: data.cases.length, filas: [first], siguiente: 1 });
  const response = await client.callTool({ name: "consultar_accion", arguments: {
    buscar: first.stop, motivo: first.code, estado: first.status.toLowerCase(), vigente: first.active, caso: first.id,
  } });
  expect(response.structuredContent).toMatchObject({ total: 1, filas: [first], generatedAt: data.generatedAt });
  const excluded = await client.callTool({ name: "consultar_accion", arguments: { caso: first.id, vigente: !first.active } });
  expect(excluded.structuredContent).toMatchObject({ total: 0, filas: [] });
  for (const c of data.cases) {
    expect(c.reports.reduce((n, d) => n + d.received + d.processing, 0)).toBe(c.count);
    expect(c.reports.length).toBe(c.days);
    expect(c.days).toBeGreaterThanOrEqual(2);
  }
});

describe("public STM data through an MCP client", () => {
  it("discovers both official transport sources", async () => {
    const tools = await client.listTools();
    expect(tools.tools.some((tool) => tool.name === "extraer_dataset")).toBe(true);
    const response = await client.callTool({ name: "listar_fuentes", arguments: {} });
    const data = response.structuredContent as { sources: { id: string }[] };
    expect(data.sources.map((source) => source.id)).toEqual(expect.arrayContaining(["stm-live", "stm-gtfs"]));
  });

  it("retrieves actual public GTFS records, pagination, validity and line filters", async () => {
    const stops = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-gtfs", tipo_gtfs: "paradas", offset: 2, limite: 1 } });
    expect(stops.structuredContent).toMatchObject({ filas: [manifest.stops[2]], total: manifest.stops.length,
      siguiente: 3, vigencia: manifest.feed, sha256: manifest.sha256 });
    const routes = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-gtfs", linea: "ce1", limite: 1 } });
    const expected = geometry.features.filter((route: { properties: { lines: string[] } }) => hasBusLine(route.properties.lines, "ce1"));
    expect(expected.length).toBeGreaterThan(0);
    expect(routes.structuredContent).toMatchObject({ filas: [expected[0]], total: expected.length, archivo: "/data/gtfs-routes.geojson" });
    const lines = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-gtfs", tipo_gtfs: "lineas", linea: "ce1", limite: 1 } });
    const expectedLines = manifest.routes.filter((route: { line: string }) => hasBusLine([route.line], "ce1"));
    expect(lines.structuredContent).toMatchObject({ filas: [expectedLines[0]], total: expectedLines.length });
  });

  it("retrieves the shared live fleet with timestamps, coordinates and line pagination", async () => {
    const bus = { type: "Feature", id: "test-bus", geometry: { type: "Point", coordinates: [-56.18, -34.9] },
      properties: { line: "CE1", timestamp: "2026-12-12T08:00:00Z", destination: "Centro", title: "CE1", detail: "GPS", color: "#087f8c" } };
    upstream.loadLiveBuses.mockResolvedValue({ type: "FeatureCollection", fetchedAt: "2026-12-12T08:00:10Z", rejected: 0,
      features: [bus, { ...bus, id: "other", properties: { ...bus.properties, line: "522" } }] });
    const response = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-live", linea: "ce1", limite: 1 } });
    expect(response.structuredContent).toMatchObject({ filas: [bus], total: 1, siguiente: null,
      actualizado: "2026-12-12T08:00:10Z", antiguedadMaximaSegundos: 300, unidad: "buses" });
  });

  it("reports live failures without returning an empty fleet or upstream details", async () => {
    upstream.loadLiveBuses.mockRejectedValue(new Error("private upstream authentication detail"));
    const response = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-live" } });
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response)).not.toContain("private upstream");
    expect(response.structuredContent).toBeUndefined();
  });
});

describe("public neighborhood profiles through an MCP client", () => {
  const profiles: ProfileData = JSON.parse(readFileSync("public/data/profiles.json", "utf8"));

  it("discovers the profile data, new layers and all neighborhood profiles", async () => {
    const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
    expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([
      expect.objectContaining({ id: "profiles", file: "/data/profiles.json" }),
      expect.objectContaining({ id: "health-centers", file: "/data/health-centers.geojson" }),
      expect.objectContaining({ id: "public-spaces", file: "/data/public-spaces.geojson" }),
    ]) });
    const directory = await client.callTool({ name: "consultar_fichas", arguments: {} });
    expect(directory.structuredContent).toMatchObject({ archivo: "/data/profiles.json", barrios: profiles.areas.map(({ id, name, slug }) => ({ id, name, slug })) });
  });

  it("returns the same matched months, counts, rates and evidence as the profile", async () => {
    const area = profiles.areas.find((item) => item.slug === "cordon")!;
    const report = profiles.reports.find((item) => item.id === "robbery")!;
    const result = await client.callTool({ name: "consultar_fichas", arguments: { barrios: ["Cordón"], anio: 2025, indicador: "robbery" } });
    expect(result.structuredContent).toMatchObject({ anio: 2025, insumos: profiles.inputs,
      fichas: [{ barrio: area, series: [profileSeries(profiles, report, 2025, [area.id])] }] });
  });

  it.each(["health-centers", "public-spaces"])("retrieves the actual geometry and public fields for %s", async (source) => {
    const inventory = JSON.parse(readFileSync(`public/data/${source}.geojson`, "utf8"));
    const response = await client.callTool({ name: "extraer_dataset", arguments: { fuente: source, offset: 1, limite: 1 } });
    expect(response.structuredContent).toMatchObject({ filas: [inventory.features[1]], total: inventory.features.length, siguiente: 2 });
    expect(Object.keys(inventory.features[1].properties).sort()).toEqual(["assetId", "color", "detail", "kind", "title"]);
  });

  it("filters by topic and returns the same ASSE category counts as the cards", async () => {
    const area = profiles.areas.find((item) => item.slug === "cordon")!;
    const inventory = profiles.snapshots.find((item) => item.id === "health-centers")!;
    const response = await client.callTool({ name: "consultar_fichas", arguments: { barrios: [area.slug], tema: "salud" } });
    expect(response.structuredContent).toMatchObject({ temas: [{ id: "salud" }],
      fichas: [{ series: [], inventarios: [snapshotForArea(inventory, area.id)] }] });
  });
});

describe("public education, care and emergency-service inventories", () => {
  const sources = ["schools", "high-schools", "utu", "teacher-training", "caif", "fire-stations", "police-stations", "domestic-violence-units"];

  it("includes ANEP and CAIF exactly once in the education and care topic", async () => {
    const response = await client.callTool({ name: "consultar_fichas", arguments: { barrios: ["cordon"], tema: "educacion" } });
    const data = response.structuredContent as { temas: { id: string }[]; fichas: { inventarios: { id: string }[] }[] };
    expect(data.temas.map((topic) => topic.id)).toEqual(["educacion"]);
    expect(data.fichas[0].inventarios.map((item) => item.id).sort()).toEqual(["caif", "high-schools", "schools", "teacher-training", "utu"]);
  });

  it.each(sources)("discovers and retrieves the same public records and provenance for %s", async (id) => {
    const inventory = JSON.parse(readFileSync(`public/data/${id}.geojson`, "utf8"));
    const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
    expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([
      expect.objectContaining({ id, file: `/data/${id}.geojson`, date: inventory.observedAt,
        resourceUrl: inventory.resourceUrl, fetchedAt: inventory.fetchedAt, sha256: inventory.sha256, license: inventory.license }),
    ]) });
    const result = await client.callTool({ name: "extraer_dataset", arguments: { fuente: id, offset: 1, limite: 1 } });
    expect(result.structuredContent).toMatchObject({ archivo: `/data/${id}.geojson`, filas: [inventory.features[1]],
      total: inventory.features.length, siguiente: 2, coordenadas: "EPSG:4326 · longitud, latitud" });
    const last = await client.callTool({ name: "extraer_dataset", arguments: { fuente: id, offset: inventory.features.length - 1, limite: 50 } });
    expect(last.structuredContent).toMatchObject({ filas: [inventory.features.at(-1)], siguiente: null });
    expect(new Set(inventory.features.map((feature: { id: string }) => feature.id)).size).toBe(inventory.features.length);
    for (const feature of inventory.features) {
      expect(Object.keys(feature.properties).sort()).toEqual(["assetId", "color", "detail", "kind", "title"]);
    }
    const profiles = JSON.parse(readFileSync("public/data/profiles.json", "utf8"));
    const snapshot = profiles.snapshots.find((item: { id: string }) => item.id === id);
    expect(snapshot.total + snapshot.unmatched).toBe(inventory.features.length);
    const directory = await client.callTool({ name: "consultar_fichas", arguments: { indicador: id } });
    expect(directory.isError).not.toBe(true);
    expect(directory.structuredContent).toMatchObject({ indicadores: [expect.objectContaining({ id, source: id })] });
  });
});
