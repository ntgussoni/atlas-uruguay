import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Dataset } from "./data";
import { normalizeName } from "./data";
import { routesAt } from "./explorer";
import type { ParcelManifest, ValuationManifest, ValuationShard } from "./parcels";
import { loadCatalog, loadGraph, readPublicData } from "./public-data";
import { localizeDataset } from "./spanish";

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

export function createAtlasMcp() {
  const server = new McpServer({ name: "atlas-uruguay", version: "1.0.0" }, {
    instructions: "Datos abiertos de Montevideo. Usá listar_fuentes y listar_indicadores para identificar los datos. Citá la fuente y el período de cada cifra. Las conexiones del grafo describen inventarios y registros públicos por barrio.",
  });

  server.registerTool("listar_fuentes", {
    description: "Devuelve el catálogo completo, con organismo, período, licencia y enlaces a los archivos públicos.", annotations,
  }, async () => result(await loadCatalog()));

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

  server.registerTool("extraer_dataset", {
    description: "Extrae hasta 100 filas de un conjunto espacial, censal, de Hechos o catastral. Usá el identificador de listar_fuentes. Para Hechos usá hechos. Para padrones o avalúos podés pasar el número de padrón.",
    annotations, inputSchema: { fuente: text, padron: z.string().regex(/^\d{1,9}$/).optional(), ...page },
  }, async ({ fuente, padron, offset, limite }) => {
    const catalog = await loadCatalog();
    if (fuente === "hechos") {
      const { comparisons, ...metadata } = await readPublicData<{ comparisons: object[] }>("/data/facts.json");
      return result({ ...metadata, ...paginate(comparisons, offset, Math.min(3, limite)), archivo: "/data/facts.json" });
    }
    const source = catalog.sources.find((item) => item.id === fuente);
    if (!source?.file) return failure("Elegí un conjunto descargable del catálogo.");
    if (["crime", "sur"].includes(fuente)) return failure("Usá consultar_serie para extraer los conteos de estos conjuntos.");
    if (source.file.endsWith(".geojson")) {
      const data = await readPublicData<{ features: object[] }>(source.file);
      return result({ fuente: source, ...paginate(data.features, offset, Math.min(50, limite)) });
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
