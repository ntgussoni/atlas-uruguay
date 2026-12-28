import type { National, NationalArea } from "./pais";
import { towns } from "./lugares";

/** People who live far from each service, and towns where water pipes keep breaking. */
export const needsPath = "/data/pais/accion.json";
type People = Record<string, number>;
export type Needs = {
  minutos: number; lejos: { id: string; etiqueta: string; personas: { departamento: People; barrio: People; localidad: People } }[];
  roturas: { desde: string; hasta: string; localidades: Record<string, [reclamos: number, meses: number]> };
};
export type FarRow = { area: NationalArea; personas: number; parte: number };

/** Departments of the country, or the towns or neighborhoods of one, from more people to fewer. */
export function farFrom(data: National, needs: Needs, service: string, department?: string): FarRow[] {
  const people = needs.lejos.find(({ id }) => id === service)?.personas;
  if (!people) return [];
  const areas = department ? towns(data, department) : data.areas.departamento;
  const values = people[!department ? "departamento" : department === "MO" ? "barrio" : "localidad"];
  return areas.flatMap((area) => {
    const personas = values[area.id];
    return personas ? [{ area, personas, parte: area.poblacion ? Math.min(100, personas / area.poblacion * 100) : 0 }] : [];
  }).sort((a, b) => b.personas - a.personas);
}

/** Towns with broken pipes in the most months first, then by complaints per thousand residents. */
export function breaks(data: National, needs: Needs, department?: string) {
  return data.areas.localidad.flatMap((area) => {
    const value = needs.roturas.localidades[area.id];
    return value && (!department || area.departamento === department) ? [{ area, reclamos: value[0], meses: value[1], cada: area.poblacion ? value[0] / area.poblacion * 1000 : null }] : [];
  }).sort((a, b) => b.meses - a.meses || (b.cada ?? 0) - (a.cada ?? 0));
}
