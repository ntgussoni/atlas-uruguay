import type { HeatFilters, HeatRow, HeatView } from "./heatmaps";
import type { ProfileData, ProfileReport } from "./profiles";

export const urbanKeys = ["brechas", "tendencias", "transporte", "caminata", "inversion"] as const;
export const coreFacilities = ["paradas", "salud", "educacion", "caif", "espacios", "reciclaje"] as const;
export const factors = ["frecuencia", ...coreFacilities.slice(1)] as const;
export const factorLabels = ["Ómnibus frecuente", "Salud (ASSE)", "Educación", "CAIF", "Espacios públicos", "Reciclaje"];
export const windows = [3, 6, 12] as const;
export const facilities = [...coreFacilities, "policia", "bomberos", "genero", "escuelas", "liceos", "utu", "docentes", "cargadores", "contenedores"] as const;
export type Facility = typeof facilities[number];
export type Zone = {
  id: string; center: number[]; site: number[] | null; area: string; population: number;
  doorMetres?: number[] | null;
  // Per category, metres along the street route: total, surveyed, regular sidewalk, poor sidewalk.
  sidewalkMetres?: number[][] | null; street: string | null; siteArea: string; offsetMetres: number;
  metres: number[] | null; departures: number[]; nearby: number[]; walkMetres: number[]; roadMetres?: number[];
};
export type Urban = {
  revision: string;
  unmatched: Record<string, {id: string; name: string; source: string; coordinates: number[]; offsetMetres: number; reason: string}[]>;
  network: "general" | "vehiculo"; maxMetres: number; variants: Record<string, {index: number; ids: string[]}>;
  inventory: Record<string, [string, string, number, number][]>;
  sources: Record<string, string[]>;
  sidewalks?: { desde: string; hasta: string; total: number };
  categories: string[]; zones: Zone[]; dates: Record<string, string>; feed: { validFrom: string; validThrough: string };
  streets: string; census: string; compiledAt: string; calendar: object[]; matched: Record<string, number[]>; inputs: object;
};
export type Comparison = {
  anterior: number; actual: number; variacion: number | null; mesesEnAlza: number;
};
export type FirstSite = {id: string; nombre: string; sitio: number[]; nuevoAcceso: number};
export type UrbanRow = {
  puesto?: number; calle?: string | null; distanciaAlEje?: number; motivo?: string;
  solapamiento?: number; totalCombinado?: number; nuevaCoberturaAlternativa?: number;
  sensibilidad?: {minutos: number; valor: number; puesto: number}[];
  nuevoAcceso?: number; mejora?: number; minutosPersona?: number; zonasDestacadas?: string[];
  conAccesoPrevio?: number; ahorroMenorUnMinuto?: number; ahorroDesdeUnMinuto?: number;
  minutosActuales?: number; fuente?: string; centro?: number[]; poblacion?: number; sitio?: number[]; nuevasZonas?: string[]; alcance?: number;
  salidas?: number; lunes8?: number; faltantes?: string[]; minutos?: Record<string, number>; minutosExtra?: Record<string, number>; relevado?: number;
  comparacion?: Comparison;
};

// Usual walking pace in metres per minute, from published averages. Adults keep the 80 m/min of the
// other walking maps (measured: 79 to 86). Older groups average the men's and women's decades in
// Bohannon and Andrews 2011; children average the 5–10 bands in Voss et al. 2020.
export const paceSources = {
  adultos: "https://www.physicaltherapy.utoronto.ca/sites/default/files/assets/files/11walking-speed-age-and-sex-specific-normative-values-final.pdf",
  ninos: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7388584",
};
export const ages = {
  ninos: { nombre: "5 a 10 años", boton: "5 a 10", desparejo: 0.03, ritmo: 71, foco: 2, fuente: paceSources.ninos },
  adultos: { nombre: "20 a 59 años", boton: "20 a 59", desparejo: 0.03, ritmo: 80, foco: 1, fuente: paceSources.adultos },
  mayores: { nombre: "60 a 79 años", boton: "60 a 79", desparejo: 0.08, ritmo: 75, foco: 1, fuente: paceSources.adultos },
  "80": { nombre: "80 años o más", boton: "80+", desparejo: 0.08, ritmo: 57, foco: 1, fuente: paceSources.adultos },
} as const;
// Extra walking time on surveyed sidewalks. `desparejo` is the measured slowdown on uneven ground: about 3 %
// at ages 25–35 and 8 % over 70. A poor or missing sidewalk has no measured time: we borrow how much longer a
// street feels without sidewalks on both sides (33 % shorter with them, so 1 / 0.67) in Toronto GPS walks.
export const poorSidewalk = 0.5;
export const minimumSurvey = 0.5;
export const sidewalkSources = {
  desparejo: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11195422",
  mala: "https://uttri.utoronto.ca/research/student-theses/estimating-a-toronto-pedestrian-route/",
};
export type Age = keyof typeof ages;
export const ageKeys = ["ninos", "adultos", "mayores", "80"] as const satisfies readonly Age[];
export type Reach = { servicio: string; personas: number; adultos: number; sinVeredas: number };

