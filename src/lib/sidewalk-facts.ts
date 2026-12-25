import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { parcelNumber } from "./parcels";

export const sidewalkFactsPath = "/data/hechos-veredas.json";
export const sidewalkPlanPath = "/data/plan-veredas.geojson";

type PlanList = { etapa: number | null; url: string; padrones: number; publicado: string | null };
export type PlanParcel = { padron: string; etapa: number | null; calle: string | null; barrio: string | null };
export type SidewalkPlan = Omit<FeatureCollection, "features"> & {
  calles: string[]; metrosFrente: number; listas: PlanList[]; resourceUrl: string; checkedAt: string; generatedAt: string; sha256: string;
  // The cadastre does not have the outline of every listed parcel.
  features: (Omit<Feature<Polygon | MultiPolygon, PlanParcel>, "geometry"> & { geometry: Polygon | MultiPolygon | null })[];
};
export const sidewalkQuestions = ["plan", "accesibilidad", "reclamos"] as const;
export type SidewalkQuestion = { id: (typeof sidewalkQuestions)[number]; category: string; question: string; hypothesis: string; purpose: string; note: string };
export type SidewalkFacts = {
  version: number; generatedAt: string; inputs: { file: string; sha256: string }[]; preguntas: SidewalkQuestion[];
  plan: {
    listas: PlanList[]; checkedAt: string; calles: string[]; metrosFrente: number; padrones: number; sinUbicar: number; enCalles: number; enOtras: number;
    barrios: [string, number][]; avenidas: { nombre: string; relevadas: number; faltan: number; inadecuadas: number }[];
  };
  accesibilidad: {
    desde: string; hasta: string; relevadas: number; completas: number; sinVeredaOIncompletas: number; sinDato: number;
    cumplen: number; cumplenSinNingunAviso: number; superficie: number; ancho: number; rampa: number; sinPeligro: number;
    conPeligro: number; peligroSinDetalle: number; peligros: [string, number][];
  };
  reclamos: { hasta: string; series: { id: string; indicador: string; titulo: string; periodos: [string, number][] }[] };
};

/** The listed parcel, null when it is not listed, or undefined when the text is not a parcel number. */
export function findPlanParcel(plan: SidewalkPlan, query: string) {
  const padron = parcelNumber(query.replace(/[.\s](?=\d{3}(?:\D|$))/g, ""));
  if (!padron) return undefined;
  return { padron, feature: plan.features.find((row) => row.properties.padron === padron) ?? null };
}
