import { existsSync, readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createAtlasMcp } from "./atlas-mcp";
import type { Dataset } from "./data";
import { around } from "./explorar";
import { forestPath, type Forests } from "./montes";
import { classOf, countryDivision, cuts, divisionFor, divisions, divisionsAt, hasSquares, nationalView, reading, shapesPath, squaresPath, withSquares, withZones, type Division, type National, type NationalCards, type NationalPlaces, type NationalShapes, type NationalSquares, type NationalZones } from "./pais";

const read = <T,>(path: string): T => JSON.parse(readFileSync("public" + path, "utf8"));
const data = read<National>("/data/pais/mapa.json");
const zones = read<NationalZones>("/data/pais/zonas.json");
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
    for (const division of ["departamento", "seccional", "barrio", "localidad"] as const) {
      const shapes = read<NationalShapes>(shapesPath(division));
      expect(shapes.features.map((feature) => feature.properties.id)).toEqual(data.areas[division].map((area) => area.id));
      for (const indicator of data.indicadores) for (const period of indicator.periodos) {
        const values = indicator.valores[division]?.[period.id];
        if (indicator.valores[division]) expect(values).toHaveLength(data.areas[division].length);
      }
    }
  });

  it("joins the census zones with their outlines and wider places", () => {
    const outlines = data.areas.departamento.flatMap(({ id }) => read<NationalShapes>(shapesPath("zona", id)).features.map((feature) => feature.properties.id));
    expect(new Set(outlines)).toEqual(new Set(zones.areas.map((area) => area.id)));
    for (const list of Object.values(zones.valores)) for (const values of Object.values(list)) expect(values).toHaveLength(zones.areas.length);
    for (const division of ["seccional", "barrio", "localidad"] as const) {
      const known = new Set(data.areas[division].map((area) => area.id));
      expect(zones.areas.every((area) => !area[division] || known.has(area[division]))).toBe(true);
    }
    // Every resident of the country lives in one zone.
    const people = sum(data.areas.departamento.map((area) => area.poblacion));
    expect(Math.abs(sum(zones.areas.map((area) => area.poblacion)) - people) / people).toBeLessThan(0.001);
  });

  it("has plausible walks and land values", () => {
    for (const item of data.indicadores.filter(({ tema }) => tema === "cercania")) for (const values of Object.values(item.valores))
      expect(values!.actual.every((value) => value === null || value >= 0 && value <= 120)).toBe(true);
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
    for (const id of ["violencia-domestica", "homicidios"]) expect(data.indicadores.find((item) => item.id === id)!.valores.seccional).toBeUndefined();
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

  it("ranks inside one department with the colors of the whole country", () => {
    const all = nationalView(data, { indicador: "hurtos", division: "seccional" });
    const view = nationalView(data, { indicador: "hurtos", division: "seccional", departamento: "RO" });
    expect(view.filas.every((row) => row.departamento === "RO")).toBe(true);
    expect(view.filas[0].puesto).toBe(1);
    expect(view.cortes).toEqual(all.cortes);
  });

  it("offers only the divisions that exist in a place", () => {
    const at = (id: string, place: string | null): Division[] => divisionsAt(data.indicadores.find((item) => item.id === id)!, place);
    expect(at("hurtos", "MO")).toEqual(["barrio", "seccional", "departamento"]);
    expect(at("hurtos", "RO")).toEqual(["seccional", "departamento"]);
    expect(at("valor-terreno", "RO")).toEqual([...(hasSquares(data) ? ["cuadro"] : []), "zona", "seccional", "localidad", "departamento"]);
    expect(at("valor-terreno", null)).not.toContain("cuadro");
    expect(at("a-pie-escuelas", null)).not.toContain("zona");
  });

  it("reads a value from the closest place that has it", () => {
    const joined = withZones(data, zones);
    const zone = zones.areas.find((area) => area.departamento === "RO" && area.poblacion > 500 && area.seccional)!;
    const places = [{ division: "zona" as const, id: zone.id }, { division: "seccional" as const, id: zone.seccional! }, { division: "departamento" as const, id: "RO" }];
    expect(reading(joined, "a-pie-escuelas", places)?.division).toBe("zona");
    expect(reading(joined, "hurtos", places)?.area.departamento).toBe("RO");
    expect(reading(joined, "homicidios", places)?.division).toBe("departamento");
    const view = nationalView(data, { indicador: "hurtos" }).filas.find((row) => row.id === "RO")!;
    expect(reading(data, "hurtos", places.slice(2))).toMatchObject({ valor: view.valor, puesto: view.puesto, de: 19 });
  });
});

