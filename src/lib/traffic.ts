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
  periodos: Record<string, string[]>;
  fuentes: string[];
  lado: number;
  minimoEsquina: number;
  cobertura: Record<string, number>;
  archivos: { url: string; sha256?: string }[];
  resultados: Record<FineKind, Association> & {
    velocidadRoja: Association & { zonasSinActividad: number };
  };
  zonas: ({ id: string; centro: [number, number]; siniestros: number; graves: number } & Record<FineKind, number>)[];
  barrios: { id: string; barrio: string; fallecidos: number; multasVelocidad: number; siniestros: number; graves: number }[];
  esquinas: { esquina: string; centro: [number, number]; siniestros: number; graves: number }[];
  horas: TrafficHour[];
};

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
