import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { busesPath, clock, daysOf, destinations, sharedPlaces, type BusNetwork } from "./buses";
import { placeFrom, placePath, towns } from "./lugares";
import { breaks, farFrom, needsPath, type Needs } from "./needs";
import { nationalPath, type National } from "./pais";

const read = <T>(path: string): T => JSON.parse(readFileSync(`public${path}`, "utf8"));
const data = read<National>(nationalPath), needs = read<Needs>(needsPath), buses = read<BusNetwork>(busesPath);

describe("places", () => {
  it("gives every department, town and neighborhood its own address", () => {
    const refs = [...data.areas.departamento.map(({ id }) => ({ division: "departamento" as const, id })),
      ...data.areas.departamento.flatMap(({ id }) => towns(data, id).map((area) => ({ division: id === "MO" ? "barrio" as const : "localidad" as const, id: area.id })))];
    const paths = refs.map((ref) => placePath(data, ref)!);
    expect(new Set(paths).size).toBe(refs.length);
    paths.forEach((path, i) => {
      expect(path).toMatch(/^\/lugares\/[a-z0-9-]+(\/[a-z0-9.()/-]+)?$/);
      expect(placeFrom(data, path.split("/").slice(2))?.ref).toEqual(refs[i]);
    });
    expect(placeFrom(data, ["narnia"])).toBeUndefined();
  });
});

describe("needs", () => {
  it("never counts more people in the towns than in their department", () => {
    for (const { id } of needs.lejos) for (const row of farFrom(data, needs, id)) {
      expect(farFrom(data, needs, id, row.area.id).reduce((sum, item) => sum + item.personas, 0)).toBeLessThanOrEqual(row.personas + 50);
      expect(row.personas).toBeLessThanOrEqual(row.area.poblacion * 1.01);
    }
  });
  it("puts the towns with broken pipes in the most months first", () => {
    const rows = breaks(data, needs);
    expect(rows.every((row, i) => row.meses <= 12 && row.reclamos >= row.meses && (!i || rows[i - 1].meses >= row.meses))).toBe(true);
    expect(breaks(data, needs, "RO").every(({ area }) => area.departamento === "RO")).toBe(true);
  });
});

describe("buses", () => {
  const stop = (nombre: string, departamento: string, localidad?: string) => ({ nombre, departamento, localidad });
  const net: BusNetwork = { suburbano: { desde: "", hasta: "", lineas: [] }, interdepartamental: { desde: "", hasta: "", empresas: ["Uno"],
    paradas: [stop("Salto", "SA", "SA-120"), stop("Paysandú", "PA", "PA-020"), stop("Tres Cruces", "MO")],
    viajes: [[0, "Lu,Ma,Mi,Ju,Vi", [[0, 1380], [1, 60], [2, 420]]], [0, "Do", [[2, 600], [0, 960]]]] } };
  it("reads both directions of a trip, also past midnight", () => {
    const [capital, paysandu] = destinations(net, { division: "departamento", id: "SA" });
    expect(capital).toMatchObject({ id: "MO", semana: 6, ida: [{ sale: { minuto: 1380 }, llega: { minuto: 420 } }], vuelta: [{ dias: "Do" }] });
    expect(paysandu).toMatchObject({ id: "PA", semana: 5, vuelta: [] });
    expect(destinations(net, { division: "localidad", id: "PA-020" }).map(({ id }) => id).sort()).toEqual(["MO", "SA-120"]);
  });
  it("writes days and hours", () => {
    expect([daysOf("Lu,Ma,Mi,Ju,Vi"), daysOf("Do,Vi"), daysOf("")]).toEqual(["Lunes a viernes", "Viernes y domingos", "Solo feriados"]);
    expect(clock(65)).toBe("01:05");
  });
  it("lists the places that a line joins", () => {
    expect(sharedPlaces([{ linea: "104", lugares: ["a", "b"] }, { linea: "60", lugares: ["b", "c"] }], "a")).toEqual([{ lugar: "b", lineas: ["104"] }]);
  });
  it("connects every town with stops that exist", () => {
    const { paradas, viajes } = buses.interdepartamental;
    const known = new Set(data.areas.localidad.map(({ id }) => id));
    expect(paradas.every(({ localidad }) => !localidad || known.has(localidad))).toBe(true);
    expect(viajes.every(([, , calls]) => calls.every(([i, minute]) => paradas[i] && minute >= 0 && minute < 1440))).toBe(true);
  });
});
