import { lightingKeys, lightingGridView, lightingView, type LightingGrid, type Lighting } from "./lighting";
import { isSecurity, securityKeys, securityView, type Security } from "./security";
import { isTraffic, trafficKeys, trafficPath, trafficView, type Traffic } from "./traffic";
import { trends, urbanKeys, urbanView, type Urban, type UrbanRow, type Facility, type Model, type Metric, type Age, type factors } from "./urban";
import { sidewalkPath, sidewalkView, type Sidewalk, type Sidewalks, type SidewalkState } from "./sidewalks";
import type { LineString, MultiLineString } from "geojson";
import type { ProfileData } from "./profiles";
import { monthOf } from "./report-types";

const distanceKeys = ["paradas", "salud", "educacion", "caif", "espacios", "reciclaje"] as const;
export const heatKeys = ["frecuencia", "nocturno", "lineas", "suelo", "servicios", "delitos", "reclamos",
  "recoleccion", "poblacion", "cambio", ...distanceKeys, ...urbanKeys, ...securityKeys, ...lightingKeys, ...trafficKeys, "veredas"] as const;
export const heatGroups = {
  Necesidades: urbanKeys,
  Seguridad: securityKeys,
  Alumbrado: lightingKeys,
  Tránsito: trafficKeys,
  Veredas: ["veredas"],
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
const securityPath = "/data/security.json";
export const heatFiles = {
  microzonas: securityPath, "alumbrado-100m": "/data/alumbrado-100m.json",
  arrebatos: securityPath, "rapinas-peatones": securityPath, "rapinas-motociclistas": securityPath,
  homicidios: securityPath, alumbrado: "/data/alumbrado.json",
  siniestros: trafficPath, multas: trafficPath, fallecidos: trafficPath, veredas: sidewalkPath,
  tendencias: "/data/profiles.json", transporte: urbanPath, brechas: urbanPath, caminata: urbanPath, inversion: urbanPath,
  nocturno: "/data/frequency.json", reclamos: "/data/profiles.json", cambio: "/data/profiles.json",
  paradas: accessPath, salud: accessPath, educacion: accessPath, caif: accessPath,
  espacios: accessPath, reciclaje: accessPath, lineas: accessPath,
  frecuencia: "/data/frequency.json", suelo: "/data/land.json", servicios: "/data/access.json",
  delitos: "/data/profiles.json", recoleccion: "/data/collection.geojson", poblacion: "/data/profiles.json",
};
// Same names as the calor-* titles in scripts/build-explorer.py, so the map and Fuentes agree.
export const heatLabels = {
  microzonas: "Microzonas delictivas", "alumbrado-100m": "Alumbrado cada 100 m",
  arrebatos: "Arrebatos a transeúntes", "rapinas-peatones": "Rapiñas a transeúntes",
  "rapinas-motociclistas": "Rapiñas a motociclistas", homicidios: "Homicidios por seccional", alumbrado: "Reclamos de alumbrado",
  siniestros: "Siniestros de tránsito", multas: "Multas de tránsito", fallecidos: "Muertes en el tránsito",
  veredas: "Estado de las veredas",
  tendencias: "Reclamos en aumento", transporte: "Zonas con pocos ómnibus", brechas: "Servicios que faltan",
  caminata: "Servicios a 15 minutos a pie", inversion: "Dónde sumar un servicio",
  nocturno: "Ómnibus de noche", lineas: "Líneas cercanas", cambio: "Cambio de población", reclamos: "Reclamos a la Intendencia",
  salud: "Distancia a centros de ASSE", educacion: "Distancia a centros educativos", espacios: "Distancia a espacios públicos", caif: "Distancia a centros CAIF",
  reciclaje: "Distancia a reciclaje", paradas: "Distancia a paradas",
  frecuencia: "Ómnibus por hora", suelo: "Valor del terreno", servicios: "Servicios cerca",
  delitos: "Denuncias de delitos", recoleccion: "Recolección de basura", poblacion: "Densidad de población",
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
export type HeatData = Sidewalks | Traffic | Lighting | LightingGrid | Security | Frequency | Land | Access | Collection | ProfileData | Urban;
export type HeatFilters = {
  franja?: "todo" | "noche";
  edad?: Age; veredas?: boolean; base?: string; modelo?: Model; orden?: Metric; minutos?: number; ahorro?: number;
  meses?: 3 | 6 | 12; servicio?: Facility; factores?: typeof factors[number][]; vista?: "zonas" | "paradas" | "puntos" | "excluidos"; dia?: typeof days[number]; hora?: number; radio?: number; indicador?: string; mes?: string; anio?: number };
export type HeatRow = UrbanRow & {
  estado?: SidewalkState; vereda?: Sidewalk; trazo?: LineString | MultiLineString;
  barrio?: string; seccionales?: string[]; reclamos?: number;
  id: string; nombre: string; valor: number; rango?: never; mesesConReclamos?: number; coordenadas?: number[]; esquinas?: number[][];
  cercano?: Place; lineas?: string[]; horas?: number[]; censo2011?: number; censo2023?: number;
  paradas?: HeatRow[]; padrones?: number; metros?: Record<string, number>; residentes?: number; superficieKm2?: number;
};
// The lower bound determines a suppressed row's color and list order only.
export type DisplayRow = HeatRow | (Omit<HeatRow, "valor" | "rango"> & { valor: null; rango: [number, number] });
export const lowerBound = (row: DisplayRow) => row.valor ?? row.rango[0];
export type HeatView = {
  unidad: string; fecha: string; detalle: string; filtros: HeatFilters; cobertura: object;
  cortes: number[]; filas: DisplayRow[]; escala?: "veredas" | "cambio" | "distancia" | "noche" | "lineas" | typeof urbanKeys[number];
};

export function heatReports(data: HeatData, key: "reclamos" | "delitos") {
  return (data as ProfileData).reports.filter(report => report.source === (key === "delitos" ? "crime" : "sur"));
}

// A fixed local grid keeps the same stops together at every zoom and hour.
// Degree lengths at Montevideo's latitude (34.9° S), in metres.
const cellWidth = 400 / 91400;
const cellHeight = 400 / 110940;

function groupStops(stops: DisplayRow[]) {
  const groups = new Map<string, HeatRow>();
  for (const stop of stops) {
    if (stop.valor === null) continue;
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
    unidad: "ómnibus por hora en la parada con más servicio",
    detalle: "Cada cuadrado mide unos 400 m de lado. Su color muestra la parada con más ómnibus por hora, según el horario previsto. Los cuadrados sin ómnibus en esa hora quedan sin color.",
    cobertura: { ...view.cobertura, ladoAproximadoMetros: 400, paradas: view.filas.length,
      conServicio: view.filas.filter(stop => lowerBound(stop) > 0).length } };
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
    unidad: "horas con ómnibus entre las 22 y las 5", fecha: scheduleDates(data), filtros: { dia },
    cobertura: { feed: data.feed, calendar: data.calendar, compiledAt: data.compiledAt, sha256: data.sha256, ladoAproximadoMetros: 400, horas: nightHours, diaSiguiente: days[(days.indexOf(dia) + 1) % 7] },
    detalle: "Usamos el horario previsto del STM, desde las 22 hasta las 5 de la mañana siguiente. Cada cuadrado mide unos 400 m de lado. Tocá un cuadrado para ver en qué horas pasa algún ómnibus.",
    escala: "noche", cortes: [0, 1, 2, 3, 4, 5, 6, 7],
    filas: zones.map(({ id, esquinas, paradas }) => {
      const horas = nightHours.filter((_, offset) => paradas!.some(stop => counts.get(stop.id)![(start + offset) % 168] > 0));
      return { id, esquinas, nombre: "Cerca de " + paradas![0].nombre, horas, valor: horas.length };
    }),
  };
}

function distanceView(key: keyof typeof categories, data: Access): HeatView {
  const label = categories[key];
  const i = Object.keys(data.categories).indexOf(label);
  const sources = data.categories[label];
  const dates = Object.fromEntries(sources.map(s => [s, data.dates[s]]));
  const sorted = Object.values(dates).sort();
  const target = { salud: "el centro de ASSE más cercano", educacion: "el centro educativo público más cercano (escuela, jardín, liceo o UTU)",
    caif: "el centro CAIF más cercano", paradas: "la parada de ómnibus del STM más cercana", espacios: "la plaza, playa u otro espacio público más cercano",
    reciclaje: "el punto de reciclaje de residuos secos más cercano" }[key];
  return {
    unidad: "metros en línea recta", fecha: sorted[0] === sorted.at(-1) ? sorted[0] : sorted[0] + " a " + sorted.at(-1),
    filtros: {}, cobertura: { dates, categoria: label, celdaMetros: 250 }, escala: "distancia",
    detalle: "Cada cuadrado mide 250 m de lado. El color muestra la distancia en línea recta desde el centro del cuadrado hasta " + target + ". Caminando, el recorrido suele ser más largo.",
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
  if (key === "alumbrado") return lightingView(data as Lighting);
  if (key === "alumbrado-100m") return lightingGridView(data as LightingGrid, query);
  if (key === "veredas") return sidewalkView(data as Sidewalks, query);
  if (isTraffic(key)) return trafficView(key, data as Traffic, query);
  if (isSecurity(key)) return securityView(key, data as Security, query);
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
    return { unidad: "líneas de ómnibus", fecha, filtros: { radio }, escala: "lineas",
      cobertura: { fecha, radios: lineRadii, celdaMetros: 250 }, cortes: [0, 1, 3, 6, 12, 24, 48],
      detalle: "Cada cuadrado mide 250 m de lado. Contamos cuántas líneas del STM tienen una parada a la distancia elegida o menos, en línea recta desde el centro del cuadrado. Cada línea cuenta una vez, pase seguido o no.",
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
      unidad: "ómnibus por hora", fecha: scheduleDates(data as Frequency),
      detalle: "Cuántos ómnibus salen de cada parada en esa hora, según el horario previsto del STM para una semana normal. No incluye feriados ni cambios especiales. No contamos los ómnibus que terminan su viaje en esa parada.",
      filtros: { dia, hora, vista: "paradas" }, cobertura: { feed, calendar, compiledAt, sha256 }, cortes: [0, 1, 2, 3, 6, 12, 24],
      filas: stops.map(stop => ({ id: stop.id, nombre: stop.name, coordenadas: stop.coordinates, valor: stop.departures[index] })),
    };
    return query.vista === "zonas" ? frequencyZones(view) : view;
  }
  if (key === "suelo") {
    const { period, parcelDate, cells } = data as Land;
    return {
      unidad: "pesos por m²", fecha: period, filtros: {}, cobertura: { period, parcelDate, celdaMetros: 250 },
      detalle: "Cada cuadrado mide 250 m de lado. El color muestra cuánto vale un metro cuadrado de terreno según el avalúo oficial. No es el precio de venta. Usamos el valor del medio: la mitad de los terrenos del cuadrado vale más y la otra mitad, menos. Solo contamos terrenos comunes con avalúo verificado, no apartamentos. Los cuadrados sin avalúos quedan sin color.",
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
      unidad: "tipos de servicio cerca", fecha: sorted[0] + " a " + sorted.at(-1), filtros: { radio },
      cobertura: { dates, categories, celdaMetros: 250 },
      detalle: "Cada cuadrado mide 250 m de lado. Contamos cuántos de estos seis servicios hay a la distancia elegida o menos: ómnibus, salud, educación, CAIF, espacios públicos y reciclaje. Medimos en línea recta desde el centro del cuadrado.",
      cortes: labels.map((_, i) => i).concat(labels.length),
      filas: cells.map(c => ({ id: c.id, nombre: c.area ?? "Servicios cercanos", esquinas: c.corners,
        valor: c.metres.filter(m => m <= radio).length, metros: Object.fromEntries(labels.map((label, i) => [label, c.metres[i]])) })),
    };
  }
  if (key === "recoleccion") {
    const { features } = data as Collection;
    const fecha = features[0].properties.snapshotAt;
    return {
      unidad: "días desde la última recolección", fecha, filtros: {}, cobertura: { snapshotAt: fecha },
      detalle: "Cuántos días pasaron desde que el camión vació cada contenedor por última vez, contados hasta el día en que bajamos los datos. No sabemos si el contenedor está lleno.",
      cortes: [0, 1, 2, 3, 4, 5, 7],
      filas: features.map(({ geometry, properties: p }) => ({ id: p.circuit + "/" + p.position,
        nombre: "Circuito " + p.circuit + " · posición " + p.position, coordenadas: geometry.coordinates, valor: p.daysSinceCollection })),
    };
  }
  const { areas, census, generatedAt } = data as ProfileData;
  if (key === "cambio") {
    return { unidad: "cambio de población (%)", fecha: "2011 a 2023", filtros: {}, escala: "cambio",
      cobertura: { censos: [2011, 2023], generatedAt }, cortes: [-100, -10, -5, -1, 1, 5, 10],
      detalle: "Cuánto creció o bajó la cantidad de personas de cada barrio entre el censo de 2011 y el de 2023. El color del medio son los barrios que casi no cambiaron: entre −1 % y 1 %.",
      filas: areas.map(({ id, name }) => {
        const censo2011 = census[2011][id], censo2023 = census[2023][id];
        return { id, nombre: name, censo2011, censo2023, valor: 100 * (censo2023 - censo2011) / censo2011 };
      }) };
  }
  if (key === "poblacion") {
    const anio = query.anio ?? 2023;
    return {
      unidad: "personas por km²", fecha: "Censo " + anio, filtros: { anio }, cobertura: { censos: Object.keys(census), generatedAt },
      detalle: "Cuántas personas viven en cada kilómetro cuadrado del barrio, según el censo. Usamos toda la superficie del barrio, también las partes sin viviendas, como parques.",
      cortes: [0, 1000, 3000, 6000, 9000, 12000, 18000],
      filas: areas.map(({ id, name, areaM2 }) => {
        const residentes = census[anio][id], superficieKm2 = areaM2 / 1e6;
        return { id, nombre: name, residentes, superficieKm2, valor: residentes / superficieKm2 };
      }),
    };
  }
  const reports = heatReports(data, key === "reclamos" ? "reclamos" : "delitos");
  const report = reports.find(r => r.id === query.indicador) ?? reports[0];
  const mes = query.mes ?? monthOf(report);
  const index = report.periods.indexOf(mes);
  if (index < 0 || (query.indicador && report.id !== query.indicador)) throw new Error("Indicador o mes fuera de cobertura.");
  const end = report.periods.at(-1)!;
  const max = Math.max(...Object.values(report.values).map(series => Math.max(...series)));
  const step = Math.max(1, Math.round(max / 30));
  return {
    unidad: key === "reclamos" ? "reclamos por mes" : "denuncias por mes", fecha: report.periods[0] + " a " + end,
    detalle: key === "reclamos" ? "Reclamos que recibió la Intendencia en cada mes. A veces hay varios reclamos por un mismo problema." : "Denuncias que registró la Policía, según el mes del hecho. Un barrio con más gente, comercios o visitantes suele tener más denuncias. Y no todas las personas denuncian.",
    filtros: { indicador: report.id, mes }, cobertura: { generatedAt, indicadores: reports.map(r => ({
      id: r.id, nombre: r.label, desde: r.periods[0], hasta: r.periods.at(-1),
    })) },
    cortes: key === "reclamos" ? complaintBreaks(report.values) : [0, 1, 2, 4, 8, 12, 18].map(multiple => multiple * step),
    filas: areas.map(({ id, name }) => ({ id, nombre: name, valor: report.values[id][index] })),
  };
}
