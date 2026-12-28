"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, ArrowRight, BusFront, ChevronLeft, ChevronRight, MapPin, Network } from "lucide-react";
import { formatCount } from "@/lib/data";
import { busesUrl } from "@/lib/explorar";
import { compareNames, routesAt, type AtlasGraph } from "@/lib/explorer";
import styles from "./graph-explorer.module.css";

type Center = { kind: "area" | "line"; id: string };
type Branch = {
  id: string;
  label: string;
  kind: "stops" | "asset" | "report" | "neighborhood";
  value: number;
  source: string;
  description: string;
  stops?: string[];
};

const PAGE_SIZE = 8;
const branchKinds = { stops: "Transporte", asset: "Inventario", report: "Registros mensuales", neighborhood: "Barrio" };

/** What connects the neighborhoods and bus lines of Montevideo. The explorer opens it over the map. */
export default function GraphExplorer({ barrio, linea, onChange }: { barrio?: string; linea?: string; onChange: (center: Center) => void }) {
  const [graph, setGraph] = useState<AtlasGraph>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/data/graph.json", { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(setGraph).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  if (failed) return <p role="alert" className="form-error">No se pudieron cargar las conexiones.</p>;
  if (!graph) return <p role="status" className="facts-loading">Cargando conexiones…</p>;
  const area = graph.neighborhoods.find((item) => item.id === barrio) ?? graph.neighborhoods.find((item) => item.name === "Centro") ?? graph.neighborhoods[0];
  return <Graph graph={graph} onChange={onChange} initial={graph.routes.some((route) => route.id === linea) ? { kind: "line", id: linea! } : { kind: "area", id: area.id }} />;
}

