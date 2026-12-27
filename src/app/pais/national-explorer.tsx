"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowRight, CircleHelp, List, Map as MapIcon, X } from "lucide-react";
import DatasetIcon from "@/components/dataset-icon";
import { normalizeName } from "@/lib/data";
import { classOf, divisionNames, divisions, measures, minResidents, nationalPath, nationalView, neighborhoodUrl, periodName,
  type Division, type National, type NationalFilters, type NationalPlaces, type NationalRow, type NationalShapes, type NationalView } from "@/lib/pais";
import NationalMap, { rampColor, type VisiblePlaces } from "./national-map";
import styles from "./pais.module.css";

const whole = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("es-UY", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Rates and shares keep one decimal. Counts have none. */
function formatter({ decimales }: NationalView) {
  return (value: number | null) => value === null ? "Sin dato" : (decimales ? decimal : whole).format(value);
}

async function load<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(path);
  return response.json();
}

/** Keeps only the filters that exist in the published data. */
function filtersFromUrl(raw: Record<string, string>, data: National): NationalFilters {
  const indicator = data.indicadores.find((item) => item.id === raw.indicador) ?? data.indicadores[0];
  return { indicador: indicator.id, division: divisions.find((id) => id === raw.division), medida: measures.find((id) => id === raw.medida),
    periodo: indicator.periodos.find((item) => item.id === raw.periodo)?.id };
}

function Legend({ view, format }: { view: NationalView; format: (value: number | null) => string }) {
  const missing = view.filas.filter((row) => row.valor === null).length;
  const { cortes } = view;
  const label = (from: number, i: number) => i === cortes.length - 1 ? `${format(from)} o más`
    : from === 0 && !view.filas.some((row) => row.valor && classOf(view, row.valor) === 0) ? "0" : `${format(from)} a ${format(cortes[i + 1])}`;
  return <div className={styles.legend}>
    <strong>{view.indicador.etiqueta}</strong>
    <span>{view.unidad} · {periodName(view.periodo)}</span>
    <ol>{cortes.map((from, i) => <li key={from}>
      <i style={{ background: rampColor(i, cortes.length) }} />{label(from, i)}
    </li>)}
    {missing > 0 && <li><i className={styles.noData} />{view.medida === "tasa" ? `Menos de ${minResidents} habitantes` : "Sin dato"}</li>}</ol>
  </div>;
}

function Detail({ data, view, row, format, onClose, onDivide }: {
  data: National; view: NationalView; row: NationalRow; format: (value: number | null) => string; onClose: () => void; onDivide: () => void;
}) {
  const { indicador, division, medida } = view;
  const index = data.areas[division].findIndex((area) => area.id === row.id);
  const ranked = view.filas.filter((item) => item.puesto !== null).length;
  const history = indicador.periodos.filter((item) => /^\d{4}$/.test(item.id)).slice(0, 5);
  return <section className={styles.info} aria-label="Zona seleccionada" aria-live="polite">
    <button aria-label="Cerrar detalle" onClick={onClose}><X size={17} /></button>
    <h2>{row.nombre}</h2>
    <small>{indicador.etiqueta} · {periodName(view.periodo)}</small>
    <p className={styles.value}><strong>{format(row.valor)}</strong> {row.valor !== null && view.unidad}</p>
    {row.puesto && <p>Puesto {row.puesto} de {ranked} {divisionNames[division].plural}, de mayor a menor.</p>}
    {row.valor === null && row.total !== null && <p>No calculamos la tasa porque viven menos de {minResidents} personas.</p>}
    <dl>
      {medida === "tasa" && row.total !== null && <div><dt>Total</dt><dd>{whole.format(row.total)} {indicador.unidad}</dd></div>}
      {indicador.id !== "poblacion" && <div><dt>Población en 2023</dt><dd>{division === "seccional" && "≈ "}{whole.format(row.poblacion)}</dd></div>}
    </dl>
    {history.length > 1 && <table>
      <caption>Total de {indicador.unidad} por año</caption>
      <tbody>{history.map((item) => <tr key={item.id}><th scope="row">{item.id}</th><td>{whole.format(indicador.valores[division]![item.id][index] ?? 0)}</td></tr>)}</tbody>
    </table>}
    {division === "departamento" && indicador.valores.seccional && <button className={styles.action} onClick={onDivide}>Ver por seccional <ArrowRight size={15} /></button>}
    {row.departamento === "MO" && <Link className={styles.action} href={neighborhoodUrl(view)}>Ver los barrios de Montevideo <ArrowRight size={15} /></Link>}
  </section>;
}

