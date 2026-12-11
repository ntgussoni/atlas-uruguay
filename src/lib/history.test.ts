import { describe, expect, it } from "vitest";
import { reportHistory } from "./history";
import type { Dataset, Layer, Neighborhoods } from "./data";

const layer: Layer = {
  id: "theft",
  label: "Theft",
  subtitle: "",
  sourceId: "crime",
  color: "",
  unit: "reports",
  completeCoverage: true,
  periods: ["2025-01", "2025-03", "2026-01"],
};
const dataset: Dataset = {
  version: 1,
  generatedAt: "2026-02-01",
  geography: "Montevideo",
  sources: [],
  boundaries: { name: "Fixture", url: "", license: "" },
  layers: [layer],
  values: {
    theft: {
      "2025-01": { a: 10, b: 3 },
      "2025-03": { a: 4 },
      "2026-01": { b: 2 },
    },
  },
};
const geo: Neighborhoods = {
  type: "FeatureCollection",
  features: ["a", "b"].map((id) => ({
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [] },
    properties: { id, name: id, center: [0, 0] },
  })),
};

describe("report history", () => {
  it("keeps years with limited coverage distinct and sums recorded counts", () => {
    const points = reportHistory(dataset, geo, layer, null, "year");
    expect(
      points.map(({ count, coveredMonths, partial }) => [
        count,
        coveredMonths,
        partial,
      ]),
    ).toEqual([
      [17, 2, true],
      [2, 1, true],
    ]);
  });

  it("keeps calendar gaps and distinguishes sparse official zeroes from missing uploads", () => {
    const official = reportHistory(dataset, geo, layer, "b", "month");
    expect(official.map(({ count }) => count)).toEqual([3, 0, 2]);
    expect(official[1].ordinal - official[0].ordinal).toBe(2);
    const upload = { ...layer, completeCoverage: false };
    const uploadDataset = { ...dataset, layers: [upload] };
    expect(
      reportHistory(uploadDataset, geo, upload, "b", "month")[1].count,
    ).toBeNull();
    expect(
      reportHistory(uploadDataset, geo, upload, null, "year")[0].count,
    ).toBeNull();
  });
});

it("exposes all twelve months of a selected year and keeps unpublished months missing", () => {
  const points = reportHistory(dataset, geo, layer, "b", "month", "2025");
  expect(points.map(({ count }) => count)).toEqual([
    3,
    null,
    0,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(points.every(({ year }) => year === "2025")).toBe(true);
});
