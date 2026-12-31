import { isLighting } from "./lighting";
import { isSecurity } from "./security";
import type { SidewalkFacts, SidewalkPlan } from "./sidewalk-facts";
import { sidewalkStates } from "./sidewalks";
import { isTraffic, trafficPath, trafficTables, type Traffic } from "./traffic";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { actionPath, filterCases, type ActionData } from "./action";
import { factPath, factTopics, factView, filterFacts, type Release } from "./facts";
import { ageKeys, facilities, factors, investmentFile, metricKeys, modelKeys } from "./urban";
import { days, heatFiles, heatKeys, heatReports, heatView, type HeatData, type HeatFilters, type HeatKey } from "./heatmaps";
import type { Dataset } from "./data";
import { normalizeName } from "./data";
import { routesAt } from "./explorer";
import { hitValues, localityName, parcelHits, parcelShard, type ParcelHit, type ParcelsManifest } from "./catastro";
import { busesPath, daysOf, destinations, suburbanLines, type BusNetwork } from "./buses";
import { placeDivisions } from "./lugares";
import { breaks, farFrom, needsPath, type Needs } from "./needs";
import { areaOf, divisions, hasSquares, measures, nationalPath, nationalView, periodName, shapesPath, squaresPath, withSquares, withZones, zonesPath, type AreaRef, type National, type NationalSquares, type NationalZones } from "./pais";
import { absoluteUrl, siteUrl } from "./site";
import type { ParcelManifest, ValuationManifest, ValuationShard } from "./parcels";
import { hasDatabase, limits as queryLimits, queryDatabase, QueryError } from "./database";
import { loadCatalog, loadGraph, loadProfiles, readPublicData } from "./public-data";
import { availableProfileTopics, cityLabel, profileArea, profileDataPath, profilePopulation, profileSeries, profileTopics, profileYear, profileYears, snapshotForArea, topicIncludes, type ProfileData } from "./profiles";
import { periodAt, pictureUrl, satelliteCredit, satelliteInfo, satelliteKeys, satellitePath, tileTemplate, type Satellite } from "./satelite";
import { moistureDailyPath, moistureInfo, moistureLimits, moisturePath, countText, isDry, type Moisture, type MoistureDaily } from "./humedad";
import { reportOf } from "./report-types";
import { localizeDataset } from "./spanish";
import { loadLiveBuses } from "./transit-api";
import { cableKinds, chargerNetworks, chargerSourceId, chargerSourceUrl, chargerStates, connectorTypes, isFree, powerFilters, serves, type ChargerNetwork } from "./chargers";
import { loadLiveChargers } from "./chargers-api";
import { busIndexPath, busLinePath, clock, passesOn, type BusIndex, type BusLineTimes } from "./bus-times";
import { hasBusLine, maxBusAgeMs, normalizeBusLine, type TransitCorridors, type TransitLineDetails, type TransitRoutes } from "./transit";

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const page = {
  offset: z.number().int().min(0).optional().default(0),
  limite: z.number().int().min(1).max(100).optional().default(25),
};
const text = z.string().trim().min(1).max(96);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const loadAtlas = () => readPublicData<Dataset>("/data/atlas.json");

