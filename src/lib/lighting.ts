import type { HeatFilters, HeatView } from "./heatmaps";

export const lightingKeys = ["alumbrado-100m", "alumbrado"] as const;
export const isLighting = (key: string) => lightingKeys.some(k => k === key);

type Layer<T> = {
  desde: string; hasta: string; resourceUrl: string; generatedAt: string;
  filas: ({ id: string; nombre: string; valor: number; mesesConReclamos: number } & T)[];
};

export type Lighting = Layer<object> & { indicador: string };

export function lightingView(data: Lighting): HeatView {
  const { desde, hasta, generatedAt, resourceUrl, indicador, filas } = data;
  return {
    fecha: desde + " a " + hasta, filtros: {}, unidad: "reclamos de alumbrado", cortes: [0, 200, 350, 450, 600, 800, 1000],
    cobertura: { desde, hasta, generatedAt, resourceUrl, indicador },
    detalle: "Reclamos de alumbrado recibidos por la Intendencia en cada barrio, en cualquier estado. Una misma falla puede generar varios avisos. El total no indica cuántas luces siguen apagadas.",
    filas,
  };
}

export type LightingGrid = Layer<{
  esquinas: number[][];
}> & { sha256: string; limitesSha256: string; sinUbicacion: number; totalReclamos: number };

export function lightingGridView(grid: LightingGrid, query: HeatFilters): HeatView {
  const { filas, ...coverage } = grid;
  const indicador = query.indicador ?? "reclamos";
  if (indicador !== "reclamos" && indicador !== "meses") throw new Error("Indicador de alumbrado inválido");
  const months = indicador === "meses";
  return {
    fecha: grid.desde + " a " + grid.hasta, filtros: { indicador },
    unidad: months ? "meses con reclamos" : "reclamos por cuadro de 100 m",
    cortes: months ? [1, 2, 3, 4, 6, 8, 10] : [1, 2, 3, 5, 8, 12, 20],
    cobertura: { ...coverage, celdaMetros: 100, proyeccion: "EPSG:32721", indicadores: ["reclamos", "meses"] },
    detalle: "Cada cuadro mide 100 m de lado. Solo se colorean los que recibieron reclamos de alumbrado. Una falla puede generar varios avisos. Los meses con reclamos indican recurrencia, sin confirmar si la falla sigue activa.",
    filas: months ? filas.map(r => ({ ...r, reclamos: r.valor, valor: r.mesesConReclamos })) : filas,
  };
}
