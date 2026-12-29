import type { Lighting, LightingGrid } from "./lighting";
import { reportKeys, type Security } from "./security";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { facilities, investmentImpact, urbanView, type Urban, type Zone } from "./urban";
import { heatKeys, heatGroups, heatLabels, type HeatRow } from "./heatmaps";
import type { ActionData } from "./action";
import type { Release } from "./facts";
import { project } from "../app/accion/project";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAtlasMcp } from "./atlas-mcp";
import { clock, passesOn, type BusLineTimes } from "./bus-times";
import { hasBusLine, type TransitCorridors, type TransitFrequency, type TransitLineDetails } from "./transit";
import { profileSeries, snapshotForArea, type ProfileData } from "./profiles";

const upstream = vi.hoisted(() => ({ loadLiveBuses: vi.fn() }));
vi.mock("./transit-api", () => upstream);
const ute = vi.hoisted(() => ({ loadLiveChargers: vi.fn() }));
vi.mock("./chargers-api", () => ute);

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

it("discovers Hechos and reproduces the public night comparisons and graph inputs", async () => {
  const data: Release = JSON.parse(readFileSync("public/data/facts.json", "utf8"));
  const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
  expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([
    expect.objectContaining({ id: "hechos", file: "/data/facts.json", mcp: expect.stringContaining("consultar_hechos"),
      generatedAt: data.dataUpdatedAt, reuseTerms: expect.any(String) }),
  ]) });
  const raw = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "hechos", limite: 1 } });
  expect(raw.structuredContent).toMatchObject({ total: data.comparisons.length, filas: [data.comparisons[0]], siguiente: 1 });
  const nights = data.comparisons.filter(item => item.securityMap);
  const response = await client.callTool({ name: "consultar_hechos", arguments: { tema: "noche", limite: 1, offset: 1 } });
  const item = nights[1];
  expect(response.structuredContent).toMatchObject({ total: 3, siguiente: 2, barrio: "comparar",
    dataUpdatedAt: data.dataUpdatedAt, inputs: data.inputs, filas: [{
      id: item.id, layers: item.layers, periods: item.cross.periods, rho: item.cross.rho, rawRho: item.cross.rawRho,
      hypothesis: item.hypothesis.cross, purpose: item.purpose, note: item.note, allHours: item.allHours,
      unit: "registros por 1.000 hab.",
      observations: item.cross.counts.map(([id, pop, a, b]) => ({
        label: data.neighborhoods[id], x: a * 1000 / pop, y: b * 1000 / pop, raw: [id, pop, a, b],
      })),
    }] });
  for (const args of [{ tema: "noche", barrio: "Centro" }, { anterior: true, comparacion: item.id }])
    expect((await client.callTool({ name: "consultar_hechos", arguments: args })).isError).toBe(true);
});

it("matches monthly changes for a named barrio and the preceding neighborhood window", async () => {
  const data: Release = JSON.parse(readFileSync("public/data/facts.json", "utf8"));
  const item = data.comparisons.find(item => item.id === "arbolado-caidas")!;
  const [area, name] = Object.entries(data.neighborhoods)[0];
  const { periods, series } = item.monthly!;
  const query = { comparacion: item.id, tema: "servicios" };
  const response = await client.callTool({ name: "consultar_hechos", arguments: { ...query, barrio: name } });
  expect(response.structuredContent).toMatchObject({ total: 1, barrio: area, filas: [{
    id: item.id, periods, rho: series[area].rho, hypothesis: item.hypothesis.monthly, purpose: item.purpose, note: item.note,
    observations: series[area].counts.map(([a, a0, b, b0], i) => ({
      raw: [periods[i], a, a0, b, b0], x: a - a0, y: b - b0,
    })),
  }] });
  const previous = await client.callTool({ name: "consultar_hechos", arguments: { ...query, anterior: true } });
  expect(previous.structuredContent).toMatchObject({ total: 1, barrio: "comparar", filas: [{
    id: item.id, periods: item.cross.previous!.periods, rho: item.cross.previous!.rho, hypothesis: item.hypothesis.cross,
  }] });
});

it("keeps the lighting alias on the nighttime comparisons and omits retired pairs", async () => {
  const query = (args: Record<string, string>) => client.callTool({ name: "consultar_hechos", arguments: args });
  const result = await query({ tema: "alumbrado" });
  expect(result.structuredContent).toMatchObject({ total: 3, barrio: "comparar" });
  expect((await query({ comparacion: "alumbrado-arbolado" })).isError).toBe(true);
});