function Graph({ graph, initial, onChange }: { graph: AtlasGraph; initial: Center; onChange: (center: Center) => void }) {
  const [center, setCenter] = useState(initial);
  const [active, setActive] = useState<string>();
  const [page, setPage] = useState(0);
  const inArea = center.kind === "area";
  const areas = [...graph.neighborhoods].sort((a, b) => compareNames(a.name, b.name));
  const lines = [...graph.routes].sort((a, b) => compareNames(a.id, b.id));
  const area = inArea ? areas.find((item) => item.id === center.id) : undefined;
  const line = inArea ? undefined : lines.find((item) => item.id === center.id);
  const areaRoutes = inArea ? routesAt(graph, center.id).sort((a, b) => compareNames(a.id, b.id)) : [];
  const stmDate = graph.inventories.find((item) => item.id === "bus-stops")?.date;

  const branches: Branch[] = inArea && area ? [
    ...graph.inventories.map((item): Branch => ({
      id: item.id, label: item.label, source: item.id, kind: item.id === "bus-stops" ? "stops" : "asset",
      value: area.assets[item.id], description: `Puntos del inventario dentro de ${area.name}. Fecha de referencia: ${item.date}.`,
    })),
    ...graph.indicators.map((item): Branch => ({
      id: item.id, label: item.label, source: item.source, kind: "report", value: area.reports[item.id],
      description: `Total de ${item.periods.length} meses con cobertura, desde ${item.periods[0]} hasta ${item.periods.at(-1)}.`,
    })),
  ] : areas.flatMap((item): Branch[] => {
    const stops = line?.stops[item.id];
    return stops ? [{ id: item.id, label: item.name, source: "bus-stops", kind: "neighborhood",
      value: stops.length, stops, description: `Paradas de la línea ${center.id} dentro de ${item.name}, según el inventario del ${stmDate}.` }] : [];
  }).sort((a, b) => b.value - a.value || compareNames(a.label, b.label));

  const visible = branches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected = visible.find((branch) => branch.id === active) ?? visible.find((branch) => branch.kind === "stops") ?? visible[0];
  // The graph opens over the map, which only reads the address when the page loads.
  const mapHref = inArea ? `/?area=${center.id}` : busesUrl({ recorrido: center.id });

  function choose(kind: Center["kind"], id: string) {
    setCenter({ kind, id });
    setActive(undefined);
    setPage(0);
    onChange({ kind, id });
  }

  return (
    <div>
      <div className="explorer-main">
        <div className="explorer-intro">
          <div className="explorer-mark"><Network size={23} /></div>
          <h2>Grafo de Montevideo</h2>
          <p>Elegí un barrio o una línea de ómnibus y seguí sus conexiones con los datos de la ciudad.</p>
        </div>

        <section className={styles.workspace} aria-label="Explorar conexiones">
          <div className={styles.toolbar}>
            <div className={styles.modes} role="group" aria-label="Tipo de nodo central">
              <button type="button" aria-pressed={inArea} onClick={() => { if (!inArea) choose("area", branches[0]?.id ?? areas[0].id); }}><MapPin size={16} /> Barrio</button>
              <button type="button" aria-pressed={!inArea} onClick={() => { if (inArea) choose("line", areaRoutes[0]?.id ?? lines[0].id); }}><BusFront size={16} /> Línea STM</button>
            </div>
            <label className={styles.select}>
              <span>{inArea ? "Barrio" : "Línea"}</span>
              <select value={center.id} onChange={(event) => choose(center.kind, event.target.value)}>
                {inArea ? areas.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)
                  : lines.map((item) => <option value={item.id} key={item.id}>{item.id}</option>)}
              </select>
            </label>
            <a className="explorer-link" href="/data/graph.json" download><ArrowDownToLine size={16} /> Grafo JSON</a>
          </div>

          <div className={styles.body}>
            <div className={styles.canvas}>
              <div className={styles.diagram} aria-label="Nodos conectados">
                <div className={styles.root}>
                  {inArea ? <MapPin size={21} /> : <BusFront size={21} />}
                  <span>{inArea ? "Barrio" : "Línea STM"}</span>
                  <strong>{inArea ? area?.name : center.id}</strong>
                </div>
                <ul className={styles.branches}>
                  {visible.map((branch) => (
                    <li key={branch.id}>
                      <button type="button" aria-pressed={branch.id === selected?.id} onClick={() => setActive(branch.id)}>
                        <span><small>{branchKinds[branch.kind]}</small><b>{branch.label}</b></span>
                        <strong>{formatCount(branch.value)}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              {branches.length > PAGE_SIZE && (
                <div className={styles.pages}>
                  <button type="button" aria-label="Conexiones anteriores" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={17} /></button>
                  <span>{page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, branches.length)} de {branches.length} {inArea ? "conexiones" : "barrios"}</span>
                  <button type="button" aria-label="Conexiones siguientes" disabled={(page + 1) * PAGE_SIZE >= branches.length} onClick={() => setPage(page + 1)}><ChevronRight size={17} /></button>
                </div>
              )}
            </div>

            {selected && (
              <aside className={styles.detail} aria-label="Evidencia de la conexión" aria-live="polite">
                <span className={styles.detailKind}>{branchKinds[selected.kind]}</span>
                <h2>{selected.label}</h2>
                <p>{selected.description}</p>

                {selected.kind === "stops" && (
                  <div className={styles.routes}>
                    <h3>{areaRoutes.length} líneas del STM</h3>
                    {areaRoutes.length ? <ul>{areaRoutes.map((route) => (
                      <li key={route.id}>
                        <button type="button" onClick={() => choose("line", route.id)} aria-label={`Explorar línea ${route.id}, ${route.stops.length} paradas en el barrio`}>{route.id}</button>
                      </li>
                    ))}</ul> : <p>El inventario no tiene líneas vinculadas en este barrio.</p>}
                  </div>
                )}

                {selected.stops && (
                  <div className={styles.routes}>
                    <h3>Paradas vinculadas</h3>
                    <ul>{selected.stops.map((stop) => <li key={stop}><a href={busesUrl({ parada: stop })}>{stop}</a></li>)}</ul>
                    <button className="explorer-link" type="button" onClick={() => choose("area", selected.id)}>Explorar barrio <ArrowRight size={15} /></button>
                  </div>
                )}

                <div className={styles.evidence}>
                  <Link className="explorer-link" href={`/fuentes#${selected.source}`}>Ver fuente <ArrowRight size={15} /></Link>
                  <a className="explorer-link" href={mapHref}>Ver en el mapa <ArrowRight size={15} /></a>
                  <Link className="explorer-link" href={`/barrios/${inArea ? center.id : selected.id}`}>Ver ficha del barrio <ArrowRight size={15} /></Link>
                </div>
              </aside>
            )}
          </div>
        </section>

        <details className={styles.method}>
          <summary>Cómo se construyó el grafo</summary>
          <p>Atlas asigna cada punto al barrio que lo contiene según los límites publicados en el mapa. Los puntos fuera del área o sobre un límite compartido quedan sin asignar. Una línea se vincula a un barrio cuando tiene allí una parada en el inventario oficial del STM.</p>
          <p>Los reclamos y delitos vienen de series por barrio y mes. Cada nodo muestra su propio período. Las conexiones indican pertenencia geográfica o presencia en el inventario.</p>
          <ul>{graph.inventories.map((item) => <li key={item.id}>{item.label}: {formatCount(item.count - item.unmatched)} de {formatCount(item.count)} puntos asignados.</li>)}</ul>
        </details>
      </div>
    </div>
  );
}
