import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAtlasMcp } from "./atlas-mcp";
import { countText, differenceText, dryBefore, moistureGroups, moistureHeadline, quote, weekText, type Moisture, type MoistureClass, type MoistureRow } from "./humedad";

const read = vi.hoisted(() => vi.fn());
vi.mock("./public-data", async (original) => ({ ...await original<object>(), readPublicData: read }));

const row = (id: string, nombre: string, clase: MoistureClass, [masHumedos, similares, masSecos]: number[], diferenciaMm = -20): MoistureRow =>
  ({ id, nombre, clase, masHumedos, similares, masSecos, humedad: 0.25, habitual: 0.27, diferenciaMm, anios: { "2015": 0.3, "2025": 0.24 }, cambioMm: -12, tendencia: "mas-seco",
    hace4Semanas: { clase: "habitual", masHumedos: 5, similares: 0, masSecos: 6, diferenciaMm: -8 }, superficieSecaPorcentaje: 70, curva: [["2026-12-28", 0.25, 0.2, 0.27, 0.4]] });
const dry = row("SA", "Salto", "entre-secos", [9, 1, 1]), driest = row("AR", "Artigas", "mas-seco", [11, 0, 0]), same = row("MO", "Montevideo", "habitual", [5, 0, 6], 0), wet = row("RO", "Rocha", "humedo", [3, 0, 8], 15);
const data: Moisture = { version: 1, revisado: "2026-12-31T00:00:00Z", fuente: "https://gibs.earthdata.nasa.gov", colores: "https://gibs.earthdata.nasa.gov/c.xml", producto: "SMAP",
  semana: { desde: "2026-12-22", hasta: "2026-12-28", dias: 7 }, serie: { desde: "2015-03-31", dias: 4207 }, margen: 0.003, cambioMinimoMm: 10, departamentos: [wet, dry, same, driest] };

it("says the comparison in years, never as a probability", () => {
  expect(countText(dry)).toBe("más seco que en 9 de 11 años, y similar a 1 año");
  expect(countText(driest)).toBe("más seco que en los otros 11 años");
  expect(countText(wet)).toBe("más húmedo que en 8 de 11 años");
  expect(countText(same)).toBe("más seco que en 5 y más húmedo que en 6 de 11 años");
  expect([-20, 0, 15].map(differenceText)).toEqual(["20 mm por debajo de lo habitual", "igual que lo habitual", "15 mm por encima de lo habitual"]);
  expect(quote(data, dry)).toContain("No es una declaración de sequía");
});

it("reads the country before any department", () => {
  expect(moistureHeadline(data.departamentos)).toBe("2 de 4 departamentos tienen el suelo más seco que lo habitual");
  expect(moistureHeadline([wet, wet, dry])).toBe("2 de 3 departamentos tienen el suelo más húmedo que lo habitual, y 1 más seco");
  expect(moistureHeadline([wet, same])).toBe("1 de 2 departamentos tiene el suelo más húmedo que lo habitual, y ninguno más seco");
  expect(moistureHeadline([dry, driest])).toBe("Los 2 departamentos tienen el suelo más seco que lo habitual");
  expect(moistureHeadline([same])).toBe("Ningún departamento se aparta de lo habitual");
  expect(dryBefore(data.departamentos)).toBe(0);
  expect(dryBefore([{ ...dry, hace4Semanas: null }])).toBeNull();
});

it("goes from the driest class to the wettest, by name inside each one", () => {
  const groups = moistureGroups([wet, { ...dry, id: "TT", nombre: "Treinta y Tres" }, dry, same, driest]);
  expect(groups.map(({ clase, filas }) => [clase, ...filas.map(({ id }) => id)])).toEqual([["mas-seco", "AR"], ["entre-secos", "SA", "TT"], ["habitual", "MO"], ["humedo", "RO"]]);
});

it("names a week that crosses a month or a year", () => {
  expect(weekText(data.semana)).toBe("22 al 28 de diciembre de 2026");
  expect(weekText({ desde: "2026-12-29", hasta: "2027-01-04" })).toBe("29 de diciembre de 2026 al 4 de enero de 2027");
});

let client: Client, server: ReturnType<typeof createAtlasMcp>;
const call = (args: object) => client.callTool({ name: "consultar_humedad", arguments: { ...args } });
beforeEach(async () => {
  read.mockReset().mockImplementation(async (path: string) => path.includes("diaria") ? { revisado: "", unidad: "m³/m³", fechas: ["2026-12-27", "2026-12-28"], valores: { SA: [0.25, 0.24] } } : data);
  server = createAtlasMcp();
  client = new Client({ name: "atlas-moisture-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});
afterEach(async () => { await client.close(); await server.close(); });

it("answers the comparison and the daily values through the MCP", async () => {
  expect((await call({})).structuredContent).toMatchObject({ total: 4, masSecosQueLoHabitual: 2, semana: { hasta: "2026-12-28" }, filas: [{ id: "RO" }, { id: "SA", comparacion: "más seco que en 9 de 11 años, y similar a 1 año" }, {}, {}] });
  expect((await call({ departamento: "salto" })).structuredContent).toMatchObject({ total: 1, filas: [{ id: "SA", curva: [["2026-12-28", 0.25, 0.2, 0.27, 0.4]] }] });
  expect((await call({ departamento: "SA", desde: "2026-12-28" })).structuredContent).toMatchObject({ total: 1, unidad: "m³/m³", filas: [{ fecha: "2026-12-28", valor: 0.24 }] });
  for (const args of [{ desde: "2026-12-01" }, { departamento: "Narnia" }, { departamento: "SA", hasta: "2014-01-01" }]) expect((await call(args)).isError, JSON.stringify(args)).toBe(true);
});
