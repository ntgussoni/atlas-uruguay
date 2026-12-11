import { describe, expect, it } from "vitest";
import { activateLayer, aggregate, importLayer, sharedPeriods, type Dataset, type Neighborhoods } from "./data";

const geo: Neighborhoods = { type: "FeatureCollection", features: ["Centro", "Cordón"].map((name, i) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [] }, properties: { id: String(i), name, center: [0, 0] } })) };
const layers = ["theft", "waste"].map((id) => ({ id, label: id, subtitle: "", sourceId: "test", color: "", unit: "reports", periods: ["2025-01", "2025-02"] }));
const dataset = { layers, values: { theft: { "2025-01": { "0": 100, "1": 50 } }, waste: { "2025-01": { "0": 2, "1": 4 } } } } as unknown as Dataset;

describe("composite aggregation", () => {
  it("normalizes layers independently so high-volume layers do not dominate", () => {
    const areas = aggregate(dataset, geo, { theft: { enabled: true, weight: 1 }, waste: { enabled: true, weight: 1 } }, ["2025-01"]);
    expect(areas.map((a) => a.score)).toEqual([75, 75]);
  });
  it("applies weights to normalized values", () => {
    const areas = aggregate(dataset, geo, { theft: { enabled: true, weight: 3 }, waste: { enabled: true, weight: 1 } }, ["2025-01"]);
    expect(areas[0].score).toBe(87.5);
    expect(areas[1].score).toBe(62.5);
  });
  it("keeps missing observations distinct from explicit zeroes", () => {
    const settings = { theft: { enabled: true, weight: 1 } };
    expect(aggregate(dataset, geo, settings, ["2025-01", "2025-02"])[0].score).toBeNull();
    const empty = { ...dataset, values: { theft: { "2025-01": { "0": 0, "1": 0 } } } };
    expect(aggregate(empty, geo, settings, ["2025-01"])[0].score).toBe(0);
  });
  it("uses only shared dates and handles no enabled layers", () => {
    const limited = [layers[0], { ...layers[1], periods: ["2025-02"] }];
    expect(sharedPeriods(limited, { theft: { enabled: true, weight: 1 }, waste: { enabled: true, weight: 1 } }, "2025")).toEqual(["2025-02"]);
    expect(aggregate(dataset, geo, {}, ["2025-01"])[0].score).toBeNull();
  });
});

describe("CSV imports", () => {
  it("matches accents, handles quoted names, and sums duplicate rows", () => {
    const imported = importLayer('neighborhood,date,value\r\n"Cordón",2025-01,3\r\nCordon,2025-01,2', "Noise", geo, "custom");
    expect(imported.values["2025-01"]["1"]).toBe(5);
    expect(imported.values["2025-01"]["0"]).toBeUndefined();
  });
  it("rejects unknown geography, invalid dates, and empty values", () => {
    expect(() => importLayer("neighborhood,date,value\nUnknown,2025-01,2", "Noise", geo, "c")).toThrow("unknown neighborhood");
    expect(() => importLayer("neighborhood,date,value\nCentro,2025-13,2", "Noise", geo, "c")).toThrow("YYYY-MM");
    expect(() => importLayer("neighborhood,date,value\nCentro,2025-01,", "Noise", geo, "c")).toThrow("nonnegative");
  });
});

describe("expanded layer catalog", () => {
  it("replaces broad totals with details without disabling sibling details", () => {
    const family = [{ ...layers[0], id: "waste" }, { ...layers[0], id: "full", parentId: "waste" }, { ...layers[0], id: "outside", parentId: "waste" }];
    const first = activateLayer(family, { waste: { enabled: true, weight: 3 } }, "full", true);
    expect(first.waste.enabled).toBe(false);
    const second = activateLayer(family, first, "outside", true);
    expect(second.full.enabled).toBe(true);
    expect(second.outside.enabled).toBe(true);
    const summary = activateLayer(family, second, "waste", true);
    expect(summary.full.enabled).toBe(false);
    expect(summary.outside.enabled).toBe(false);
    expect(summary.waste.weight).toBe(3);
  });
  it("decodes sparse official zeroes while keeping upload omissions unknown", () => {
    const sparse = { ...dataset, layers: [{ ...layers[0], completeCoverage: true }], values: { theft: { "2025-01": { "0": 5 } } } };
    const setting = { theft: { enabled: true, weight: 1 } };
    expect(aggregate(sparse, geo, setting, ["2025-01"])[1].score).toBe(0);
    expect(aggregate({ ...sparse, layers: [{ ...layers[0], completeCoverage: false }] }, geo, setting, ["2025-01"])[1].score).toBeNull();
  });
  it("filters municipal status without changing crime counts", () => {
    const statusData = { ...dataset, layers: [layers[0], { ...layers[1], sourceId: "sur", completeCoverage: true }], openValues: { waste: { "2025-01": { "0": 1 } } } };
    const setting = { theft: { enabled: true, weight: 1 }, waste: { enabled: true, weight: 1 } };
    const result = aggregate(statusData, geo, setting, ["2025-01"], "open");
    expect(result[0].counts).toEqual({ theft: 100, waste: 1 });
    expect(result[1].counts).toEqual({ theft: 50, waste: 0 });
  });
});
