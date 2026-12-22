import type { HeatFilters, HeatView } from "./heatmaps";

export const reportKeys = ["arrebatos", "rapinas-peatones", "rapinas-motociclistas"] as const;
export const securityKeys = ["microzonas", ...reportKeys, "homicidios"] as const;
type ReportKey = typeof reportKeys[number];
type SecurityKey = typeof securityKeys[number];
export const isSecurity = (key: string): key is SecurityKey => securityKeys.some(k => k === key);
export const isReport = (key: string): key is ReportKey => reportKeys.some(k => k === key);

type Layer<T> = {
  desde: string; hasta: string; resourceUrl: string;
  filas: ({ id: string; nombre: string } & T)[];
};
type Reports = Record<ReportKey, { todo: number; noche: number }>;
const timeCoverage = { franjas: { todo: "00:00–23:59", noche: "22:00–04:59" }, zonaHoraria: "America/Montevideo" };

export type Security = {
  generatedAt: string;
  mapas: Record<ReportKey, Layer<{ todo: number; noche: number }> & { indicador: string }> & {
    microzonas: Layer<{ barrio: string; seccionales: string[]; superficieKm2: number; denuncias: Reports }>
      & { minimoM2: number; sinPoligono: Reports };
    homicidios: Layer<{ valor: number } | { valor: null; rango: [1, 4] }> & { sha256: string };
  };
};

const descriptions = {
  arrebatos: "Hurtos clasificados como arrebatos a personas que iban a pie.",
  "rapinas-peatones": "Rapiñas en las que la víctima iba a pie.",
  "rapinas-motociclistas": "Rapiñas en las que la víctima iba en moto.",
};

function microzoneView(snapshot: Security, query: HeatFilters): HeatView {
  const { desde, hasta, resourceUrl, minimoM2, sinPoligono, filas } = snapshot.mapas.microzonas;
  const indicador = query.indicador ?? "todos", franja = query.franja ?? "todo";
  if (indicador !== "todos" && !isReport(indicador)) throw new Error("Tipo de denuncia inválido");
  const total = (counts: Reports) => indicador === "todos"
    ? reportKeys.reduce((n, k) => n + counts[k][franja], 0) : counts[indicador][franja];
  const rows = filas.map(({ denuncias, ...area }) => ({ ...area, valor: total(denuncias) }));
  const mapped = rows.reduce((n, r) => n + r.valor, 0), skipped = total(sinPoligono);
  const category = indicador === "todos" ? "Arrebatos a transeúntes y rapiñas a transeúntes o motociclistas." : descriptions[indicador];
  return {
    fecha: desde + " a " + hasta, filtros: { indicador, franja },
    unidad: franja === "noche" ? "denuncias de noche" : "denuncias por microzona",
    cortes: indicador === "todos" ? (franja === "noche" ? [0, 1, 5, 15, 30, 50, 80] : [0, 1, 25, 75, 150, 250, 400])
      : (franja === "noche" ? [0, 1, 3, 5, 10, 20, 40] : [0, 1, 10, 25, 50, 100, 200]),
    cobertura: { desde, hasta, resourceUrl, generatedAt: snapshot.generatedAt, minimoM2,
      indicadores: ["todos", ...reportKeys], ...timeCoverage, conPoligono: mapped, sinPoligono: skipped, jurisdiccionExcluida: "Prefectura" },
    detalle: category + " Incluye tentativas. Cruzamos barrio y seccional y unimos las zonas de menos de 5 ha a otra del mismo barrio. Los límites son aproximados. No conocemos la esquina del hecho. " +
      mapped.toLocaleString("es-UY") + " denuncias ubicadas y " + skipped.toLocaleString("es-UY") + " de Prefectura sin polígono.",
    filas: rows,
  };
}

export function securityView(key: SecurityKey, snapshot: Security, query: HeatFilters): HeatView {
  if (key === "microzonas") return microzoneView(snapshot, query);
  const { mapas, generatedAt } = snapshot;
  const { desde, hasta, resourceUrl } = mapas[key];
  const fecha = desde + " a " + hasta;
  const coverage = { desde, hasta, generatedAt, resourceUrl };
  if (key === "homicidios") return {
    fecha, filtros: {}, unidad: "víctimas de homicidio", cortes: [0, 1, 5, 10, 15, 20, 30],
    cobertura: { ...coverage, sha256: mapas[key].sha256, reserva: [1, 4] },
    detalle: "Víctimas de homicidios dolosos consumados según la seccional registrada. Agrupamos de 1 a 4 víctimas para proteger su privacidad. Los límites de 2024 pueden haber cambiado.",
    filas: mapas[key].filas,
  };
  const franja = query.franja ?? "todo";
  return {
    fecha, filtros: { franja }, unidad: franja === "noche" ? "denuncias de noche" : "denuncias",
    cobertura: { ...coverage, indicador: mapas[key].indicador, ...timeCoverage },
    cortes: franja === "noche" ? [0, 1, 5, 10, 20, 35, 50] : [0, 1, 25, 50, 100, 150, 250],
    detalle: descriptions[key] + " Contamos las denuncias por barrio y hora del hecho, incluidas las tentativas. La noche abarca de 22:00 a 04:59. Los totales no miden el riesgo individual.",
    filas: mapas[key].filas.map(row => ({ id: row.id, nombre: row.nombre, valor: row[franja] })),
  };
}
