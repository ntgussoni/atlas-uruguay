import type { HeatFilters, HeatView } from "./heatmaps";

export const trafficPath = "/data/traffic.json";
export const trafficTables = ["zonas", "barrios", "esquinas", "horas"] as const;
export type TrafficTable = (typeof trafficTables)[number];

type FineKind = "velocidadRoja" | "estacionar" | "camaras";
type Association = { zonas: number; zonasGraves: number; esquinas: number };
export type TrafficHour = {
  dia: number;
  hora: number;
  siniestros: number;
  graves: number;
  vehiculos: number;
};
export type Traffic = {
  methodVersion: number;
  generatedAt: string;
  checkedAt: string;
  periodos: Record<string, string[]>;
  fuentes: string[];
  lado: number;
  minimoEsquina: number;
  cobertura: Record<string, number>;
  archivos: { nombre: string; url: string; modificado: string | null; sha256?: string }[];
  resultados: Record<FineKind, Association> & {
    velocidadRoja: Association & { zonasSinActividad: number };
  };
  zonas: ({ id: string; barrio: string | null; centro: [number, number]; esquinas: number[][]; siniestros: number; graves: number } & Record<FineKind, number>)[];
  barrios: { id: string; barrio: string; fallecidos: number; multasVelocidad: number; siniestros: number; graves: number }[];
  esquinas: { esquina: string; centro: [number, number]; siniestros: number; graves: number }[];
  horas: TrafficHour[];
};

/** "2022" or "2013 a 2018". */
export const periodLabel = ([from, through]: string[]) => (from === through ? from : `${from} a ${through}`);

export const dayGroups = {
  todos: { label: "Todos los días", days: [0, 1, 2, 3, 4, 5, 6] },
  semana: { label: "Lun. a vie.", days: [0, 1, 2, 3, 4] },
  finde: { label: "Sáb. y dom.", days: [5, 6] },
} as const;
export type DayGroup = keyof typeof dayGroups;

const sum = (rows: TrafficHour[], key: "siniestros" | "graves" | "vehiculos") =>
  rows.reduce((total, row) => total + row[key], 0);

/** Severe crashes per vehicle in each three-hour band. 1 is the average of the whole week. */
export function riskByBand(hours: TrafficHour[], group: DayGroup) {
  const average = sum(hours, "graves") / sum(hours, "vehiculos");
  const days: readonly number[] = dayGroups[group].days;
  return Array.from({ length: 8 }, (_, band) => {
    const rows = hours.filter(
      (row) => days.includes(row.dia) && Math.floor(row.hora / 3) === band,
    );
    return {
      label: `${band * 3} a ${band * 3 + 3}`,
      siniestros: sum(rows, "siniestros"),
      graves: sum(rows, "graves"),
      indice: sum(rows, "graves") / sum(rows, "vehiculos") / average,
    };
  });
}

/** Share of deaths and of speeding fines in the neighborhoods with most deaths. */
export function deadliestShare(rows: Traffic["barrios"], count: number) {
  const top = [...rows].sort((a, b) => b.fallecidos - a.fallecidos).slice(0, count);
  const share = (key: "fallecidos" | "multasVelocidad") =>
    top.reduce((n, row) => n + row[key], 0) / rows.reduce((n, row) => n + row[key], 0);
  return { fallecidos: share("fallecidos"), multasVelocidad: share("multasVelocidad") };
}

export const trafficKeys = ["siniestros", "multas", "fallecidos"] as const;
export type TrafficKey = (typeof trafficKeys)[number];
export const isTraffic = (key: string): key is TrafficKey => trafficKeys.some((k) => k === key);

// The first option of each map is the default.
export const trafficOptions = {
  siniestros: { todos: "Todos", graves: "Graves o fatales" },
  multas: { inspectores: "Velocidad y luz roja", estacionar: "Estacionamiento", camaras: "Cámaras fijas" },
  fallecidos: {},
} as const satisfies Record<TrafficKey, Record<string, string>>;

