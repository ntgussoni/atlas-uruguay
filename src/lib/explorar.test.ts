import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { around, contains, fromEarlier, isCityLink, parsePlace, placeUrl, topics } from "./explorar";
import { heatKeys } from "./heatmaps";
import { withZones, type National, type NationalZones } from "./pais";

const read = <T,>(path: string): T => JSON.parse(readFileSync("public/data/pais/" + path, "utf8"));
const data = read<National>("mapa.json");
const query = (url: string) => Object.fromEntries(new URLSearchParams(url.split("?")[1]));

describe("explorer links", () => {
  it("keeps the place, the topic and its filters in the address", () => {
    for (const params of [
      { mapa: "hurtos" }, { mapa: "a-pie-escuelas", lugar: "RO", area: "zona.RO-01-010", lugares: "escuelas,liceos", ver: "hechos" },
      { mapa: "valor-terreno", lugar: "MA", padron: "MA.AA.15971", division: "zona" }, { mapa: "hurtos", lugar: "TT", padron: "TT.r.12" },
      { mapa: "mvd-frecuencia", lugar: "MO", dia: "lunes", hora: "8" }, { mapa: "hurtos", lugar: "MO", ver: "conexiones", ampliar: "1", linea: "149" },
    ] as Record<string, string>[]) expect(query(placeUrl(parsePlace(params)))).toEqual(params);
  });

  it("ignores what a link cannot mean", () => {
    expect(parsePlace({ mapa: "<b>", lugar: "rocha", area: "calle.1", padron: "x" })).toMatchObject({ mapa: "hurtos", lugar: null, area: null, padron: null });
  });

  it("puts an area inside its own department", () => {
    expect(parsePlace({ area: "barrio.5", lugar: "RO" }).lugar).toBe("MO");
    expect(parsePlace({ area: "seccional.RO-02" }).lugar).toBe("RO");
  });

  it("turns the links of the earlier pages into views of one map", () => {
    const to = (...args: Parameters<typeof fromEarlier>) => parsePlace(fromEarlier(...args));
    expect(to("calor", { mapa: "delitos", indicador: "theft" })).toMatchObject({ mapa: "mvd-delitos", lugar: "MO", filtros: { indicador: "theft" } });
    expect(to("calor", {}).mapa).toBe("mvd-frecuencia");
    expect(to("hechos", { barrio: "10", tema: "seguridad" })).toMatchObject({ ver: "hechos", ampliar: true, barrio: "10", tema: "seguridad", area: { division: "barrio", id: "10" } });
    expect(to("grafo", { linea: "149" })).toMatchObject({ ver: "conexiones", ampliar: true, linea: "149" });
    expect(to("pais", { indicador: "rapinas", division: "seccional", zona: "MO-01", periodo: "2024" })).toMatchObject({ mapa: "rapinas", area: { division: "seccional", id: "MO-01" }, filtros: { periodo: "2024", division: "seccional" } });
    expect(to("inicio", { area: "5", year: "2025" }).area).toEqual({ division: "barrio", id: "5" });
    expect(isCityLink({ parada: "123", overlays: "bus-stops" })).toBe(true);
    expect(isCityLink(query(placeUrl(to("grafo", { linea: "149" }))))).toBe(false);
  });
});

it("lists every national indicator and every map of Montevideo once", () => {
  const ids = topics(data).map((topic) => topic.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toHaveLength(data.indicadores.length + heatKeys.length + 1);
});

it("goes from a census zone to the places around it", () => {
  const zones = read<NationalZones>("zonas.json");
  const zone = zones.areas.find((area) => area.barrio)!;
  expect(around(withZones(data, zones), { lugar: "MO", area: { division: "zona", id: zone.id } }).map((item) => item.division)).toEqual(["zona", "barrio", "seccional", "departamento"]);
  expect(around(data, { lugar: null, area: null })).toEqual([]);
});

it("knows what is inside a shape with a hole", () => {
  const square = (from: number, to: number) => [[from, from], [to, from], [to, to], [from, to], [from, from]];
  const shape = { type: "Polygon" as const, coordinates: [square(0, 10), square(4, 6)] };
  expect([contains(shape, [1, 1]), contains(shape, [5, 5]), contains(shape, [11, 1])]).toEqual([true, false, false]);
});
