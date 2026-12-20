import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Dataset } from "./data";
import { profileArea, profileSeries, profileYear, type ProfileData } from "./profiles";

const profiles: ProfileData = JSON.parse(readFileSync("public/data/profiles.json", "utf8"));
const atlas: Dataset = JSON.parse(readFileSync("public/data/atlas.json", "utf8"));
const area = profileArea(profiles, "Cordón")!;

describe("neighborhood profile calculations", () => {
  it("uses raw counts and divides the city total by its total census population", () => {
    const robbery = profiles.reports.find((item) => item.id === "robbery")!;
    const result = profileSeries(profiles, robbery, 2025, [area.id]);
    const monthRows = Object.entries(atlas.values.robbery).filter(([month]) => month.startsWith("2025-"));
    const count = monthRows.reduce((total, [, values]) => total + (values[area.id] ?? 0), 0);
    const city = monthRows.reduce((total, [, values]) => total + profiles.areas.reduce((sum, item) => sum + (values[item.id] ?? 0), 0), 0);
    expect(result.count).toBe(count);
    expect(result.rate).toBeCloseTo(count / profiles.census[2023][area.id] * 1000);
    expect(result.cityRate).toBeCloseTo(city / Object.values(profiles.census[2023]).reduce((sum, value) => sum + value, 0) * 1000);
  });

  it("distinguishes an uncovered month from a covered zero and requires matched months for year-on-year totals", () => {
    const partial = { ...profiles.reports[0], periods: ["2025-01", "2026-01", "2026-03"],
      values: Object.fromEntries(profiles.areas.map((item) => [item.id, [4, 0, 3]])) };
    const result = profileSeries(profiles, partial, 2026, [area.id]);
    expect(result.periods).toEqual(["2026-01", "2026-03"]);
    expect(result.rows.slice(0, 3).map((month) => month.count)).toEqual([0, null, 3]);
    expect(result.count).toBe(3);
    expect(result.previous).toBeNull();
    expect(result.change).toBeNull();
  });

  it("defaults to a complete year and retains shared limits in both directions", () => {
    expect(profiles.reports.every((item) => item.periods.filter((month) => month.startsWith(`${profileYear(profiles)}-`)).length === 12)).toBe(true);
    for (const item of profiles.areas) for (const neighbor of item.neighbors) {
      expect(profileArea(profiles, neighbor.id)?.neighbors).toContainEqual({ id: item.id, sharedMetres: neighbor.sharedMetres });
    }
  });

  it("preserves each categorized inventory in its neighborhood subtotals", () => {
    for (const id of ["public-spaces", "health-centers", "ev-chargers"]) {
      const item = profiles.snapshots.find((snapshot) => snapshot.id === id)!;
      expect(item.breakdown.length).toBeGreaterThan(1);
      expect(item.breakdown.reduce((sum, part) => sum + part.total, 0)).toBe(item.total);
      for (const neighborhood of profiles.areas) {
        expect(item.breakdown.reduce((sum, part) => sum + part.values[neighborhood.id], 0)).toBe(item.values[neighborhood.id]);
      }
    }
  });
});