it("discovers Acción and matches public evidence, filters and pagination through MCP", async () => {
  const data: ActionData = JSON.parse(readFileSync("public/data/action.json", "utf8"));
  const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
  expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([
    expect.objectContaining({ id: "accion", file: "/data/action.json", date: data.through }),
  ]) });
  const first = data.cases[0];
  const lights = data.cases.filter(c => c.code === "821");
  expect(lights.length).toBeGreaterThan(0);
  const lighting = await client.callTool({ name: "consultar_accion", arguments: { motivo: "821", limite: 1 } });
  expect(lighting.structuredContent).toMatchObject({ total: lights.length, filas: [lights[0]], totals: { "821": data.totals["821"] } });
  const page = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "accion", limite: 1 } });
  expect(page.structuredContent).toMatchObject({ total: data.cases.length, filas: [first], siguiente: 1 });
  const response = await client.callTool({ name: "consultar_accion", arguments: {
    buscar: first.stop, motivo: first.code, estado: first.status.toLowerCase(), vigente: first.active, caso: first.id,
  } });
  expect(response.structuredContent).toMatchObject({ total: 1, filas: [first], generatedAt: data.generatedAt });
  const excluded = await client.callTool({ name: "consultar_accion", arguments: { caso: first.id, vigente: !first.active } });
  expect(excluded.structuredContent).toMatchObject({ total: 0, filas: [] });
  for (const c of data.cases) {
    const [x, y] = project(c.coordinates);
    expect(x >= 0 && x <= 800 && y >= 0 && y <= 430).toBe(true);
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

  it("discovers the explorer datasets and retrieves the same route, corridor and frequency values as the map", async () => {
    const details: TransitLineDetails = JSON.parse(readFileSync("public/data/stm-line-details.json", "utf8"));
    const corridors: TransitCorridors = JSON.parse(readFileSync("public/data/stm-corridors.geojson", "utf8"));
    const frequency: TransitFrequency = JSON.parse(readFileSync("public/data/frequency.json", "utf8"));
    const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
    expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([
      expect.objectContaining({ id: "stm-line-details", file: "/data/stm-line-details.json" }),
      expect.objectContaining({ id: "stm-corridors", file: "/data/stm-corridors.geojson" }),
      expect.objectContaining({ id: "calor-frecuencia", file: "/data/frequency.json" }),
    ]) });
    const line = details.lines.find(record => record.line === "CE1")!;
    const entries = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-line-details", linea: "ce1", limite: 1 } });
    expect(entries.structuredContent).toMatchObject({ filas: [line], sha256: manifest.sha256, total: 1 });
    expect(line.variants.length).toBeGreaterThan(1);
    expect(line.departures).toHaveLength(168);
    expect(line.departures.every((value, hour) => value === line.variants.reduce((total, variant) => total + variant.departures[hour], 0))).toBe(true);
    const cells = corridors.features.filter(cell => cell.properties.lines.includes("CE1"));
    expect(cells.length).toBeGreaterThan(1);
    expect(cells.every(cell => cell.properties.count === cell.properties.lines.length)).toBe(true);
    const corridor = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-corridors", linea: "ce1", offset: 1, limite: 1 } });
    expect(corridor.structuredContent).toMatchObject({ filas: [cells[1]], sha256: manifest.sha256, total: cells.length, siguiente: 2 });
    const stop = frequency.stops[0];
    const hourly = await client.callTool({ name: "consultar_calor", arguments: { mapa: "frecuencia", vista: "paradas", dia: "domingo", hora: 22, limite: 1 } });
    expect(hourly.structuredContent).toMatchObject({ filas: [{ id: stop.id, coordenadas: stop.coordinates, valor: stop.departures[6 * 24 + 22] }] });
  });

  it("returns every scheduled pass at a stop on a chosen day", async () => {
    const call = (args: object) => client.callTool({ name: "extraer_dataset", arguments: { fuente: "stm-horarios", ...args } });
    const response = await call({ parada: "3447", dia: "martes", linea: "183", limite: 5 });
    const file: BusLineTimes = JSON.parse(readFileSync("public/data/stm/183.json", "utf8"));
    const expected = passesOn(file, "3447", 1);
    expect(expected.length).toBeGreaterThan(50);
    expect(response.structuredContent).toMatchObject({ dia: "martes", total: expected.length,
      parada: { id: "3447" }, filas: expected.slice(0, 5).map(pass => ({ linea: "183", hora: clock(pass.minute), destino: pass.variant.destination })) });
    expect((await call({ linea: "183", limite: 1 })).structuredContent).toMatchObject({ total: file.variants.length, filas: [file.variants[0]] });
    expect((await call({ parada: "99999999" })).isError).toBe(true);
    expect((await call({ dia: "martes" })).isError).toBe(true);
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

describe("live chargers through an MCP client", () => {
  const charger = { id: "ute-7", nombre: "Uno", coordenadas: [-56.18, -34.9], red: "PUBLIC", estado: "libre", direccion: null, lugar: "Centro, Montevideo", conectores: ["CCS2"], grupos: [{ tipo: "CCS2", cantidad: 4, potencia: 60, cable: true }], porConector: { CCS2: "libre" }, potencia: 60, cable: "incluido" };
  const call = (args: object) => client.callTool({ name: "extraer_dataset", arguments: { fuente: "ute-live", ...args } });

  it("returns the state of the page with its time and filters", async () => {
    ute.loadLiveChargers.mockResolvedValue({ actualizado: "2026-12-29T12:00:00Z", descartados: 1,
      cargadores: [charger, { ...charger, id: "ute-8", estado: "ocupado" }, { ...charger, id: "ute-9", red: "TAXI", conectores: ["Tipo 2"], grupos: null, porConector: { "Tipo 2": "libre" }, potencia: 22, cable: "propio" }] });
    expect((await call({ limite: 1 })).structuredContent).toMatchObject({ actualizado: "2026-12-29T12:00:00Z", descartadosPorFormato: 1, total: 3, siguiente: 1, filas: [charger], fuente: { id: "ute-live", publisher: "UTE" } });
    expect((await call({ estado: "libre", conector: "CCS2", red: "PUBLIC" })).structuredContent).toMatchObject({ total: 1, filas: [charger] });
    expect((await call({ potencia_minima: 50 })).structuredContent).toMatchObject({ total: 2 });
    expect((await call({ cable: "propio" })).structuredContent).toMatchObject({ total: 1, filas: [{ id: "ute-9" }] });
    expect((await call({ fuente: "ev-chargers", estado: "libre" })).isError).toBe(true);
  });

  it("reports a failure instead of an empty country, without upstream details", async () => {
    ute.loadLiveChargers.mockRejectedValue(new Error("private upstream detail"));
    const response = await call({});
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response)).not.toContain("private upstream");
  });
});