function result(data: Record<string, unknown>) {
  return { structuredContent: data, content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function failure(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

function paginate<T>(rows: T[], offset: number, limit: number) {
  return { filas: rows.slice(offset, offset + limit), total: rows.length, siguiente: offset + limit < rows.length ? offset + limit : null };
}

const hex = (color: number[]) => `#${color.map((value) => value.toString(16).padStart(2, "0")).join("")}`;

export function createAtlasMcp() {
  const server = new McpServer({ name: "atlas-uruguay", version: "1.0.0" }, {
    instructions: "Datos abiertos de Uruguay, con detalle por barrio en Montevideo. Para comparar departamentos, seccionales, localidades, barrios, zonas censales o cuadrados de 250 m usá consultar_pais. Para un padrón de cualquier departamento usá consultar_padron. Para saber qué ómnibus unen dos lugares usá consultar_omnibus. Para saber dónde falta algo usá consultar_accion_pais. Para imágenes satelitales por fecha usá consultar_satelite. Para saber qué tan seco está el suelo de cada departamento usá consultar_humedad. Usá listar_fuentes y listar_indicadores para identificar los datos. Si ninguna herramienta responde la pregunta, la base completa se consulta con SQL: mirá sus tablas con explorar_base y usá consultar_base. Citá la fuente y el período de cada cifra. Las conexiones del grafo describen inventarios y registros públicos por barrio.",
  });

  server.registerTool("listar_fuentes", {
    description: "Devuelve el catálogo completo, con organismo, período, licencia y enlaces a los archivos públicos.", annotations,
  }, async () => result(await loadCatalog()));

  const askDatabase = async (query: () => Promise<Record<string, unknown>>) => {
    if (!hasDatabase()) return failure("La base no está disponible en esta copia del Atlas.");
    try { return result(await query()); }
    catch (error) {
      if (error instanceof QueryError) return failure(error.message);
      console.error(error);
      return failure("La base no responde. Probá de nuevo en unos minutos.");
    }
  };

  server.registerTool("explorar_base", {
    description: "Muestra qué hay en la base de datos completa del Atlas (DuckDB), la misma que alimenta el mapa. Sin tabla, lista las tablas con su fuente, descripción y cantidad de filas; buscar filtra por nombre, título o descripción (los de las fuentes nacionales están en inglés). Con tabla, devuelve sus columnas, tres filas de ejemplo y los límites de la fuente. Usala antes de consultar_base.",
    annotations, inputSchema: { tabla: z.string().regex(/^[a-z][a-z0-9_]{0,80}$/).optional(), buscar: text.optional(), ...page },
  }, async ({ tabla, buscar, offset, limite }) => askDatabase(async () => {
    const { filas: tables, edicion, publicada } = await queryDatabase(`
      SELECT t.table_name AS tabla, t.estimated_size AS filas, any_value(s.description) AS descripcion,
        list(DISTINCT c.title ORDER BY c.title) FILTER (c.title IS NOT NULL) AS fuentes
      FROM duckdb_tables() t LEFT JOIN source_tables s ON s.relation = t.table_name LEFT JOIN sources c ON c.id = s.source
      WHERE t.database_name = 'atlas' GROUP BY ALL ORDER BY tabla`);
    if (!tabla) {
      const query = buscar ? normalizeName(buscar) : "";
      return { edicion, publicada, ...paginate(tables.filter((table) => !query || normalizeName(JSON.stringify(table)).includes(query)), offset, limite) };
    }
    const table = tables.find((item) => item.tabla === tabla);
    if (!table) throw new QueryError("Tabla desconocida. Usá explorar_base sin tabla para ver la lista.");
    const [sample, sources] = await Promise.all([
      queryDatabase(`SELECT * FROM "${tabla}" LIMIT 3`),
      queryDatabase(`SELECT c.id, c.title, c.publisher, c.coverage, c.limits, c.license, c.url, c.checked_at, c.latest_period
        FROM sources c JOIN (SELECT DISTINCT source FROM source_tables WHERE relation = $tabla) s ON s.source = c.id ORDER BY c.id`, { values: { tabla } }),
    ]);
    return { edicion, publicada, ...table, columnas: sample.columnas, ejemplo: sample.filas, fuentes: sources.filas };
  }));

  server.registerTool("consultar_base", {
    description: `Ejecuta una consulta SQL de solo lectura (dialecto DuckDB) sobre la base completa del Atlas: todas las fuentes nacionales y cada capa del mapa. Una sola sentencia SELECT o WITH, hasta ${queryLimits.seconds} segundos y ${queryLimits.rows} filas; truncado avisa si hay más. Mirá antes las tablas con explorar_base. places tiene los lugares (departamentos como MO, seccionales como MO-04, barrios, localidades), features los puntos y polígonos con lon y lat, observations los totales por lugar y período, indicators sus nombres y sources las fuentes. Las tablas mapa_ tienen las capas de Montevideo y los resultados que muestra el sitio. En observations, una fila que falta en una serie de denuncias o reclamos significa cero. Citá la fuente y el período.`,
    annotations, inputSchema: { sql: z.string().trim().min(1).max(queryLimits.characters), limite: z.number().int().min(1).max(queryLimits.rows).default(200) },
  }, async ({ sql, limite }) => askDatabase(() => queryDatabase(sql, { rows: limite })));

  server.registerTool("listar_indicadores", {
    description: "Lista los indicadores mensuales y sus identificadores. Podés filtrar por fuente (crime o sur) o buscar por nombre.",
    annotations, inputSchema: { fuente: z.enum(["crime", "sur"]).optional(), buscar: text.optional(), ...page },
  }, async ({ fuente, buscar, offset, limite }) => {
    const data = localizeDataset(await loadAtlas());
    const query = buscar ? normalizeName(buscar) : "";
    const rows = data.layers.filter((layer) => (!fuente || layer.sourceId === fuente) &&
      (!query || normalizeName(`${layer.label} ${layer.id}`).includes(query)))
      .map(({ id, label, sourceId, unit, periods }) => ({ id, label, sourceId, unit, desde: periods[0], hasta: periods.at(-1) }));
    return result(paginate(rows, offset, limite));
  });

  server.registerTool("consultar_serie", {
    description: "Extrae conteos mensuales de un indicador para un barrio (código del INE o nombre) o para el total de los 62 barrios. Hasta 120 meses por consulta.",
    annotations, inputSchema: { indicador: text, desde: month, hasta: month, barrio: text.optional() },
  }, async ({ indicador, desde, hasta, barrio }) => {
    const [atlas, graph] = await Promise.all([loadAtlas(), loadGraph()]);
    const layer = atlas.layers.find((item) => item.id === indicador);
    if (!layer) return failure("Indicador desconocido. Consultá listar_indicadores.");
    const area = barrio ? graph.neighborhoods.find((item) => item.id === barrio || normalizeName(item.name) === normalizeName(barrio)) : undefined;
    if (barrio && !area) return failure("Barrio desconocido. Consultá consultar_grafo para ver los códigos disponibles.");
    const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5)) - 1;
    const start = monthIndex(desde);
    const length = monthIndex(hasta) - start + 1;
    if (length < 1 || length > 120) return failure("Elegí un rango ordenado de hasta 120 meses.");
    const coverage = new Set(layer.periods);
    const values = atlas.values[layer.id];
    const filas = Array.from({ length }, (_, i) => {
      const index = start + i;
      const periodo = `${String(Math.floor(index / 12)).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`;
      const records = values?.[periodo];
      let valor: number | null = null;
      if (coverage.has(periodo)) {
        if (area) valor = records?.[area.id] ?? (layer.completeCoverage ? 0 : null);
        else if (layer.completeCoverage) valor = graph.neighborhoods.reduce((sum, item) => sum + (records?.[item.id] ?? 0), 0);
      }
      return { periodo, valor };
    });
    return result({ indicador: layer.id, unidad: layer.sourceId === "crime" ? "denuncias" : "reclamos", barrio: area?.name ?? "Montevideo · 62 barrios",
      fuente: atlas.sources.find((source) => source.id === layer.sourceId)?.url, actualizado: atlas.generatedAt,
      cobertura: { desde: layer.periods[0], hasta: layer.periods.at(-1) }, filas });
  });

  server.registerTool("consultar_fichas", {
    description: "Consulta las fichas y el comparador de Atlas. Elegí hasta tres barrios, un año, tema o indicador. Devuelve tasas, filas mensuales, notas, inventarios por tipo, censos, densidad y fuentes. Sin barrios devuelve el directorio, temas, años e indicadores.",
    annotations, inputSchema: { barrios: z.array(text).max(3).optional().default([]), anio: z.number().int().optional(), indicador: text.optional(),
      tema: z.enum(profileTopics.map((topic) => topic.id)).optional() },
  }, async ({ barrios, anio, indicador, tema }) => {
    const data = await loadProfiles();
    const years = profileYears(data);
    if (anio !== undefined && !years.includes(anio)) return failure("El año solicitado no figura en las fichas.");
    const year = profileYear(data, anio);
    const areas = barrios.map((query) => profileArea(data, query));
    if (areas.some((area) => !area)) return failure("Barrio desconocido. Consultá consultar_fichas sin barrios para ver el directorio.");
    const topics = availableProfileTopics(data).filter((topic) => !tema || topic.id === tema);
    if (tema && !topics.length) return failure("El tema solicitado no tiene inventarios ni series en las fichas publicadas.");
    const inScope = (item: { id: string; group: string }) => (!indicador || item.id === indicador) && (!tema || topics.some((topic) => topicIncludes(topic, item.group)));
    const reports = data.reports.filter(inScope);
    const snapshots = data.snapshots.filter(inScope);
    if (indicador && !reports.length && !snapshots.length) return failure("Indicador desconocido para esta consulta. Consultá consultar_fichas sin filtros.");
    const ids = data.areas.map((area) => area.id);
    const directory = data.areas.map(({ id, name, slug }) => ({ id, name, slug }));
    const selected = [...new Set(areas.flatMap((area) => area ?? []))];
    const metadata = { archivo: profileDataPath, metodologia: "/barrios/metodo", actualizado: data.generatedAt, temas: topics,
      fuentes: data.sources.filter((source) => ["boundaries", "census-2011", "census-2023"].includes(source.id) ||
        reports.some((item) => item.source === source.id) || snapshots.some((item) => item.source === source.id)), insumos: data.inputs };
    if (!selected.length) return result({ ...metadata, barrios: directory, anios: years, anioPorDefecto: year,
      indicadores: [...reports, ...snapshots].map(({ id, label, unit, source, group }) => ({ id, label, unit, source, group })) });
    return result({ ...metadata, anio: year, referencia: { area: cityLabel,
      poblacion: profilePopulation(data),
      censos: Object.fromEntries(Object.entries(data.census).map(([key, values]) => [key, ids.reduce((sum, id) => sum + values[id], 0)])),
      inventarios: snapshots.map(({ id, total, date, unit, unmatched, breakdown }) => ({ id, total, date, unit, unmatched,
        desglose: breakdown.map(({ key, label, total }) => ({ key, label, total })) })),
    }, fichas: selected.map((area) => ({
      barrio: area, url: `/barrios/${area.slug}?anio=${year}`,
      censos: Object.fromEntries(Object.entries(data.census).map(([key, values]) => [key, values[area.id]])),
      poblacion: profilePopulation(data, area),
      series: reports.map((report) => profileSeries(data, report, year, [area.id])),
      inventarios: snapshots.map((item) => snapshotForArea(item, area.id)),
    })) });
  });

  server.registerTool("consultar_hechos", {
    description: "Hechos con hipótesis, propósito, límites, coeficientes de Spearman y puntos del gráfico. Usá barrio general para Montevideo, código INE o nombre para un barrio, o comparar para tasas entre barrios. Tema noche o alumbrado compara solo barrios con delitos de 22:00 a 04:59 y todos los avisos de alumbrado. La referencia allHours incluye la noche. Con anterior se consultan los 12 meses previos cuando existen. Filtrá por comparacion con el id devuelto. Hasta tres comparaciones por página.",
    annotations, inputSchema: { tema: z.enum([...Object.keys(factTopics), "alumbrado"] as (keyof typeof factTopics | "alumbrado")[]).default("todos"),
      barrio: text.optional(), comparacion: text.optional(), anterior: z.boolean().default(false), ...page },
  }, async ({ tema, barrio, comparacion, anterior, offset, limite }) => {
    const [data, catalog] = await Promise.all([readPublicData<Release>(factPath), loadCatalog()]);
    const { comparisons, ...metadata } = data;
    const requested = comparacion ? comparisons.find(item => item.id === comparacion) : undefined;
    if (comparacion && !requested) return failure("Comparación desconocida. Consultá extraer_dataset con fuente hechos.");
    const topic = tema === "alumbrado" ? "noche" : tema;
    const spatialOnly = anterior || topic === "noche" || (requested && !requested.monthly);
    const choice = barrio ?? (spatialOnly ? "comparar" : "general");
    const scope = choice === "comparar" || choice === "general" ? choice :
      Object.keys(data.neighborhoods).find(id => id === choice || normalizeName(data.neighborhoods[id]) === normalizeName(choice));
    if (!scope) return failure("Barrio desconocido.");
    if (scope !== "comparar" && spatialOnly)
      return failure("Para esa consulta usá barrio comparar.");
    const matches = filterFacts(data, topic, scope).filter(item =>
      (!requested || item === requested) && (!anterior || item.cross.previous));
    if (anterior && !matches.length) return failure("Sin cobertura para los doce meses anteriores.");
    const { filas, ...pagination } = paginate(matches, offset, Math.min(3, limite));
    return result({ ...metadata, fuente: catalog.sources.find(s => s.id === "hechos"), archivo: factPath,
      barrio: scope, tema, anterior, ...pagination,
      columnasRaw: scope === "comparar" ? ["barrio_id", "poblacion_2023", "total_x", "total_y"]
        : ["mes", "x", "x_anio_anterior", "y", "y_anio_anterior"],
      filas: filas.map(item => ({
        id: item.id, question: item.question, purpose: item.purpose, layers: item.layers, note: item.note,
        ...factView(item, data, scope, anterior),
      })) });
  });

  server.registerTool("consultar_accion", {
    description: "Casos de Atlas Acción con historial, fotos públicas y coordenadas de la parada. Filtros opcionales por caso, motivo (código SUR, 821 para alumbrado público), estado de seguimiento, vigencia en el corte y búsqueda de barrio, calle o parada.",
    annotations, inputSchema: { caso: text.optional(), motivo: text.optional(), estado: text.optional(),
      buscar: text.optional(), vigente: z.boolean().optional(), ...page },
  }, async ({ offset, limite, ...filters }) => {
    const { cases, ...metadata } = await readPublicData<ActionData>(actionPath);
    const catalog = await loadCatalog();
    return result({ ...metadata, fuente: catalog.sources.find(s => s.id === "accion"), archivo: actionPath,
      unidad: "Reclamos SUR por fecha de ingreso. Estado administrativo al corte.",
      ...paginate(filterCases(cases, filters), offset, limite) });
  });

  const inventoryView = (filters: HeatFilters) => filters.vista === "puntos" || filters.vista === "excluidos";
  async function heatPage(mapa: HeatKey, filters: HeatFilters, offset: number, limit: number, zona?: string) {
    const archivo = mapa === "inversion" ? investmentFile(filters) : heatFiles[mapa];
    const [catalog, file] = await Promise.all([loadCatalog(), readPublicData<HeatData>(archivo)]);
    // The file of the map has the usual types. Any other comes from the complete series.
    let data = file, series: string | undefined;
    if ((mapa === "reclamos" || mapa === "delitos") && filters.indicador && !heatReports(file, mapa).some(r => r.id === filters.indicador)) {
      const profiles = file as ProfileData, report = reportOf(await loadAtlas(), filters.indicador, profiles.areas.map(({ id }) => id));
      if (report) { data = { ...profiles, reports: [...profiles.reports, report] }; series = "/data/atlas.json"; }
    }
    const fuente = catalog.sources.find(s => s.id === "calor-" + mapa);
    try {
      const { filas, ...view } = heatView(mapa, data, filters);
      const records = zona ? filas.filter(row => row.id === zona) : filas;
      return result({ ...view, ...(zona && { zona }), fuente, archivo: series ?? archivo, mapa, consulta: "consultar_calor",
        geografia: mapa === "microzonas" ? "/data/microzonas.geojson · id de microzona" :
          mapa === "alumbrado-100m" ? "Cuadros de 100 m · esquinas en EPSG:4326 · longitud, latitud" :
          mapa === "siniestros" || mapa === "multas" ? "Cuadrados de 500 m · esquinas en EPSG:4326 · longitud, latitud" :
          mapa === "veredas" ? "Tramos de vereda · trazo en EPSG:4326 · longitud, latitud" :
          mapa === "homicidios" ? "/data/seccionales.geojson · id de seccional" :
          isSecurity(mapa) || isLighting(mapa) || ["fallecidos", "delitos", "poblacion", "cambio", "reclamos", "tendencias"].includes(mapa) ? "/data/neighborhoods.geojson · id de barrio" : heatFiles[mapa] === "/data/urban.json" && !inventoryView(filters) ? "/data/urban-census.geojson · id de zona, EPSG:4326 · longitud, latitud" : "EPSG:4326 · longitud, latitud",
        ...paginate(records, offset, limit) });
    } catch {
      if (mapa === "inversion") return failure("Sitio base, modelo o umbrales incompatibles con el servicio. Consultá sin filtros para ver los valores iniciales.");
      return failure("Indicador o mes fuera de cobertura. Consultá el mapa sin filtros para ver los períodos publicados.");
    }
  }

  server.registerTool("consultar_calor", {
    description: `Mapas de calor de Montevideo. Seguridad cubre 12 meses de delitos. arrebatos, rapinas-peatones y rapinas-motociclistas aceptan zona por barrio y franja todo o noche (22:00–04:59). microzonas acepta la misma franja, indicador (todos o uno de esos tres mapas) y zona por id de microzona. homicidios acepta zona por número de seccional y devuelve valor nulo y rango para 1 a 4 víctimas. En Alumbrado, alumbrado acepta zona por barrio y alumbrado-100m acepta indicador (reclamos o meses) y zona por id de cuadro. En Tránsito, siniestros (con lesionados o fallecidos, último año publicado) acepta indicador todos o graves, multas (todos los años publicados) acepta indicador inspectores, estacionar o camaras, y ambos zona por id de cuadrado de 500 m; fallecidos (suma de los años publicados) acepta zona por barrio. veredas devuelve el estado de cada vereda relevada (valor de 0, sin vereda, a 4, aceptable), acepta indicador (todas, ${Object.keys(sidewalkStates).join(", ")}) y zona por id de vereda. frecuencia acepta dia, hora local (0–23) y vista paradas (predeterminada) o zonas (máximo por parada en cuadros de unos 400 m), nocturno acepta dia de inicio, servicios y lineas radio en metros, delitos y reclamos indicador (cualquier id de listar_indicadores de su fuente, crime o sur) y mes, poblacion anio. tendencias acepta indicador SUR, mes final y meses (3, 6, 12). transporte y brechas aceptan dia y hora, brechas permite factores. inversion acepta servicio, modelo (general a pie, primaria para salud, lunes8 o domingo22 para paradas, vehiculo para policia, bomberos o cargadores), minutos (1–15 a pie, 1–5 en vehículo), ahorro (1–5 min), orden (acceso, mejora, tiempo) y base (zona censal del primer sitio para calcular el aporte marginal de un segundo). Vista puntos devuelve el inventario conectado y excluidos los puntos omitidos con motivo y distancia al eje. caminata estima 15 min por calles y acepta edad (ninos de 5 a 10, adultos de 20 a 59, mayores de 60 a 79, 80 para 80 o más), que cambia los metros por minuto; cobertura.alcance cuenta residentes de todas las edades con cada servicio a ese paso y al paso adulto. Con veredas=true, caminata suma tiempo por las veredas relevadas en mal estado (cobertura.recargo; el de las malas es un supuesto) y deja fuera las zonas con menos de la mitad del recorrido relevado (cobertura.residentesSinRelevar). En brechas, transporte, caminata e inversion se puede pasar zona (código censal), en tendencias el id de barrio. Sin filtros devuelve la cobertura y la vista inicial.`,
    annotations, inputSchema: { mapa: z.enum(heatKeys), edad: z.enum(ageKeys).optional(), veredas: z.boolean().optional(), franja: z.enum(["todo", "noche"]).optional(), vista: z.enum(["zonas", "paradas", "puntos", "excluidos"]).optional(), dia: z.enum(days).optional(), hora: z.number().int().min(0).max(23).optional(),
      base: z.string().regex(/^\d{10}$/).optional(), zona: z.string().regex(/^(?:\d{1,10}|\d{1,2}-\d{1,2}|\d{6}-\d{7}|\d{4}-\d{5}|\d{1,5}[A-Z]|[A-Z]\d{1,5})$/).optional(),
      modelo: z.enum(modelKeys).optional(), orden: z.enum(metricKeys).optional(),
      minutos: z.number().int().min(1).max(15).optional(), ahorro: z.number().int().min(1).max(5).optional(),
      meses: z.union([z.literal(3), z.literal(6), z.literal(12)]).optional(), servicio: z.enum(facilities).optional(),
      factores: z.array(z.enum(factors)).min(1).max(6).refine(a => new Set(a).size === a.length).optional(),
      radio: z.union([z.literal(400), z.literal(800), z.literal(1200)]).optional(),
      indicador: text.optional(), mes: month.optional(), anio: z.union([z.literal(2011), z.literal(2023)]).optional(), ...page },
  }, async ({ mapa, offset, limite, zona, ...filters }) => {
    if (inventoryView(filters) && (filters.base || filters.orden || filters.minutos || filters.ahorro))
      return failure("La vista de inventario solo admite servicio y modelo.");
    if (inventoryView(filters) ? mapa !== "inversion" || zona : mapa === "inversion" && filters.vista)
      return failure("La vista de inventario requiere inversion sin filtro de zona.");
    if (zona && !isSecurity(mapa) && !isLighting(mapa) && !isTraffic(mapa) && mapa !== "veredas" && mapa !== "tendencias" && heatFiles[mapa] !== "/data/urban.json") return failure("Zona incompatible con el mapa.");
    if (zona && !(mapa === "microzonas" ? /^\d{1,2}-\d{1,2}$/ : mapa === "alumbrado-100m" ? /^\d{6}-\d{7}$/ : mapa === "siniestros" || mapa === "multas" ? /^\d{4}-\d{5}$/ : mapa === "veredas" ? /^(?:\d{1,5}[A-Z]?|[A-Z]\d{1,5})$/ : /^\d+$/).test(zona))
      return failure("Usá el id de una fila del mapa para zona.");
    const allowed = {
      microzonas: ["indicador", "franja"], "alumbrado-100m": ["indicador"],
      arrebatos: ["franja"], "rapinas-peatones": ["franja"], "rapinas-motociclistas": ["franja"], homicidios: [], alumbrado: [],
      siniestros: ["indicador"], multas: ["indicador"], fallecidos: [], veredas: ["indicador"],
      tendencias: ["mes", "meses", "indicador"], transporte: ["dia", "hora"], brechas: ["dia", "hora", "factores"],
      caminata: ["edad", "veredas"], inversion: ["base", "servicio", "vista", "minutos", "ahorro", "orden", "modelo"], frecuencia: ["dia", "hora", "vista"], servicios: ["radio"], delitos: ["indicador", "mes"],
      poblacion: ["anio"], suelo: [], recoleccion: [], nocturno: ["dia"], lineas: ["radio"], reclamos: ["indicador", "mes"],
      cambio: [], salud: [], caif: [], educacion: [], paradas: [], espacios: [], reciclaje: [] } satisfies Record<HeatKey, string[]>;
    const keys: string[] = allowed[mapa];
    if (Object.keys(filters).some(key => !keys.includes(key))) return failure("Filtro incompatible con el mapa.");
    return heatPage(mapa, filters, offset, limite, zona);
  });

  server.registerTool("consultar_satelite", {
    description: "Imágenes satelitales de Uruguay por fecha: radar NISAR cada 12 días (sat-radar), fotos Sentinel-2 por mes (sat-foto), agua en superficie e inundaciones (sat-agua), humedad del suelo (sat-humedad), vegetación (sat-vegetacion), temperatura del suelo (sat-temperatura), pérdida de vegetación por año (sat-cambios) y luces de noche (sat-luces). Sin capa devuelve las capas, su significado, sus límites y sus fechas extremas. Con capa devuelve sus períodos, del más nuevo al más viejo, cada uno con las direcciones de las imágenes en la NASA: imagen es todo el país en un PNG y teselas es la plantilla para un mapa. Un período puede juntar varias fechas, que se dibujan en el orden dado, la última arriba. fecha deja el período que contiene ese día. mapa abre esa vista en Atlas. Son imágenes, no mediciones por lugar.",
    annotations, inputSchema: { capa: z.enum(satelliteKeys).optional(), fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ...page },
  }, async ({ capa, fecha, offset, limite }) => {
    if (fecha && !capa) return failure("Elegí una capa para buscar una fecha.");
    let data: Satellite;
    try { data = await readPublicData<Satellite>(satellitePath); }
    catch { return failure("La lista de imágenes satelitales todavía no está publicada."); }
    const metadata = { archivo: satellitePath, revisado: data.revisado, credito: satelliteCredit, coordenadas: "Imágenes en EPSG:4326 y teselas en EPSG:3857", limites: data.limites };
    const about = (layer: Satellite["capas"][number]) => {
      const { etiqueta, que, limites, escala, colores, satelite, metros, organismo, url } = satelliteInfo[layer.id];
      // The map changes some colors of NASA. Whoever opens the original image needs the ones it has.
      const original = (color: string) => { const from = colores?.find(([, to]) => to && hex(to) === color); return from ? hex(from[0]) : color; };
      const scale = escala && "clases" in escala ? { clases: escala.clases.map(([color, nombre]) => [original(color), nombre]) } : escala;
      return { capa: layer.id, nombre: etiqueta, que, limitaciones: limites, escala: scale ?? null, satelite, metrosPorPixel: metros, organismo, fuente: url, producto: layer.capa,
        desde: layer.periodos[0].desde, hasta: layer.periodos.at(-1)!.hasta, periodos: layer.periodos.length };
    };
    if (!capa) return result({ ...metadata, ...paginate(data.capas.map(about), offset, limite) });
    const layer = data.capas.find(({ id }) => id === capa);
    if (!layer) return failure("Esa capa no está en la edición publicada.");
    if (fecha && (fecha < layer.periodos[0].desde || fecha > layer.periodos.at(-1)!.hasta)) return failure(`Fecha fuera de cobertura: ${layer.periodos[0].desde} a ${layer.periodos.at(-1)!.hasta}.`);
    const rows = fecha ? [layer.periodos[periodAt(layer.periodos, fecha)]] : layer.periodos.toReversed();
    const { filas, ...rest } = paginate(rows, offset, limite);
    return result({ ...metadata, ...about(layer), ...rest, filas: filas.map(({ desde, hasta, cobertura, abierto, imagenes }) => ({ desde, hasta, coberturaPorcentaje: cobertura ?? null, enCurso: !!abierto,
      mapa: absoluteUrl(`/?mapa=${capa}&fecha=${hasta}`),
      imagenes: imagenes.map(([dia, limites]) => ({ fecha: dia, limites, imagen: pictureUrl(layer, dia, data.limites), teselas: tileTemplate(layer, dia) })) })) });
  });

  server.registerTool("consultar_humedad", {
    description: "Humedad del primer metro de suelo por departamento (NASA SMAP L4). Sin desde ni hasta compara la última semana con las mismas fechas de los otros años: clase, en cuántos años el suelo estuvo más húmedo, similar o más seco, diferencia con la mediana en milímetros de agua, cambio en cuatro semanas, valor de cada año y parte del departamento más seca que lo habitual. Con departamento agrega la curva de las últimas 53 semanas. Con desde o hasta, y un departamento, devuelve los valores por día en m³/m³. Es la estimación de un modelo y no una declaración de sequía. Con tan pocos años no permite hablar de probabilidades ni de cada cuánto ocurre.",
    annotations, inputSchema: { departamento: text.optional(), desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ...page },
  }, async ({ departamento, desde, hasta, offset, limite }) => {
    const byDay = !!desde || !!hasta;
    if (byDay && !departamento) return failure("Elegí un departamento para ver los valores por día.");
    let data: Moisture, daily: MoistureDaily | undefined;
    try {
      data = await readPublicData<Moisture>(moisturePath);
      if (byDay) daily = await readPublicData<MoistureDaily>(moistureDailyPath);
    } catch { return failure("La humedad del suelo todavía no está publicada."); }
    const rows = departamento ? data.departamentos.filter(({ id, nombre }) => id === departamento.toUpperCase() || normalizeName(nombre) === normalizeName(departamento)) : data.departamentos;
    if (!rows.length) return failure("Departamento desconocido.");
    const { departamentos, version, colores, ...about } = data;
    const metadata = { archivo: byDay ? moistureDailyPath : moisturePath, ...about, tablaDeColores: colores, limitaciones: moistureLimits };
    if (daily) {
      const filas = daily.fechas.flatMap((fecha, i) => (!desde || fecha >= desde) && (!hasta || fecha <= hasta) ? [{ fecha, valor: daily.valores[rows[0].id][i] }] : []);
      if (!filas.length) return failure(`Fechas fuera de cobertura: ${daily.fechas[0]} a ${daily.fechas.at(-1)}.`);
      return result({ ...metadata, departamento: rows[0].nombre, unidad: daily.unidad, ...paginate(filas, offset, limite) });
    }
    return result({ ...metadata, clases: Object.fromEntries(Object.entries(moistureInfo).map(([id, { nombre }]) => [id, nombre])), masSecosQueLoHabitual: departamentos.filter((row) => isDry(row.clase)).length,
      columnasCurva: ["semana que termina", "valor", "mínimo", "mediana", "máximo de los otros años"],
      ...paginate(rows.map(({ curva, ...row }) => ({ ...row, comparacion: countText(row), mapa: absoluteUrl(`/humedad?lugar=${row.id}`), ...(departamento && { curva }) })), offset, limite) });
  });

  server.registerTool("consultar_pais", {
    description: "Datos de todo Uruguay por departamento, seccional policial, localidad, barrio de Montevideo, zona censal, cuadro o área rural: denuncias, homicidios, población, hogares, minutos a pie hasta cada servicio, valor catastral del terreno, año de construcción y cantidad de lugares (escuelas, centros de salud, parques, supermercados y otros). También uso del suelo rural, ganado y tamaño de las explotaciones. Sin indicador devuelve los indicadores, sus divisiones, períodos y las capas de lugares. Con indicador devuelve las filas ordenadas de mayor a menor. division cuadro son cuadrados de 250 m con el valor del terreno y el año de construcción de los padrones urbanos, cada uno con su centro y su cantidad de padrones. division agro son las áreas del Censo General Agropecuario: cada explotación cuenta entera donde tiene su casco, y valor null quiere decir ninguna o hasta tres explotaciones. medida tasa divide por la población del Censo 2023; total devuelve el conteo. departamento deja solo las filas de ese departamento (RO o Rocha). zona acepta el código (RO, MO-01) o el nombre. Las ubicaciones se extraen con extraer_dataset y fuente pais-<capa>.",
    annotations, inputSchema: { indicador: text.optional(), division: z.enum(divisions).optional(), medida: z.enum(measures).optional(),
      periodo: z.string().regex(/^(?:12m|actual|\d{4})$/).optional(), departamento: text.optional(), zona: text.optional(), ...page },
  }, async ({ indicador, division, medida, periodo, departamento, zona, offset, limite }) => {
    const base = await readPublicData<National>(nationalPath);
    let data = division === "zona" || !indicador ? withZones(base, await readPublicData<NationalZones>(zonesPath)) : base;
    if (hasSquares(base) && (division === "cuadro" || !indicador)) data = withSquares(data, await readPublicData<NationalSquares>(squaresPath));
    const metadata = { archivo: division === "cuadro" ? squaresPath : nationalPath, actualizado: data.generatedAt, calidad: data.calidad };
    if (!indicador) {
      if (division || medida || periodo || departamento || zona) return failure("Elegí un indicador para usar los demás filtros.");
      return result({ ...metadata, temas: data.temas, lugares: data.lugares, ...paginate(data.indicadores.map(({ valores, ...item }) =>
        ({ ...item, divisiones: Object.keys(valores) })), offset, limite) });
    }
    const item = data.indicadores.find(({ id }) => id === indicador);
    if (!item) return failure("Indicador desconocido. Consultá consultar_pais sin filtros.");
    if (division && !item.valores[division]) return failure(`Ese indicador está por ${Object.keys(item.valores).join(", ")}.`);
    const place = departamento ? data.areas.departamento.find(({ id, nombre }) => id === departamento.toUpperCase() || normalizeName(nombre) === normalizeName(departamento)) : undefined;
    if (departamento && !place) return failure("Departamento desconocido.");
    if (medida === "tasa" && !item.por) return failure("Ese indicador no tiene tasa por habitante.");
    if (periodo && !item.periodos.some(({ id }) => id === periodo)) return failure("Período fuera de cobertura. Consultá consultar_pais sin filtros.");
    const { filas, ...view } = nationalView(data, { indicador, division, medida, periodo, departamento: place?.id });
    const records = zona ? filas.filter(({ id, nombre }) => id === zona.toUpperCase() || normalizeName(nombre) === normalizeName(zona)) : filas;
    if (zona && !records.length) return failure("Zona desconocida para esa división.");
    // Nobody counted the residents of a square.
    const rows = view.division === "cuadro" ? records.map(({ poblacion, ...row }) => row) : records;
    return result({ ...metadata, indicador: item.id, etiqueta: item.etiqueta, nota: item.nota, division: view.division, medida: view.medida, unidad: view.unidad,
      periodo: { ...view.periodo, nombre: periodName(view.periodo) }, periodos: item.periodos.map(({ id }) => id),
      fuente: data.fuentes.find(({ id }) => id === item.fuente), geografia: view.division === "zona" || view.division === "cuadro" ? `/data/pais/${view.division}s-<departamento>.geojson` : shapesPath(view.division), departamento: view.departamento,
      ...paginate<object>(rows, offset, limite) });
  });

  /** A department, town or neighborhood by its code or its name. A name shared by a department and a town means the department. */
  const findPlace = (data: National, value: string): AreaRef | undefined => {
    for (const division of placeDivisions) {
      const area = data.areas[division].find(({ id, nombre }) => (division !== "barrio" && id === value.toUpperCase()) || normalizeName(nombre) === normalizeName(value));
      if (area) return { division, id: area.id };
    }
  };

  server.registerTool("consultar_omnibus", {
    description: "Ómnibus directos desde un departamento, una localidad o un barrio de Montevideo. lugar acepta el código (SA, SA-120) o el nombre; para una localidad que se llama igual que su departamento usá el código. Sin destino devuelve cada destino interdepartamental con sus servicios por semana, y las líneas suburbanas que paran ahí. Con destino devuelve los horarios de ida y de vuelta, con empresa, días, parada y hora de salida y de llegada. No incluye las líneas del STM: para esas usá consultar_grafo.",
    annotations, inputSchema: { lugar: text, destino: text.optional(), ...page },
  }, async ({ lugar, destino, offset, limite }) => {
    const [data, network, catalog] = await Promise.all([readPublicData<National>(nationalPath), readPublicData<BusNetwork>(busesPath), loadCatalog()]);
    const place = findPlace(data, lugar);
    if (!place) return failure("Lugar desconocido. Usá el código o el nombre de un departamento, una localidad o un barrio de Montevideo.");
    const nameOf = (ref: AreaRef) => areaOf(data, ref)?.nombre ?? ref.id;
    const base = { archivo: busesPath, fuente: catalog.sources.find(({ id }) => id === "pais-omnibus"), lugar: { ...place, nombre: nameOf(place) },
      vigencia: { interdepartamental: [network.interdepartamental.desde, network.interdepartamental.hasta], suburbano: [network.suburbano.desde, network.suburbano.hasta] } };
    const ways = (place.division === "barrio" ? [] : destinations(network, place)).map((item) => ({ ...item, nombre: item.id === item.departamento ? nameOf({ division: "departamento", id: item.id }) : item.nombre }));
    if (destino) {
      const way = ways.find(({ id, nombre }) => id === destino.toUpperCase() || normalizeName(nombre) === normalizeName(destino));
      if (!way) return failure("No hay un ómnibus interdepartamental directo a ese destino. Consultá sin destino para ver los que hay.");
      const services = (["ida", "vuelta"] as const).flatMap((sentido) => way[sentido].map(({ empresa, dias, sale, llega }) => ({ sentido, empresa, dias: daysOf(dias),
        sale: { parada: sale.parada, hora: clock(sale.minuto) }, llega: { parada: llega.parada, hora: clock(llega.minuto) } })));
      return result({ ...base, destino: { id: way.id, nombre: way.nombre }, unidad: "servicios directos", ...paginate(services, offset, limite) });
    }
    return result({ ...base, unidad: "servicios por semana, sumando los dos sentidos", suburbanos: suburbanLines(network, place).map(({ linea, viajes }) => ({ codigo: linea.codigo, empresa: linea.empresa, nombre: linea.nombre, viajesPorDiaHabil: viajes })),
      ...paginate(ways.map(({ id, nombre, departamento, semana }) => ({ id, nombre, departamento, semana })), offset, limite) });
  });

  server.registerTool("consultar_accion_pais", {
    description: "Dónde falta algo en Uruguay. tema lejos devuelve cuántas personas viven a más de 30 minutos a pie de un servicio (escuelas, liceos, salud-asse, caif, utu, espacios-publicos, supermercados, farmacias, comisarias o reciclaje), por departamento o, con departamento, por localidad o barrio. tema agua devuelve las localidades con reclamos por roturas de agua en los últimos 12 meses y en cuántos de esos meses hubo. Para los reclamos que se repiten en Montevideo usá consultar_accion.",
    annotations, inputSchema: { tema: z.enum(["lejos", "agua"]), servicio: text.optional(), departamento: text.optional(), ...page },
  }, async ({ tema, servicio, departamento, offset, limite }) => {
    const [data, needs, catalog] = await Promise.all([readPublicData<National>(nationalPath), readPublicData<Needs>(needsPath), loadCatalog()]);
    const place = departamento ? data.areas.departamento.find(({ id, nombre }) => id === departamento.toUpperCase() || normalizeName(nombre) === normalizeName(departamento)) : undefined;
    if (departamento && !place) return failure("Departamento desconocido.");
    const base = { archivo: needsPath, fuente: catalog.sources.find(({ id }) => id === "pais-accion"), actualizado: data.generatedAt, tema, departamento: place?.id ?? null };
    const area = ({ id, nombre, departamento, poblacion }: National["areas"]["localidad"][number]) => ({ id, nombre, departamento, poblacion });
    if (tema === "agua") return servicio ? failure("El filtro servicio es solo para el tema lejos.")
      : result({ ...base, desde: needs.roturas.desde, hasta: needs.roturas.hasta, unidad: "reclamos por roturas y meses con al menos uno", ...paginate(breaks(data, needs, place?.id).map((row) => ({ ...area(row.area), reclamos: row.reclamos, meses: row.meses })), offset, limite) });
    if (!servicio || !needs.lejos.some(({ id }) => id === servicio)) return failure(`Elegí un servicio: ${needs.lejos.map(({ id }) => id).join(", ")}.`);
    return result({ ...base, servicio, minutos: needs.minutos, unidad: "personas del Censo 2023 a más de esos minutos a pie", ...paginate(farFrom(data, needs, servicio, place?.id).map((row) => ({ ...area(row.area), personas: row.personas })), offset, limite) });
  });

  server.registerTool("consultar_padron", {
    description: "Busca un padrón urbano o rural en todo Uruguay. El mismo número se repite en muchas localidades, así que devuelve una fila por cada una, con ubicación, superficie, valor catastral y año de construcción. Podés filtrar por departamento (código o nombre). El valor catastral sirve para impuestos y no es un precio de venta.",
    annotations, inputSchema: { padron: z.string().regex(/^\d{1,9}$/), departamento: text.optional(), ...page },
  }, async ({ padron, departamento, offset, limite }) => {
    const [manifest, { areas }] = await Promise.all([readPublicData<ParcelsManifest>("/data/pais/padrones.json"), readPublicData<National>(nationalPath)]);
    const place = departamento ? areas.departamento.find(({ id, nombre }) => id === departamento.toUpperCase() || normalizeName(nombre) === normalizeName(departamento)) : undefined;
    if (departamento && !place) return failure("Departamento desconocido.");
    let shard: Record<string, ParcelHit[]>;
    try {
      const response = await fetch(new URL(parcelShard(manifest, Number(padron)), siteUrl + "/"), { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error();
      shard = await response.json();
    } catch {
      return failure("El archivo de padrones no está disponible en este momento. No se interpreta como un padrón inexistente.");
    }
    const filas = parcelHits(shard, Number(padron)).filter(([id]) => !place || id === place.id).map((hit) => {
      const [id, loc, lon, lat] = hit;
      return { padron: Number(padron), departamento: areas.departamento.find((area) => area.id === id)!.nombre, localidad: loc ? localityName(manifest, id, loc) : null,
        tipo: loc ? "urbano" : "rural", coordenadas: [lon, lat], ...hitValues(manifest, hit), mapa: absoluteUrl(`/?mapa=valor-terreno&lugar=${id}&padron=${id}.${loc || "r"}.${Number(padron)}`) };
    });
    const { departamentos, localidades, ...metadata } = manifest;
    return result({ ...metadata, unidades: "terreno y edificado en m², ha en hectáreas, valores en pesos uruguayos, coordenadas EPSG:4326 (longitud, latitud)", ...paginate(filas, offset, limite) });
  });

  server.registerTool("extraer_dataset", {
    description: "Extrae registros públicos paginados de listar_fuentes. ev-chargers es el inventario UTE con filtro acceso (publico o taxis). stm-live devuelve buses recientes con filtro linea. ute-live devuelve el estado actual de los cargadores de autos eléctricos de todo el país según UTE, con filtros estado, conector, red, potencia_minima y cable (propio: hay que llevarlo). Con conector y estado libre, ese conector tiene que estar libre. stm-gtfs ofrece recorridos, paradas o lineas mediante tipo_gtfs; stm-horarios devuelve la hora prevista de cada pasada con parada y dia (lunes si se omite), y opcionalmente linea; solo con linea devuelve sus recorridos, paradas en orden y viajes; sin filtros, las paradas. stm-line-details devuelve variantes, paradas y salidas por hora semanal, stm-corridors las celdas y líneas que las atraviesan. Los tres admiten el filtro linea. Para Hechos usá hechos; para los Hechos de tránsito usá hechos-transito con tabla zonas (cuadrados de 500 m, predeterminada), barrios, esquinas u horas (día 0 es lunes); para catastro y plan-veredas podés pasar padron. plan-veredas trae metros (m² de vereda por reparar), metrosPropietario (los que paga el propietario) y lista, el PDF oficial con el importe de cada unidad; si faltan, la lista no los informa.",
    annotations, inputSchema: { fuente: text, padron: z.string().regex(/^\d{1,9}$/).optional(),
      acceso: z.enum(["publico", "taxis"]).optional(),
      estado: z.enum(chargerStates).optional(), conector: z.enum(connectorTypes).optional(),
      red: z.enum(Object.keys(chargerNetworks) as [ChargerNetwork, ...ChargerNetwork[]]).optional(),
      potencia_minima: z.union(powerFilters.map((step) => z.literal(step))).optional(), cable: z.enum(cableKinds).optional(),
      parada: z.string().regex(/^\d{1,8}$/).optional(), dia: z.enum(days).optional(),
      linea: text.optional(), tipo_gtfs: z.enum(["recorridos", "paradas", "lineas"]).optional().default("recorridos"),
      tabla: z.enum(trafficTables).optional(), ...page },
  }, async ({ fuente, padron, acceso, estado, conector, red, potencia_minima, cable, linea, parada, dia, tipo_gtfs, tabla, offset, limite }) => {
    if (acceso && fuente !== "ev-chargers") return failure("El filtro acceso corresponde a ev-chargers.");
    if ((estado || conector || red || potencia_minima || cable) && fuente !== chargerSourceId) return failure("Los filtros estado, conector, red, potencia_minima y cable corresponden a ute-live.");
    if ((parada || dia) && fuente !== "stm-horarios") return failure("Los filtros parada y dia corresponden a stm-horarios.");
    if (tabla && fuente !== "hechos-transito") return failure("El filtro tabla corresponde a hechos-transito.");
    const catalog = await loadCatalog();
    const heat = heatKeys.find(key => fuente === "calor-" + key);
    if (heat) return heatPage(heat, {}, offset, limite);
    const source = catalog.sources.find((item) => item.id === fuente);
    if (source && fuente === "hechos-transito") {
      const { zonas, barrios, esquinas, horas, fuentes, ...metadata } = await readPublicData<Traffic>(trafficPath);
      const table = tabla ?? "zonas";
      return result({ ...metadata, fuente: source, fuentes: catalog.sources.filter((item) => fuentes.includes(item.id)),
        archivo: trafficPath, tabla: table, coordenadas: "EPSG:4326 · longitud, latitud",
        unidad: { zonas: "multas y siniestros con lesionados por cuadrado, según periodos", barrios: "fallecidos, multas por velocidad y siniestros, según periodos",
          esquinas: "siniestros con lesionados, según periodos", horas: "siniestros y vehículos contados por los sensores en un día promedio; día 0 es lunes" }[table],
        ...paginate<object>({ zonas, barrios, esquinas, horas }[table], offset, limite) });
    }
    if (fuente === "hechos") {
      const { comparisons, ...metadata } = await readPublicData<Release>(factPath);
      return result({ ...metadata, ...paginate(comparisons, offset, Math.min(3, limite)), archivo: factPath,
        fuente: source, consulta: "consultar_hechos" });
    }
    if (source && fuente === "stm-live") {
      try {
        const data = await loadLiveBuses();
        const rows = data.features.filter((bus) => !linea || hasBusLine([bus.properties.line], linea));
        return result({ fuente: source, actualizado: data.fetchedAt, unidad: "buses",
          coordenadas: "EPSG:4326 · longitud, latitud", antiguedadMaximaSegundos: maxBusAgeMs / 1000,
          descartadosPorFormato: data.rejected, linea: linea ?? null, ...paginate(rows, offset, limite) });
      } catch {
        return failure("El servicio de buses en vivo no está disponible. No se interpreta como una flota vacía.");
      }
    }
    if (fuente === chargerSourceId) {
      try {
        const { actualizado, cargadores, descartados } = await loadLiveChargers();
        const rows = cargadores.filter((row) => (!estado || row.estado === estado && (estado !== "libre" || isFree(row, { conector, desde: potencia_minima, cable: cable === "incluido" }))) && (!red || row.red === red) && serves(row, { conector, desde: potencia_minima }) && (!cable || row.cable === cable));
        if ((conector || potencia_minima || cable) && cargadores.every((row) => !row.conectores)) return failure("UTE no informó conectores, potencia ni cable en este momento. Consultá sin esos filtros.");
        // The catalog names it from the first edition after a deployment.
        return result({ fuente: source ?? { id: chargerSourceId, publisher: "UTE", url: chargerSourceUrl, license: null }, actualizado, unidad: "estaciones de carga; estado es el de toda la estación; porConector es el de cada tipo de conector (parcial: alguno libre y otro en uso; null si no se sabe); grupos son los conectores que tiene el lugar, con cantidad, potencia en kW y si tienen cable (null si no se sabe), sin decir cuántos están libres: libre significa al menos uno de ese tipo; potencia son los kW de su mejor conector, redondeados hacia abajo a un tamaño habitual; cable propio significa que hay que llevarlo",
          coordenadas: "EPSG:4326 · longitud, latitud", redes: chargerNetworks, descartadosPorFormato: descartados,
          estado: estado ?? null, conector: conector ?? null, red: red ?? null, potenciaMinima: potencia_minima ?? null, cable: cable ?? null, mapa: absoluteUrl("/cargadores"), ...paginate(rows, offset, limite) });
      } catch {
        return failure("UTE no está informando el estado de los cargadores. No se interpreta como que no hay cargadores.");
      }
    }
    if (source && fuente === "stm-gtfs") {
      if (linea && tipo_gtfs === "paradas") return failure("El filtro linea está disponible para recorridos o lineas GTFS. El inventario de paradas GTFS no declara sus líneas.");
      try {
        const manifest = await readPublicData<{ compiledAt: string; sha256: string; feed: object; counts: object;
          routes: { id: string; line: string; name: string }[]; stops: object[] }>("/data/gtfs.json");
        const metadata = { fuente: source, compilado: manifest.compiledAt, vigencia: manifest.feed,
          sha256: manifest.sha256, conteos: manifest.counts, tipo: tipo_gtfs, linea: linea ?? null,
          naturaleza: "Oferta programada GTFS; no son posiciones ni arribos en vivo." };
        if (tipo_gtfs === "paradas") return result({ ...metadata, archivo: "/data/gtfs.json", ...paginate(manifest.stops, offset, limite) });
        if (tipo_gtfs === "lineas") return result({ ...metadata, archivo: "/data/gtfs.json",
          ...paginate(manifest.routes.filter((route) => !linea || hasBusLine([route.line], linea)), offset, limite) });
        const routes = await readPublicData<TransitRoutes>("/data/gtfs-routes.geojson");
        return result({ ...metadata, archivo: "/data/gtfs-routes.geojson",
          ...paginate(routes.features.filter((route) => !linea || hasBusLine(route.properties.lines, linea)), offset, Math.min(20, limite)) });
      } catch {
        return failure("El GTFS oficial aún no está disponible en este despliegue.");
      }
    }
    if (source?.file && fuente === "stm-horarios") {
      const { stops, lines, ...metadata } = await readPublicData<BusIndex>(busIndexPath);
      const label = linea && normalizeBusLine(linea);
      if (label && !lines.some(({ line }) => line === label)) return failure("Línea urbana desconocida en los horarios del STM.");
      const base = { ...metadata, fuente: source, linea: label ?? null };
      if (parada) {
        const stop = stops.find(([id]) => id === parada);
        if (!stop) return failure("Parada desconocida en los horarios del STM.");
        const day = dia ?? "lunes";
        const served = stop[4].filter(line => !label || line === label);
        const records = await Promise.all(served.map(line => readPublicData<BusLineTimes>(busLinePath(line))));
        const rows = records.flatMap(record => passesOn(record, parada, days.indexOf(day))).sort((a, b) => a.minute - b.minute)
          .map(({ line, variant, minute }) => ({ hora: clock(minute), linea: line, destino: variant.destination, variante: variant.id }));
        return result({ ...base, dia: day, unidad: "pasadas previstas en ese día calendario, hora de Uruguay",
          parada: { id: stop[0], nombre: stop[1], coordenadas: [stop[2], stop[3]], lineas: stop[4] },
          archivos: served.map(busLinePath), ...paginate(rows, offset, limite) });
      }
      if (dia) return failure("El filtro dia necesita una parada.");
      if (label) {
        const { variants } = await readPublicData<BusLineTimes>(busLinePath(label));
        return result({ ...base, archivo: busLinePath(label),
          formato: { trips: "[código de salida, índice en dayCodes, minuto de la primera pasada, posición de la primera parada en stops, índice en profiles]", profiles: "minutos entre paradas consecutivas" },
          ...paginate(variants, offset, 1) });
      }
      return result({ ...base, archivo: busIndexPath, coordenadas: "EPSG:4326 · longitud, latitud",
        ...paginate(stops.map(([id, nombre, lng, lat, lineas]) => ({ id, nombre, coordenadas: [lng, lat], lineas })), offset, limite) });
    }
    if (source?.file && fuente === "stm-line-details") {
      const { lines, ...metadata } = await readPublicData<TransitLineDetails>(source.file);
      const rows = lines.filter(record => !linea || hasBusLine([record.line], linea));
      return result({ ...metadata, fuente: source, archivo: source.file, linea: linea ?? null,
        unidad: "salidas programadas desde origen por hora local (168 posiciones, lunes 00:00 a domingo 23:00)",
        ...paginate(rows, offset, Math.min(5, limite)) });
    }
    if (source?.file && fuente === "stm-corridors") {
      const { features, ...metadata } = await readPublicData<TransitCorridors>(source.file);
      const rows = features.filter(feature => !linea || hasBusLine(feature.properties.lines, linea));
      return result({ ...metadata, fuente: source, archivo: source.file, linea: linea ?? null,
        unidad: "líneas distintas por celda", coordenadas: "EPSG:4326 · longitud, latitud",
        ...paginate(rows, offset, Math.min(50, limite)) });
    }
    if (!source?.file) return failure("Elegí un conjunto descargable del catálogo.");
    if (fuente === "accion") {
      const { cases, ...metadata } = await readPublicData<ActionData>(actionPath);
      return result({ ...metadata, fuente: source, archivo: actionPath, consulta: "consultar_accion",
        ...paginate(cases, offset, limite) });
    }
    if (fuente === "hechos-veredas") return result({ fuente: source, archivo: source.file, ...await readPublicData<SidewalkFacts>(source.file) });
    if (fuente === "plan-veredas") {
      const { features, ...metadata } = await readPublicData<SidewalkPlan>(source.file);
      const rows = padron ? features.filter((row) => row.properties.padron === String(Number(padron))) : features;
      return result({ ...metadata, fuente: source, archivo: source.file, padron: padron ?? null, unidad: "padrones de la lista oficial",
        coordenadas: "EPSG:4326 · longitud, latitud", ...paginate(rows, offset, Math.min(50, limite)) });
    }
    if (fuente === "profiles") return result({ fuente: source, archivo: source.file, consulta: "consultar_fichas" });
    if (["crime", "sur"].includes(fuente)) return failure("Usá consultar_serie para extraer los conteos de estos conjuntos.");
    if (source.file === satellitePath) return failure("Usá consultar_satelite para extraer las fechas y las imágenes de este conjunto.");
    if (fuente === "pais-padrones") return failure("Usá consultar_padron para buscar un padrón de todo el país.");
    if (fuente === "pais-montes") return result({ fuente: source, contornos: absoluteUrl("/data/pais/montes.pmtiles"), unidad: "hectáreas", nota: "Es lo que se vio en imágenes de satélite. No coincide con lo que las explotaciones declararon al censo, que está en consultar_pais con indicador bosque-plantado. Cada monte está en la tabla planted_forests_stands de consultar_base.", ...await readPublicData<object>(source.file) });
    if (fuente === "pais-horas") return result({ fuente: source, archivo: source.file, ...await readPublicData<object>(source.file) });
    if (fuente === "pais-omnibus") return failure("Usá consultar_omnibus para extraer servicios, horarios y líneas de este conjunto.");
    if (fuente === "pais-accion") return failure("Usá consultar_accion_pais para extraer los valores de este conjunto.");
    if (source.file === nationalPath || source.file === zonesPath || source.file === squaresPath) return failure("Usá consultar_pais para extraer los valores de este conjunto.");
    if (source.file.endsWith(".geojson")) {
      const data = await readPublicData<{ features: { properties: { kind?: string } }[] }>(source.file);
      const kind = acceso && (acceso === "publico" ? "Público" : "Uso exclusivo para taxis");
      const rows = kind ? data.features.filter((row) => row.properties.kind === kind) : data.features;
      return result({ fuente: source, archivo: source.file, coordenadas: "EPSG:4326 · longitud, latitud",
        ...(fuente === "microzonas" && { unidad: "microzonas de Montevideo" }),
        ...(fuente === "seccionales" && { unidad: "jurisdicciones policiales" }),
        ...(fuente === "urban-census" && { unidad: "personas por zona censal (population)" }),
        ...(fuente === "veredas" && { unidad: "veredas relevadas" }),
        ...(fuente === "urban-streets" && { unidad: "tramos viales" }),
        ...(fuente === "ev-chargers" && { acceso: acceso ?? null, unidad: "ubicaciones", potencia: "kW" }),
        ...paginate(rows, offset, Math.min(50, limite)) });
    }
    if (fuente.startsWith("census-")) {
      const data = await readPublicData<{ byYear: Record<string, Record<string, number>> }>(source.file);
      const graph = await loadGraph();
      const values = data.byYear[fuente.slice(-4)];
      const rows = graph.neighborhoods.map(({ id, name }) => ({ id, barrio: name, residentes: values[id] ?? null }));
      return result({ fuente: source, ...paginate(rows, offset, limite) });
    }
    if (fuente === "parcels" || fuente === "valuations") {
      const manifest = await readPublicData<ParcelManifest | ValuationManifest>(source.file);
      if (!padron) return result({ fuente: source, indice: manifest });
      const prefix = padron.slice(0, 2);
      const shardPath = manifest.prefixes.includes(prefix) ? `${manifest.lookupBase}${prefix}.json` : null;
      if ("period" in manifest) {
        const shard = shardPath ? await readPublicData<ValuationShard>(shardPath, false) : undefined;
        const values = shard?.period === manifest.period ? shard.values[padron] : undefined;
        return result({ fuente: source, padron, moneda: "UYU", valorFiscal: values ? { terreno: values[0], mejoras: values[1], total: values[2] } : null });
      }
      const shard = shardPath ? await readPublicData<Record<string, [number[], (number | null)[] | null]>>(shardPath, false) : undefined;
      const parcel = shard?.[padron];
      return result({ fuente: source, padron, limites: parcel?.[0] ?? null, areaTotal: parcel?.[1]?.[0] ?? null, areaCatastral: parcel?.[1]?.[1] ?? null, propiedadHorizontal: parcel?.[1]?.[2] ?? null });
    }
    return failure("Este conjunto ofrece una descarga en el catálogo.");
  });

  server.registerTool("consultar_grafo", {
    description: "Recorre barrios, paradas, líneas y datos urbanos. Sin argumentos devuelve los barrios y líneas disponibles. Con barrio o linea devuelve sus conexiones y las paradas que las respaldan.",
    annotations, inputSchema: { barrio: text.optional(), linea: text.optional() },
  }, async ({ barrio, linea }) => {
    if (barrio && linea) return failure("Elegí barrio o línea como centro de la consulta.");
    const graph = await loadGraph();
    const metadata = { archivo: "/data/graph.json", actualizado: graph.generatedAt,
      inventarios: graph.inventories, indicadores: graph.indicators };
    if (barrio) {
      const area = graph.neighborhoods.find((item) => item.id === barrio || normalizeName(item.name) === normalizeName(barrio));
      if (!area) return failure("Barrio desconocido.");
      return result({ ...metadata, barrio: area, lineas: routesAt(graph, area.id) });
    }
    if (linea) {
      const route = graph.routes.find((item) => item.id.toUpperCase() === linea.toUpperCase());
      if (!route) return failure("Línea STM desconocida.");
      const barrios = graph.neighborhoods.filter((area) => route.stops[area.id]).map((area) => ({ ...area, paradas: route.stops[area.id] }));
      return result({ ...metadata, linea: route.id, barrios });
    }
    return result({ ...metadata, barrios: graph.neighborhoods.map(({ id, name }) => ({ id, name })), lineas: graph.routes.map(({ id }) => id) });
  });

  return server;
}