export function trendPeriods(report: ProfileReport, window: number) {
  return report.periods.slice(12 + window - 1);
}

export function trends(data: ProfileData, query: HeatFilters): HeatView {
  const reports = data.reports.filter(r => r.source === "sur");
  const indicador = query.indicador ?? "lighting";
  const report = reports.find(r => r.id === indicador);
  const meses = query.meses ?? 12;
  const mes = query.mes ?? report?.periods.at(-1);
  if (!report || !mes || !trendPeriods(report, meses).includes(mes)) throw new Error("Período incompleto");
  const end = report.periods.indexOf(mes) + 1;
  function compare(values: number[]): Comparison {
    let anterior = 0, actual = 0, mesesEnAlza = 0;
    for (let i = end - meses; i < end; i++) {
      anterior += values[i - 12];
      actual += values[i];
      if (values[i] > values[i - 12]) mesesEnAlza++;
    }
    return { anterior, actual, mesesEnAlza, variacion: anterior ? 100 * (actual - anterior) / anterior : null };
  }
  const ciudad = compare(report.periods.map((_, i) => data.areas.reduce((n, a) => n + report.values[a.id][i], 0)));
  const rango = (i: number) => report.periods[i - meses] + " a " + report.periods[i - 1];
  return {
    unidad: "diferencia de reclamos con el año anterior", fecha: rango(end), filtros: { indicador, mes, meses },
    detalle: "Comparamos con los mismos meses del año anterior. A veces hay varios reclamos por un mismo problema.",
    escala: "tendencias", cortes: [-Number.MAX_SAFE_INTEGER, -49, -9, 0, 1, 10, 50],
    cobertura: { generatedAt: data.generatedAt, anterior: rango(end - 12), ciudad,
      indicadores: reports.map(r => ({ id: r.id, nombre: r.label, desde: trendPeriods(r, meses)[0], hasta: r.periods.at(-1) })) },
    filas: data.areas.map(({ id, name }) => {
      const comparacion = compare(report.values[id]);
      return { id, nombre: name, comparacion, valor: comparacion.actual - comparacion.anterior };
    }),
  };
}

export const metricKeys = ["acceso", "mejora", "tiempo"] as const;
export type Metric = typeof metricKeys[number];
export const modelKeys = ["general", "primaria", "lunes8", "domingo22", "vehiculo"] as const;
export type Model = typeof modelKeys[number];
export const metricLabels = { acceso: "Cubrir a más personas", mejora: "Acortar recorridos", tiempo: "Ahorrar tiempo total" };
export const modelLabels = { general: "Todos los puntos, a pie", primaria: "Solo primer nivel de ASSE",
  lunes8: "Lunes a las 8, ómnibus frecuente", domingo22: "Domingo a las 22, ómnibus frecuente", vehiculo: "En vehículo" };

