"use client";

import Link from "next/link";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownToLine, Check, ChevronDown, ChevronRight, CircleHelp, List, Map as MapIcon, Share2, X } from "lucide-react";
import type { MapLibreEvent, MapMouseEvent, StyleSpecification } from "maplibre-gl";
import AtlasBrand from "@/components/atlas-brand";
import DatasetIcon from "@/components/dataset-icon";
import Facts from "@/components/facts";
import GraphExplorer from "@/components/graph-explorer";
import { Map as BaseMap, MapControls, useMap, type MapRef } from "@/components/ui/map";
import HeatTopic, { type Slots } from "@/app/calor/heat-explorer";
import { findParcels, parcelsBase, type Parcel, type ParcelHit, type ParcelsManifest } from "@/lib/catastro";
import { normalizeName } from "@/lib/data";
import { areaOf, classOf, divisionNames, divisionsAt, measures, minResidents, nationalPath, nationalView, periodName, shapesPath, withZones, zonesPath,
  type AreaRef, type Division, type National, type NationalPlaces, type NationalShapes, type NationalView, type NationalZones } from "@/lib/pais";
import { boundsOf, contains, mvdId, parsePlace, placeUrl, topics, type ParcelRef, type Place, type Tab } from "@/lib/explorar";
import ActionTopic from "./action-topic";
import { formatter, whole, decimal } from "./format";
import { CountryLayers, NationalLayers, rampColor, type Hover, type VisiblePlaces } from "./national-layers";
import ParcelLayers, { parcelHits } from "./parcel-layers";
import PlaceCard from "./place-card";
import PlaceSearch from "./place-search";
import TopicList from "./topic-list";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";

type Bounds = [number, number, number, number];
const country: Bounds = [-58.5, -35.05, -53.05, -30.05];
const levels = ["País", "Departamento", "Zona", "Padrón"] as const;
/** From this zoom on, a parcel is large enough to tell it from its neighbors. */
const parcelZoom = 14;
const narrow = () => window.innerWidth <= 820;
const padding = () => narrow() ? { top: 14, bottom: 34, left: 14, right: 14 } : 26;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className={styles.message} role="alert">No se pudo abrir el mapa. Podés ver los valores en la lista.</div> : this.props.children;
  }
}

function useBaseStyle() {
  const [base, setBase] = useState<StyleSpecification | null>();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 4500);
    fetch("https://tiles.openfreemap.org/styles/positron", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null).catch(() => null)
      .then((style) => { if (active) setBase(style); }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, []);
  return base;
}

/** Clicks and moves of the shared map. The parent decides what they mean. */
function MapEvents({ onClick, onMove }: { onClick: (event: MapMouseEvent) => void; onMove: (zoom: number, center: [number, number], byHand: boolean) => void }) {
  const { map, isLoaded } = useMap();
  const latest = useRef({ onClick, onMove });
  useEffect(() => { latest.current = { onClick, onMove }; }, [onClick, onMove]);
  useEffect(() => {
    if (!map || !isLoaded) return;
    const click = (event: MapMouseEvent) => latest.current.onClick(event);
    const move = (event: MapLibreEvent) => {
      const { lng, lat } = map.getCenter();
      latest.current.onMove(map.getZoom(), [lng, lat], !!event.originalEvent);
    };
    map.on("click", click);
    map.on("moveend", move);
    move({} as MapLibreEvent);
    return () => { map.off("click", click); map.off("moveend", move); };
  }, [map, isLoaded]);
  return null;
}

