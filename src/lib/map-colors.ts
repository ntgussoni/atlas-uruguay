import type { NationalView } from "./pais";

export const neighborhoodRamp = [
  "#eef6ff",
  "#c8e4ff",
  "#89c5ff",
  "#4a99fc",
  "#235fe9",
  "#17369c",
];

export const neighborhoodNoData = "#c9ced3";
export const neighborhoodFillOpacity = 0.7;

/** Colors of the map of the country, from the lowest class to the highest. */
export const ramp = ["#dcecff", "#a5d0ff", "#5ba4fb", "#2563e2", "#17369c"];
/** Spread the classes over the whole ramp, so three classes still go from light to dark. */
export const rampColor = (index: number, classes: number) => ramp[classes < 2 ? 2 : Math.round(index * (ramp.length - 1) / (classes - 1))];
/** A change goes from orange to blue, with the places that stayed the same in the middle. */
const changeRamp = ["#b8500f", "#f2b27c", "#eceff3", "#8dbdf5", "#1d56c9"];
export const rampOf = (view: Pick<NationalView, "indicador" | "cortes">, index: number) => view.indicador.id === "cambio-poblacion" ? changeRamp[index] : rampColor(index, view.cortes.length);
