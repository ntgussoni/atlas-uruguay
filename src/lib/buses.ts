import type { AreaRef } from "./pais";

export const busesPath = "/data/pais/omnibus.json";
/** `departamento` is null for a stop in another country. `localidad` is the census town that the stop serves. */
export type BusStop = { nombre: string; departamento: string | null; localidad?: string; punto?: [number, number] };
/** Company, days as the ministry writes them, and the stops in order with the minute of the day. */
type Trip = [empresa: number, dias: string, paradas: [parada: number, minuto: number][]];
export type SuburbanLine = { codigo: string; empresa: string; nombre: string | null; viajes: [habil: number, sabado: number, domingo: number];
  /** Trips of a working day that stop in each place. The keys are written "division.id". */
  lugares: Record<string, number> };
export type BusNetwork = {
  interdepartamental: { desde: string; hasta: string; empresas: string[]; paradas: BusStop[]; viajes: Trip[] };
  suburbano: { desde: string; hasta: string; lineas: SuburbanLine[] };
};
type Call = { parada: string; minuto: number };
export type Service = { empresa: string; dias: string; sale: Call; llega: Call };
export type Destination = { id: string; nombre: string; departamento: string | null; semana: number; ida: Service[]; vuelta: Service[] };

const week = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"];
const dayNames: Record<string, string> = { Lu: "lunes", Ma: "martes", Mi: "miércoles", Ju: "jueves", Vi: "viernes", Sa: "sábados", Do: "domingos" };
export function daysOf(dias: string) {
  const days = week.filter((day) => dias.split(",").includes(day)), key = days.join("");
  if (days.length === 7) return "Todos los días";
  if (key === "LuMaMiJuVi") return "Lunes a viernes";
  if (key === "LuMaMiJuViSa") return "Lunes a sábado";
  if (key === "SaDo") return "Sábados y domingos";
  const names = days.map((day) => dayNames[day]);
  const text = names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : names[0] ?? "Solo feriados";
  return text[0].toUpperCase() + text.slice(1);
}
const perWeek = (dias: string) => week.filter((day) => dias.split(",").includes(day)).length;
export const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Where a direct intercity bus goes from a department or a town, and every trip in both directions, by time of departure.
 * A department is compared with departments and a town with towns. Junctions between roads are not a destination. */
export function destinations({ interdepartamental: net }: BusNetwork, place: AreaRef): Destination[] {
  const whole = place.division === "departamento";
  const here = (stop: BusStop) => (whole ? stop.departamento : stop.localidad) === place.id;
  const target = (stop: BusStop): Pick<Destination, "id" | "nombre" | "departamento"> | null =>
    stop.departamento === null ? { id: `exterior-${stop.nombre}`, nombre: stop.nombre, departamento: null }
      : whole || stop.departamento === "MO" ? { id: stop.departamento, nombre: "", departamento: stop.departamento }
        : stop.localidad ? { id: stop.localidad, nombre: stop.nombre, departamento: stop.departamento } : null;
  const found = new Map<string, Destination>();
  for (const [company, dias, calls] of net.viajes) {
    const own = calls.flatMap(([stop], i) => here(net.paradas[stop]) ? [i] : []);
    if (!own.length) continue;
    const call = (i: number): Call => ({ parada: net.paradas[calls[i][0]].nombre, minuto: calls[i][1] });
    const seen = new Map<string, { to: NonNullable<ReturnType<typeof target>>; before?: number; after?: number }>();
    calls.forEach(([stop], i) => {
      if (here(net.paradas[stop])) return;
      const to = target(net.paradas[stop]);
      if (!to) return;
      const entry = seen.get(to.id) ?? { to };
      if (i > own[0]) entry.after = i; else entry.before ??= i;
      seen.set(to.id, entry);
    });
    for (const { to, before, after } of seen.values()) {
      const entry = found.get(to.id) ?? { ...to, semana: 0, ida: [], vuelta: [] };
      const service = { empresa: net.empresas[company], dias };
      if (after !== undefined) entry.ida.push({ ...service, sale: call(own.findLast((i) => i < after)!), llega: call(after) });
      if (before !== undefined) entry.vuelta.push({ ...service, sale: call(before), llega: call(own.find((i) => i > before)!) });
      entry.semana += perWeek(dias);
      found.set(to.id, entry);
    }
  }
  for (const entry of found.values()) for (const list of [entry.ida, entry.vuelta]) list.sort((a, b) => a.sale.minuto - b.sale.minuto);
  return [...found.values()].sort((a, b) => b.semana - a.semana || a.nombre.localeCompare(b.nombre, "es"));
}

/** Suburban lines that stop in a place, the most frequent first. */
export const suburbanLines = ({ suburbano }: BusNetwork, { division, id }: AreaRef) =>
  suburbano.lineas.flatMap((linea) => linea.lugares[`${division}.${id}`] ? [{ linea, viajes: linea.lugares[`${division}.${id}`] }] : [])
    .sort((a, b) => b.viajes - a.viajes || a.linea.codigo.localeCompare(b.linea.codigo, "es", { numeric: true }));

/** Places that a set of lines joins, with the lines that reach each one. */
export function sharedPlaces<T>(lines: { linea: T; lugares: string[] }[], own: string) {
  const found = new Map<string, T[]>();
  for (const { linea, lugares } of lines) if (lugares.includes(own)) for (const place of lugares) if (place !== own) found.set(place, [...found.get(place) ?? [], linea]);
  return [...found].map(([lugar, lineas]) => ({ lugar, lineas })).sort((a, b) => b.lineas.length - a.lineas.length);
}
