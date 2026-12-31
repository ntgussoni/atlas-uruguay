import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAtlasMcp } from "./atlas-mcp";
import type { Satellite } from "./satelite";

const read = vi.hoisted(() => vi.fn());
vi.mock("./public-data", async (original) => ({ ...await original<object>(), readPublicData: read }));

const box: [number, number, number, number] = [-58.5, -35, -53, -30];
const data: Satellite = {
  version: 1, revisado: "2026-12-31T00:00:00Z", limites: [-58.55, -35.1, -53.05, -30.05], fuente: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml",
  capas: [{ id: "sat-agua", capa: "AGUA", zoom: 12, periodos: [
    { desde: "2026-12-01", hasta: "2026-12-12", imagenes: [["2026-12-03", box], ["2026-12-10", box]], cobertura: 85.3 },
    { desde: "2026-12-13", hasta: "2026-12-24", imagenes: [["2026-12-15", box]], abierto: true },
  ] }],
};
let client: Client;
let server: ReturnType<typeof createAtlasMcp>;
const call = (args: object) => client.callTool({ name: "consultar_satelite", arguments: { ...args } });

beforeEach(async () => {
  read.mockReset().mockResolvedValue(data);
  server = createAtlasMcp();
  client = new Client({ name: "atlas-satellite-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});
afterEach(async () => { await client.close(); await server.close(); });

it("lists the layers with the colors that the images of NASA have", async () => {
  const { structuredContent } = await call({});
  expect(structuredContent).toMatchObject({ total: 1, filas: [{ capa: "sat-agua", desde: "2026-12-01", hasta: "2026-12-24", periodos: 2,
    escala: { clases: [["#0000ff", "Agua"], ["#00ff00", "Plantas con agua debajo"]] } }] });
});

it("returns the newest period first, and the images of a date", async () => {
  expect((await call({ capa: "sat-agua", limite: 1 })).structuredContent).toMatchObject({ total: 2, siguiente: 1, filas: [{ hasta: "2026-12-24", enCurso: true, coberturaPorcentaje: null }] });
  expect((await call({ capa: "sat-agua", fecha: "2026-12-05" })).structuredContent).toMatchObject({ total: 1, filas: [{ desde: "2026-12-01", coberturaPorcentaje: 85.3,
    mapa: expect.stringContaining("/?mapa=sat-agua&fecha=2026-12-12"),
    imagenes: [{ fecha: "2026-12-03", imagen: expect.stringContaining("TIME=2026-12-03"), teselas: expect.stringContaining("/AGUA/default/2026-12-03/") }, { fecha: "2026-12-10" }] }] });
});

it("explains what it cannot answer", async () => {
  for (const args of [{ fecha: "2026-12-05" }, { capa: "sat-agua", fecha: "2020-01-01" }, { capa: "sat-luces" }]) expect((await call(args)).isError, JSON.stringify(args)).toBe(true);
  read.mockRejectedValue(new Error("La edición no tiene satelite.json"));
  expect((await call({})).isError).toBe(true);
});
