import { expect, it } from "vitest";
import { residentPopulation } from "./population";

it("uses published endpoints for Pocitos, interpolates in between, and keeps 2023 as the latest reference", () => {
  expect(residentPopulation(2011, ["8"])?.residents).toBe(67992);
  expect(residentPopulation(2017, ["8"])?.residents).toBe(68050);
  expect(residentPopulation(2023, ["8"])?.residents).toBe(68108);
  expect(residentPopulation(2026, ["8"])?.residents).toBe(68108);
});

it("sums the mapped population and does not fabricate a denominator for unmatched areas", () => {
  const ids = Array.from({ length: 62 }, (_, i) => String(i + 1));
  expect(residentPopulation(2023, ids)?.residents).toBe(1301362);
  expect(residentPopulation(2023, ["8", "unknown"])).toBeNull();
  expect(residentPopulation(2010, ["8"])).toBeNull();
});
