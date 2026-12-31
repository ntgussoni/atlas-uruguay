import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { around, busesUrl, contains, currentPlace, fromEarlier, layerTopic, parsePlace, placeUrl, topicGroups, topics } from "./explorar";
import { heatKeys } from "./heatmaps";
import { satelliteKeys } from "./satelite";
import { hasSquares, withZones, type National, type NationalZones } from "./pais";

const read = <T,>(path: string): T => JSON.parse(readFileSync("public/data/pais/" + path, "utf8"));
const data = read<National>("mapa.json");
const query = (url: string) => Object.fromEntries(new URLSearchParams(url.split("?")[1]));

describe("explorer links", () => {
  it("keeps the place, the topic and its filters in the address", () => {
    for (const params of [
      { mapa: "hurtos" }, { mapa: "a-pie-escuelas", lugar: "RO", area: "zona.RO-01-010", lugares: "escuelas,liceos" },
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
    expect(to("hechos", { barrio: "10", tema: "seguridad" })).toMatchObject({ ver: "datos", ampliar: true, barrio: "10", tema: "seguridad", area: { division: "barrio", id: "10" } });
    expect(to("grafo", { linea: "149" })).toMatchObject({ ver: "conexiones", ampliar: true, linea: "149" });
    expect(to("pais", { indicador: "rapinas", division: "seccional", zona: "MO-01", periodo: "2024" })).toMatchObject({ mapa: "rapinas", area: { division: "seccional", id: "MO-01" }, filtros: { periodo: "2024", division: "seccional" } });
    expect(to("inicio", { area: "5", year: "2025" }).area).toEqual({ division: "barrio", id: "5" });
  });
});

it("lists every national indicator and every map of Montevideo once", () => {
  const ids = topics(data).map((topic) => topic.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toHaveLength(data.indicadores.length + heatKeys.length + satelliteKeys.length + 3 - Number(hasSquares(data)) + Number(!!data.montes));
});

it("opens the links of the land value of Montevideo in the national subject, once it has squares", () => {
  const at = (cuadros: boolean) => ({ ...data, indicadores: data.indicadores.map((item) => ({ ...item, cuadros: cuadros && item.id === "valor-terreno" })) });
  const place = parsePlace(fromEarlier("calor", { mapa: "suelo" }));
  expect(currentPlace(at(true), place)).toMatchObject({ mapa: "valor-terreno", lugar: "MO", filtros: { division: "cuadro" } });
  expect(topics(at(true)).some(({ id }) => id === "mvd-suelo")).toBe(false);
  expect(currentPlace(at(false), place)).toEqual(place);
  expect(topics(at(false)).some(({ id }) => id === "mvd-suelo")).toBe(true);
});

it("puts every subject in a group, and leaves only the counts of places without a button", () => {
  const list = topics(data);
  expect(list.filter(({ grupo, indicador }) => grupo === "Lugares" && indicador?.tema !== "lugares").map(({ id }) => id)).toEqual([]);
  // The first editions had no agricultural census, so nothing to look at in the countryside.
  for (const { nombre } of topicGroups) if (nombre !== "Campo" || data.areas.agro) expect(list.some(({ grupo }) => grupo === nombre), nombre).toBe(true);
  const names = list.filter(({ grupo }) => grupo !== "Lugares").map(({ grupo, seccion, etiqueta }) => [grupo, seccion, etiqueta].join());
  expect(new Set(names).size).toBe(names.length);
});

it("has the Plan Veredas as a subject of its own, and keeps the links to its comparisons", () => {
  expect(topics(data).find(({ id }) => id === "mvd-plan-veredas")).toMatchObject({ grupo: "Calles y reclamos", etiqueta: "Plan Veredas" });
  expect(query(placeUrl(parsePlace({ mapa: "mvd-plan-veredas", lugar: "MO", numero: "146" })))).toEqual({ mapa: "mvd-plan-veredas", lugar: "MO", numero: "146" });
  expect(parsePlace(fromEarlier("hechos", { tema: "veredas" }))).toMatchObject({ lugar: "MO", ampliar: true, tema: "veredas" });
});

describe("links to buses and places of the first map", () => {
  const open = (url: string) => parsePlace(fromEarlier("inicio", query(url)));
  it("opens stops, lines and live buses in the single map", () => {
    const at = (filtros: Record<string, string>) => ({ mapa: "mvd-omnibus", lugar: "MO", ampliar: false, filtros });
    expect(open("/?omnibus=1")).toMatchObject(at({}));
    expect(open("/?parada=123&overlays=bus-stops")).toMatchObject(at({ parada: "123" }));
    expect(open("/?year=2025&layers=theft:1&omnibus=1&parada=123&linea=149&destino=PORTONES")).toMatchObject(at({ parada: "123", recorrido: "149", destino: "PORTONES" }));
    expect(open("/?linea=149&buses=1")).toMatchObject(at({ recorrido: "149", vivo: "1" }));
  });

  it("does not read its own links again", () => {
    const url = busesUrl({ parada: "123", recorrido: "149", destino: "PORTONES" });
    expect(query(placeUrl(open(url)))).toEqual(query(url));
  });

  it("opens every earlier layer in a subject that exists", () => {
    const ids = new Set(topics(data).map((topic) => topic.id));
    const { overlays } = JSON.parse(readFileSync("public/data/atlas.json", "utf8")) as { overlays: { id: string }[] };
    expect(overlays.filter(({ id }) => !ids.has(layerTopic(id) ?? "")).map(({ id }) => id)).toEqual(["rain"]);
    expect(open("/?area=10&overlays=schools")).toMatchObject({ mapa: "lugares-escuelas", area: { division: "barrio", id: "10" } });
    expect(open("/?area=5")).toMatchObject({ mapa: "hurtos", area: { division: "barrio", id: "5" } });
  });

  it("opens the first colored layer of the first map", () => {
    const old = (params: Record<string, string>) => parsePlace(fromEarlier("montevideo", params));
    expect(old({ year: "2025", month: "03", layers: "theft:2,waste:1", area: "10" })).toMatchObject({ mapa: "mvd-delitos", area: { division: "barrio", id: "10" }, filtros: { indicador: "theft", mes: "2025-03" } });
    expect(old({ year: "2025", layers: "potholes:1", status: "open" })).toMatchObject({ mapa: "mvd-reclamos", lugar: "MO", filtros: { indicador: "potholes" } });
    expect(old({ layers: "cattle-theft:1" })).toMatchObject({ mapa: "mvd-delitos", lugar: "MO", filtros: { indicador: "cattle-theft" } });
    expect(old({ layers: "waste:1", padrones: "1" })).toMatchObject({ mapa: "valor-terreno", lugar: "MO" });
    expect(old({ layers: "" })).toMatchObject({ mapa: "hurtos", lugar: "MO" });
    expect(old({})).toMatchObject({ mapa: "hurtos", lugar: "MO" });
  });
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
