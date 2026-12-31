import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { parcelNumber } from "./parcels";

export const sidewalkFactsPath = "/data/hechos-veredas.json";
export const sidewalkPlanPath = "/data/plan-veredas.geojson";

// "nombre", "lista" and the metres are missing in the editions from before December 2026.
type PlanList = { etapa: number | null; nombre?: string; url: string; padrones: number; publicado: string | null };
export type PlanParcel = {
  padron: string; etapa: number | null; calle: string | null; barrio: string | null;
  lista?: string; metros?: number | null; metrosPropietario?: number | null;
};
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

const metres = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 2 });

/** What the list says about the repair of a parcel, or nothing in a list of numbers only. */
export function repairText({ metros, metrosPropietario }: PlanParcel) {
  if (metros == null) return null;
  if (!metros) return "La lista indica 0 m² de vereda por reparar.";
  const share = metrosPropietario === metros ? "todos a cargo del propietario"
    : metrosPropietario ? `${metres.format(metrosPropietario)} a cargo del propietario` : "a cargo de la Intendencia";
  return `La lista indica ${metres.format(metros)} m² de vereda por reparar, ${share}.`;
}

/** The listed parcel, null when it is not listed, or undefined when the text is not a parcel number. */
export function findPlanParcel(plan: SidewalkPlan, query: string) {
  const padron = parcelNumber(query.replace(/[.\s](?=\d{3}(?:\D|$))/g, ""));
  if (!padron) return undefined;
  return { padron, feature: plan.features.find((row) => row.properties.padron === padron) ?? null };
}
