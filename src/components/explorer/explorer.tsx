"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, List, Map as MapIcon, Share2, SlidersHorizontal, X, ZoomIn, PlugZap, CircleHelp, Zap } from "lucide-react";
import type { MapLibreEvent, MapMouseEvent } from "maplibre-gl";
import AtlasBrand from "@/components/atlas-brand";
import Facts from "@/components/facts";
import GraphExplorer from "@/components/graph-explorer";
import { Map as BaseMap, MapControls, useMap, type MapRef } from "@/components/ui/map";
import HeatTopic, { type Slots } from "@/app/calor/heat-explorer";
import { towns } from "@/lib/lugares";
import McpGuide from "@/components/mcp-guide";
import Modal from "@/components/modal";
import { findParcels, parcelsBase, type Parcel, type ParcelHit, type ParcelsManifest } from "@/lib/catastro";
import { normalizeName } from "@/lib/data";
import { areaOf, countryDivision, divisionFor, divisionNames, divisionsAt, measures, nationalPath, nationalView, periodName, shapesPath, squaresPath, withSquares, withZones, zonesPath,
  type AreaRef, type Division, type National, type NationalPlaces, type NationalShapes, type NationalSquares, type NationalView, type NationalZones } from "@/lib/pais";
import { boundsOf, contains, currentPlace, mvdId, parsePlace, placeUrl, topicGroups, topics, type ParcelRef, type Place, type Tab } from "@/lib/explorar";
import { siteDescription, siteName } from "@/lib/site";
import { useBaseStyle } from "@/lib/use-base-style";
import ActionTopic from "./action-topic";
import BusTopic from "./bus-topic";
import type { MapLinks } from "./connections";
import { formatter, whole } from "./format";
import ForestTopic from "./forest-topic";
import Info from "./info";
import { About, Legend } from "./legend";
import { CountryLayers, NationalLayers, type Hover, type Link as MapLink, type VisiblePlaces } from "./national-layers";
import PlanTopic from "./plan-topic";
import ParcelLayers, { parcelHits } from "./parcel-layers";
import PlaceCard from "./place-card";
import PlaceLayers from "./place-layers";
import SatelliteTopic, { SatelliteBackground } from "./satellite-topic";
import PlaceSearch from "./place-search";
import { groupIcons, TopicIcon } from "./topic-icons";
import type { TourView } from "./tour";
import TopicList from "./topic-list";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";

type Bounds = [number, number, number, number];
const country: Bounds = [-58.5, -35.05, -53.05, -30.05];
const Tour = dynamic(() => import("./tour"), { ssr: false });
const tourSeen = "atlas-tour";
/** From this zoom on, a parcel is large enough to tell it from its neighbors. */
const parcelZoom = 14;
const narrow = () => window.innerWidth <= 820;
/** The box of colors and filters covers the left of a wide map. */
const padding = () => narrow() ? { top: 56, bottom: 34, left: 14, right: 14 } : { top: 62, bottom: 26, left: innerWidth > 1000 ? 320 : 40, right: 26 };
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className={styles.message} role="alert">No se pudo abrir el mapa. Podés ver los valores en la lista.</div> : this.props.children;
  }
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

/** `first` is true on the plain map, without a saved view in the address. */
export default function Explorer({ initial, first = false }: { initial: Record<string, string>; first?: boolean }) {
  const national = useFile<National>(nationalPath);
  const departments = useFile<NationalShapes>(shapesPath("departamento"));
  const failed = national.failed || departments.failed;
  if (failed) return <main className={styles.loading} role="alert">No se pudieron cargar los datos. <button onClick={() => location.reload()}>Reintentar</button></main>;
  if (!national.data || !departments.data) return <main className={`${styles.loading} ${styles.opening}`}>
    <h1>{siteName}</h1><p>{siteDescription}</p>
    <nav aria-label="Secciones"><Link href="/lugares">Lugares</Link><Link href="/cargadores">Cargadores</Link><Link href="/accion">Acción</Link><Link href="/fuentes">Fuentes</Link></nav>
    <div role="status"><span className="loader" /> Cargando el mapa del país…</div></main>;
  return <Workspace initial={initial} first={first} national={national.data} departments={departments.data} />;
}