function Legend({ view }: { view: NationalView }) {
  const format = formatter(view), missing = view.filas.some((row) => row.valor === null);
  const { cortes } = view;
  const label = (from: number, i: number) => i === cortes.length - 1 ? from >= 120 && view.unidad === "minutos a pie" ? format(from) : `${format(from)} o más`
    : from === 0 && !view.filas.some((row) => row.valor && classOf(view, row.valor) === 0) ? "0" : `${format(from)} a ${format(cortes[i + 1])}`;
  return <div className={styles.legend}>
    <strong>{view.indicador.etiqueta}</strong><span>{view.unidad} · {periodName(view.periodo)}</span>
    <ol>{cortes.map((from, i) => <li key={from}><i style={{ background: rampColor(i, cortes.length) }} />{label(from, i)}</li>)}
      {missing && <li><i className={styles.noData} />{view.medida === "tasa" ? `Menos de ${minResidents} habitantes` : "Sin dato"}</li>}</ol>
  </div>;
}

function About({ data, view }: { data: National; view: NationalView }) {
  const { indicador, division } = view;
  const source = data.fuentes.find((item) => item.id === indicador.fuente)!;
  const layer = indicador.tema === "lugares" ? data.lugares.find((item) => `lugares-${item.id}` === indicador.id) : undefined;
  return <div className={styles.about}>
    {indicador.nota && <p>{indicador.nota}</p>}
    {!!layer?.sinUbicacion && <p>Sin ubicación válida en la fuente: {whole.format(layer.sinUbicacion)}.</p>}
    {view.medida === "tasa" && <p>La tasa usa la población del Censo 2023 en todos los años. Sube en los centros y balnearios, porque ahí pasa mucha gente que no vive en la zona.</p>}
    {division === "seccional" && <p>La población de cada seccional es aproximada: sumamos las zonas del censo que caen en ella.
      {indicador.fuente === "crime-reports" && ` El ${decimal.format(data.calidad.denunciasSinSeccional)} % de las denuncias no se puede ubicar en una seccional y no aparece acá.`}</p>}
    <p className={styles.links}>
      <a href={source.url} target="_blank" rel="noreferrer"><CircleHelp size={15} /> {source.organismo}</a>
      <a href={division === "zona" ? zonesPath : nationalPath} download><ArrowDownToLine size={15} /> Descargar datos</a>
    </p>
  </div>;
}

function Places({ data, shown, own, onToggle, failed }: { data: National; shown: string[]; own: string | null; onToggle: (id: string) => void; failed: boolean }) {
  return <details className={styles.places}>
    <summary>Mostrar lugares en el mapa {shown.length > 0 && <b>{shown.length}</b>}</summary>
    {[...new Set(data.lugares.map((layer) => layer.grupo))].map((group) => <fieldset key={group}><legend>{group}</legend>
      {data.lugares.filter((layer) => layer.grupo === group).map((layer) => <label key={layer.id}>
        <input type="checkbox" checked={layer.id === own || shown.includes(layer.id)} disabled={layer.id === own} onChange={() => onToggle(layer.id)} />
        <DatasetIcon name={layer.icono} color={layer.color} /><span>{layer.etiqueta}</span><small>{whole.format(layer.total)}</small>
      </label>)}
    </fieldset>)}
    {failed && <p className={styles.error} role="alert">No se pudieron cargar algunos lugares.</p>}
  </details>;
}

function Records({ view, name, choose }: { view: NationalView; name: string; choose: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100);
  const format = formatter(view);
  const rows = view.filas.filter((row) => normalizeName(row.nombre).includes(normalizeName(query)));
  return <section className={styles.records}>
    <input aria-label="Buscar en la lista" placeholder="Buscar en la lista" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(100); }} />
    <p>{whole.format(rows.length)} {divisionNames[view.division].plural} de {name} · {view.indicador.etiqueta}, {view.unidad} · {periodName(view.periodo)}</p>
    <ol>{rows.slice(0, limit).map((row) => <li key={row.id}><button onClick={() => choose(row.id)}><span>{row.puesto ?? "–"}</span>{row.nombre}<b>{format(row.valor)}</b></button></li>)}</ol>
    {rows.length > limit && <button className={styles.more} onClick={() => setLimit(limit + 200)}>Ver más</button>}
  </section>;
}