describe("squares of the cadastre", () => {
  const town = data.areas.localidad.find((area) => area.departamento === "RO")!, zone = zones.areas.find((area) => area.departamento === "RO")!;
  const base = { ...data, indicadores: data.indicadores.map((item) => ({ ...item, cuadros: item.id === "valor-terreno" })) };
  const squares: NationalSquares = { lado: 250, minimo: 3, valores: { "valor-terreno": { actual: [100, 300, 200] } }, areas: [
    { id: "RO-1-1", padrones: 5, centro: [-54, -34], localidad: town.id, zona: zone.id }, { id: "RO-1-2", padrones: 9, centro: [-54, -34] }, { id: "MO-1-1", padrones: 3, centro: [-56, -34] }] };
  const joined = withSquares(withZones(base, zones), squares);

  it("ranks them inside a department and names them after their town", () => {
    const view = nationalView(joined, { indicador: "valor-terreno", division: "cuadro", departamento: "RO" });
    expect(view.filas).toMatchObject([{ id: "RO-1-2", valor: 300, puesto: 1, padrones: 9, nombre: "Cuadrado en Rocha" }, { id: "RO-1-1", valor: 100, puesto: 2, nombre: `Cuadrado en ${town.nombre}` }]);
    // The bounds share out the seventeen parcels, not the three squares.
    expect(view.cortes).toEqual([100, 200, 300]);
    expect(view.cortes).toEqual(nationalView(joined, { indicador: "valor-terreno", division: "cuadro", departamento: "MO" }).cortes);
  });

  it("appear between the census zones and the parcels", () => {
    const options = divisionsAt(base.indicadores.find(({ id }) => id === "valor-terreno")!, "RO");
    expect([divisionFor(options, 8), divisionFor(options, 12)]).toEqual(["zona", "cuadro"]);
    expect(divisionFor(["departamento"], 12)).toBe("departamento");
  });

  it("read from the wider places what the cadastre does not say", () => {
    const places = around(joined, { lugar: "RO", area: { division: "cuadro", id: "RO-1-1" } });
    expect(places.map(({ division }) => division)).toEqual(["cuadro", "zona", "localidad", "departamento"]);
    expect(reading(joined, "valor-terreno", places)).toMatchObject({ division: "cuadro", valor: 100, de: 2 });
    expect(reading(joined, "poblacion", places)?.division).toBe("zona");
  });
});

describe.runIf(hasSquares(data))("published squares", () => {
  const squares = hasSquares(data) ? read<NationalSquares>(squaresPath) : undefined!;
  it("have an outline, a value and a known place each", () => {
    expect(squares.areas.length).toBeGreaterThan(15000);
    const outlines = data.areas.departamento.flatMap(({ id }) => read<NationalShapes>(shapesPath("cuadro", id)).features.map(({ properties }) => properties.id));
    expect(outlines.toSorted()).toEqual(squares.areas.map(({ id }) => id).toSorted());
    for (const list of Object.values(squares.valores)) expect(list.actual).toHaveLength(squares.areas.length);
    expect(squares.areas.every(({ padrones }) => padrones >= squares.minimo)).toBe(true);
    for (const division of ["seccional", "barrio", "localidad"] as const) {
      const known = new Set(data.areas[division].map(({ id }) => id));
      expect(squares.areas.every((area) => !area[division] || known.has(area[division]))).toBe(true);
    }
  });

  it("are in the MCP with the values of the map", async () => {
    const mcp = await client(), view = nationalView(withSquares(data, squares), { indicador: "anio-construccion", division: "cuadro", departamento: "SA" });
    const { filas, ...rest } = (await mcp.callTool({ name: "consultar_pais", arguments: { indicador: "anio-construccion", division: "cuadro", departamento: "Salto", limite: 2 } })).structuredContent as { filas: object[] };
    expect(rest).toMatchObject({ total: view.filas.length, archivo: squaresPath });
    expect(filas).toMatchObject(view.filas.slice(0, 2).map(({ id, valor, padrones, centro }) => ({ id, valor, padrones, centro })));
    expect(filas[0]).not.toHaveProperty("poblacion");
    await mcp.close();
  });
});