/** Drops from a link whatever the published data does not have. */
function start(initial: Record<string, string>, data: National): Place {
  const place = currentPlace(data, parsePlace(initial));
  const known = topics(data).some((topic) => topic.id === place.mapa);
  const city = place.mapa.startsWith("mvd-");
  const lugar = data.areas.departamento.some((area) => area.id === place.lugar) ? place.lugar : city ? "MO" : null;
  const area = place.area && lugar && (place.area.division === "zona" || place.area.division === "cuadro" || areaOf(data, place.area)) ? place.area : null;
  return { ...place, mapa: known ? place.mapa : "hurtos", lugar, area, padron: lugar ? place.padron : null,
    lugares: place.lugares.filter((id) => data.lugares.some((layer) => layer.id === id)) };
}

function Workspace({ initial, first, national, departments }: { initial: Record<string, string>; first: boolean; national: National; departments: NationalShapes }) {
  const [place, setPlace] = useState(() => start(initial, national));
  const [heatStart, setHeatStart] = useState({ key: 0, filtros: place.filtros });
  const [zoom, setZoom] = useState(0);
  const [list, setList] = useState(false);
  const [group, setGroup] = useState<string | null>(null);
  const [filters, setFilters] = useState(false);
  const [tour, setTour] = useState(false);
  const [panel, setPanel] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [links, setLinks] = useState<MapLinks>(null);
  const [hover, setHover] = useState<Hover>(null);
  const [heatSelected, setHeatSelected] = useState(false);
  const [stop, setStop] = useState<string | null>(null);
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
  const division: Division = wanted && options.includes(wanted) ? wanted : place.lugar ? divisionFor(options, zoom) : countryDivision(options);
  /** The subjects of the countryside open over a satellite photo. */
  const photo = indicator?.tema === "campo" && place.filtros.fondo !== "mapa";
  const [strength, setStrength] = useState(60);
  const [photoDate, setPhotoDate] = useState<string | null>(null);
  const needsSquares = division === "cuadro" || place.area?.division === "cuadro";
  // A square takes from its census zone what the cadastre does not say.
  const needsZones = division === "zona" || place.area?.division === "zona" || place.area?.division === "cuadro";
  const zones = useFile<NationalZones>(needsZones ? zonesPath : null);
  const squares = useFile<NationalSquares>(needsSquares ? squaresPath : null);
  const data = useMemo(() => {
    const joined = zones.data ? withZones(national, zones.data) : national;
    return squares.data ? withSquares(joined, squares.data) : joined;
  }, [national, zones.data, squares.data]);
  const loaded = useFile<NationalShapes>(shapesPath(division, place.lugar));
  const areaShapes = useFile<NationalShapes>(place.area ? shapesPath(place.area.division, place.lugar) : null);
  const barrios = useFile<NationalShapes>(topic.mvd ? shapesPath("barrio") : null);
  const manifest = useFile<ParcelsManifest>(`${parcelsBase}/manifest.json`).data;
  const waiting = (division === "zona" && !zones.data) || (division === "cuadro" && !squares.data);
  const unavailable = loaded.failed || (needsZones && zones.failed) || (needsSquares && squares.failed);
  const view = useMemo(() => {
    if (!indicator || waiting) return null;
    return nationalView(data, { indicador: indicator.id, division, departamento: place.lugar ?? undefined,
      medida: measures.find((id) => id === place.filtros.medida), periodo: indicator.periodos.find((item) => item.id === place.filtros.periodo)?.id });
  }, [data, indicator, division, waiting, place.lugar, place.filtros.medida, place.filtros.periodo]);
  const format = useMemo(() => view ? formatter(view) : String, [view]);
  const outline = place.area && areaShapes.data?.features.find((feature) => feature.properties.id === place.area!.id) || null;

  const update = useCallback((patch: Partial<Place>) => setPlace((state) => ({ ...state, ...patch })), []);
  const filter = (patch: Record<string, string>) => setPlace((state) => ({ ...state, filtros: { ...state.filtros, ...patch } }));
  // The views of the tour are not where someone is. The address waits until it ends.
  useEffect(() => { if (!tour) window.history.replaceState(null, "", placeUrl(place)); }, [place, tour]);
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
    findParcels(manifest, ref.padron).then((hits) => {
      const hit = hits.find(([department, loc]) => department === ref.departamento && loc === ref.loc);
      if (hit) found.current(ref.padron, hit); else update({ padron: null });
    }).catch(() => update({ padron: null }));
  }, [zoom, manifest, update]);

  const choose = (id: string, move = true) => {
    const next = all.find((item) => item.id === id)!;
    setHeatSelected(false); setGroup(null); setList(false);
    setHeatStart((state) => ({ key: state.key + 1, filtros: {} }));
    // The same year stays selected when the new series has it.
    const { division, medida, periodo, fondo } = place.filtros;
    const keep = !next.indicador ? {} : { ...(division && { division }), ...(medida && { medida }), ...(fondo && next.indicador.tema === "campo" && { fondo }), ...(periodo && next.indicador.periodos.some((item) => item.id === periodo) && { periodo }) };
    setPlace((state) => ({ ...state, mapa: id, filtros: keep, ...(next.mvd && state.lugar !== "MO" && { ...clear, lugar: "MO" }) }));
    if (next.mvd && place.lugar !== "MO" && move) fit([-56.32, -34.94, -56.02, -34.76]);
  };

  const parcels = !!manifest && !!place.lugar && !!indicator;
  const scale = useMemo(() => view && (view.indicador.id === "valor-terreno" || view.indicador.id === "anio-construccion") && view.cortes.length
    ? { por: view.indicador.id === "valor-terreno" ? "valor" as const : "anio" as const, cortes: view.cortes } : null, [view]);
  const onMove = (next: number, at: [number, number], byHand: boolean) => {
    setZoom(next);
    center.current = at;
    // A bus route can leave the department, and following it does not close it.
    if (!byHand || topic.mvd === "omnibus") return;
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
    if (topic.mvd === "omnibus") return;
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

  /** Flies to where the parcels are visible: the center of the map if it is close, or the largest town. */
  const toParcels = () => {
    const town = place.lugar === "MO" ? [-56.18, -34.9] as [number, number]
      : [...data.areas.localidad].filter((area) => area.departamento === place.lugar).sort((a, b) => b.poblacion - a.poblacion)[0]?.centro;
    map.current?.flyTo({ center: zoom > 10 ? center.current : town ?? center.current, zoom: 16.2, duration: still() ? 0 : 900 });
  };
  const mapLinks = useMemo<MapLink[]>(() => {
    if (!links || place.ver !== "conexiones") return [];
    // Buses leave from the main town, which is rarely at the center of its department.
    const at = (ref: AreaRef) => ref.division === "departamento" ? towns(national, ref.id)[0]?.centro : areaOf(national, ref)?.centro;
    const desde = at(links.desde);
    return desde ? links.hacia.flatMap((ref) => { const hasta = at(ref); return hasta ? [{ id: ref.id, desde, hasta, activo: links.activo }] : []; }) : [];
  }, [links, place.ver, national]);
  const ready = zoom > 0;
  const comparisons = topicGroups.find(({ nombre }) => nombre === group)?.comparaciones;
  /** The reviewed comparisons are about Montevideo, so the map behind them goes there. */
  const compare = (tema: string) => {
    setGroup(null);
    if (place.lugar !== "MO") toDepartment("MO");
    update({ ver: "datos", ampliar: true, barrio: undefined, tema, linea: undefined });
  };
  // Until someone finishes it or closes it, and never over a view that someone shared.
  useEffect(() => {
    try { if (first && !localStorage.getItem(tourSeen)) { before.current = parsePlace({}); setTour(true); } } catch { /* Without storage it would start on every visit. */ }
  }, [first]);
  const moveTo = (next: Place) => {
    setHeatSelected(false); setGroup(null); setList(false); setFilters(false); setPending(null); setHover(null);
    setHeatStart((state) => ({ key: state.key + 1, filtros: next.filtros }));
    goal.current = next.area && !next.padron ? next.area.id : null;
    setPlace(next);
    // The same outline does not arrive twice, so an area that is already here is framed now.
    if (!next.area) fit(departmentBounds(next.lugar));
    else if (outline?.properties.id === next.area.id) { goal.current = null; fit(boundsOf(outline.geometry)); }
  };
  /** Where the person was before the tour, to go back when it ends. */
  const before = useRef<Place | null>(null);
  const show = useRef(moveTo);
  useEffect(() => { show.current = moveTo; });
  const startTour = () => { before.current = place; setTour(true); };
  const tourView = useCallback(({ panel = false, ...view }: TourView) => { setPanel(panel); show.current({ ...parsePlace({}), ...view }); }, []);
  const endTour = useCallback(() => {
    setTour(false); setPanel(false);
    if (before.current) show.current(before.current);
    before.current = null;
    try { localStorage.setItem(tourSeen, "1"); } catch { /* Nothing to remember it with. */ }
  }, []);
  /** Shows both ends of the connections, and goes back to the place when that view closes. */
  const joined = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (!mapLinks.length) {
      if (joined.current && place.ver === "datos") fit(outline ? boundsOf(outline.geometry) : departmentBounds(place.lugar));
      joined.current = false;
      return;
    }
    joined.current = true;
    const points = mapLinks.flatMap(({ desde, hasta }) => [desde, hasta]), x = points.map(([lon]) => lon), y = points.map(([, lat]) => lat);
    fit([Math.min(...x) - 0.01, Math.min(...y) - 0.01, Math.max(...x) + 0.01, Math.max(...y) + 0.01]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when the connections change.
  }, [mapLinks, ready]);
  const lost = topic.mvd && place.lugar !== "MO";
  const lugarName = place.lugar ? areaOf(national, { division: "departamento", id: place.lugar })!.nombre : "Uruguay";
  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copiá el enlace", window.location.href); }
  };
  return <div className={styles.shell}>
    <header className={styles.header}>
      <button className={`map-brand ${styles.brand}`} data-tour="inicio" aria-label="Ver todo el país" onClick={() => toDepartment(null)}><AtlasBrand /></button>
      <nav className={styles.crumbs} aria-label="Lugar">
        <button aria-current={!place.lugar ? "location" : undefined} onClick={() => toDepartment(null)}>Uruguay</button>
        {place.lugar && <><ChevronRight size={14} /><button aria-current={!place.area && !place.padron ? "location" : undefined} onClick={() => toDepartment(place.lugar)}>{lugarName}</button></>}
        {place.area && !place.padron && areaOf(data, place.area) && <><ChevronRight size={14} /><span aria-current="location">{areaOf(data, place.area)!.nombre}</span></>}
        {place.padron && <><ChevronRight size={14} /><span aria-current="location">Padrón {place.padron.padron}</span></>}
      </nav>
      <PlaceSearch data={national} manifest={manifest} lugar={place.lugar} onDepartment={toDepartment} onArea={toArea} onParcel={toParcel} topics={all} onTopic={choose} />
      <nav className={styles.sections} aria-label="Secciones">
        <Link href="/lugares">Lugares</Link><Link href="/cargadores" className={styles.chargers} aria-label="Cargadores"><Zap size={16} aria-hidden="true" /><span>Cargadores</span></Link><Link href="/accion">Acción</Link><Link href="/fuentes">Fuentes</Link>
        <button onClick={share}>{copied ? <Check size={16} /> : <Share2 size={16} />}<span>{copied ? "Copiado" : "Compartir"}</span></button>
      </nav>
    </header>
    <main className={styles.workspace} data-stop={!!stop}>
      <nav className={styles.rail} aria-label="Qué mirar" data-tour="temas">{topicGroups.filter(({ nombre }) => all.some(({ grupo }) => grupo === nombre)).map(({ nombre: name, corto }) => {
        const Icon = groupIcons[name];
        return <button key={name} aria-label={name} aria-expanded={group === name} aria-current={topic.grupo === name || undefined} onClick={() => setGroup(group === name ? null : name)}><Icon size={21} aria-hidden="true" /><span>{corto}</span></button>;
      })}
        <button className={styles.help} onClick={startTour}><CircleHelp size={21} aria-hidden="true" /><span>Ayuda</span></button>
        <button className={styles.connect} data-tour="conectar" aria-haspopup="dialog" onClick={() => { setGroup(null); setConnecting(true); }}><PlugZap size={21} aria-hidden="true" /><span>Conectar IA</span></button>
      </nav>
      {connecting && <Modal wide title="Conectar tu asistente de IA" lead="Preguntale por los datos del Atlas. Es gratis, sin cuenta y de solo lectura." onClose={() => setConnecting(false)}><McpGuide /></Modal>}
      {tour && <Tour onView={tourView} onEnd={endTour} />}
      <div className={styles.stage}>
        {group && <TopicList key={group} group={group} topics={all} active={topic} lugar={place.lugar} onChoose={choose} onClose={() => setGroup(null)}
          onCompare={comparisons ? () => compare(comparisons) : undefined} />}
        <section className={styles.box} data-tour="colores" data-filters={filters} aria-label="Colores y filtros">
          <header><TopicIcon id={topic.id} grupo={topic.grupo} size={20} /><h1>{topic.etiqueta}</h1>
            {view && <Info label={`Qué muestra ${topic.etiqueta}`}><About data={data} view={view} /></Info>}
            {topic.mvd !== "omnibus" && !topic.satelite && !topic.montes && <button className={styles.filterToggle} aria-expanded={filters} onClick={() => setFilters(!filters)}><SlidersHorizontal size={15} />Filtros<ChevronDown size={14} /></button>}</header>
          {view && <><p>{view.unidad[0].toUpperCase() + view.unidad.slice(1)}</p><Legend view={view} />
            <div className={styles.filters}>
              {options.length > 1 && <label>Dividir por<select value={division} onChange={(event) => filter({ division: event.target.value })}>
                {options.map((id) => <option key={id} value={id}>{divisionNames[id].plural[0].toUpperCase() + divisionNames[id].plural.slice(1)}</option>)}</select></label>}
              {view.indicador.por && <label>Medida<select value={view.medida} onChange={(event) => filter({ medida: event.target.value })}>
                <option value="tasa">Cada {whole.format(view.indicador.por)} habitantes</option><option value="total">Total</option></select></label>}
              {view.indicador.periodos.length > 1 && <label>Período<select value={view.periodo.id} onChange={(event) => filter({ periodo: event.target.value })}>
                {view.indicador.periodos.map((item) => <option key={item.id} value={item.id}>{item.id === "12m" ? "Últimos 12 meses" : periodName(item)}</option>)}</select></label>}
              {indicator?.tema === "campo" && <label>Fondo<select value={photo ? "satelite" : "mapa"} onChange={(event) => filter({ fondo: event.target.value })}>
                <option value="satelite">Foto satelital</option><option value="mapa">Mapa</option></select></label>}
              {photo && <label>Color<input type="range" min={0} max={100} step={5} value={strength} aria-valuetext={`${strength} % de color sobre la foto`} onChange={(event) => setStrength(Number(event.target.value))} /></label>}
              {photo && photoDate && <small>{photoDate}</small>}
            </div></>}
          <div ref={slot.panel} className={styles.heatPanel} />
          <div ref={slot.controls} className={styles.heatControls} />
          {view && <div className={styles.boxActions}><button onClick={() => setList(!list)}>{list ? <><MapIcon size={15} /> Ver mapa</> : <><List size={15} /> Ver lista</>}</button>
            {scale && place.lugar && parcels && zoom < parcelZoom && !list && <button onClick={toParcels}><ZoomIn size={15} /> Ver cada padrón</button>}</div>}
        </section>
        <section className={styles.canvas} data-tour="mapa" aria-label={`${topic.etiqueta} en ${lugarName}`}>
          <Boundary>
            {base === undefined ? <div className={styles.message} role="status">Cargando mapa…</div> :
              <BaseMap ref={map} theme="light" blank={!base} styles={base ? { light: base } : undefined}
                bounds={departmentBounds(place.lugar)} fitBoundsOptions={{ padding: padding() }} minZoom={4.5} maxZoom={19} dragRotate={false} pitchWithRotate={false} touchPitch={false}>
                <CountryLayers departments={departments} lugar={place.lugar} outline={outline} places={places} links={mapLinks} onHover={setHover} />
                {view && loaded.data && <NationalLayers shapes={loaded.data} departments={departments} view={view} lugar={place.lugar} faded={!!scale && parcels} photo={photo ? strength / 100 : undefined} onHover={setHover} format={format} />}
                {photo && <SatelliteBackground onDate={setPhotoDate} />}
                {parcels && <ParcelLayers key={place.lugar} manifest={manifest!} lugar={place.lugar!} scale={scale} selected={place.padron} pending={pending}
                  onFound={(datos) => {
                    if (pending) { setParcel({ ref: pending.ref, datos }); update({ area: map.current && areaAt(map.current, map.current.project(pending.punto)) }); }
                    setPending(null);
                  }} />}
                {topic.mvd && !lost && slots && (topic.mvd === "omnibus"
                  ? <BusTopic key={heatStart.key} initial={heatStart.filtros} slots={slots} padding={padding} onUrl={onUrl} onStop={setStop} onHover={setHover}
                    center={place.area ? areaOf(data, place.area)?.centro : undefined} />
                  : topic.mvd === "plan-veredas"
                  ? <PlanTopic key={heatStart.key} initial={heatStart.filtros} slots={slots} padding={padding} onUrl={onUrl} onSelected={setHeatSelected} onMore={() => compare("veredas")} />
                  : topic.mvd === "accion"
                  ? <ActionTopic key={heatStart.key} initial={heatStart.filtros} slots={slots} onUrl={onUrl} onSelected={setHeatSelected} />
                  : <HeatTopic key={`${topic.mvd}-${heatStart.key}`} mapa={topic.mvd} initial={heatStart.filtros} slots={slots} onUrl={onUrl} onOpen={onOpen} onSelected={setHeatSelected} />)}
                {topic.satelite && slots && <SatelliteTopic key={`${topic.satelite}-${heatStart.key}`} id={topic.satelite} initial={heatStart.filtros} slots={slots} onUrl={onUrl} />}
                {topic.montes && slots && <ForestTopic key={`montes-${heatStart.key}`} national={national} lugar={place.lugar} initial={heatStart.filtros} slots={slots} onUrl={onUrl} onHover={setHover}
                  onCensus={all.some(({ id }) => id === "bosque-plantado") ? () => choose("bosque-plantado") : undefined} />}
                <MapEvents onClick={onClick} onMove={onMove} />
                <MapControls className={styles.zoom} position="top-right" showZoom />
              </BaseMap>}
            {base === null && <small className={styles.offline}>Sin mapa de fondo</small>}
          </Boundary>
          <div ref={slot.stage} className={styles.overlay} />
          {!list && <PlaceLayers data={national} shown={place.lugares} own={own} failed={visible.some((id) => files[id] === null)}
            onToggle={(id) => update({ lugares: place.lugares.includes(id) ? place.lugares.filter((item) => item !== id) : [...place.lugares, id] })} onCount={(id) => choose(`lugares-${id}`)} />}
          {unavailable && <div className={styles.message} role="alert">No se pudieron cargar estos límites. <button onClick={() => location.reload()}>Reintentar</button></div>}
          {indicator && !unavailable && (!view || !loaded.data) && <div className={styles.message} role="status">Cargando {divisionNames[division].plural}…</div>}
          {lost && <div className={styles.message} role="status"><b>{topic.etiqueta}</b> solo existe en Montevideo. No hay datos publicados con ese detalle para el resto del país.
            <button onClick={() => toDepartment("MO")}>Ir a Montevideo</button><button onClick={() => choose("hurtos")}>Ver otro tema en {lugarName}</button></div>}
          {hover && !list && !(scale && parcels && zoom >= parcelZoom) && <div className={styles.hover}><strong>{hover.title}</strong><span>{hover.detail}</span></div>}
          {list && view && <Records key={`${view.indicador.id}-${division}-${place.lugar}`} view={view} name={division === "departamento" ? "Uruguay" : lugarName}
            choose={(id) => division === "departamento" ? toDepartment(id) : toArea({ division, id })} />}
        </section>
      </div>
      <PlaceCard shown={panel} data={data} place={place} topic={topic} view={view} manifest={manifest} parcel={parcel && place.padron && parcel.ref.padron === place.padron.padron && parcel.ref.loc === place.padron.loc ? parcel.datos : null}
        heatSlot={slot.card} heatSelected={heatSelected} stop={stop} onLine={(recorrido) => onOpen("omnibus", { recorrido })} onTab={(ver: Tab) => update({ ver })} onTopic={choose} onArea={toArea} onDepartment={toDepartment} onLinks={setLinks}
        onClear={() => { update(place.padron ? { padron: null } : { area: null }); setPending(null); }}
        onExpand={(ver) => update({ ver, ampliar: true, barrio: place.area?.division === "barrio" ? place.area.id : undefined, tema: undefined, linea: undefined })} />
      {place.ampliar && <section className={styles.expanded} aria-label={place.ver === "datos" ? "Hechos de Montevideo" : "Grafo de Montevideo"}>
        <button className={styles.back} onClick={() => update({ ampliar: false })}><X size={17} /> Volver al mapa</button>
        {place.ver === "datos" ? <Facts barrio={place.barrio} tema={place.tema} onChange={(barrio, tema) => update({ barrio, tema })} />
          : <GraphExplorer barrio={place.barrio} linea={place.linea} onChange={(at) => update(at.kind === "area" ? { barrio: at.id, linea: undefined } : { linea: at.id, barrio: undefined })} />}
      </section>}
    </main>
  </div>;
}