describe("public neighborhood profiles through an MCP client", () => {
  const profiles: ProfileData = JSON.parse(readFileSync("public/data/profiles.json", "utf8"));

  it("discovers MIEM charging sites and filters the map records by access before pagination", async () => {
    const id = "ev-chargers";
    const inventory = JSON.parse(readFileSync("public/data/ev-chargers.geojson", "utf8"));
    const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
    const source = { id, publisher: "MIEM · UTE", file: "/data/ev-chargers.geojson", url: inventory.sourceUrl,
      resourceUrl: inventory.resourceUrl, fetchedAt: inventory.fetchedAt, date: inventory.observedAt,
      sha256: inventory.sha256, license: null, reuseTerms: inventory.reuseTerms };
    expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([expect.objectContaining(source)]) });
    const all = await client.callTool({ name: "extraer_dataset", arguments: { fuente: id, limite: 50 } });
    expect(all.structuredContent).toMatchObject({ fuente: source, unidad: "ubicaciones", potencia: "kW",
      total: inventory.features.length, filas: inventory.features.slice(0, 50) });
    const snapshot = profiles.snapshots.find((item) => item.id === id)!;
    expect(snapshot.total + snapshot.unmatched!).toBe(inventory.features.length);
    for (const [acceso, kind] of [["publico", "Público"], ["taxis", "Uso exclusivo para taxis"]]) {
      const expected = inventory.features.filter((f: { properties: { kind: string } }) => f.properties.kind === kind);
      expect(expected.length).toBeGreaterThan(0);
      const page = await client.callTool({ name: "extraer_dataset", arguments: {
        fuente: id, acceso, offset: expected.length - 1, limite: 1,
      } });
      expect(page.structuredContent).toMatchObject({ acceso, filas: [expected.at(-1)], total: expected.length, siguiente: null });
    }
    const area = profiles.areas.find((a) => snapshot.values[a.id] > 0)!;
    const response = await client.callTool({ name: "consultar_fichas", arguments: {
      barrios: [area.slug], indicador: id, tema: "transporte",
    } });
    expect(response.structuredContent).toMatchObject({ fichas: [{ inventarios: [snapshotForArea(snapshot, area.id)] }] });
  });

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