export default function Explorer({ initial }: { initial: Record<string, string> }) {
  const national = useFile<National>(nationalPath);
  const departments = useFile<NationalShapes>(shapesPath("departamento"));
  const failed = national.failed || departments.failed;
  if (failed) return <main className={styles.loading} role="alert">No se pudieron cargar los datos. <button onClick={() => location.reload()}>Reintentar</button></main>;
  if (!national.data || !departments.data) return <main className={styles.loading} role="status"><span className="loader" /> Cargando el mapa del país…</main>;
  return <Workspace initial={initial} national={national.data} departments={departments.data} />;
}

/** Drops from a link whatever the published data does not have. */
function start(initial: Record<string, string>, data: National): Place {
  const place = parsePlace(initial);
  const known = topics(data).some((topic) => topic.id === place.mapa);
  const city = place.mapa.startsWith("mvd-");
  const lugar = data.areas.departamento.some((area) => area.id === place.lugar) ? place.lugar : city ? "MO" : null;
  const area = place.area && lugar && (place.area.division === "zona" || areaOf(data, place.area)) ? place.area : null;
  return { ...place, mapa: known ? place.mapa : "hurtos", lugar, area, padron: lugar ? place.padron : null,
    lugares: place.lugares.filter((id) => data.lugares.some((layer) => layer.id === id)) };
}

