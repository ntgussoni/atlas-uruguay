import { trends, urbanKeys, urbanView, type Urban, type UrbanRow, type Facility, type Model, type Metric, type factors } from "./urban";
import type { ProfileData } from "./profiles";

const distanceKeys = ["paradas", "salud", "educacion", "caif", "espacios", "reciclaje"] as const;
export const heatKeys = ["frecuencia", "nocturno", "lineas", "suelo", "servicios", "delitos", "reclamos",
  "recoleccion", "poblacion", "cambio", ...distanceKeys, ...urbanKeys] as const;
export const heatGroups = {
  "Brechas urbanas": urbanKeys,
  Transporte: ["frecuencia", "nocturno", "lineas", "paradas"],
  Cercanía: ["servicios", "salud", "educacion", "caif", "espacios", "reciclaje"],
  Barrios: ["poblacion", "cambio", "suelo"],
  Registros: ["reclamos", "delitos", "recoleccion"],
} as const satisfies Record<string, readonly HeatKey[]>;
const categories = { paradas: "Ómnibus", salud: "Salud (ASSE)", educacion: "Educación", caif: "CAIF",
  espacios: "Espacios públicos", reciclaje: "Reciclaje" };
export const nightHours = [22, 23, 0, 1, 2, 3, 4];
export type HeatKey = typeof heatKeys[number];
export const days = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const;
export const radii = [400, 800, 1200] as const;
const accessPath = "/data/access.json";
const urbanPath = "/data/urban.json";
export const heatFiles = {
  tendencias: "/data/profiles.json", transporte: urbanPath, brechas: urbanPath, caminata: urbanPath, inversion: urbanPath,
  nocturno: "/data/frequency.json", reclamos: "/data/profiles.json", cambio: "/data/profiles.json",
  paradas: accessPath, salud: accessPath, educacion: accessPath, caif: accessPath,
  espacios: accessPath, reciclaje: accessPath, lineas: accessPath,
  frecuencia: "/data/frequency.json", suelo: "/data/land.json", servicios: "/data/access.json",
  delitos: "/data/profiles.json", recoleccion: "/data/collection.geojson", poblacion: "/data/profiles.json",
};
export const heatLabels = {
  tendencias: "Problemas en aumento", transporte: "Brechas de transporte", brechas: "Carencias acumuladas",
  caminata: "Ciudad de 15 minutos", inversion: "Dónde invertir",
  nocturno: "Ómnibus de noche", lineas: "Líneas cercanas", cambio: "Cambio de población", reclamos: "Reclamos municipales",
  salud: "Centros de ASSE", educacion: "Centros educativos", espacios: "Espacios públicos", caif: "Centros CAIF",
  reciclaje: "Puntos de reciclaje", paradas: "Distancia a paradas",
  frecuencia: "Frecuencia de ómnibus", suelo: "Valor del suelo", servicios: "Acceso a servicios",
  delitos: "Evolución del delito", recoleccion: "Recolección de residuos", poblacion: "Densidad de población",
};

type Cell = { id: string; area: string | null; corners: number[][] };
type Frequency = {
  feed: { validFrom: string; validThrough: string }; calendar: object[]; compiledAt: string; sha256: string;
  stops: { id: string; name: string; coordinates: number[]; departures: number[] }[];
};
type Land = { period: string; parcelDate: string; cells: (Cell & { count: number; value: number })[] };
type Place = { id: string; source: string; name: string; coordinates: number[] };
type Access = {
  dates: Record<string, string>; categories: Record<string, string[]>; places: Place[]; lineRadii: number[];
  cells: (Cell & { metres: number[]; nearest: number[]; lineBands: string[][] })[];
};
type Collection = { features: { geometry: { coordinates: number[] }; properties: {
  circuit: string; position: string; daysSinceCollection: number; snapshotAt: string;
} }[] };
export type HeatData = Frequency | Land | Access | Collection | ProfileData | Urban;
export type HeatFilters = {
  base?: string; modelo?: Model; orden?: Metric; minutos?: number; ahorro?: number;
  meses?: 3 | 6 | 12; servicio?: Facility; factores?: typeof factors[number][]; vista?: "zonas" | "paradas" | "puntos" | "excluidos"; dia?: typeof days[number]; hora?: number; radio?: number; indicador?: string; mes?: string; anio?: number };