// Editable scenario assumptions, not official planning targets.
const defaults: Record<Facility, number> = {
  paradas: 5, salud: 15, educacion: 10, caif: 10, espacios: 10, reciclaje: 5, policia: 5, bomberos: 5,
  genero: 15, escuelas: 10, liceos: 15, utu: 15, docentes: 15, cargadores: 5, contenedores: 3,
};
export function modelsFor(service: Facility): Model[] {
  if (service === "salud") return ["general", "primaria"];
  if (service === "paradas") return ["lunes8", "domingo22", "general"];
  if (["policia", "bomberos", "cargadores"].includes(service)) return ["vehiculo", "general"];
  return ["general"];
}

export function scenario(query: HeatFilters) {
  const servicio = query.servicio ?? "salud";
  const choices = modelsFor(servicio);
  const modelo = query.modelo ?? choices[0];
  const minutos = query.minutos ?? defaults[servicio];
  const ahorro = query.ahorro ?? 1;
  const orden = query.orden ?? "acceso";
  const max = modelo === "vehiculo" ? 5 : 15;
  if (!choices.includes(modelo) || !Number.isInteger(minutos) || minutos < 1 || minutos > max ||
      !Number.isInteger(ahorro) || ahorro < 1 || ahorro > 5) throw Error("Umbral o modelo incompatible");
  return { servicio, modelo, minutos, ahorro, orden, ...(query.base && { base: query.base }) };
}
export function investmentFile(query: HeatFilters) {
  const service = query.servicio ?? "salud";
  return (query.modelo ?? modelsFor(service)[0]) === "vehiculo" ? "/data/urban-drive.json" : "/data/urban.json";
}

export function serviceInventory(data: Urban, servicio: Facility, modelo: Model = "general") {
  const index = coreFacilities.findIndex(key => key === servicio);
  const category = index < 0 ? servicio : data.categories[index];
  const sources = data.sources[category];
  const dates = [...new Set(sources.map(id => data.dates[id]))].sort();
  const subset = data.variants[modelo];
  const clave = subset ? modelo : category;
  const [conectados, total] = data.matched[clave];
  return { indice: subset?.index ?? Object.keys(data.sources).indexOf(category), fuentes: sources,
    clave, conectados, total, fecha: dates.join(" a ") };
}

export function servicePoints(data: Urban, servicio: Facility, modelo: Model = "general"): HeatRow[] {
  const ids = data.variants[modelo] && new Set(data.variants[modelo].ids);
  return serviceInventory(data, servicio, modelo).fuentes.flatMap(fuente =>
    data.inventory[fuente].filter(([id]) => !ids || ids.has(id)).map(([id, nombre, lon, lat]) => ({
      id, fuente, nombre, coordenadas: [lon, lat], valor: 1,
    })));
}

type Parameters = Pick<ReturnType<typeof scenario>, "modelo" | "minutos" | "ahorro" | "orden">;
const speed = (model: Model) => model === "vehiculo" ? 400 : 80;

