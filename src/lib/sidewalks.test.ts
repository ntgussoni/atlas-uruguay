import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createAtlasMcp } from "./atlas-mcp";
import { sidewalkStates, type Sidewalks } from "./sidewalks";

const data: Sidewalks = JSON.parse(readFileSync("public/data/veredas.geojson", "utf8"));
let client: Client;
let server: ReturnType<typeof createAtlasMcp>;

beforeEach(async () => {
  server = createAtlasMcp();
  client = new Client({ name: "atlas-sidewalk-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});
afterEach(async () => { await client.close(); await server.close(); });

const heat = (args: Record<string, string | number>) =>
  client.callTool({ name: "consultar_calor", arguments: { mapa: "veredas", ...args } });

it("counts every surveyed sidewalk once", () => {
  expect(data.features).toHaveLength(data.total);
  expect(new Set(data.features.map(f => f.properties.id)).size).toBe(data.total);
  expect(Object.values(data.estados).reduce((a, b) => a + b)).toBe(data.total);
});

it("filters by state with the same records as the public file", async () => {
  for (const [value, estado] of Object.keys(sidewalkStates).entries()) {
    const response = await heat({ indicador: estado, limite: 2 });
    const rows = data.features.filter(f => f.properties.estado === estado);
    expect(rows).toHaveLength(data.estados[estado]);
    expect(response.structuredContent).toMatchObject({ total: rows.length, filtros: { indicador: estado },
      cobertura: { desde: data.desde, hasta: data.hasta, estados: data.estados },
      filas: rows.slice(0, 2).map(({ geometry, properties: p }) => ({ id: p.id, valor: value, estado, trazo: geometry,
        vereda: { ancho: p.ancho, problemas: p.problemas, rampa: p.rampa } })) });
  }
  expect((await heat({})).structuredContent).toMatchObject({ total: data.total - data.estados["sin-dato"] });
});

it("finds a sidewalk by any published id and rejects unknown filters", async () => {
  const pattern = (id: string) => id.replace(/\d+/, "9");
  const samples = new Map(data.features.filter(f => f.properties.estado).map(f => [pattern(f.properties.id), f.properties.id]));
  for (const id of samples.values())
    expect((await heat({ zona: id })).structuredContent).toMatchObject({ total: 1, filas: [{ id }] });
  expect((await heat({ indicador: "rota" })).isError).toBe(true);
  expect((await heat({ zona: "1-2" })).isError).toBe(true);
});

it("exports the raw records through extraer_dataset", async () => {
  const response = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "veredas", offset: 3, limite: 2 } });
  expect(response.structuredContent).toMatchObject({ total: data.total, filas: data.features.slice(3, 5) });
});
