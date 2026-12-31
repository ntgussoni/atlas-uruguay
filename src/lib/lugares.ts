import { normalizeName } from "./data";
import { areaOf, type AreaRef, type Division, type National, type NationalArea } from "./pais";

/** The values that describe a place, in reading order. A place shows the ones it has. */
export const profile: { grupo: string; ids: string[] }[] = [
  { grupo: "Seguridad", ids: ["hurtos", "rapinas", "lesiones", "violencia-domestica", "homicidios", "abigeato"] },
  { grupo: "Cerca de casa", ids: ["servicios-15", "a-pie-escuelas", "a-pie-liceos", "a-pie-salud-asse", "a-pie-espacios-publicos", "a-pie-supermercados"] },
  { grupo: "Vivienda y terrenos", ids: ["valor-terreno", "anio-construccion", "alquiler", "saneamiento", "internet", "inundadas"] },
  { grupo: "Calles y reclamos", ids: ["roturas-agua", "falta-agua"] },
  { grupo: "Población", ids: ["cambio-poblacion", "menores-15", "mayores-65", "universidad", "desocupacion"] },
  { grupo: "Campo", ids: ["bosque-plantado", "campo-natural", "cultivos", "vacunos", "ovinos", "tamano-campo"] },
  { grupo: "Transporte y tránsito", ids: ["muertes-transito", "omnibus-semana"] },
];

/** Departments, towns and neighborhoods have a page of their own. */
export const placeDivisions = ["departamento", "localidad", "barrio"] as const satisfies Division[];
const slugOf = (name: string) => normalizeName(name).toLowerCase().replaceAll(" ", "-");
/** The town that is all of Montevideo repeats the department. */
export const towns = (data: National, department: string) => (department === "MO" ? data.areas.barrio : data.areas.localidad.filter((area) => area.departamento === department))
  .toSorted((a, b) => b.poblacion - a.poblacion);

export function placePath(data: National, ref: AreaRef) {
  const area = areaOf(data, ref);
  if (!area || !(placeDivisions as readonly Division[]).includes(ref.division)) return;
  const department = slugOf(areaOf(data, { division: "departamento", id: area.departamento })!.nombre);
  if (ref.division === "departamento" || (ref.division === "localidad" && area.departamento === "MO")) return `/lugares/${department}`;
  return `/lugares/${department}/${slugOf(area.nombre)}`;
}

export function placeFrom(data: National, slugs: string[]): { ref: AreaRef; area: NationalArea } | undefined {
  const department = data.areas.departamento.find((area) => slugOf(area.nombre) === slugs[0]);
  if (!department || slugs.length > 2) return;
  if (slugs.length === 1) return { ref: { division: "departamento", id: department.id }, area: department };
  const area = towns(data, department.id).find((item) => slugOf(item.nombre) === slugs[1]);
  return area && { ref: { division: department.id === "MO" ? "barrio" : "localidad", id: area.id }, area };
}