describe("heatmaps through a read-only MCP client", () => {
  const read = (file: string) => JSON.parse(readFileSync("public/data/" + file, "utf8"));
  const request = (mapa: string, filters: Record<string, string | number | boolean> = {}) =>
    client.callTool({ name: "consultar_calor", arguments: { mapa, limite: 1, ...filters } });

  it("discovers all heatmaps and retrieves the same rows via both tools", async () => {
    const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
    expect(Object.values(heatGroups).flat().sort()).toEqual([...heatKeys].sort());
    for (const mapa of heatKeys) {
      const fuente = "calor-" + mapa;
      expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([expect.objectContaining({
        id: fuente, title: heatLabels[mapa], reuseTerms: expect.any(String), file: expect.any(String), mcp: "consultar_calor · mapa " + mapa,
      })]) });
      const first = await request(mapa);
      expect(first.structuredContent).toMatchObject({ mapa, siguiente: 1, unidad: expect.any(String) });
      const bulk = await client.callTool({ name: "extraer_dataset", arguments: { fuente, limite: 1 } });
      expect(bulk.structuredContent).toEqual(first.structuredContent);
    }
  });

  it("matches the public Seguridad snapshot across hours, pages and zones", async () => {
    const { mapas, generatedAt } = read("security.json") as Security;
    for (const mapa of reportKeys) {
      const { desde, hasta, resourceUrl, filas } = mapas[mapa];
      for (const franja of ["todo", "noche"] as const) {
        const response = await request(mapa, { franja, offset: 2, limite: 3 });
        expect(response.structuredContent).toMatchObject({
          filtros: { franja }, archivo: "/data/security.json", cobertura: { desde, hasta, generatedAt, resourceUrl },
          total: filas.length, siguiente: 5, geografia: expect.stringContaining("neighborhoods.geojson"),
          filas: filas.slice(2, 5).map(r => ({ id: r.id, nombre: r.nombre, valor: r[franja] })),
        });
        expect((await request(mapa, { franja, zona: filas[7].id })).structuredContent)
          .toMatchObject({ total: 1, filas: [{ id: filas[7].id, valor: filas[7][franja] }] });
      }
    }
    expect(heatGroups.Seguridad).toEqual(["microzonas", ...reportKeys, "homicidios"]);
    expect(mapas).not.toHaveProperty("alumbrado");
    expect(heatGroups.Alumbrado).toEqual(["alumbrado-100m", "alumbrado"]);
    const lighting = read("alumbrado.json") as Lighting;
    const row = lighting.filas[1];
    expect((await request("alumbrado", { zona: row.id })).structuredContent)
      .toMatchObject({ archivo: "/data/alumbrado.json", total: 1, filas: [row], cobertura: { hasta: lighting.hasta, indicador: "lighting" } });
    for (const mapa of ["alumbrado", "homicidios", "delitos"])
      expect((await request(mapa, { franja: "noche" })).isError).toBe(true);
    expect((await request("arrebatos", { hora: 22 })).isError).toBe(true);
  });

  it("exports the precinct polygons and preserves suppression in homicide queries", async () => {
    const snapshot = read("security.json") as Security;
    const geo = read("seccionales.geojson");
    const result = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "seccionales", offset: 1, limite: 1 } });
    expect(result.structuredContent).toMatchObject({ total: 25, filas: [geo.features[1]],
      fuente: { sha256: geo.sha256, reuseTerms: expect.any(String) } });
    const layer = snapshot.mapas.homicidios;
    const all = await request("homicidios", { limite: 25 });
    expect(all.structuredContent).toMatchObject({ total: 25, geografia: expect.stringContaining("seccionales.geojson"),
      filas: layer.filas, cobertura: { sha256: layer.sha256, reserva: [1, 4] } });
    for (const row of layer.filas) {
      if (row.valor === null) {
        const one = await request("homicidios", { zona: row.id });
        expect(one.structuredContent).toMatchObject({ total: 1, filas: [{ valor: null, rango: [1, 4] }] });
      } else expect(row.valor === 0 || row.valor >= 5).toBe(true);
    }
  });

  it("joins microzone counts to the exported polygons for each category and time filter", async () => {
    const { mapas, generatedAt } = read("security.json") as Security;
    const source = mapas.microzonas;
    const geo = read("microzonas.geojson");
    const shape = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "microzonas", offset: 2, limite: 1 } });
    expect(shape.structuredContent).toMatchObject({ total: source.filas.length, filas: [geo.features[2]], fuente: { generatedAt } });
    const row = source.filas[2];
    expect(geo.features[2].properties.id).toBe(row.id);
    for (const franja of ["todo", "noche"] as const) {
      for (const indicador of ["todos", ...reportKeys] as const) {
        const keys = reportKeys.filter(key => indicador === "todos" || key === indicador);
        const expected = keys.reduce((n, k) => n + row.denuncias[k][franja], 0);
        const skipped = keys.reduce((n, k) => n + source.sinPoligono[k][franja], 0);
        const original = keys.reduce((n, k) => n + mapas[k].filas.reduce((v, r) => v + r[franja], 0), 0);
        const one = await request("microzonas", { indicador, franja, zona: row.id });
        expect(one.structuredContent).toMatchObject({ total: 1, filtros: { indicador, franja },
          cobertura: { generatedAt, conPoligono: original - skipped, sinPoligono: skipped },
          filas: [{ id: row.id, seccionales: row.seccionales, barrio: row.barrio, valor: expected }] });
      }
    }
    expect((await request("microzonas", { indicador: "homicidios" })).isError).toBe(true);
    expect((await request("arrebatos", { zona: row.id })).isError).toBe(true);
  });

  it("retrieves the same 100 m cells, coordinates and repeat months as the public grid", async () => {
    const { filas, generatedAt, totalReclamos } = read("alumbrado-100m.json") as LightingGrid;
    const sample = filas[103];
    const page = await request("alumbrado-100m", { offset: 102, limite: 2 });
    expect(page.structuredContent).toMatchObject({ archivo: "/data/alumbrado-100m.json", siguiente: 104,
      total: filas.length, filas: filas.slice(102, 104), cobertura: { celdaMetros: 100, generatedAt, totalReclamos } });
    const months = await request("alumbrado-100m", { indicador: "meses", zona: sample.id });
    expect(months.structuredContent).toMatchObject({ total: 1, unidad: "meses con reclamos",
      filas: [{ ...sample, valor: sample.mesesConReclamos, reclamos: sample.valor }] });
    const invalid: Record<string, string>[] = [{ franja: "noche" }, { indicador: "todos" }, { zona: "1-2" }];
    for (const args of invalid)
      expect((await request("alumbrado-100m", args)).isError).toBe(true);
  });

  it("retrieves the two spatial sources through the catalog and paged exports", async () => {
    const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
    for (const fuente of ["urban-census", "urban-streets"]) {
      const inventory = read(fuente + ".geojson");
      const source = { id: fuente, fetchedAt: inventory.fetchedAt, sha256: inventory.sha256, reuseTerms: expect.any(String) };
      expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining([expect.objectContaining(source)]) });
      const result = await client.callTool({ name: "extraer_dataset", arguments: { fuente, offset: 2, limite: 1 } });
      expect(result.structuredContent).toMatchObject({ fuente: source, filas: [inventory.features[2]], total: inventory.features.length });
    }
  });

  it("compares the same months a year apart and refuses incomplete windows", async () => {
    const profiles = read("profiles.json") as ProfileData;
    const series = profiles.reports.find(r => r.id === "lighting")!;
    const index = profiles.areas.findIndex(a => a.name === "La Paloma Tomkinson");
    const values = series.values[profiles.areas[index].id];
    for (const meses of [3, 6, 12]) {
      const sum = (arr: number[]) => arr.reduce((n, v) => n + v, 0);
      const anterior = sum(values.slice(-12 - meses, -12)), actual = sum(values.slice(-meses));
      expect((await request("tendencias", { meses, offset: index })).structuredContent).toMatchObject({
        filas: [{ valor: actual - anterior, comparacion: { anterior, actual } }],
      });
      expect((await request("tendencias", { meses, mes: series.periods[10 + meses] })).isError).toBe(true);
    }
  });

  it("matches the population, hourly service, gaps and incremental service catchment for one zone", async () => {
    const { zones } = read("urban.json") as import("./urban").Urban;
    const zone = zones.find(z => z.population && z.metres && z.metres[1] > 1200)!;
    const offset = zones.filter(z => z.population && z.metres).indexOf(zone);
    const transit = await request("transporte", { hora: 3, dia: "sábado", offset: zones.filter(z => z.population).indexOf(zone) });
    expect(transit.structuredContent).toMatchObject({ filas: [{ id: zone.id, valor: zone.departures[123], poblacion: zone.population }] });
    const combined = await client.callTool({ name: "consultar_calor", arguments: {
      mapa: "brechas", factores: ["salud", "frecuencia"], dia: "sábado", hora: 3, offset, limite: 1,
    } });
    expect(combined.structuredContent).toMatchObject({ filas: [{ id: zone.id, valor: 1 + Number(zone.departures[123] < 6) }] });
    expect((await request("caminata", { offset })).structuredContent).toMatchObject({
      filas: [{ id: zone.id, valor: zone.doorMetres!.slice(0, 6).filter(m => m <= 1200).length }],
    });
    for (const [edad, pace] of [["ninos", 71], ["mayores", 75], ["80", 57]] as const) {
      const view = (await request("caminata", { edad, zona: zone.id })).structuredContent as {
        filas: { valor: number; minutos: Record<string, number> }[]; cobertura: { alcance: { personas: number; adultos: number }[] } };
      expect(view.filas[0].valor).toBe(zone.doorMetres!.slice(0, 6).filter(m => m <= 15 * pace).length);
      expect(view.filas[0].minutos["Salud (ASSE)"]).toBe(Math.ceil(zone.doorMetres![1] / pace));
      const reach = (limit: number) => zones.reduce((n, z) => n + (z.doorMetres && z.doorMetres[1] <= limit ? z.population : 0), 0);
      expect(view.cobertura.alcance[1]).toMatchObject({ personas: reach(15 * pace), adultos: reach(1200) });
    }
    expect((await request("brechas", { edad: "80" })).isError).toBe(true);
    expect((await request("brechas", { veredas: true })).isError).toBe(true);
    const extra = zones.flatMap(z => {
      if (!z.population || !z.doorMetres) return [];
      const near = z.sidewalkMetres!.filter((_, i) => z.doorMetres![i] <= 855);
      const sum = (part: number) => near.reduce((n, route) => n + route[part], 0);
      if (sum(0) && sum(1) / sum(0) < 0.5) return [];
      return [{ id: z.id, population: z.population, metres: z.doorMetres.map((m, i) => m + 0.08 * z.sidewalkMetres![i][2] + 0.5 * z.sidewalkMetres![i][3]) }];
    });
    const surveyed = (await request("caminata", { edad: "80", veredas: true, limite: 5 })).structuredContent as {
      total: number; filas: { id: string; valor: number }[]; cobertura: { residentesIncluidos: number; residentesSinRelevar: number; alcance: { personas: number }[] } };
    expect(surveyed.total).toBe(extra.length);
    expect(surveyed.filas.map(f => [f.id, f.valor])).toEqual(extra.slice(0, 5).map(z => [z.id, z.metres.filter(m => m <= 855).length]));
    expect(surveyed.cobertura.alcance[1].personas).toBe(extra.reduce((n, z) => n + (z.metres[1] <= 855 ? z.population : 0), 0));
    expect(surveyed.cobertura.residentesIncluidos + surveyed.cobertura.residentesSinRelevar)
      .toBe(zones.reduce((n, z) => n + (z.doorMetres ? z.population : 0), 0));
    const gain = zone.nearby.map(i => zones[i]).filter(z => z.metres![1] > 1200);
    const simulated = await request("inversion", { servicio: "salud", modelo: "general", zona: zone.id });
    expect(simulated.structuredContent).toMatchObject({ filas: [{ id: zone.id, nuevasZonas: gain.map(z => z.id),
      valor: gain.reduce((n, z) => n + z.population, 0) }] });
    const single = await request("inversion", { servicio: "salud", modelo: "general", zona: zone.id });
    expect(single.structuredContent).toMatchObject({ total: 1, filas: [{ id: zone.id, sitio: zone.site }] });
    expect((await request("inversion", { hora: 1 })).isError).toBe(true);
  });

  it("publishes connected sites and simulates each service from the same public inventory", async () => {
    const data = read("urban.json") as import("./urban").Urban;
    const zone = data.zones.find(z => z.metres && z.nearby.length > 10)!;
    for (const [servicio, fuente] of Object.entries({
      policia: "police-stations", bomberos: "fire-stations", genero: "domestic-violence-units",
      escuelas: "schools", liceos: "high-schools", utu: "utu", docentes: "teacher-training",
      cargadores: "ev-chargers", contenedores: "containers",
    })) {
      const inventory = read(fuente + ".geojson");
      const [id, nombre, ...coordenadas] = data.inventory[fuente][0];
      const record = inventory.features.find((f: {properties: {assetId: string}}) => f.properties.assetId === id);
      expect(record.geometry.coordinates).toEqual(coordenadas);
      const points = await request("inversion", { servicio, modelo: "general", vista: "puntos" });
      expect(points.structuredContent).toMatchObject({ total: data.matched[servicio][0],
        fecha: data.dates[fuente], filas: [{ id, nombre, fuente, coordenadas }] });
      const i = Object.keys(data.sources).indexOf(servicio);
      const gain = zone.nearby.map(j => data.zones[j]).filter(z => z.metres![i] > 1200);
      const model = await request("inversion", { servicio, modelo: "general", minutos: 15, zona: zone.id });
      expect(model.structuredContent).toMatchObject({ filas: [{ minutosActuales: Math.ceil(zone.metres![i] / 80),
        valor: gain.reduce((n, z) => n + z.population, 0), nuevasZonas: gain.map(z => z.id) }] });
    }
    expect((await request("inversion", { vista: "paradas" })).isError).toBe(true);
    expect((await request("frecuencia", { vista: "puntos" })).isError).toBe(true);
  });

  it("keeps crossing the 15 minute threshold separate from savings for already served residents", () => {
    const prior = [1201, 1200, 1200, 1000, 50, 1300];
    const zones = prior.map((metres, i) => ({ population: 2 ** i, metres: [metres], id: String(i) })) as Zone[];
    const candidate = { nearby: [0, 1, 2, 3, 4, 5], walkMetres: [1200, 1120, 1121, 1000, 90, 1201] } as Zone;
    expect(investmentImpact(candidate, zones, 0)).toMatchObject({
      alcance: 31, valor: 1, nuevoAcceso: 1, mejora: 2, minutosPersona: 5.95, zonasDestacadas: ["0"], nuevasZonas: ["0"], conAccesoPrevio: 30, ahorroDesdeUnMinuto: 2, ahorroMenorUnMinuto: 4,
    });
  });

  it("keeps ranks mutually interpretable across the selected distance and savings cutoffs", () => {
    const zones = [700, 400, 390, 230, 900].map((m, i) => ({ population: 10, metres: [m], id: String(i) })) as Zone[];
    const candidate = { nearby: [0, 1, 2, 3, 4], walkMetres: [400, 240, 231, 240, 401] } as Zone;
    const settings = { minutos: 5, ahorro: 2, modelo: "general" as const };
    for (const [orden, valor, ids] of [["acceso", 10, ["0"]], ["mejora", 10, ["1"]], ["tiempo", 77.38, ["0","1","2"]]] as const) {
      expect(investmentImpact(candidate, zones, 0, { ...settings, orden })).toMatchObject({
        alcance: 40, conAccesoPrevio: 30, valor, nuevoAcceso: 10, mejora: 10, zonasDestacadas: ids,
      });
    }
  });

  it("reranks a duplicate and a disjoint proposal after fixing the first site", () => {
    const data = { network: "general", maxMetres: 1200, sources: { caif: ["caif"] },
      matched: { caif: [1,1] }, categories: ["a","b","c","caif"], variants: {}, dates: { caif: "2025" }, streets: "2025",
      zones: ["A","B","C"].map((id,i) => ({ id, site: [i,0], siteArea: id, population: [10000,0,6000][i],
        metres: [i === 0 ? 401 : 9000], nearby: [i === 2 ? 2 : 0], walkMetres: [i === 2 ? 300 : 400] })) } as unknown as Urban;
    const run = (base?: string) => urbanView("inversion", data, { servicio: "caif", minutos: 5, base }, []);
    expect(run().filas.map(r => [r.id, r.valor, r.puesto])).toEqual([["A",10000,1], ["B",10000,1], ["C",6000,3]]);
    expect(run().filas[0].sensibilidad).toEqual([{ minutos: 4, valor: 0, puesto: 2 }, { minutos: 6, valor: 0, puesto: 2 }]);
    expect(run("A").filas).toMatchObject([
      { id: "C", nuevoAcceso: 6000, totalCombinado: 16000, solapamiento: 0, minutosPersona: 67500 },
      { id: "B", nuevoAcceso: 0, totalCombinado: 10000, solapamiento: 10000, minutosPersona: 0, mejora: 0 },
    ]);
  });

  it("returns conditional coverage, omitted facilities and alternative ASSE estimates through MCP", async () => {
    const data = read("urban-drive.json") as Urban;
    const { filas } = (await request("inversion", { servicio: "policia", limite: 2 })).structuredContent as { filas: HeatRow[] };
    const [a,b] = filas;
    const union = new Set([...a.nuevasZonas!, ...b.nuevasZonas!]);
    const total = data.zones.reduce((n,z) => n + (union.has(z.id) ? z.population : 0), 0);
    const second = await request("inversion", { servicio: "policia", base: a.id, zona: b.id });
    expect(second.structuredContent).toMatchObject({ cobertura: { revision: data.revision, base: { id: a.id } },
      filas: [{ totalCombinado: total, nuevoAcceso: total - a.valor, solapamiento: a.valor + b.valor - total }] });
    for (const [k, [matched, count]] of Object.entries(data.matched)) expect(data.unmatched[k]).toHaveLength(count - matched);
    const omitted = await request("inversion", { servicio: "bomberos", vista: "excluidos" });
    const first = data.unmatched.bomberos[0];
    expect(omitted.structuredContent).toMatchObject({ filas: [{ id: first.id, valor: first.offsetMetres, motivo: first.reason }] });
    expect((await request("inversion", { base: "9999999999" })).isError).toBe(true);
    expect((await request("inversion", { vista: "excluidos", base: a.id })).isError).toBe(true);
    const primary = await request("inversion", { modelo: "primaria", zona: a.id });
    const other = (primary.structuredContent as {filas: HeatRow[]}).filas[0].valor;
    expect((await request("inversion", { zona: a.id })).structuredContent).toMatchObject({ filtros: { modelo: "general" }, filas: [{ nuevaCoberturaAlternativa: other }] });
  });

  it("orders the public results by the requested metric before pagination", async () => {
    for (const [orden, field] of [["acceso", "nuevoAcceso"], ["mejora", "mejora"], ["tiempo", "minutosPersona"]] as const) {
      const args = { servicio: "reciclaje", orden, minutos: 8, ahorro: 2 };
      const result = await request("inversion", { ...args, limite: 10 });
      const { filas } = result.structuredContent as { filas: HeatRow[] };
      expect(filas.every((r, i) => r.valor === r[field] && (!i || filas[i - 1].valor >= r.valor))).toBe(true);
      const next = await request("inversion", { ...args, offset: 9 });
      expect(next.structuredContent).toMatchObject({ filas: [{ id: filas[9].id }] });
    }
  });

  it("retrieves a driving scenario and rejects unsupported models and thresholds", async () => {
    const data = read("urban-drive.json") as Urban;
    const site = data.zones.find(z => z.site && z.nearby.length > 200)!;
    const target = Object.keys(data.sources).indexOf("bomberos");
    const relevant = site.nearby.filter((_, j) => site.roadMetres![j] <= 1200).map(i => data.zones[i]);
    const nuevoAcceso = relevant.filter(z => z.metres![target] > 1200).reduce((n, z) => n + z.population, 0);
    const result = await request("inversion", { servicio: "bomberos", zona: site.id, minutos: 3, orden: "mejora", ahorro: 2 });
    expect(result.structuredContent).toMatchObject({ archivo: "/data/urban-drive.json", filtros: { modelo: "vehiculo" },
      cobertura: { metrosPorMinuto: 400, umbralMetros: 1200, ahorroMinimoMetros: 800 }, filas: [{ nuevoAcceso }] });
    const invalid: Record<string, string | number | boolean>[] = [{ servicio: "bomberos", minutos: 6 }, { servicio: "caif", modelo: "vehiculo" },
        { servicio: "policia", modelo: "domingo22" }, { servicio: "cargadores", ahorro: 0 }];
    for (const args of invalid) {
      expect((await request("inversion", args)).isError).toBe(true);
    }
    expect((await request("caminata", { minutos: 5 })).isError).toBe(true);
  });

  it("filters destination inventories and distances by health and scheduled service assumptions", async () => {
    const data = read("urban.json") as Urban;
    for (const [servicio, modelo] of [["salud","primaria"], ["paradas","lunes8"], ["paradas","domingo22"]]) {
      const expected = data.variants[modelo];
      const inventory = await request("inversion", { servicio, modelo, vista: "puntos" });
      expect(inventory.structuredContent).toMatchObject({ total: expected.ids.length, filas: [{ id: expected.ids[0] }] });
      const zone = data.zones.find(z => z.site && z.nearby.length > 50)!;
      const model = await request("inversion", { servicio, modelo, zona: zone.id, minutos: 5, orden: "tiempo" });
      let metres = 0;
      zone.nearby.forEach((index, i) => {
        if (zone.walkMetres[i] > 400) return;
        const origin = data.zones[index];
        metres += origin.population * Math.max(0, Math.min(1200, origin.metres![expected.index]) - zone.walkMetres[i]);
      });
      expect(model.structuredContent).toMatchObject({ filtros: { orden: "tiempo", minutos: 5 }, filas: [{ valor: Math.round(metres / 80 * 100) / 100 }] });
    }
  });

  it("audits every site and service against the change in coverage after adding a single point", () => {
    const data = read("urban.json") as Urban;
    const sources = Object.keys(data.sources);
    expect(sources).toHaveLength(facilities.length);
    sources.push(...Object.keys(data.variants));
    for (const [k, [matched, count]] of Object.entries(data.matched)) expect(data.unmatched[k]).toHaveLength(count - matched);
    for (const zone of data.zones) {
      if (!zone.site) continue;
      if (new Set(zone.nearby).size !== zone.nearby.length) throw Error("Duplicate catchment " + zone.id);
      for (let i = 0; i < sources.length; i++) {
        const impact = investmentImpact(zone, data.zones, i);
        let before = 0, after = 0, same = 0, small = 0, large = 0;
        for (let j = 0; j < zone.nearby.length; j++) {
          const origin = data.zones[zone.nearby[j]];
          const current = origin.metres![i];
          const best = Math.min(current, zone.walkMetres[j]);
          if (best <= 1200) after += origin.population;
          if (current <= 1200) {
            before += origin.population;
            if (best === current) same += origin.population;
            else if ((current - best) / 80 < 1) small += origin.population;
            else large += origin.population;
          }
        }
        if (impact.valor !== after - before || impact.conAccesoPrevio !== before ||
            impact.ahorroDesdeUnMinuto !== large || impact.ahorroMenorUnMinuto !== small ||
            impact.alcance !== impact.valor + small + large + same)
          throw Error("Coverage mismatch " + zone.id + " " + sources[i]);
      }
    }
  }, 15000);

  it("checks all vehicle proposals against actual gains at four and five minutes", () => {
    const data = read("urban-drive.json") as Urban;
    for (const [i, servicio] of (Object.keys(data.sources) as Array<"policia" | "bomberos" | "cargadores">).entries()) {
      const current = urbanView("inversion", data, { servicio, minutos: 5 }, []);
      const shorter = urbanView("inversion", data, { servicio, minutos: 4 }, []);
      const sites = new Map(data.zones.map(z => [z.id, z]));
      const four = new Map(shorter.filas.map(r => [r.id, r]));
      for (const row of current.filas) {
        const site = sites.get(row.id)!;
        let atFour = 0, atFive = 0;
        site.nearby.forEach((index, j) => {
          const origin = data.zones[index];
          if (origin.metres![i] > 1600 && site.roadMetres![j] <= 1600) atFour += origin.population;
          if (origin.metres![i] > 2000 && site.roadMetres![j] <= 2000) atFive += origin.population;
        });
        if (row.valor !== atFive || row.sensibilidad![0].valor !== atFour ||
          row.sensibilidad![0].puesto !== four.get(row.id)!.puesto || four.get(row.id)!.valor !== atFour)
          throw Error("Vehicle coverage mismatch " + row.id + " " + servicio);
      }
    }
  }, 15000);

  it("exposes the before/after breakdown for recycling through the same MCP query as the map", async () => {
    const data = read("urban.json") as Urban;
    const zone = data.zones.find(z => z.id === "0115105001")!;
    const result = await request("inversion", { servicio: "reciclaje", minutos: 15, zona: zone.id });
    const { sensibilidad, ...expected } = investmentImpact(zone, data.zones, 5);
    expect(result.structuredContent).toMatchObject({ filas: [{ ...expected,
      sensibilidad: sensibilidad.map(({ minutos, valor }) => ({ minutos, valor, puesto: expect.any(Number) })) }] });
  });

  it("matches the nearest inventory points and counts a line only once within each radius", async () => {
    const access = read("access.json");
    const keys = ["paradas", "salud", "educacion", "caif", "espacios", "reciclaje"];
    const offset = access.cells.findIndex((c: { area: string }) => c.area === "Centro");
    const cell = access.cells[offset];
    for (const [i, key] of keys.entries()) {
      expect((await request(key, { offset })).structuredContent).toMatchObject({
        unidad: "metros en línea recta", filas: [{ id: cell.id, valor: cell.metres[i], cercano: access.places[cell.nearest[i]] }],
      });
    }
    for (const [i, radio] of access.lineRadii.entries()) {
      const lineas = cell.lineBands.slice(0, i + 1).flat();
      expect((await request("lineas", { offset, radio })).structuredContent).toMatchObject({
        filas: [{ id: cell.id, valor: new Set(lineas).size, lineas }],
      });
    }
    expect((await request("salud", { radio: 800 })).isError).toBe(true);
  });

  it("counts Sunday night through Monday at 04:59 against actual GTFS departures", async () => {
    const times = read("frequency.json");
    const schedules = new Map<string, number[]>(times.stops.map((s: { id: string; departures: number[] }) => [s.id, s.departures]));
    const night = await request("nocturno", { dia: "domingo", limite: 40 });
    const zones = await request("frecuencia", { dia: "domingo", vista: "zonas", hora: 22, limite: 40 });
    const rows = (zones.structuredContent as { filas: HeatRow[] }).filas;
    const expected = rows.map(zone => {
      const horas = [166, 167, 0, 1, 2, 3, 4].filter(i => zone.paradas!.some(s => schedules.get(s.id)![i])).map(i => i % 24);
      return { id: zone.id, horas, valor: horas.length };
    });
    expect(night.structuredContent).toMatchObject({ cobertura: { diaSiguiente: "lunes" }, filas: expected });
  });

  it("keeps a dedicated zero band and the same complaint thresholds through playback", async () => {
    const first = await request("reclamos", { indicador: "waste-outside", mes: "2017-01" });
    const latest = await request("reclamos", { indicador: "waste-outside" });
    const { cortes } = first.structuredContent as { cortes: number[] };
    expect(cortes.slice(0, 2)).toEqual([0, 1]);
    expect(cortes).toHaveLength(7);
    expect(cortes.every((n, i) => !i || n > cortes[i - 1])).toBe(true);
    expect(latest.structuredContent).toMatchObject({ cortes });
  });

  it("checks population change and municipal reports against their original snapshots", async () => {
    const area = read("profiles.json").areas[0];
    const years = read("population.json").byYear;
    const censo2011 = years[2011][area.id], censo2023 = years[2023][area.id];
    expect((await request("cambio")).structuredContent).toMatchObject({ filas: [{
      id: area.id, censo2011, censo2023, valor: 100 * (censo2023 - censo2011) / censo2011,
    }] });
    const valor = read("atlas.json").values.potholes["2025-02"][area.id] ?? 0;
    expect((await request("reclamos", { indicador: "potholes", mes: "2025-02" })).structuredContent)
      .toMatchObject({ filas: [{ id: area.id, valor }] });
    expect((await request("reclamos", { indicador: "robbery" })).isError).toBe(true);
    expect((await request("reclamos", { indicador: "dump-sites", mes: "2016-11" })).isError).toBe(true);
  });

  it("maps any type of the complete series, not only the usual ones", async () => {
    const atlas = read("atlas.json"), area = read("profiles.json").areas[0];
    for (const [mapa, indicador] of [["reclamos", "waste"], ["reclamos", "sur-101-641"], ["delitos", "robbery-motociclista"]] as const) {
      expect((await request(mapa, { indicador, mes: "2025-02" })).structuredContent)
        .toMatchObject({ archivo: "/data/atlas.json", filas: [{ id: area.id, valor: atlas.values[indicador]["2025-02"][area.id] ?? 0 }] });
    }
    expect((await request("delitos", { indicador: "waste" })).isError).toBe(true);
    expect((await request("reclamos", { indicador: "nada" })).isError).toBe(true);
  });

  it("groups regular service by the busiest stop, keeping the whole stop inventory available", async () => {
    const times = read("frequency.json");
    const page = await request("frecuencia", { dia: "lunes", hora: 2, vista: "zonas", limite: 100 });
    const data = page.structuredContent as { filas: { valor: number; paradas: { id: string; valor: number }[] }[] };
    const counts = new Map<string, number>(times.stops.map((s: { id: string; departures: number[] }) => [s.id, s.departures[2]]));
    expect(page.structuredContent).toMatchObject({ cobertura: { paradas: counts.size,
      conServicio: [...counts.values()].filter(n => n > 0).length } });
    expect(data.filas.some(zone => zone.paradas.filter(s => s.valor > 0).length > 1)).toBe(true);
    for (const zone of data.filas) {
      expect(zone.valor).toBe(Math.max(...zone.paradas.map(s => counts.get(s.id)!)));
      expect(zone.valor).toBe(zone.paradas[0].valor);
    }
    expect((await request("suelo", { vista: "zonas" })).isError).toBe(true);
  });

  it("matches the weekly schedule, cell medians, distances and collection snapshot", async () => {
    const times = read("frequency.json");
    const stop = times.stops[2];
    expect(times.sha256).toBe(manifest.sha256);
    expect(times.stops).toHaveLength(manifest.stops.length);
    expect(stop.departures).toHaveLength(168);
    expect((await request("frecuencia", { dia: "domingo", hora: 22, offset: 2 })).structuredContent)
      .toMatchObject({ filas: [{ id: stop.id, coordenadas: stop.coordinates, valor: stop.departures[166] }], siguiente: 3 });
    const land = read("land.json");
    expect(land.cells.reduce((sum: number, c: { count: number }) => sum + c.count, 0)).toEqual(read("avaluos/manifest.json").count);
    expect((await request("suelo")).structuredContent).toMatchObject({ filas: [{
      valor: land.cells[0].value, padrones: land.cells[0].count, esquinas: land.cells[0].corners,
    }] });
    const cell = read("access.json").cells[100];
    expect((await request("servicios", { radio: 400, offset: 100 })).structuredContent)
      .toMatchObject({ filas: [{ id: cell.id, valor: cell.metres.filter((m: number) => m <= 400).length }] });
    const record = read("collection.geojson").features[0];
    expect((await request("recoleccion")).structuredContent).toMatchObject({ fecha: record.properties.snapshotAt,
      filas: [{ valor: record.properties.daysSinceCollection, coordenadas: record.geometry.coordinates }] });
  });

  it("matches official counts and census areas, rejects incompatible filters and unavailable months", async () => {
    const area = read("profiles.json").areas[0];
    const valor = read("atlas.json").values.theft["2024-01"][area.id] ?? 0;
    expect((await request("delitos", { indicador: "theft", mes: "2024-01" })).structuredContent)
      .toMatchObject({ filas: [{ id: area.id, valor }] });
    const residents = read("population.json").byYear["2011"][area.id];
    expect((await request("poblacion", { anio: 2011 })).structuredContent)
      .toMatchObject({ filas: [{ id: area.id, valor: residents / (area.areaM2 / 1e6) }] });
    expect((await request("delitos", { mes: "2001-01" })).isError).toBe(true);
    expect((await request("poblacion", { hora: 3 })).isError).toBe(true);
    expect((await request("frecuencia", { hora: 24 })).isError).toBe(true);
  });
});
