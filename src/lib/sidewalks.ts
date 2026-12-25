import type { Feature, FeatureCollection, LineString, MultiLineString } from "geojson";
import type { HeatFilters, HeatView } from "./heatmaps";

export const sidewalkPath = "/data/veredas.geojson";

// From worst to best. The position is the value on the map.
export const sidewalkStates = {
  "sin-vereda": "Sin vereda", incompleta: "Incompleta", inadecuada: "Inadecuada", regular: "Regular", aceptable: "Aceptable",
} as const;
export type SidewalkState = keyof typeof sidewalkStates;
const order = Object.keys(sidewalkStates) as SidewalkState[];

export type Sidewalk = {
  municipio: string; ancho: "inadecuado" | "regular" | "aceptable" | null; problemas: string[]; riesgo: boolean | null;
  rampa: boolean | null; indice: number | null; relevada: string | null;
};
export type Sidewalks = FeatureCollection<LineString | MultiLineString, Sidewalk & {
  id: string; calle: string | null; barrio: string | null; estado: SidewalkState | null;
}> & {
  generatedAt: string; checkedAt: string; resourceUrl: string; sha256: string;
  desde: string; hasta: string; total: number; estados: Record<string, number>;
};

export const isSidewalkState = (value?: string): value is SidewalkState => order.some(state => state === value);

function center({ geometry }: Feature<LineString | MultiLineString>) {
  const line = geometry.type === "LineString" ? geometry.coordinates : geometry.coordinates[0];
  const i = Math.floor((line.length - 1) / 2);
  return [0, 1].map(axis => (line[i][axis] + line[i + 1][axis]) / 2);
}

export function sidewalkView(data: Sidewalks, query: HeatFilters): HeatView {
  const indicador = query.indicador ?? "todas";
  if (indicador !== "todas" && !isSidewalkState(indicador)) throw new Error("Estado de vereda inválido");
  const { desde, hasta, generatedAt, checkedAt, resourceUrl, sha256, total, estados } = data;
  return {
    fecha: desde + " a " + hasta, filtros: { indicador }, unidad: "estado de la vereda", escala: "veredas", cortes: order.map((_, i) => i),
    cobertura: { desde, hasta, generatedAt, checkedAt, resourceUrl, sha256, relevadas: total, estados, valores: order },
    detalle: "Cada línea es una vereda que la Intendencia revisó en persona. Puede haber cambiado desde entonces. Las veredas sin línea no se revisaron o no tienen el dato. "
      + "Incompleta: el pavimento no llega de punta a punta. Inadecuada: no se puede transitar. "
      + "Regular: se puede transitar, pero tiene desniveles de más de 2 cm u objetos que pueden hacer caer. Aceptable: está en buen estado general.",
    filas: data.features.flatMap(feature => {
      const { id, calle, barrio, estado, ...vereda } = feature.properties;
      if (!estado || (indicador !== "todas" && estado !== indicador)) return [];
      return [{ id, nombre: calle ?? "Vereda sin calle cercana", barrio: barrio ?? undefined, valor: order.indexOf(estado), estado,
        vereda, trazo: feature.geometry, centro: center(feature) }];
    }),
  };
}
