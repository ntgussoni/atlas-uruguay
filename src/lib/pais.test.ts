import { existsSync, readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createAtlasMcp } from "./atlas-mcp";
import type { Dataset } from "./data";
import { classOf, cuts, divisions, nationalView, neighborhoodUrl, type National, type NationalPlaces, type NationalShapes } from "./pais";

const read = <T,>(path: string): T => JSON.parse(readFileSync("public" + path, "utf8"));
const data = read<National>("/data/pais/mapa.json");
const sum = (values: (number | null)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);

async function client() {
  const server = createAtlasMcp();
  const mcp = new Client({ name: "atlas-national-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await mcp.connect(clientTransport);
  return mcp;
}

describe("national map files", () => {
  it("gives every area an outline and every series one value per area", () => {
    expect(data.areas.departamento).toHaveLength(19);
    for (const [division, file] of [["departamento", "departamentos"], ["seccional", "seccionales"]] as const) {
      const shapes = read<NationalShapes>(`/data/pais/${file}.geojson`);
      expect(shapes.features.map((feature) => feature.properties.id)).toEqual(data.areas[division].map((area) => area.id));
      for (const indicator of data.indicadores) for (const period of indicator.periodos) {
        const values = indicator.valores[division]?.[period.id];
        if (indicator.valores[division]) expect(values).toHaveLength(data.areas[division].length);
      }
    }
  });

  it("counts on the map the same places that the files hold", () => {
    for (const layer of data.lugares) {
      const { features } = read<NationalPlaces>(layer.archivo);
      expect(features).toHaveLength(layer.total);
      const { valores } = data.indicadores.find((item) => item.id === `lugares-${layer.id}`)!;
      expect(sum(valores.departamento!.actual) + layer.sinDepartamento).toBe(layer.total);
      expect(sum(valores.seccional!.actual) + layer.sinSeccional).toBe(layer.total);
    }
  });

  it("never splits domestic violence or homicides by precinct", () => {
    for (const id of ["violencia-domestica", "homicidios"]) expect(Object.keys(data.indicadores.find((item) => item.id === id)!.valores)).toEqual(["departamento"]);
  });

  it("agrees with the neighborhood map of Montevideo", () => {
    const atlas = read<Dataset>("/data/atlas.json");
    const index = data.areas.departamento.findIndex((area) => area.id === "MO");
    for (const [national, local] of [["hurtos", "theft"], ["rapinas", "robbery"], ["lesiones", "injuries"]]) {
      const total = data.indicadores.find((item) => item.id === national)!.valores.departamento!["2024"][index]!;
      const neighborhoods = Object.entries(atlas.values[local]).filter(([period]) => period.startsWith("2024"))
        .reduce((all, [, areas]) => all + sum(Object.values(areas)), 0);
      // Reports without a known neighborhood only count for the department.
      expect(neighborhoods).toBeLessThanOrEqual(total);
      expect(neighborhoods / total).toBeGreaterThan(0.98);
    }
  });
});

describe("national view", () => {
  it("ranks rates and leaves out areas with too few residents", () => {
    const view = nationalView(data, { indicador: "hurtos", division: "seccional" });
    const small = view.filas.filter((row) => row.poblacion < 500);
    expect(small.length).toBeGreaterThan(0);
    expect(small.every((row) => row.valor === null && row.puesto === null)).toBe(true);
    const first = view.filas[0];
    expect(first.valor).toBeCloseTo(first.total! * 1000 / first.poblacion);
    expect(first.puesto).toBe(1);
  });

  it("falls back to departments and rejects unknown filters", () => {
    expect(nationalView(data, { indicador: "homicidios", division: "seccional" }).division).toBe("departamento");
    expect(nationalView(data, { indicador: "poblacion", medida: "tasa" }).medida).toBe("total");
    expect(() => nationalView(data, { indicador: "otro" })).toThrow();
    expect(() => nationalView(data, { periodo: "1999" })).toThrow();
  });

  it("puts many zeros in their own class and every value in one class", () => {
    expect(cuts([0, 0, 0, 1, 2, 3, 4])).toEqual([0, 1, 2, 3, 4]);
    expect(cuts([5, 5, 5])).toEqual([5]);
    expect(cuts([])).toEqual([]);
    for (const { id } of data.indicadores) for (const division of divisions) {
      const view = nationalView(data, { indicador: id, division });
      for (const row of view.filas) if (row.valor !== null) expect(classOf(view, row.valor)).toBeGreaterThanOrEqual(0);
    }
  });

  it("links Montevideo to the same crime by neighborhood", () => {
    expect(neighborhoodUrl(nationalView(data, { indicador: "rapinas", periodo: "2024" }))).toBe("/?layers=robbery:1&year=2024");
  });
});

it("serves the national data through the MCP with its sources", async () => {
  const mcp = await client();
  const call = async (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args });
  const catalog = (await call("listar_fuentes", {})).structuredContent as { sources: { id: string; file: string | null }[] };
  const listed = catalog.sources.filter((source) => source.id.startsWith("pais-"));
  expect(listed).toHaveLength(data.lugares.length + 7);
  for (const source of listed) expect(existsSync("public" + source.file)).toBe(true);
  expect((await call("consultar_pais", {})).structuredContent).toMatchObject({ total: data.indicadores.length });
  const view = nationalView(data, { indicador: "hurtos", division: "seccional" });
  expect((await call("consultar_pais", { indicador: "hurtos", division: "seccional", limite: 2 })).structuredContent)
    .toMatchObject({ total: view.filas.length, unidad: view.unidad, filas: JSON.parse(JSON.stringify(view.filas.slice(0, 2))) });
  expect((await call("consultar_pais", { indicador: "poblacion", zona: "Rocha" })).structuredContent).toMatchObject({ filas: [{ id: "RO" }] });
  const layer = data.lugares[0];
  expect((await call("extraer_dataset", { fuente: `pais-${layer.id}`, limite: 1 })).structuredContent)
    .toMatchObject({ total: layer.total, filas: [read<NationalPlaces>(layer.archivo).features[0]] });
  for (const args of [{ division: "seccional" }, { indicador: "homicidios", division: "seccional" }, { indicador: "poblacion", medida: "tasa" }, { indicador: "hurtos", zona: "Narnia" }])
    expect((await call("consultar_pais", args)).isError).toBe(true);
  await mcp.close();
});