export type HeatRow = UrbanRow & {
  id: string; nombre: string; valor: number; coordenadas?: number[]; esquinas?: number[][];
  cercano?: Place; lineas?: string[]; horas?: number[]; censo2011?: number; censo2023?: number;
  paradas?: HeatRow[]; padrones?: number; metros?: Record<string, number>; residentes?: number; superficieKm2?: number;
};
export type HeatView = {
  unidad: string; fecha: string; detalle: string; filtros: HeatFilters; cobertura: object;
  cortes: number[]; filas: HeatRow[]; escala?: "cambio" | "distancia" | "noche" | "lineas" | typeof urbanKeys[number];
};

export function heatReports(data: HeatData, key: "reclamos" | "delitos") {
  return (data as ProfileData).reports.filter(report => report.source === (key === "delitos" ? "crime" : "sur"));
}

// A fixed local grid keeps the same stops together at every zoom and hour.
// Degree lengths at Montevideo's latitude (34.9° S), in metres.
const cellWidth = 400 / 91400;
const cellHeight = 400 / 110940;

function groupStops(stops: HeatRow[]) {
  const groups = new Map<string, HeatRow>();
  for (const stop of stops) {
    const [lon, lat] = stop.coordenadas!;
    const i = Math.floor((lon + 57) / cellWidth), j = Math.floor((lat + 35) / cellHeight);
    const id = "zona-" + i + "-" + j;
    let zone = groups.get(id);
    if (!zone) {
      const west = i * cellWidth - 57, south = j * cellHeight - 35;
      const east = (i + 1) * cellWidth - 57, north = (j + 1) * cellHeight - 35;
      zone = { id, nombre: "Paradas de la zona", valor: 0, paradas: [],
        esquinas: [[west, south], [east, south], [east, north], [west, north]] };
      groups.set(id, zone);
    }
    zone.paradas!.push(stop);
    zone.valor = Math.max(zone.valor, stop.valor);
  }
  return [...groups.values()];
}

export function frequencyZones(view: HeatView): HeatView {
  const filas = groupStops(view.filas);
  for (const zone of filas) zone.paradas!.sort((a, b) => b.valor - a.valor);
  return { ...view, filas, filtros: { ...view.filtros, vista: "zonas" },
    unidad: "máximo de salidas por hora en una parada",
    detalle: "Cada cuadro de unos 400 × 400 m toma el valor de la parada con más salidas programadas. Se ocultan las zonas sin salidas.",
    cobertura: { ...view.cobertura, ladoAproximadoMetros: 400, paradas: view.filas.length,
      conServicio: view.filas.filter(stop => stop.valor > 0).length } };
}

function scheduleDates({ feed, compiledAt }: Frequency) {
  return [feed.validFrom, feed.validThrough].filter(Boolean).join(" a ") || compiledAt.slice(0, 10);
}

function nightView(data: Frequency, dia: typeof days[number]): HeatView {
  const start = days.indexOf(dia) * 24 + 22;
  const zones = groupStops(data.stops.map(stop => ({
    id: stop.id, nombre: stop.name, coordenadas: stop.coordinates, valor: 0,
  })));
  const counts = new Map(data.stops.map(stop => [stop.id, stop.departures]));
  return {
    unidad: "franjas con servicio de 22 a 5", fecha: scheduleDates(data), filtros: { dia },
    cobertura: { feed: data.feed, calendar: data.calendar, compiledAt: data.compiledAt, sha256: data.sha256, ladoAproximadoMetros: 400, horas: nightHours, diaSiguiente: days[(days.indexOf(dia) + 1) % 7] },
    detalle: "Se toma el horario programado del STM desde las 22 hasta las 5 del día siguiente. Tocá un cuadro de 400 m para ver en qué horas hay servicio.",
    escala: "noche", cortes: [0, 1, 2, 3, 4, 5, 6, 7],
    filas: zones.map(({ id, esquinas, paradas }) => {
      const horas = nightHours.filter((_, offset) => paradas!.some(stop => counts.get(stop.id)![(start + offset) % 168] > 0));
      return { id, esquinas, nombre: "Zona de " + paradas![0].nombre, horas, valor: horas.length };
    }),
  };
}