function Workspace({ initial, national, departments }: { initial: Record<string, string>; national: National; departments: NationalShapes }) {
  const [place, setPlace] = useState(() => start(initial, national));
  const [heatStart, setHeatStart] = useState({ key: 0, filtros: place.filtros });
  const [zoom, setZoom] = useState(0);
  const [list, setList] = useState(false);
  const [panel, setPanel] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const [heatSelected, setHeatSelected] = useState(false);
  const [copied, setCopied] = useState(false);
  const [parcel, setParcel] = useState<{ ref: ParcelRef; datos: Parcel } | null>(null);
  const [pending, setPending] = useState<{ ref: ParcelRef; punto: [number, number] } | null>(null);
  const [elements, setElements] = useState<Partial<Record<keyof Slots, HTMLElement>>>({});
  const map = useRef<MapRef>(null);
  const center = useRef<[number, number]>([-56, -32.8]);
  const base = useBaseStyle();
  const slot = useMemo(() => {
    const keep = (name: keyof Slots) => (element: HTMLElement | null) => setElements((state) => state[name] === (element ?? undefined) ? state : { ...state, [name]: element ?? undefined });
    return { panel: keep("panel"), stage: keep("stage"), controls: keep("controls"), card: keep("card") };
  }, []);

  const all = useMemo(() => topics(national), [national]);
  const topic = all.find((item) => item.id === place.mapa)!;
  const indicator = topic.indicador;
  // In Montevideo a department has nothing finer for some topics. Then the map compares departments.
  const options = useMemo(() => indicator ? divisionsAt(indicator, place.lugar) : [], [indicator, place.lugar]);
  const wanted = place.filtros.division as Division | undefined;
  const division: Division = wanted && options.includes(wanted) ? wanted : place.lugar ? options[0] ?? "departamento" : "departamento";
  const needsZones = division === "zona" || place.area?.division === "zona";
  const zones = useFile<NationalZones>(needsZones ? zonesPath : null);
  const data = useMemo(() => zones.data ? withZones(national, zones.data) : national, [national, zones.data]);
  const loaded = useFile<NationalShapes>(shapesPath(division, place.lugar));
  const areaShapes = useFile<NationalShapes>(place.area ? shapesPath(place.area.division, place.lugar) : null);
  const barrios = useFile<NationalShapes>(topic.mvd ? shapesPath("barrio") : null);
  const manifest = useFile<ParcelsManifest>(`${parcelsBase}/manifest.json`).data;
  const waiting = division === "zona" && !zones.data;
  const view = useMemo(() => {
    if (!indicator || waiting) return null;
    return nationalView(data, { indicador: indicator.id, division, departamento: place.lugar ?? undefined,
      medida: measures.find((id) => id === place.filtros.medida), periodo: indicator.periodos.find((item) => item.id === place.filtros.periodo)?.id });
  }, [data, indicator, division, waiting, place.lugar, place.filtros.medida, place.filtros.periodo]);
  const format = useMemo(() => view ? formatter(view) : String, [view]);
  const outline = place.area && areaShapes.data?.features.find((feature) => feature.properties.id === place.area!.id) || null;

  const update = useCallback((patch: Partial<Place>) => setPlace((state) => ({ ...state, ...patch })), []);
  const filter = (patch: Record<string, string>) => setPlace((state) => ({ ...state, filtros: { ...state.filtros, ...patch } }));
  useEffect(() => { window.history.replaceState(null, "", placeUrl(place)); }, [place]);
  useEffect(() => { document.title = `${topic.etiqueta} en ${place.lugar ? areaOf(national, { division: "departamento", id: place.lugar })!.nombre : "Uruguay"} · Atlas Uruguay`; }, [topic, place.lugar, national]);

  // --- Moving between places ---
  const fit = useCallback((bounds: Bounds, maxZoom = 15) => {
    map.current?.fitBounds(bounds, { padding: padding(), maxZoom, duration: still() ? 0 : 700 });
  }, []);
  const departmentBounds = useCallback((id: string | null) => {
    const shape = id && departments.features.find((feature) => feature.properties.id === id);
    return shape ? boundsOf(shape.geometry) : country;
  }, [departments]);
  const clear = { area: null, padron: null };
  const toDepartment = (id: string | null) => {
    if (topic.mvd && id !== "MO") setHeatSelected(false);
    update({ ...clear, lugar: id }); setPending(null); setParcel(null); setList(false); setHover(null);
    fit(departmentBounds(id));
  };
  // An area moves the map once its outline is here.
  const goal = useRef<string | null>(place.area && !place.padron ? place.area.id : null);
  const toArea = (area: AreaRef, move = true) => {
    if (area.division === "departamento") return toDepartment(area.id);
    const lugar = area.division === "barrio" ? "MO" : area.id.slice(0, 2);
    if (move) goal.current = area.id;
    // The colored areas follow the chosen one when the topic has them.
    const fits = indicator && divisionsAt(indicator, lugar).includes(area.division);
    setPlace((state) => ({ ...state, lugar, area, padron: null, filtros: fits && move ? { ...state.filtros, division: area.division } : state.filtros }));
    setPending(null); setParcel(null); setList(false);
  };
  useEffect(() => {
    if (!outline || goal.current !== outline.properties.id || !zoom) return;
    goal.current = null;
    fit(boundsOf(outline.geometry));
  }, [outline, fit, zoom]);
  const toParcel = (padron: number, [departamento, loc, lon, lat]: ParcelHit) => {
    const ref = { departamento, loc, padron };
    if (!indicator) choose("valor-terreno", false);
    update({ lugar: departamento, area: null, padron: ref }); setParcel(null); setPending({ ref, punto: [lon, lat] }); setList(false);
    map.current?.flyTo({ center: [lon, lat], zoom: loc ? 17 : 13.5, duration: still() ? 0 : 1200 });
  };
  // A link to a parcel only has its number. The search files know where it is.
  const linked = useRef(place.padron);
  const found = useRef(toParcel);
  useEffect(() => { found.current = toParcel; });
  useEffect(() => {
    const ref = linked.current;
    if (!ref || !zoom || !manifest) return;
    linked.current = null;
    findParcels(ref.padron).then((hits) => {
      const hit = hits.find(([department, loc]) => department === ref.departamento && loc === ref.loc);
      if (hit) found.current(ref.padron, hit); else update({ padron: null });
    }).catch(() => update({ padron: null }));
  }, [zoom, manifest, update]);

  const choose = (id: string, move = true) => {
    const next = all.find((item) => item.id === id)!;
    setHeatSelected(false); setPanel(false); setList(false);
    setHeatStart((state) => ({ key: state.key + 1, filtros: {} }));
    // The same year stays selected when the new series has it.
    const { division, medida, periodo } = place.filtros;
    const keep = !next.indicador ? {} : { ...(division && { division }), ...(medida && { medida }), ...(periodo && next.indicador.periodos.some((item) => item.id === periodo) && { periodo }) };
    setPlace((state) => ({ ...state, mapa: id, filtros: keep, ...(next.mvd && state.lugar !== "MO" && { ...clear, lugar: "MO" }) }));
    if (next.mvd && place.lugar !== "MO" && move) fit([-56.32, -34.94, -56.02, -34.76]);
  };

  const parcels = !!manifest && !!place.lugar && !!indicator;
  const scale = useMemo(() => view && (view.indicador.id === "valor-terreno" || view.indicador.id === "anio-construccion") && view.cortes.length
    ? { por: view.indicador.id === "valor-terreno" ? "valor" as const : "anio" as const, cortes: view.cortes } : null, [view]);
  const onMove = (next: number, at: [number, number], byHand: boolean) => {
    setZoom(next);
    center.current = at;
    if (!byHand) return;
    // Zooming out shows the country again. Zooming in puts in focus the department at the center.
    const whole = map.current?.cameraForBounds(country, { padding: padding() })?.zoom ?? 6;
    if (next < whole + 0.35) { if (place.lugar && !topic.mvd) update({ ...clear, lugar: null }); return; }
    if (next < whole + 1.7) return;
    const here = departments.features.find((feature) => contains(feature.geometry, at))?.properties.id;
    if (here && here !== place.lugar) { update({ ...clear, lugar: here }); setParcel(null); setPending(null); }
  };
  /** The colored area under a point. A parcel takes its data from it. */
  const areaAt = (target: MapRef, point: { x: number; y: number }): AreaRef | null => {
    const id = division !== "departamento" && target.getLayer("area-fill") && target.queryRenderedFeatures([point.x, point.y], { layers: ["area-fill"] })[0]?.properties.id;
    return id ? { division, id } : null;
  };
  const onClick = (event: MapMouseEvent) => {
    const target = event.target, at: [number, number] = [event.lngLat.lng, event.lngLat.lat];
    const hits = (ids: string[]) => target.queryRenderedFeatures(event.point, { layers: ids.filter((id) => target.getLayer(id)) });
    if (topic.mvd) {
      const barrio = barrios.data?.features.find((feature) => contains(feature.geometry, at));
      if (barrio) setPlace((state) => ({ ...state, lugar: "MO", area: { division: "barrio", id: barrio.properties.id }, padron: null }));
      return;
    }
    const lot = hits(parcelHits)[0];
    if (lot && place.lugar) {
      const datos = lot.properties as Parcel;
      const ref: ParcelRef = { departamento: place.lugar, loc: datos.loc ?? 0, padron: datos.padron };
      setParcel({ ref, datos }); setPending(null); update({ padron: ref, area: areaAt(target, event.point) });
      return;
    }
    const id = hits(["area-fill"])[0]?.properties.id as string | undefined;
    if (id && division !== "departamento") return toArea({ division, id }, false);
    const department = id ?? departments.features.find((feature) => contains(feature.geometry, at))?.properties.id;
    if (department && department !== place.lugar) toDepartment(department);
  };

  // --- Places on the map ---
  const own = indicator?.tema === "lugares" ? indicator.id.replace("lugares-", "") : indicator?.id.startsWith("a-pie-") ? indicator.id.replace("a-pie-", "") : null;
  const visible = useMemo(() => own && !place.lugares.includes(own) && national.lugares.some((layer) => layer.id === own) ? [own, ...place.lugares] : place.lugares, [own, place.lugares, national]);
  const [files, setFiles] = useState<Record<string, NationalPlaces | null>>({});
  const requested = useRef(new Set<string>());
  useEffect(() => {
    for (const id of visible) {
      const layer = national.lugares.find((item) => item.id === id);
      if (!layer || requested.current.has(id)) continue;
      requested.current.add(id);
      fetch(layer.archivo).then((response) => response.ok ? response.json() : null).catch(() => null)
        .then((value: NationalPlaces | null) => { if (!value) requested.current.delete(id); setFiles((state) => ({ ...state, [id]: value })); });
    }
  }, [visible, national]);
  const places = useMemo<VisiblePlaces[]>(() => visible.flatMap((id) => {
    const layer = national.lugares.find((item) => item.id === id), file = files[id];
    return layer && file ? [{ layer, data: file }] : [];
  }), [visible, files, national]);

  // --- Topics of Montevideo ---
  const slots = elements.panel && elements.stage && elements.controls && elements.card ? elements as Slots : null;
  const onUrl = useCallback((filtros: Record<string, string>) => update({ filtros }), [update]);
  const onOpen = useCallback((mapa: string, filtros: Record<string, string>) => {
    setHeatSelected(false); setHeatStart((state) => ({ key: state.key + 1, filtros })); update({ mapa: mvdId(mapa), filtros });
  }, [update]);

  const level = place.padron || place.lugar && parcels && zoom >= 15 ? 3 : place.area || place.lugar && zoom >= 12 ? 2 : place.lugar ? 1 : 0;
  const toLevel = (next: number) => {
    if (next === 0) return toDepartment(null);
    const here = place.lugar ?? departments.features.find((feature) => contains(feature.geometry, center.current))?.properties.id ?? "MO";
    if (next === 1) return toDepartment(here);
    // Parcels show over the national topics.
    if (next === 3 && !indicator) choose("valor-terreno", false);
    // Without a chosen point, the largest town of the department.
    const inside = zoom > 10 && place.lugar;
    const town = here === "MO" ? [-56.18, -34.9] as [number, number]
      : [...data.areas.localidad].filter((area) => area.departamento === here).sort((a, b) => b.poblacion - a.poblacion)[0]?.centro;
    const at = inside ? center.current : town ?? center.current;
    update({ lugar: here, padron: null });
    map.current?.flyTo({ center: at, zoom: next === 2 ? 13 : 16.2, duration: still() ? 0 : 900 });
  };
  const lost = topic.mvd && place.lugar !== "MO";
  const lugarName = place.lugar ? areaOf(national, { division: "departamento", id: place.lugar })!.nombre : "Uruguay";
  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copiá el enlace", window.location.href); }
  };
  const title = topic.mvd ? "solo Montevideo" : place.lugar && division !== "departamento" ? `por ${divisionNames[division].singular}` : "por departamento";

  return <div className={styles.shell}>
    <header className={styles.header}>
      <button className={`map-brand ${styles.brand}`} aria-label="Ver todo el país" onClick={() => toDepartment(null)}><AtlasBrand /></button>
      <nav className={styles.crumbs} aria-label="Lugar">
        <button aria-current={!place.lugar ? "location" : undefined} onClick={() => toDepartment(null)}>Uruguay</button>
        {place.lugar && <><ChevronRight size={14} /><button aria-current={!place.area && !place.padron ? "location" : undefined} onClick={() => toDepartment(place.lugar)}>{lugarName}</button></>}
        {place.area && !place.padron && areaOf(data, place.area) && <><ChevronRight size={14} /><span aria-current="location">{areaOf(data, place.area)!.nombre}</span></>}
        {place.padron && <><ChevronRight size={14} /><span aria-current="location">Padrón {place.padron.padron}</span></>}
      </nav>
      <PlaceSearch data={national} manifest={manifest} lugar={place.lugar} onDepartment={toDepartment} onArea={toArea} onParcel={toParcel} />
      <nav className={styles.sections} aria-label="Secciones">
        <Link href="/barrios">Barrios</Link><Link href="/accion">Acción</Link><Link href="/fuentes">Fuentes</Link>
        <button onClick={share}>{copied ? <Check size={16} /> : <Share2 size={16} />}<span>{copied ? "Copiado" : "Compartir"}</span></button>
      </nav>
    </header>
    <main className={styles.workspace}>
      <aside className={styles.panel} data-open={panel}>
        <button className={styles.picker} aria-expanded={panel} onClick={() => setPanel(!panel)}><span><b>{topic.etiqueta}</b><small>{title}</small></span>{panel ? <X size={18} /> : <><em>Cambiar tema</em><ChevronDown size={18} /></>}</button>
        <div className={styles.panelBody}>
          <div className={styles.pick}><h1>Qué mirar</h1><TopicList key={topic.grupo} topics={all} active={topic} onChoose={choose} /></div>
          <div className={styles.read}>{view && <><Legend view={view} /><About data={data} view={view} /></>}
          <div ref={slot.panel} className={styles.heatPanel} />
          <Places data={national} shown={place.lugares} own={own} failed={visible.some((id) => files[id] === null)}
            onToggle={(id) => update({ lugares: place.lugares.includes(id) ? place.lugares.filter((item) => item !== id) : [...place.lugares, id] })} />
          </div>
        </div>
      </aside>
      <div className={styles.stage}>
        <section className={styles.canvas} aria-label={`${topic.etiqueta} en ${lugarName}`}>
          <Boundary>
            {base === undefined ? <div className={styles.message} role="status">Cargando mapa…</div> :
              <BaseMap ref={map} theme="light" blank={!base} styles={base ? { light: base } : undefined}
                bounds={departmentBounds(place.lugar)} fitBoundsOptions={{ padding: padding() }} minZoom={4.5} maxZoom={19} dragRotate={false} pitchWithRotate={false} touchPitch={false}>
                <CountryLayers departments={departments} lugar={place.lugar} outline={outline} places={places} onHover={setHover} />
                {view && loaded.data && <NationalLayers shapes={loaded.data} departments={departments} view={view} lugar={place.lugar} faded={!!scale && parcels} onHover={setHover} format={format} />}
                {parcels && <ParcelLayers key={place.lugar} manifest={manifest!} lugar={place.lugar!} scale={scale} selected={place.padron} pending={pending}
                  onFound={(datos) => {
                    if (pending) { setParcel({ ref: pending.ref, datos }); update({ area: map.current && areaAt(map.current, map.current.project(pending.punto)) }); }
                    setPending(null);
                  }} />}
                {topic.mvd && !lost && slots && (topic.mvd === "accion"
                  ? <ActionTopic key={heatStart.key} initial={heatStart.filtros} slots={slots} onUrl={onUrl} onSelected={setHeatSelected} />
                  : <HeatTopic key={`${topic.mvd}-${heatStart.key}`} mapa={topic.mvd} initial={heatStart.filtros} slots={slots} onUrl={onUrl} onOpen={onOpen} onSelected={setHeatSelected} />)}
                <MapEvents onClick={onClick} onMove={onMove} />
                <MapControls position="top-right" showZoom />
              </BaseMap>}
            {base === null && <small className={styles.offline}>Sin mapa de fondo</small>}
          </Boundary>
          <div ref={slot.stage} className={styles.overlay} />
          {view && <button className={styles.toggle} onClick={() => setList(!list)}>{list ? <><MapIcon size={16} /> Mapa</> : <><List size={16} /> Lista</>}</button>}
          {!list && <div className={styles.levels} role="group" aria-label="Acercar o alejar">
            {levels.map((name, i) => <button key={name} aria-pressed={level === i} disabled={i === 3 && !manifest} onClick={() => toLevel(i)}>{name}</button>)}
          </div>}
          {(loaded.failed || zones.failed) && <div className={styles.message} role="alert">No se pudieron cargar estos límites. <button onClick={() => location.reload()}>Reintentar</button></div>}
          {indicator && !loaded.failed && !zones.failed && (!view || !loaded.data) && <div className={styles.message} role="status">Cargando {divisionNames[division].plural}…</div>}
          {lost && <div className={styles.message} role="status"><b>{topic.etiqueta}</b> solo existe en Montevideo. No hay datos publicados con ese detalle para el resto del país.
            <button onClick={() => toDepartment("MO")}>Ir a Montevideo</button><button onClick={() => choose("hurtos")}>Ver otro tema en {lugarName}</button></div>}
          {scale && place.lugar && zoom < parcelZoom && !list && <p className={styles.hint}>Acercá el mapa para ver cada padrón.</p>}
          {hover && !list && !(scale && parcels && zoom >= parcelZoom) && <div className={styles.hover}><strong>{hover.title}</strong><span>{hover.detail}</span></div>}
          {list && view && <Records key={`${view.indicador.id}-${division}-${place.lugar}`} view={view} name={division === "departamento" ? "Uruguay" : lugarName}
            choose={(id) => division === "departamento" ? toDepartment(id) : toArea({ division, id })} />}
        </section>
        <div className={styles.controls}>
          <div ref={slot.controls} className={styles.heatControls} />
          {view && <>
            {(options.length > 1 || place.lugar) && <div role="group" aria-label="Dividir por">{options.map((id) =>
              <button key={id} aria-pressed={division === id} onClick={() => filter({ division: id })}>{divisionNames[id].plural[0].toUpperCase() + divisionNames[id].plural.slice(1)}</button>)}</div>}
            {view.indicador.por && <div role="group" aria-label="Medida">
              <button aria-pressed={view.medida === "tasa"} onClick={() => filter({ medida: "tasa" })}>Cada {whole.format(view.indicador.por)} hab.</button>
              <button aria-pressed={view.medida === "total"} onClick={() => filter({ medida: "total" })}>Total</button>
            </div>}
            {view.indicador.periodos.length > 1 ? <select aria-label="Período" value={view.periodo.id} onChange={(event) => filter({ periodo: event.target.value })}>
              {view.indicador.periodos.map((item) => <option key={item.id} value={item.id}>{periodName(item)}</option>)}
            </select> : <span>{/^\d{4}$/.test(view.periodo.id) ? `Censo ${view.periodo.id}` : periodName(view.periodo)}</span>}
          </>}
        </div>
      </div>
      <PlaceCard data={data} place={place} topic={topic} view={view} manifest={manifest} parcel={parcel && place.padron && parcel.ref.padron === place.padron.padron && parcel.ref.loc === place.padron.loc ? parcel.datos : null}
        heatSlot={slot.card} heatSelected={heatSelected} onTab={(ver: Tab) => update({ ver })} onTopic={choose} onArea={toArea} onDepartment={toDepartment}
        onClear={() => { update(place.padron ? { padron: null } : { area: null }); setPending(null); }}
        onExpand={(ver) => update({ ver, ampliar: true, barrio: place.area?.division === "barrio" ? place.area.id : undefined, tema: undefined, linea: undefined })} />
      {place.ampliar && place.ver !== "resumen" && <section className={styles.expanded} aria-label={place.ver === "hechos" ? "Hechos de Montevideo" : "Grafo de Montevideo"}>
        <button className={styles.back} onClick={() => update({ ampliar: false })}><X size={17} /> Volver al mapa</button>
        {place.ver === "hechos" ? <Facts barrio={place.barrio} tema={place.tema} onChange={(barrio, tema) => update({ barrio, tema })} />
          : <GraphExplorer barrio={place.barrio} linea={place.linea} onChange={(at) => update(at.kind === "area" ? { barrio: at.id, linea: undefined } : { linea: at.id, barrio: undefined })} />}
      </section>}
    </main>
  </div>;
}