// Evaluate one candidate against existing sites. For time savings assume one
// one-way journey per resident inside the selected catchment, including new access.
export function investmentImpact(zone: Zone, zones: Zone[], target: number,
  settings: Parameters = { modelo: "general", orden: "acceso", minutos: 15, ahorro: 1 },
  first?: Float64Array, alternative?: number) {
  const { modelo, orden, minutos, ahorro } = settings;
  const rate = speed(modelo), limit = minutos * rate;
  const distances = modelo === "vehiculo" ? zone.roadMetres! : zone.walkMetres;
  let alcance = 0, nuevoAcceso = 0, ahorroMenorUnMinuto = 0, ahorroDesdeUnMinuto = 0;
  const cap = modelo === "vehiculo" ? 2000 : 1200;
  let mejora = 0, personMetres = 0, solapamiento = 0, alternate = 0;
  let lower = 0, higher = 0;
  const score = (threshold: number, before: number, saved: number, population: number) => {
    if (orden === "tiempo") return saved * population;
    if (orden === "acceso") return before > threshold ? population : 0;
    return before <= threshold && saved >= ahorro * rate ? population : 0;
  };
  const nuevasZonas: string[] = [];
  const zonasDestacadas: string[] = orden === "acceso" ? nuevasZonas : [];
  if (zone.nearby.length !== distances.length) throw new Error("Recorridos incompletos");
  for (let i = 0; i < zone.nearby.length; i++) {
    const proposed = distances[i];
    if (proposed > Math.min(limit + rate, cap)) continue;
    const index = zone.nearby[i], neighbor = zones[index];
    const original = neighbor.metres![target];
    const priorSite = first?.[index] ?? Infinity;
    const before = Math.min(original, priorSite);
    // A prior site beyond the stored catchment cannot affect any capped score.
    const saved = Math.max(0, Math.min(before, cap) - proposed);
    if (limit < cap) higher += score(limit + rate, before, saved, neighbor.population);
    if (proposed > limit) continue;
    if (minutos > 1 && proposed <= limit - rate) lower += score(limit - rate, before, saved, neighbor.population);
    if (original > limit && priorSite <= limit) solapamiento += neighbor.population;
    if (alternative !== undefined && Math.min(neighbor.metres![alternative], priorSite) > limit) alternate += neighbor.population;
    alcance += neighbor.population;
    personMetres += saved * neighbor.population;
    if (orden === "tiempo" && saved > 0) zonasDestacadas.push(neighbor.id);
    if (before > limit) {
      nuevoAcceso += neighbor.population;
      nuevasZonas.push(neighbor.id);
    } else {
      if (saved >= rate) ahorroDesdeUnMinuto += neighbor.population;
      else if (saved > 0) ahorroMenorUnMinuto += neighbor.population;
      if (saved >= ahorro * rate) {
        mejora += neighbor.population;
        if (orden === "mejora") zonasDestacadas.push(neighbor.id);
      }
    }
  }
  const minutosPersona = Math.round(personMetres / rate * 100) / 100;
  const valor = orden === "acceso" ? nuevoAcceso : orden === "mejora" ? mejora : minutosPersona;
  const sensitivity = (minutes: number, value: number) => ({ minutos: minutes, puesto: 0,
    valor: orden === "tiempo" ? Math.round(value / rate * 100) / 100 : value });
  const sensibilidad = [];
  if (minutos > 1) sensibilidad.push(sensitivity(minutos - 1, lower));
  if (limit < cap) sensibilidad.push(sensitivity(minutos + 1, higher));
  return { alcance, valor, sensibilidad, ...(first && { solapamiento }),
    ...(alternative !== undefined && { nuevaCoberturaAlternativa: alternate }), nuevoAcceso, mejora, minutosPersona, nuevasZonas, zonasDestacadas,
    conAccesoPrevio: alcance - nuevoAcceso, ahorroMenorUnMinuto, ahorroDesdeUnMinuto };
}

