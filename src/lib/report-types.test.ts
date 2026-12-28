import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Dataset } from "./data";
import type { ProfileData } from "./profiles";
import { isTypeId, monthOf, reportOf, reportTypes } from "./report-types";

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, "utf8"));
const atlas = read("atlas.json") as Dataset, profiles = read("profiles.json") as ProfileData;
const ids = profiles.areas.map((area) => area.id);

describe("types of reports", () => {
  it("lists every published type once, in a group, with a name that can be told apart", () => {
    const types = [...reportTypes(atlas, "crime"), ...reportTypes(atlas, "sur")];
    expect(types.map((type) => type.id).sort()).toEqual(atlas.layers.map((layer) => layer.id).sort());
    expect(types.every((type) => type.nombre && type.grupo && isTypeId(type.id))).toBe(true);
    const names = types.map((type) => `${type.grupo} ${type.nombre} ${type.detalle ?? ""}`);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it("gives the same counts as the file of the usual types", () => {
    for (const report of profiles.reports) expect(reportOf(atlas, report.id, ids)).toMatchObject({ source: report.source, unit: report.unit, periods: report.periods, values: report.values });
  });

  it("opens rare types in a month that has reports", () => {
    const rare = reportOf(atlas, reportTypes(atlas, "sur").filter((type) => type.total > 0).at(-1)!.id, ids)!;
    const month = rare.periods.indexOf(monthOf(rare));
    expect(ids.some((id) => rare.values[id][month] > 0)).toBe(true);
    const common = reportOf(atlas, "waste", ids)!;
    expect(monthOf(common)).toBe(common.periods.at(-1));
    expect(monthOf(common, "2025-02")).toBe("2025-02");
    expect(monthOf(common, "1990-01")).toBe(common.periods.at(-1));
  });

  it("does not know other identifiers", () => { expect(reportOf(atlas, "nada", ids)).toBeUndefined(); });
});
