import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { towns } from "./lugares";
import { areaOf, nationalPath, reading, type AreaRef, type National } from "./pais";
import { placeDescription, placeName, sharedView } from "./share";

const data = JSON.parse(readFileSync(`public${nationalPath}`, "utf8")) as National;
const places: AreaRef[] = data.areas.departamento.flatMap(({ id }) => [{ division: "departamento" as const, id },
  ...towns(data, id).map((area) => ({ division: id === "MO" ? "barrio" as const : "localidad" as const, id: area.id }))]);

describe("previews of places", () => {
  it("names every place in a different way", () => {
    expect(new Set(places.map((ref) => placeName(data, ref))).size).toBe(places.length);
  });
  it("only promises crime reports where the place has its own", () => {
    for (const ref of places) {
      const has = ["hurtos", "rapinas", "lesiones", "violencia-domestica", "homicidios", "abigeato"].some((id) => (reading(data, id, [ref])?.valor ?? null) !== null);
      expect(placeDescription(data, ref).includes("seguridad")).toBe(has);
    }
  });
});

describe("previews of shared maps", () => {
  it("says the place, the subject and its value", () => {
    const view = sharedView(data, { mapa: "hurtos", lugar: "SA" })!;
    expect(view.title).toBe("Salto: hurtos");
    expect(view.own?.valor).toBe(reading(data, "hurtos", [{ division: "departamento", id: "SA" }])!.valor);
    expect(view.description).toMatch(/^[\d.,]+ denuncias cada 1\.000 habitantes\. .*Puesto \d+ de 19 departamentos/);
  });
  it("tells when the value belongs to the whole department", () => {
    const town = towns(data, "SA")[0], view = sharedView(data, { mapa: "hurtos", area: `localidad.${town.id}` })!;
    expect(view.own?.area.id).toBe("SA");
    expect(view.description).toMatch(/^En todo Salto: /);
  });
  it("shows the total of the country when no place is chosen", () => {
    expect(sharedView(data, { mapa: "rapinas" })).toMatchObject({ title: "Uruguay: rapiñas", own: undefined });
  });
  it("keeps the preview of the site for what it does not know", () => {
    for (const params of [{}, { mapa: "nada" }, { mapa: "mvd-reclamos", lugar: "SA" }, { mapa: "hurtos", padron: "ZZ.r.1" }] as Record<string, string>[]) expect(sharedView(data, params)).toBeUndefined();
    expect(sharedView(data, { mapa: "hurtos", lugar: "SA", utm_source: "x" })!.query.toString()).toBe("mapa=hurtos&lugar=SA");
  });
  it("has a preview for every subject in every department", () => {
    for (const { id } of data.indicadores) for (const { id: lugar } of data.areas.departamento) {
      const view = sharedView(data, { mapa: id, lugar })!;
      expect(areaOf(data, view.ref!)?.id).toBe(lugar);
      expect(view.description).not.toMatch(/undefined|null|NaN/);
    }
  });
});