function investmentView(data: Urban, query: HeatFilters): HeatView {
  const filtros = scenario(query);
  const { servicio, modelo, minutos, ahorro, orden } = filtros;
  const drive = modelo === "vehiculo";
  const metrosPorMinuto = speed(modelo), umbralMetros = minutos * metrosPorMinuto;
  if (data.network !== (drive ? "vehiculo" : "general") || umbralMetros > data.maxMetres)
    throw Error("Red incompatible");
  const inventario = serviceInventory(data, servicio, modelo);
  const firstZone = filtros.base ? data.zones.find(z => z.id === filtros.base && z.site) : undefined;
  if (filtros.base && !firstZone) throw Error("Sitio base inválido");
  const first = firstZone && new Float64Array(data.zones.length).fill(Infinity);
  let base: FirstSite | undefined;
  if (firstZone && first) {
    const distances = drive ? firstZone.roadMetres! : firstZone.walkMetres;
    firstZone.nearby.forEach((index, i) => { first[index] = distances[i]; });
    base = { id: firstZone.id, nombre: firstZone.siteArea, sitio: firstZone.site!,
      nuevoAcceso: investmentImpact(firstZone, data.zones, inventario.indice, filtros).nuevoAcceso };
  }
  const alternativa = servicio === "salud" ? serviceInventory(data, servicio, modelo === "primaria" ? "general" : "primaria") : undefined;
  const note = drive ? "Red vial bidireccional a 24 km/h constantes, sin tránsito ni sentidos de circulación. No estima tiempos de respuesta."
    : servicio === "salud" && modelo === "general" ? "Todos los puntos ASSE, incluso servicios especializados. No se verifican cupos ni afiliación."
    : modelo === "primaria" ? "Solo ASSE de primer nivel, excluyendo nombres con PPL. No se verifican cupos ni afiliación."
    : servicio === "paradas" ? (modelo === "general" ? "Solo cercanía a paradas, sin horarios." :
      "La nueva parada se supone con al menos 6 salidas en esa hora. Se suman líneas y destinos del horario regular.")
    : servicio === "caif" || ["educacion", "escuelas", "liceos", "utu", "docentes"].includes(servicio)
      ? "Se cuentan todas las edades. No se estiman estudiantes, niños elegibles ni cupos."
    : servicio === "contenedores" ? "Se excluyen contenedores en mantenimiento o sin instalar."
    : servicio === "cargadores" ? "Solo cargadores públicos UTE. No estima demanda vehicular."
    : ["policia", "bomberos", "genero"].includes(servicio) ? "Acceso al edificio a pie. No estima tiempos de respuesta."
    : "Se incluyen todas las edades. No se evalúan predios, cupos ni requisitos de atención.";
  const { zones, inventory: _inventory, variants: _variants, unmatched: _unmatched, ...metadata } = data;
  const cobertura = { ...metadata, inventario, base, alternativa, zonasExcluidas: zones.filter(z => !z.site && z.population).length, censo: 2023, metrosPorMinuto, umbralMetros, ahorroMinimoMetros: ahorro * metrosPorMinuto,
    residentesEnZonas: zones.reduce((n, z) => n + z.population, 0),
    residentesIncluidos: zones.reduce((n, z) => n + (z.site ? z.population : 0), 0),
    criterio: "Nueva cobertura geográfica en el inventario si antes superaba el umbral y ahora lo alcanza. Mejora si ya tenía acceso y ahorra el mínimo. Ahorro de una ida por residente dentro del umbral, con distancia previa limitada a la extensión de la red calculada. Sensibilidad recalcula valor y puesto al variar el umbral un minuto.",
    metodo: "Un punto por zona. Conexión residencial recta de hasta 200 m. Destinos en el eje vial. Si hay base se evalúa el aporte adicional. El solapamiento cuenta nueva cobertura compartida. Umbrales de simulación, sin carácter oficial. " + note };
  if (query.vista === "excluidos") {
    return { unidad: "metros al eje vial", fecha: inventario.fecha, filtros: { servicio, modelo, vista: query.vista },
      detalle: "Fuera de la red principal o a más de 200 m del eje vial.", cortes: [], cobertura,
      filas: data.unmatched[inventario.clave].map(p => ({ id: p.id, fuente: p.source, nombre: p.name,
        coordenadas: p.coordinates, valor: p.offsetMetres, motivo: p.reason })) };
  }
  if (query.vista === "puntos") {
    return { unidad: "puntos conectados a la red", fecha: inventario.fecha, filtros: { servicio, modelo, vista: "puntos" },
      detalle: note, cortes: [1], cobertura, filas: servicePoints(data, servicio, modelo) };
  }
  const filas: HeatRow[] = [];
  for (const zone of zones) {
    if (!zone.site || !zone.metres || zone === firstZone) continue;
    const impact = investmentImpact(zone, zones, inventario.indice, filtros, first, alternativa?.indice);
    filas.push({ id: zone.id, nombre: zone.siteArea, calle: zone.street, distanciaAlEje: zone.offsetMetres,
      centro: zone.center, poblacion: zone.population, sitio: zone.site,
      minutosActuales: Math.ceil(zone.metres[inventario.indice] / metrosPorMinuto),
      ...impact, ...(base && { totalCombinado: base.nuevoAcceso + impact.nuevoAcceso }) });
  }
  // Same ranking for the public list and every MCP page.
  filas.sort((a, b) => b.valor - a.valor || a.id.localeCompare(b.id));
  filas.forEach((row, i) => { row.puesto = i && row.valor === filas[i - 1].valor ? filas[i - 1].puesto : i + 1; });
  for (let i = 0; i < (filas[0]?.sensibilidad?.length ?? 0); i++) {
    const scores = filas.map(r => r.sensibilidad![i]).sort((a, b) => b.valor - a.valor);
    scores.forEach((score, j) => { score.puesto = j && score.valor === scores[j - 1].valor ? scores[j - 1].puesto : j + 1; });
  }
  const unit = { acceso: base ? "personas que sumaría el segundo lugar" : "personas que se sumarían",
    mejora: "personas que ahorrarían " + ahorro + " min o más", tiempo: "minutos ahorrados en total" };
  const criterion = { acceso: "Solo suma quien pasa de más de " + minutos + " min a " + minutos + " min o menos.",
    mejora: "Solo quienes ya tenían acceso y ahorrarían al menos " + ahorro + " min.",
    tiempo: "Una ida por residente dentro del umbral. El recorrido previo se limita a " + (drive ? 5 : 15) + " min. No proyecta viajes diarios." };
  const cortes = orden === "tiempo" ? [0, 0.01, 1000, 10000, 50000, 100000, 500000]
    : inventario.total <= 25 ? [0, 1, 1000, 5000, 10000, 20000, 30000]
    : [0, 1, 250, 1000, 2500, 5000, 10000];
  return { filas, filtros, escala: "inversion", cobertura, unidad: unit[orden], detalle: criterion[orden] + " " + note,
    fecha: "Censo 2023 · calles " + data.streets.slice(0, 10), cortes };
}