describe.runIf(!!data.areas.agro)("the agricultural census", () => {
  const share = (id: string, division: Division) => nationalView(data, { indicador: id, division });
  it("opens the country by rural area and a department by its areas", () => {
    const item = data.indicadores.find(({ id }) => id === "bosque-plantado")!;
    expect(countryDivision(divisionsAt(item))).toBe("agro");
    expect(divisionsAt(item, "RN")).toEqual(["agro", "departamento"]);
    expect(share("bosque-plantado", "agro").filas).toHaveLength(data.areas.agro!.length);
    expect(countryDivision(divisionsAt(data.indicadores.find(({ id }) => id === "campos-grandes")!))).toBe("departamento");
  });
  it("tells the few forest areas from the rest of the country", () => {
    const view = share("bosque-plantado", "agro"), known = view.filas.filter((row) => row.valor !== null);
    const top = known.filter((row) => classOf(view, row.valor!) === view.cortes.length - 1);
    expect(top.length).toBeGreaterThan(0);
    expect(top.length).toBeLessThan(known.length / 5);
    expect(top.every((row) => row.valor! >= 30)).toBe(true);
  });
  it("never mixes its areas with the ones that have residents", () => {
    expect(data.areas.agro!.every((area) => area.explotaciones! > 0 && area.poblacion === undefined)).toBe(true);
    for (const { id, valores } of data.indicadores) if (valores.agro) expect(Object.keys(valores).toSorted(), id).toEqual(["agro", "departamento"]);
  });
  it("answers in the MCP like the map", async () => {
    const mcp = await client(), view = share("vacunos", "agro");
    const answer = (await mcp.callTool({ name: "consultar_pais", arguments: { indicador: "vacunos", division: "agro", limite: 2 } })).structuredContent;
    expect(answer).toMatchObject({ total: view.filas.length, unidad: view.unidad, geografia: shapesPath("agro"), filas: view.filas.slice(0, 2).map(({ id, valor }) => ({ id, valor })) });
    expect((await mcp.callTool({ name: "extraer_dataset", arguments: { fuente: "pais-areas-agro", limite: 1 } })).isError).toBeFalsy();
    await mcp.close();
  });
});

describe.runIf(!!data.montes)("the map of planted forests", () => {
  const forests = data.montes ? read<Forests>(forestPath) : undefined!;
  it("adds up the same by department, kind and species", () => {
    for (const total of [sum(Object.values(forests.tipos)), sum(forests.departamentos.map(({ hectareas }) => hectareas)), sum(forests.especies.map(({ hectareas }) => hectareas))])
      expect(Math.abs(total - forests.hectareas)).toBeLessThan(5);
    expect(forests.departamentos.map(({ id }) => id).toSorted()).toEqual(data.areas.departamento.map(({ id }) => id).toSorted());
    expect(existsSync("public" + forests.archivo)).toBe(true);
  });
  it("is in the MCP apart from the census", async () => {
    const mcp = await client(), answer = (await mcp.callTool({ name: "extraer_dataset", arguments: { fuente: "pais-montes" } })).structuredContent;
    expect(answer).toMatchObject({ anio: forests.anio, hectareas: forests.hectareas, contornos: expect.stringMatching(/montes\.pmtiles$/), nota: expect.stringContaining("censo") });
    await mcp.close();
  });
});

