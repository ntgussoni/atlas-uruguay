/** Soil moisture of each department against the same dates of other years. `scripts/build-moisture.py` writes both files. */
export const moisturePath = "/data/humedad.json", moistureDailyPath = "/data/humedad-diaria.json";
export const moistureClasses = ["mas-seco", "entre-secos", "seco", "habitual", "humedo", "entre-humedos", "mas-humedo"] as const;
export type MoistureClass = typeof moistureClasses[number];
type Counts = { clase: MoistureClass; masHumedos: number; similares: number; masSecos: number };
export type MoistureTrend = "mas-seco" | "mas-humedo" | "estable";
export type MoistureRow = Counts & {
  id: string; nombre: string;
  /** m³ of water per m³ of soil, this week and in the median of the other years. */
  humedad: number; habitual: number; diferenciaMm: number;
  anios: Record<string, number>;
  cambioMm: number | null; tendencia: MoistureTrend | null; hace4Semanas: Counts & { diferenciaMm: number } | null;
  /** Part of the department where the soil is drier than usual. */
  superficieSecaPorcentaje: number;
  /** The last 53 weeks: day it ends, value, and minimum, median and maximum of the other years. */
  curva: [fecha: string, valor: number | null, minimo: number | null, mediana: number | null, maximo: number | null][];
};
export type Moisture = {
  version: number; revisado: string; fuente: string; colores: string; producto: string;
  semana: { desde: string; hasta: string; dias: number }; serie: { desde: string; dias: number };
  margen: number; cambioMinimoMm: number; departamentos: MoistureRow[];
};
export type MoistureDaily = { revisado: string; unidad: string; fechas: string[]; valores: Record<string, (number | null)[]> };

/** Brown for dry and blue for wet, with gray in the middle. */
export const moistureInfo: Record<MoistureClass, { nombre: string; color: string }> = {
  "mas-seco": { nombre: "El más seco de estos años", color: "#7f3608" },
  "entre-secos": { nombre: "Entre los más secos", color: "#c4682a" },
  seco: { nombre: "Más seco que lo habitual", color: "#efb98a" },
  habitual: { nombre: "Cerca de lo habitual", color: "#e4e7eb" },
  humedo: { nombre: "Más húmedo que lo habitual", color: "#a9cdf7" },
  "entre-humedos": { nombre: "Entre los más húmedos", color: "#4f92e6" },
  "mas-humedo": { nombre: "El más húmedo de estos años", color: "#174a9c" },
};
export const isDry = (kind: MoistureClass) => moistureClasses.indexOf(kind) < 3;
export const isWet = (kind: MoistureClass) => moistureClasses.indexOf(kind) > 3;
export const moistureLimits = [
  "No es una declaración de sequía ni de emergencia agropecuaria. Eso lo decide el Ministerio de Ganadería.",
  "Es la estimación de un modelo de la NASA que usa datos de satélite, en cuadros de unos 9 km. No es una medición en el campo, y otro modelo puede dar un orden distinto.",
  "Es el promedio del departamento: adentro puede haber campos mucho más secos o más húmedos. Montevideo ocupa pocos cuadros, así que su dato es menos preciso.",
  "Mide el agua del suelo, no la de ríos, tajamares o embalses. Tampoco dice cuánta de esa agua pueden usar las plantas.",
  "La serie es corta. No alcanza para decir cada cuántos años pasa algo así. Con tan pocos años, es común que algún departamento quede primero.",
];

export const yearsOf = (row: Counts) => row.masHumedos + row.similares + row.masSecos;
const others = (count: number) => `${count} ${count === 1 ? "año" : "años"}`;
/** "más seco que en 9 de 11 años", with the years that are too close to call. */
export function countText(row: Counts) {
  const total = yearsOf(row), close = row.similares ? `, y similar a ${others(row.similares)}` : "";
  if (row.clase === "mas-seco" || row.clase === "mas-humedo") return `más ${row.clase === "mas-seco" ? "seco" : "húmedo"} que en los otros ${others(total)}`;
  if (isDry(row.clase)) return `más seco que en ${row.masHumedos} de ${others(total)}${close}`;
  if (isWet(row.clase)) return `más húmedo que en ${row.masSecos} de ${others(total)}${close}`;
  return `más seco que en ${row.masHumedos} y más húmedo que en ${row.masSecos} de ${others(total)}${close}`;
}
export const differenceText = (mm: number) => mm === 0 ? "igual que lo habitual" : `${Math.abs(mm)} mm ${mm < 0 ? "por debajo" : "por encima"} de lo habitual`;
export const trendText: Record<MoistureTrend, string> = {
  "mas-seco": "Frente a lo habitual, se secó en 4 semanas", "mas-humedo": "Frente a lo habitual, se humedeció en 4 semanas", estable: "Frente a lo habitual, casi igual que hace 4 semanas",
};

/** From the driest class to the wettest. Inside a class nobody is first: the order is alphabetical. */
export const moistureGroups = (rows: MoistureRow[]) => moistureClasses.flatMap((clase) => {
  const filas = rows.filter((row) => row.clase === clase).toSorted((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  return filas.length ? [{ clase, ...moistureInfo[clase], filas }] : [];
});

/** The reading of the whole country, which goes before any department. */
export function moistureHeadline(rows: MoistureRow[]) {
  const total = rows.length, dry = rows.filter((row) => isDry(row.clase)).length, wet = rows.filter((row) => isWet(row.clase)).length;
  const count = (n: number, what: string) => n === total ? `Los ${total} departamentos tienen el suelo ${what} que lo habitual` : `${n} de ${total} departamentos ${n === 1 ? "tiene" : "tienen"} el suelo ${what} que lo habitual`;
  if (dry && dry >= wet) return count(dry, "más seco");
  if (dry) return `${count(wet, "más húmedo")}, y ${dry} más seco`;
  return wet ? `${count(wet, "más húmedo")}, y ninguno más seco` : "Ningún departamento se aparta de lo habitual";
}
/** Null when some department had no comparison then. */
export const dryBefore = (rows: MoistureRow[]) => rows.every((row) => row.hace4Semanas) ? rows.filter((row) => isDry(row.hace4Semanas!.clase)).length : null;

const day = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-UY", { ...options, timeZone: "UTC" });
export function weekText({ desde, hasta }: Pick<Moisture["semana"], "desde" | "hasta">) {
  const end = day(hasta, { day: "numeric", month: "long", year: "numeric" });
  return desde.slice(0, 7) === hasta.slice(0, 7) ? `${Number(desde.slice(8))} al ${end}`
    : `${day(desde, { day: "numeric", month: "long", ...(desde.slice(0, 4) !== hasta.slice(0, 4) && { year: "numeric" }) })} al ${end}`;
}
export const yearSpan = (row: MoistureRow) => { const years = Object.keys(row.anios); return `${years[0]} a ${years.at(-1)}`; };
/** A sentence with its date, source and limit, ready to be quoted. */
export const quote = (data: Moisture, row: MoistureRow) =>
  `${row.nombre}: en la semana del ${weekText(data.semana)}, el primer metro de suelo estuvo ${countText(row)} (mismas fechas, ${yearSpan(row)}), ${differenceText(row.diferenciaMm)}. Estimación de la NASA (SMAP), procesada por Atlas Uruguay. No es una declaración de sequía.`;
