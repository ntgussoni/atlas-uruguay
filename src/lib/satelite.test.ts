import { expect, it } from "vitest";
import { periodAt, pictureUrl, recolor, satelliteDate, satelliteInfo, satelliteKeys, tileUrls, yearBefore, type SatelliteLayer, type SatellitePeriod } from "./satelite";

const period = (desde: string, hasta: string): SatellitePeriod => ({ desde, hasta, imagenes: [["2026-12-20", [-58.5, -35, -56, -30]], ["2026-12-23", [-56.5, -35, -53, -30]]] });
const layer: SatelliteLayer = { id: "sat-radar", capa: "RADAR", zoom: 13, periodos: [period("2026-12-14", "2026-12-25")] };

it("names each kind of period", () => {
  const name = (desde: string, hasta: string) => satelliteDate({ desde, hasta });
  expect(name("2026-12-14", "2026-12-25")).toBe("14 al 25 de diciembre de 2026");
  expect(name("2026-11-01", "2026-11-30")).toBe("noviembre de 2026");
  expect(name("2025-01-01", "2025-12-31")).toBe("2025");
  expect(name("2026-12-28", "2026-12-28")).toBe("28 de diciembre de 2026");
  expect(name("2025-12-27", "2026-01-07")).toBe("27 de diciembre de 2025 al 7 de enero de 2026");
});

it("finds the period of a link, also after an open one closes", () => {
  const periods = [period("2025-01-01", "2025-01-31"), period("2025-02-01", "2025-02-28"), period("2026-02-01", "2026-02-28")];
  expect([undefined, "2025-02-28", "2025-02-14", "2030-01-01"].map((date) => periodAt(periods, date))).toEqual([2, 1, 1, 2]);
  expect([yearBefore(periods, 2), yearBefore(periods, 1), yearBefore(periods, 0)]).toEqual([1, 0, 1]);
});

it("asks only for the dates that reach a tile, the newest last", () => {
  // Zoom 8: column 87 ends west of -56.2 and column 89 starts east of -54.8.
  expect(tileUrls(layer, layer.periodos[0], 8, 86, 152).map((url) => url.split("/")[8])).toEqual(["2026-12-20"]);
  expect(tileUrls(layer, layer.periodos[0], 8, 89, 152).map((url) => url.split("/")[8])).toEqual(["2026-12-23"]);
  expect(tileUrls(layer, layer.periodos[0], 5, 10, 19).map((url) => url.split("/")[8])).toEqual(["2026-12-20", "2026-12-23"]);
  expect(tileUrls(layer, layer.periodos[0], 8, 86, 152)[0]).toMatch(/RADAR\/default\/2026-12-20\/GoogleMapsCompatible_Level13\/8\/152\/86\.png$/);
  expect(pictureUrl(layer, "2026-12-20", [-58.55, -35.1, -53.05, -30.05])).toContain("BBOX=-58.55%2C-35.1%2C-53.05%2C-30.05");
});

it("leaves the streets visible where there is no water", () => {
  const pixels = new Uint8ClampedArray([0, 0, 255, 255, 255, 255, 255, 255, 9, 9, 9, 255]);
  recolor(pixels, satelliteInfo["sat-agua"].colores!);
  expect([...pixels]).toEqual([11, 87, 208, 255, 255, 255, 255, 0, 9, 9, 9, 255]);
});

it("explains the limits of every layer", () => {
  for (const key of satelliteKeys) expect(satelliteInfo[key].limites.length, key).toBeGreaterThan(40);
});