function Records({ view, format, choose }: { view: NationalView; format: (value: number | null) => string; choose: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const rows = view.filas.filter((row) => normalizeName(row.nombre).includes(normalizeName(query)));
  return <section className={styles.records}>
    <input aria-label="Buscar en la lista" placeholder="Buscar departamento o seccional" value={query} onChange={(event) => setQuery(event.target.value)} />
    <p>{rows.length} {divisionNames[view.division].plural} · {view.indicador.etiqueta}, {view.unidad} · {periodName(view.periodo)}</p>
    <ol>{rows.map((row) => <li key={row.id}><button onClick={() => choose(row.id)}>
      <span>{row.puesto ?? "–"}</span>{row.nombre}<b>{format(row.valor)}</b>
    </button></li>)}</ol>
  </section>;
}

export default function NationalExplorer({ initial }: { initial: Record<string, string> }) {
  const [data, setData] = useState<National>();
  const [shapes, setShapes] = useState<Partial<Record<Division, NationalShapes>>>({});
  const [filters, setFilters] = useState<NationalFilters>();
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(initial.zona ?? null);
  const [shown, setShown] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<Record<string, NationalPlaces>>({});
  const [placeError, setPlaceError] = useState(false);
  const [list, setList] = useState(false);
  const requested = useRef(new Set<string>());

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([load<National>(nationalPath, controller.signal), load<NationalShapes>(divisionNames.departamento.archivo, controller.signal)])
      .then(([national, departamento]) => {
        setData(national);
        setShapes((state) => ({ ...state, departamento }));
        setFilters(filtersFromUrl(initial, national));
        setShown((initial.lugares ?? "").split(",").filter((id) => national.lugares.some((layer) => layer.id === id)));
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [initial]);

  const view = useMemo(() => data && filters && nationalView(data, filters), [data, filters]);
  const format = useMemo(() => view ? formatter(view) : String, [view]);
  const division = view?.division;
  useEffect(() => {
    if (!division || shapes[division] || requested.current.has(division)) return;
    requested.current.add(division);
    load<NationalShapes>(divisionNames[division].archivo).then((value) => setShapes((state) => ({ ...state, [division]: value }))).catch(() => setFailed(true));
  }, [division, shapes]);

  const indicator = view?.indicador;
  // Coloring by a kind of place also shows where each one is.
  const visible = useMemo(() => {
    const own = indicator?.tema === "lugares" ? indicator.id.replace("lugares-", "") : null;
    return own && !shown.includes(own) ? [own, ...shown] : shown;
  }, [indicator, shown]);
  useEffect(() => {
    for (const id of visible) {
      const layer = data?.lugares.find((item) => item.id === id);
      if (!layer || requested.current.has(layer.archivo)) continue;
      requested.current.add(layer.archivo);
      load<NationalPlaces>(layer.archivo).then((value) => setLoaded((state) => ({ ...state, [id]: value })))
        .catch(() => { requested.current.delete(layer.archivo); setPlaceError(true); });
    }
  }, [data, visible]);
  const places = useMemo<VisiblePlaces[]>(() => visible.flatMap((id) => {
    const layer = data?.lugares.find((item) => item.id === id);
    return layer && loaded[id] ? [{ layer, data: loaded[id] }] : [];
  }), [data, visible, loaded]);

  const row = view?.filas.find((item) => item.id === selected);
  useEffect(() => {
    if (!view) return;
    const params = new URLSearchParams({ indicador: view.indicador.id, division: view.division, medida: view.medida, periodo: view.periodo.id });
    if (row) params.set("zona", row.id);
    if (shown.length) params.set("lugares", shown.join(","));
    window.history.replaceState(null, "", `/pais?${params}`);
  }, [view, row, shown]);

  const select = useCallback((id: string | null) => setSelected(id), []);
  function change(patch: NationalFilters) {
    setFilters((state) => ({ ...state, ...patch }));
  }
  function choose(id: string) {
    const next = data!.indicadores.find((item) => item.id === id)!;
    // The same year stays selected when the new series has it.
    change({ indicador: id, periodo: next.periodos.some((item) => item.id === filters?.periodo) ? filters?.periodo : undefined });
  }

  if (failed) return <main className={styles.loading} role="alert">No se pudieron cargar los datos. <button onClick={() => location.reload()}>Reintentar</button></main>;
  if (!data || !view || !filters) return <main className={styles.loading} role="status"><span className="loader" /> Cargando datos de todo el país…</main>;

  const themeItems = data.indicadores.filter((item) => item.tema === view.indicador.tema);
  const source = data.fuentes.find((item) => item.id === view.indicador.fuente)!;
  const groups = [...new Set(data.lugares.map((layer) => layer.grupo))];
  const shape = shapes[view.division];
  const sums = view.indicador.id === "densidad" || view.indicador.unidad.startsWith("%") ? null : view.filas.reduce((sum, item) => sum + (item.total ?? 0), 0);
  const ownLayer = view.indicador.tema === "lugares" ? data.lugares.find((layer) => `lugares-${layer.id}` === view.indicador.id) : undefined;
  const outside = ownLayer ? ownLayer[view.division === "departamento" ? "sinDepartamento" : "sinSeccional"] : 0;

  return <main className={styles.workspace}>
    <aside className={styles.panel}>
      <h1>Todo el país</h1>
      <div className={styles.themes} role="group" aria-label="Tema">
        {Object.entries(data.temas).map(([id, label]) => <button key={id} aria-pressed={id === view.indicador.tema}
          onClick={() => { if (id !== view.indicador.tema) choose(data.indicadores.find((item) => item.tema === id)!.id); }}>{label}</button>)}
      </div>
      <label className={styles.field}><span>Dato</span>
        <select value={view.indicador.id} onChange={(event) => choose(event.target.value)}>
          {themeItems.map((item) => <option key={item.id} value={item.id}>{item.etiqueta}</option>)}
        </select>
      </label>
      <Legend view={view} format={format} />
      <div className={styles.about}>
        {view.indicador.nota && <p>{view.indicador.nota}</p>}
        {sums !== null && <p>{whole.format(sums)} {view.indicador.unidad} en el mapa.{outside > 0 && ` Otros ${whole.format(outside)} no caen dentro de ningún límite y no se cuentan.`}
          {!!ownLayer?.sinUbicacion && ` Sin ubicación válida en la fuente: ${whole.format(ownLayer.sinUbicacion)}.`}</p>}
        {view.medida === "tasa" && <p>La tasa usa la población del Censo 2023 en todos los años. Sube en los centros y balnearios, porque ahí pasa mucha gente que no vive en la zona.</p>}
        {view.division === "seccional" && <p>La población de cada seccional es aproximada: sumamos las zonas del censo que caen en ella.
          {view.indicador.fuente === "crime-reports" && ` El ${decimal.format(data.calidad.denunciasSinSeccional)} % de las denuncias no se puede ubicar en una seccional y no aparece acá.`}</p>}
        <p className={styles.links}>
          <a href={source.url} target="_blank" rel="noreferrer"><CircleHelp size={15} /> {source.organismo}</a>
          <a href={nationalPath} download><ArrowDownToLine size={15} /> Descargar datos</a>
        </p>
      </div>
      <details className={styles.places}>
        <summary>Mostrar lugares en el mapa {shown.length > 0 && <b>{shown.length}</b>}</summary>
        {groups.map((group) => <fieldset key={group}><legend>{group}</legend>
          {data.lugares.filter((layer) => layer.grupo === group).map((layer) => <label key={layer.id}>
            <input type="checkbox" checked={visible.includes(layer.id)} disabled={layer.id === ownLayer?.id}
              onChange={() => { setPlaceError(false); setShown((ids) => ids.includes(layer.id) ? ids.filter((id) => id !== layer.id) : [...ids, layer.id]); }} />
            <DatasetIcon name={layer.icono} color={layer.color} /><span>{layer.etiqueta}</span><small>{whole.format(layer.total)}</small>
          </label>)}
        </fieldset>)}
      </details>
      {placeError && <p className={styles.error} role="alert">No se pudieron cargar algunos lugares. Volvé a marcarlos para reintentar.</p>}
    </aside>
    <div className={styles.stage}>
      <section className={styles.canvas} aria-label={`${view.indicador.etiqueta} en Uruguay`}>
        {shape && shapes.departamento ? <NationalMap shapes={shape} departments={shapes.departamento} view={view} places={places} selected={row?.id ?? null} onSelect={select} format={format} />
          : <div className={styles.message} role="status">Cargando límites…</div>}
        <button className={styles.toggle} onClick={() => setList(!list)}>{list ? <><MapIcon size={16} /> Mapa</> : <><List size={16} /> Lista</>}</button>
        {list && <Records key={`${view.indicador.id}-${view.division}`} view={view} format={format} choose={(id) => { setSelected(id); setList(false); }} />}
        {row && !list && <Detail data={data} view={view} row={row} format={format} onClose={() => setSelected(null)}
          onDivide={() => change({ division: "seccional" })} />}
      </section>
      <div className={styles.controls}>
        <div role="group" aria-label="Dividir por">
          <button aria-pressed={view.division === "departamento"} onClick={() => change({ division: "departamento" })}>Departamentos</button>
          <button aria-pressed={view.division === "seccional"} disabled={!view.indicador.valores.seccional}
            title={view.indicador.valores.seccional ? undefined : "Este dato solo está por departamento"} onClick={() => change({ division: "seccional" })}>Seccionales</button>
        </div>
        {view.indicador.por && <div role="group" aria-label="Medida">
          <button aria-pressed={view.medida === "tasa"} onClick={() => change({ medida: "tasa" })}>Cada {whole.format(view.indicador.por)} hab.</button>
          <button aria-pressed={view.medida === "total"} onClick={() => change({ medida: "total" })}>Total</button>
        </div>}
        {view.indicador.periodos.length > 1 ? <select aria-label="Período" value={view.periodo.id} onChange={(event) => change({ periodo: event.target.value })}>
          {view.indicador.periodos.map((item) => <option key={item.id} value={item.id}>{periodName(item)}</option>)}
        </select> : <span>{view.indicador.tema === "lugares" ? periodName(view.periodo) : `Censo ${view.periodo.id}`}</span>}
      </div>
    </div>
  </main>;
}