function distanceView(key: keyof typeof categories, data: Access): HeatView {
  const label = categories[key];
  const i = Object.keys(data.categories).indexOf(label);
  const sources = data.categories[label];
  const dates = Object.fromEntries(sources.map(s => [s, data.dates[s]]));
  const sorted = Object.values(dates).sort();
  const target = { salud: "un centro de ASSE", educacion: "un centro educativo público (escuela, jardín, liceo o UTU)",
    caif: "un centro CAIF", paradas: "una parada urbana de STM", espacios: "un punto de plaza, playa u otro espacio público",
    reciclaje: "un punto de recepción de residuos secos" }[key];
  return {
    unidad: "metros en línea recta", fecha: sorted[0] === sorted.at(-1) ? sorted[0] : sorted[0] + " a " + sorted.at(-1),
    filtros: {}, cobertura: { dates, categoria: label, celdaMetros: 250 }, escala: "distancia",
    detalle: "Distancia mínima desde el centro de cada celda de 250 m hasta " + target + ". La distancia a pie puede ser mayor.",
    cortes: [0, 200, 400, 800, 1200, 2000, 3000],
    filas: data.cells.map(c => ({ id: c.id, nombre: c.area ?? label, esquinas: c.corners,
      valor: c.metres[i], cercano: data.places[c.nearest[i]] })),
  };
}

// Separate zero, then use the distribution over all months rather than a single peak.
function complaintBreaks(values: Record<string, number[]>) {
  const positive = Object.values(values).flat().filter(n => n > 0).sort((a, b) => a - b);
  const breaks = [0, 1];
  for (const fraction of [0.2, 0.4, 0.65, 0.85, 0.97]) {
    const value = positive[Math.floor(fraction * positive.length)] ?? 0;
    breaks.push(Math.max(value, breaks.at(-1)! + 1));
  }
  return breaks;
}