it("serves the national data through the MCP with its sources", async () => {
  const mcp = await client();
  const call = async (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args });
  const catalog = (await call("listar_fuentes", {})).structuredContent as { sources: { id: string; file: string | null }[] };
  const listed = catalog.sources.filter((source) => source.id.startsWith("pais-"));
  expect(listed).toHaveLength(data.lugares.length + 20 + Number(hasSquares(data)) + 2 * Number(!!data.areas.agro) + Number(!!data.montes));
  for (const source of listed) expect(existsSync("public" + source.file)).toBe(true);
  expect((await call("consultar_pais", {})).structuredContent).toMatchObject({ total: data.indicadores.length });
  const view = nationalView(data, { indicador: "hurtos", division: "seccional" });
  expect((await call("consultar_pais", { indicador: "hurtos", division: "seccional", limite: 2 })).structuredContent)
    .toMatchObject({ total: view.filas.length, unidad: view.unidad, filas: JSON.parse(JSON.stringify(view.filas.slice(0, 2))) });
  expect((await call("consultar_pais", { indicador: "poblacion", zona: "Rocha" })).structuredContent).toMatchObject({ filas: [{ id: "RO" }] });
  const inside = (await call("consultar_pais", { indicador: "valor-terreno", division: "zona", departamento: "Rocha", limite: 1 })).structuredContent;
  expect(inside).toMatchObject({ total: zones.areas.filter((area) => area.departamento === "RO").length, filas: [{ departamento: "RO" }] });
  expect((await call("extraer_dataset", { fuente: "pais-horas" })).isError).toBeFalsy();
  const salto = (await call("consultar_omnibus", { lugar: "Salto" })).structuredContent as { lugar: { division: string }; filas: { id: string; semana: number }[] };
  expect(salto.lugar.division).toBe("departamento");
  expect(salto.filas.find(({ id }) => id === "MO")!.semana).toBeGreaterThan(20);
  expect((await call("consultar_omnibus", { lugar: "Salto", destino: "Montevideo", limite: 1 })).structuredContent)
    .toMatchObject({ filas: [{ sentido: "ida", empresa: expect.any(String), sale: { hora: expect.stringMatching(/^\d\d:\d\d$/) } }] });
  expect((await call("consultar_accion_pais", { tema: "lejos", servicio: "liceos", limite: 19 })).structuredContent).toMatchObject({ total: 19 });
  expect((await call("consultar_accion_pais", { tema: "lejos", servicio: "liceos", departamento: "Montevideo", limite: 1 })).structuredContent).toMatchObject({ filas: [{ departamento: "MO" }] });
  expect((await call("consultar_accion_pais", { tema: "agua", limite: 1 })).structuredContent).toMatchObject({ filas: [{ meses: 12 }] });
  for (const [name, args] of [["consultar_omnibus", { lugar: "Narnia" }], ["consultar_omnibus", { lugar: "Salto", destino: "Narnia" }], ["consultar_accion_pais", { tema: "lejos" }], ["consultar_accion_pais", { tema: "agua", servicio: "liceos" }]] as const)
    expect((await call(name, args)).isError).toBe(true);
  const layer = data.lugares[0];
  expect((await call("extraer_dataset", { fuente: `pais-${layer.id}`, limite: 1 })).structuredContent)
    .toMatchObject({ total: layer.total, filas: [read<NationalPlaces>(layer.archivo).features[0]] });
  for (const args of [{ division: "seccional" }, { indicador: "homicidios", division: "seccional" }, { indicador: "poblacion", medida: "tasa" }, { indicador: "hurtos", zona: "Narnia" }, { indicador: "hurtos", departamento: "Narnia" }])
    expect((await call("consultar_pais", args)).isError).toBe(true);
  await mcp.close();
});

it("finds a parcel of any department through the MCP", async () => {
  const shard = { 1234: [["RO", "AA", -54.3, -34.4, 300, null, 9000], ["RO", "AA", -54.31, -34.4, 300, null, 9000], ["TT", 0, -54.2, -33.1, 12.5]] };
  const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(shard)));
  const mcp = await client();
  const all = (await mcp.callTool({ name: "consultar_padron", arguments: { padron: "1234" } })).structuredContent;
  // A parcel in two pieces is one row.
  expect(all).toMatchObject({ total: 2, filas: [{ departamento: "Rocha", tipo: "urbano", terreno: 300, vterreno: 9000 }, { departamento: "Treinta y Tres", tipo: "rural", localidad: null, ha: 12.5 }] });
  expect(String(fetched.mock.calls[0][0])).toContain("/buscar/234.json");
  fetched.mockRejectedValue(new Error("offline"));
  expect((await mcp.callTool({ name: "consultar_padron", arguments: { padron: "1234" } })).isError).toBe(true);
  fetched.mockRestore();
  await mcp.close();
});