export function urbanView(key: Exclude<typeof urbanKeys[number], "tendencias">, data: Urban,
  query: HeatFilters, days: readonly string[]): HeatView {
  if (key === "inversion") return investmentView(data, query);
  const { zones, inventory: _inventory, variants: _variants, unmatched: _unmatched, ...metadata } = data;
  const dia = query.dia ?? "domingo", hora = query.hora ?? 22;
  const slot = days.indexOf(dia) * 24 + hora;
  const selected = query.factores ?? [...factors];
  const clock = { dia, hora };
  const edad = key === "caminata" ? query.edad ?? "adultos" : "adultos";
  const { nombre, ritmo, foco, desparejo } = ages[edad], limite = 15 * ritmo;
  const veredas = key === "caminata" && !!query.veredas;
  if (veredas && !data.sidewalks) throw new Error("Recorridos sin relevamiento de veredas");
  const views = {
    transporte: {
      unidad: "ómnibus por hora", filtros: clock, cortes: [0, 1, 2, 3, 6, 12, 24],
      detalle: "Para cada zona buscamos la parada con más ómnibus por hora a 400 m o menos, en línea recta. Sumamos todas las líneas y destinos de esa parada, según el horario previsto.",
    },
    caminata: {
      unidad: "servicios a 15 min a pie", filtros: { edad, ...(veredas && { veredas }) }, cortes: [0, 1, 2, 3, 4, 5, 6],
      detalle: `Contamos qué servicios quedan a 15 minutos a pie o menos, caminando por la calle. Para personas de ${nombre} suponemos ${ritmo} metros por minuto: 15 minutos son ${limite.toLocaleString("es-UY")} m. Es un promedio medido en personas sanas, en terreno llano. `
        + (veredas ? `Sumamos tiempo según las veredas que la Intendencia relevó en ${data.sidewalks!.hasta.slice(0, 4)}: ${Math.round(desparejo * 100)} % más en las regulares, que es lo que se midió en piso desparejo. En las que faltan, están incompletas o no se pueden transitar sumamos ${poorSidewalk * 100} %. Ese número es un supuesto: sale de cuánto más larga se siente una calle sin veredas completas. Lo que no se relevó no suma tiempo. Si se relevó menos de la mitad del recorrido, la zona queda sin color. No revisamos cruces, subidas ni horarios.`
          : "No revisamos veredas, cruces, subidas ni horarios."),
    },
    brechas: {
      unidad: "servicios que faltan", filtros: { ...clock, factores: selected },
      cortes: Array.from({ length: selected.length + 1 }, (_, i) => i),
      detalle: "Cada servicio suma uno si queda a más de 15 minutos a pie. El ómnibus suma uno si la mejor parada a 400 m o menos, en línea recta, tiene menos de 6 ómnibus por hora.",
    },
  };
  const filas: HeatRow[] = [];
  let poblacion = 0, afectados = 0, pierdenFrecuencia = 0;
  const alcance: Reach[] = data.categories.map(servicio => ({ servicio, personas: 0, adultos: 0, sinVeredas: 0 }));
  let sinRelevar = 0;
  for (const zone of zones) {
    if (!zone.population) continue;
    if (key !== "transporte" && !zone.metres) continue;
    const row: HeatRow = { id: zone.id, nombre: zone.area, centro: zone.center, poblacion: zone.population, valor: 0 };
    if (veredas) {
      // Only services in reach before the penalty can change, so only their routes need the survey.
      const near = zone.sidewalkMetres!.filter((_, i) => zone.doorMetres![i] <= limite);
      const [street, surveyed] = [0, 1].map(part => near.reduce((n, route) => n + route[part], 0));
      if (street) row.relevado = surveyed / street;
      if (street && surveyed / street < minimumSurvey) { sinRelevar += zone.population; continue; }
      row.minutosExtra = {};
    }
    poblacion += zone.population;
    if (key === "transporte" || key === "brechas") {
      row.salidas = zone.departures[slot];
      row.lunes8 = zone.departures[8];
    }
    if (key === "transporte") {
      row.valor = row.salidas!;
      if (row.valor < 3) {
        afectados += zone.population;
        if (row.lunes8! >= 6) pierdenFrecuencia += zone.population;
      }
    } else {
      row.minutos = {};
      row.faltantes = [];
      for (const [i, label] of data.categories.entries()) {
        if (key === "brechas" && !selected.includes(factors[i])) continue;
        if (key === "brechas" && i === 0) {
          if (row.salidas! < 6) row.faltantes.push(factorLabels[0]);
        } else {
          const door = zone.doorMetres![i];
          const [, , uneven, poor] = veredas ? zone.sidewalkMetres![i] : [0, 0, 0, 0];
          const metres = door + desparejo * uneven + poorSidewalk * poor;
          if (row.minutosExtra) row.minutosExtra[label] = Math.ceil(metres / ritmo) - Math.ceil(door / ritmo);
          if (door <= limite) alcance[i].sinVeredas += zone.population;
          row.minutos[label] = Math.ceil(metres / ritmo);
          if (metres > limite) row.faltantes.push(label);
          else alcance[i].personas += zone.population;
          if (door <= 15 * ages.adultos.ritmo) alcance[i].adultos += zone.population;
        }
      }
      row.valor = key === "caminata" ? data.categories.length - row.faltantes.length : row.faltantes.length;
      if (row.faltantes.length) afectados += zone.population;
    }
    filas.push(row);
  }
  return { ...views[key], filas, escala: key, fecha: key === "transporte" || key === "brechas"
    ? [data.feed.validFrom, data.feed.validThrough].filter(Boolean).join(" a ") || data.compiledAt.slice(0, 10)
    : "Censo 2023 · calles " + data.streets.slice(0, 10),
    cobertura: { ...metadata, censo: 2023, residentesEnZonas: zones.reduce((n, z) => n + z.population, 0),
      ...(key === "transporte" && { pierdenFrecuencia }),
      ...(key === "caminata" && { alcance, foco, metrosPorMinuto: ritmo, umbralMetros: limite, fuenteRitmo: ages[edad].fuente }),
      ...(veredas && { residentesSinRelevar: sinRelevar, minimoRelevado: minimumSurvey, relevamiento: data.sidewalks,
        recargo: { regular: desparejo, mala: poorSidewalk }, fuentesRecargo: sidewalkSources }),
      residentesIncluidos: poblacion, afectados,
      criterio: key === "transporte" ? "Menos de 3 salidas/h" : "Al menos una carencia",
      metodo: key === "transporte" ? "Punto interior por zona. Pierden frecuencia si pasan de 6 o más salidas el lunes a las 8 a menos de 3 en la hora elegida." : "Un punto interior por zona censal. Red principal de ejes viales, conexión recta de hasta 200 m por extremo. Velocidad de " + ritmo + " m/min. Sin ajuste a totales barriales ni verificación peatonal." } };
}
