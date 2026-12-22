import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createAtlasMcp } from "./atlas-mcp";
import { deadliestShare, riskByBand, trafficTables, type Traffic, type TrafficHour } from "./traffic";

const data: Traffic = JSON.parse(readFileSync("public/data/traffic.json", "utf8"));
let client: Client;
let server: ReturnType<typeof createAtlasMcp>;

beforeEach(async () => {
  server = createAtlasMcp();
  client = new Client({ name: "atlas-traffic-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});
afterEach(async () => { await client.close(); await server.close(); });

it("discovers the traffic sources and retrieves every table with the public values", async () => {
  const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
  expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining(
    [...data.fuentes, "hechos-transito"].map((id) => expect.objectContaining({ id }))) });
  for (const tabla of trafficTables) {
    const response = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "hechos-transito", tabla, offset: 2, limite: 3 } });
    expect(response.structuredContent).toMatchObject({ tabla, periodos: data.periodos, resultados: data.resultados,
      total: data[tabla].length, filas: data[tabla].slice(2, 5) });
  }
  const wrong = await client.callTool({ name: "extraer_dataset", arguments: { fuente: "hechos", tabla: "horas" } });
  expect(wrong.isError).toBe(true);
});

it("retrieves the three traffic maps with the same values as the public file", async () => {
  const heat = async (args: Record<string, string | number>) => client.callTool({ name: "consultar_calor", arguments: { limite: 100, ...args } });
  for (const [mapa, indicador, column] of [["siniestros", "todos", "siniestros"], ["siniestros", "graves", "graves"],
    ["multas", "inspectores", "velocidadRoja"], ["multas", "estacionar", "estacionar"], ["multas", "camaras", "camaras"]] as const) {
    const rows = data.zonas.filter((zone) => zone[column] > 0);
    const busiest = rows.reduce((a, b) => (b[column] > a[column] ? b : a));
    expect((await heat({ mapa, indicador })).structuredContent).toMatchObject({ total: rows.length, filtros: { indicador } });
    expect((await heat({ mapa, indicador, zona: busiest.id })).structuredContent).toMatchObject({
      total: 1, filas: [{ id: busiest.id, valor: busiest[column], esquinas: busiest.esquinas }] });
  }
  const area = data.barrios[0];
  expect((await heat({ mapa: "fallecidos", zona: area.id })).structuredContent).toMatchObject({ total: 1, filas: [{ id: area.id, valor: area.fallecidos }] });
  expect((await heat({ mapa: "multas", indicador: "graves" })).isError).toBe(true);
  expect((await heat({ mapa: "siniestros", zona: area.id })).isError).toBe(true);
  expect((await heat({ mapa: "fallecidos", indicador: "todos" })).isError).toBe(true);
});

it("counts each crash once across hours and zones", () => {
  const total = (rows: { siniestros: number }[]) => rows.reduce((n, row) => n + row.siniestros, 0);
  expect(data.horas).toHaveLength(168);
  expect(total(data.horas)).toBe(data.cobertura.siniestros);
  expect(total(data.zonas) + data.cobertura.siniestrosFueraDeCuadros).toBe(data.cobertura.siniestros);
  expect(data.esquinas.every((row) => row.siniestros >= data.minimoEsquina)).toBe(true);
});

it("measures severe crashes per vehicle against the weekly average", () => {
  const hours: TrafficHour[] = Array.from({ length: 168 }, (_, i) => ({
    dia: Math.floor(i / 24), hora: i % 24, siniestros: 2, graves: 1, vehiculos: i % 24 < 3 ? 50 : 100 }));
  const [night, morning] = riskByBand(hours, "todos");
  expect(night.indice / morning.indice).toBeCloseTo(2);
  expect(riskByBand(hours, "finde")[0].graves).toBe(6);
  expect(deadliestShare([
    { id: "1", barrio: "A", fallecidos: 3, multasVelocidad: 10, siniestros: 0, graves: 0 },
    { id: "2", barrio: "B", fallecidos: 1, multasVelocidad: 30, siniestros: 0, graves: 0 }], 1)).toEqual({ fallecidos: 0.75, multasVelocidad: 0.25 });
});