// Keep the same thresholds across the full timeline so colors remain comparable.
export function heatView(key: HeatKey, data: HeatData, query: HeatFilters): HeatView {
  if (key === "tendencias") return trends(data as ProfileData, query);
  if (key === "transporte" || key === "brechas" || key === "caminata" || key === "inversion")
    return urbanView(key, data as Urban, query, days);
  if (key === "nocturno") return nightView(data as Frequency, query.dia ?? "lunes");
  if (key in categories) return distanceView(key as keyof typeof categories, data as Access);
  if (key === "lineas") {
    const { dates, lineRadii, cells } = data as Access;
    const radio = query.radio ?? 400;
    const index = lineRadii.indexOf(radio);
    if (index < 0) throw new Error("Radio fuera de cobertura.");
    const fecha = dates["bus-stops"];
    return { unidad: "líneas distintas", fecha, filtros: { radio }, escala: "lineas",
      cobertura: { fecha, radios: lineRadii, celdaMetros: 250 }, cortes: [0, 1, 3, 6, 12, 24, 48],
      detalle: "Líneas STM con una parada dentro del radio elegido, en línea recta desde el centro de cada celda de 250 m. Cada línea cuenta una vez, sin considerar horarios.",
      filas: cells.map(c => {
        const lineas = c.lineBands.slice(0, index + 1).flat();
        return { id: c.id, nombre: c.area ?? "Líneas cercanas", esquinas: c.corners, valor: lineas.length, lineas };
      }) };
  }
  if (key === "frecuencia") {
    const { stops, feed, calendar, compiledAt, sha256 } = data as Frequency;
    const dia = query.dia ?? "lunes", hora = query.hora ?? 8;
    const index = days.indexOf(dia) * 24 + hora;
    const view: HeatView = {
      unidad: "salidas por hora", fecha: scheduleDates(data as Frequency),
      detalle: "Salidas programadas por parada en una semana regular del STM. Se excluyen los finales de viaje y las excepciones de calendario.",
      filtros: { dia, hora, vista: "paradas" }, cobertura: { feed, calendar, compiledAt, sha256 }, cortes: [0, 1, 2, 3, 6, 12, 24],
      filas: stops.map(stop => ({ id: stop.id, nombre: stop.name, coordenadas: stop.coordinates, valor: stop.departures[index] })),
    };
    return query.vista === "zonas" ? frequencyZones(view) : view;
  }
  if (key === "suelo") {
    const { period, parcelDate, cells } = data as Land;
    return {
      unidad: "UYU por m²", fecha: period, filtros: {}, cobertura: { period, parcelDate, celdaMetros: 250 },
      detalle: "Mediana del valor fiscal del terreno por m² catastral en celdas de 250 m. Solo padrones comunes verificados. Las zonas sin avalúos quedan sin pintar.",
      cortes: [0, 250, 500, 1000, 2500, 5000, 10000],
      filas: cells.map(c => ({ id: c.id, nombre: c.area ?? "Valor fiscal del suelo", esquinas: c.corners, valor: c.value, padrones: c.count })),
    };
  }
  if (key === "servicios") {
    const { categories, cells, dates } = data as Access;
    const labels = Object.keys(categories);
    const radio = query.radio ?? 800;
    const sorted = Object.values(dates).sort();
    return {
      unidad: "categorías cercanas", fecha: sorted[0] + " a " + sorted.at(-1), filtros: { radio },
      cobertura: { dates, categories, celdaMetros: 250 },
      detalle: "Se cuentan ómnibus, salud, educación, CAIF, espacios públicos y reciclaje dentro del radio elegido. Distancia en línea recta desde el centro de la celda de 250 m.",
      cortes: labels.map((_, i) => i).concat(labels.length),
      filas: cells.map(c => ({ id: c.id, nombre: c.area ?? "Servicios cercanos", esquinas: c.corners,
        valor: c.metres.filter(m => m <= radio).length, metros: Object.fromEntries(labels.map((label, i) => [label, c.metres[i]])) })),
    };
  }
  if (key === "recoleccion") {
    const { features } = data as Collection;
    const fecha = features[0].properties.snapshotAt;
    return {
      unidad: "días desde el levante", fecha, filtros: {}, cobertura: { snapshotAt: fecha },
      detalle: "Tiempo desde el último levante registrado en cada posición al momento del corte. El dato no indica si el contenedor está lleno.",
      cortes: [0, 1, 2, 3, 4, 5, 7],
      filas: features.map(({ geometry, properties: p }) => ({ id: p.circuit + "/" + p.position,
        nombre: "Circuito " + p.circuit + " · posición " + p.position, coordenadas: geometry.coordinates, valor: p.daysSinceCollection })),
    };
  }
  const { areas, census, generatedAt } = data as ProfileData;
  if (key === "cambio") {
    return { unidad: "cambio de población (%)", fecha: "2011 a 2023", filtros: {}, escala: "cambio",
      cobertura: { censos: [2011, 2023], generatedAt }, cortes: [-100, -10, -5, -1, 1, 5, 10],
      detalle: "Cambio porcentual de residentes respecto al censo de 2011. La franja central incluye cambios desde −1 % hasta menos de 1 %.",
      filas: areas.map(({ id, name }) => {
        const censo2011 = census[2011][id], censo2023 = census[2023][id];
        return { id, nombre: name, censo2011, censo2023, valor: 100 * (censo2023 - censo2011) / censo2011 };
      }) };
  }
  if (key === "poblacion") {
    const anio = query.anio ?? 2023;
    return {
      unidad: "residentes por km²", fecha: "Censo " + anio, filtros: { anio }, cobertura: { censos: Object.keys(census), generatedAt },
      detalle: "Población del censo dividida por la superficie completa de cada barrio, incluidas las áreas sin viviendas.",
      cortes: [0, 1000, 3000, 6000, 9000, 12000, 18000],
      filas: areas.map(({ id, name, areaM2 }) => {
        const residentes = census[anio][id], superficieKm2 = areaM2 / 1e6;
        return { id, nombre: name, residentes, superficieKm2, valor: residentes / superficieKm2 };
      }),
    };
  }
  const reports = heatReports(data, key === "reclamos" ? "reclamos" : "delitos");
  const report = reports.find(r => r.id === query.indicador) ?? reports[0];
  const mes = query.mes ?? report.periods.at(-1)!;
  const index = report.periods.indexOf(mes);
  if (index < 0 || (query.indicador && report.id !== query.indicador)) throw new Error("Indicador o mes fuera de cobertura.");
  const end = report.periods.at(-1)!;
  const max = Math.max(...Object.values(report.values).map(series => Math.max(...series)));
  const step = Math.max(1, Math.round(max / 30));
  return {
    unidad: key === "reclamos" ? "reclamos por mes" : "denuncias por mes", fecha: report.periods[0] + " a " + end,
    detalle: key === "reclamos" ? "Reclamos registrados por la Intendencia según el mes de ingreso. Varios reclamos pueden referirse al mismo problema." : "Denuncias registradas por barrio y mes de ocurrencia. El volumen depende de la población, la circulación de personas y la propensión a denunciar.",
    filtros: { indicador: report.id, mes }, cobertura: { generatedAt, indicadores: reports.map(r => ({
      id: r.id, nombre: r.label, desde: r.periods[0], hasta: r.periods.at(-1),
    })) },
    cortes: key === "reclamos" ? complaintBreaks(report.values) : [0, 1, 2, 4, 8, 12, 18].map(multiple => multiple * step),
    filas: areas.map(({ id, name }) => ({ id, nombre: name, valor: report.values[id][index] })),
  };
}