const columns = { todos: "siniestros", graves: "graves", inspectores: "velocidadRoja", estacionar: "estacionar", camaras: "camaras" } as const;
type Option = keyof typeof columns;
const units: Record<Option, string> = {
  todos: "siniestros con lesionados", graves: "siniestros graves o fatales",
  inspectores: "multas por velocidad y luz roja", estacionar: "multas por estacionar", camaras: "multas de cámaras fijas",
};
const cuts: Record<Option, number[]> = {
  todos: [1, 2, 4, 7, 12, 20, 30], graves: [1, 2, 3, 4, 5, 6, 8],
  inspectores: [1, 5, 25, 100, 250, 500, 1500], estacionar: [1, 5, 25, 100, 500, 2000, 5000],
  camaras: [1, 500, 1500, 3000, 6000, 12000, 18000],
};
const fineNotes: Record<string, string> = {
  inspectores: "Multas por exceso de velocidad y por cruzar con luz roja que pusieron los inspectores. No incluye las de las cámaras.",
  estacionar: "Multas por estacionar mal. Muestran sobre todo dónde hay más movimiento.",
  camaras: "Multas de las cámaras fijas. Empezaron en diciembre de 2016 y están en pocos lugares.",
};

export function trafficOption(key: TrafficKey, value?: string) {
  const options = Object.keys(trafficOptions[key]);
  return value === undefined ? options[0] : options.find((id) => id === value);
}

export function trafficView(key: TrafficKey, data: Traffic, query: HeatFilters): HeatView {
  const { cobertura, periodos, lado, generatedAt, checkedAt } = data;
  const [from, through] = periodos[key];
  const fecha = periodLabel(periodos[key]);
  if (key === "fallecidos") return {
    fecha, filtros: {}, unidad: "personas fallecidas en el tránsito", cortes: [0, 5, 10, 15, 20, 30, 40],
    cobertura: { generatedAt, checkedAt, desde: from, hasta: through, fallecidos: cobertura.fallecidos, sinUbicar: cobertura.fallecidosSinUbicar },
    detalle: "Personas que murieron en siniestros de tránsito en cada barrio, sumando de " + from + " a " + through + ". Un barrio más grande o con rutas nacionales suele tener más. "
      + cobertura.fallecidosSinUbicar + " de las " + cobertura.fallecidos + " muertes no se pudieron ubicar en un barrio.",
    filas: data.barrios.map((row) => ({ id: row.id, nombre: row.barrio, valor: row.fallecidos })),
  };
  const indicador = trafficOption(key, query.indicador);
  if (!indicador) throw new Error("Indicador de tránsito inválido");
  const option = indicador as Option, column = columns[option];
  const located = key === "siniestros"
    ? { siniestros: cobertura.siniestros, fueraDeCuadros: cobertura.siniestrosFueraDeCuadros }
    : { multas: cobertura.multas, sinEsquina: cobertura.multasSinEsquina };
  return {
    fecha, filtros: { indicador }, unidad: units[option], cortes: cuts[option],
    cobertura: { generatedAt, checkedAt, desde: from, hasta: through, celdaMetros: lado, proyeccion: "EPSG:32721", indicadores: Object.keys(trafficOptions[key]), ...located },
    detalle: (key === "siniestros"
      ? "Siniestros de tránsito con al menos una persona lesionada o fallecida. " + through + " es el último año publicado con ubicación. Donde circula más gente suele haber más siniestros."
      : fineNotes[option] + " La última publicación es de " + through + ".")
      + ` Cada cuadrado mide ${lado} m de lado. Los que no tienen casos quedan sin color.`,
    filas: data.zonas.filter((zone) => zone[column] > 0).map((zone) => ({
      id: zone.id, nombre: zone.barrio ?? "Borde de la ciudad", esquinas: zone.esquinas, valor: zone[column] })),
  };
}
