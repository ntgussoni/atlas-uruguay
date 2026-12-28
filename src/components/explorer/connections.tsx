"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, BusFront, ChevronDown, Expand, Search } from "lucide-react";
import { busesPath, clock, daysOf, destinations, sharedPlaces, suburbanLines, type BusNetwork, type Destination, type Service } from "@/lib/buses";
import { normalizeName } from "@/lib/data";
import { compareNames, type AtlasGraph } from "@/lib/explorer";
import { areaOf, type AreaRef, type Division, type National } from "@/lib/pais";
import { whole } from "./format";
import Info from "./info";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";

/** What the map draws while this tab is open: a line from the place to each destination. */
export type MapLinks = { desde: AreaRef; hacia: AreaRef[]; /** The lines of one open connection stand out. */ activo: boolean } | null;
const refOf = (key: string): AreaRef => { const [division, id] = key.split("."); return { division: division as Division, id }; };
const date = (value: string) => value.split("-").reverse().join("/");
const few = 8;

type Props = { data: National; chain: AreaRef[]; onArea: (area: AreaRef) => void; onDepartment: (id: string) => void; onLinks: (links: MapLinks) => void; onGraph?: () => void };

export default function Connections({ data, chain, onArea, onDepartment, onLinks, onGraph }: Props) {
  const buses = useFile<BusNetwork>(busesPath);
  const department = chain.at(-1);
  // A police precinct has no bus stops of its own in the sources, so its department answers.
  const here = useMemo(() => chain.find(({ division, id }) => division === "barrio" || (division === "localidad" && !id.startsWith("MO"))) ?? chain.at(-1), [chain]);
  const barrio = here?.division === "barrio" ? here : undefined;
  const graph = useFile<AtlasGraph>(barrio ? "/data/graph.json" : null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ id: string; hacia: AreaRef[] } | null>(null);
  const search = normalizeName(query);
  const matches = (...names: (string | null | undefined)[]) => !search || normalizeName(names.join(" ")).includes(search);
  const nameOf = (ref: AreaRef) => areaOf(data, ref)?.nombre ?? ref.id;
  const toPlace = (ref: AreaRef) => ref.division === "departamento" ? onDepartment(ref.id) : onArea(ref);

  const far = useMemo(() => buses.data && here && !barrio ? destinations(buses.data, here) : [], [buses.data, here, barrio]);
  const near = useMemo(() => buses.data && here ? suburbanLines(buses.data, here) : [], [buses.data, here]);
  const city = useMemo(() => barrio && graph.data ? graph.data.routes.filter((route) => route.stops[barrio.id]).toSorted((a, b) => compareNames(a.id, b.id)) : [], [graph.data, barrio]);
  /** Neighborhoods and towns that a line of this place reaches without a change. */
  const reached = useMemo(() => !here || here.division === "departamento" ? [] : sharedPlaces([
    ...city.map((route) => ({ linea: route.id, lugares: Object.keys(route.stops).map((id) => `barrio.${id}`) })),
    ...near.map(({ linea }) => ({ linea: linea.codigo, lugares: Object.keys(linea.lugares).filter((key) => !key.startsWith("departamento.")) })),
  ], `${here.division}.${here.id}`), [here, city, near]);
  const linkOf = (item: Destination): AreaRef[] => item.departamento ? [{ division: item.id === item.departamento ? "departamento" : "localidad", id: item.id }] : [];

  useEffect(() => {
    // Every destination of a town reads well at once. The dozens of a neighborhood or a suburban town do not.
    if (here) onLinks({ desde: here, hacia: open?.hacia ?? far.flatMap(linkOf), activo: !!open });
  }, [here, far, open, onLinks]);
  useEffect(() => () => onLinks(null), [onLinks]);

  if (!here || !department) return <>
    <p className={styles.small}>Elegí un lugar para ver qué ómnibus paran ahí y a dónde llegan. También podés tocarlo en el mapa.</p>
    <div className={styles.pick}>{data.areas.departamento.toSorted((a, b) => a.nombre.localeCompare(b.nombre, "es")).map((area) => <button key={area.id} onClick={() => onDepartment(area.id)}>{area.nombre}</button>)}</div>
  </>;
  if (buses.failed || graph.failed) return <p role="alert" className={styles.error}>No se pudieron cargar los ómnibus.</p>;
  if (!buses.data || (barrio && !graph.data)) return <p role="status">Cargando los ómnibus…</p>;
  const { interdepartamental: net, suburbano } = buses.data;
  const name = nameOf(here);
  const toggle = (id: string, hacia: AreaRef[]) => (isOpen: boolean) => setOpen((state) => isOpen ? { id, hacia } : state?.id === id ? null : state);
  const stopsOf = (keys: string[]) => keys.filter((key) => !key.startsWith("departamento.") && key !== `${here.division}.${here.id}`).map(refOf);
  const placeName = (key: string) => nameOf(refOf(key));
  const longList = far.map((item) => ({ ...item, nombre: item.departamento === item.id ? nameOf({ division: "departamento", id: item.id }) : item.nombre })).filter((item) => matches(item.nombre));
  const suburban = near.filter(({ linea }) => matches(linea.codigo, linea.nombre, ...Object.keys(linea.lugares).map(placeName)));
  const urban = city.filter((route) => matches(route.id, route.name, ...Object.keys(route.stops).map((id) => placeName(`barrio.${id}`))));
  const places = reached.filter(({ lugar }) => matches(placeName(lugar)));
  const nothing = !far.length && !near.length && !city.length;

  return <>
    {!nothing && <label className={styles.topicSearch}><Search size={15} /><span className="sr-only">Buscar un destino o una línea</span>
      <input placeholder="¿A dónde querés ir?" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
    {nothing && <p className={styles.small}>Ningún ómnibus de los horarios publicados para en {name}.
      {here !== department && <button className={styles.textButton} onClick={() => onDepartment(department.id)}>Ver los de {nameOf(department)}</button>}</p>}
    {search && !longList.length && !suburban.length && !urban.length && !places.length && <p className={styles.small}>Ningún ómnibus directo desde {name} coincide con esa búsqueda.</p>}

    <List key={`far-${query}`} title="Interdepartamentales" note={<p>Ómnibus que van directo, sin trasbordo. Horarios del Ministerio de Transporte del {date(net.desde)} al {date(net.hasta)}. Confirmá el horario con la empresa antes de viajar.</p>}
      rows={longList.map((item) => <Way key={item.id} title={item.nombre} detail={`${whole.format(item.semana)} por semana`} onToggle={toggle(item.id, linkOf(item))}>
        <Trips item={item} from={name} />
        {linkOf(item).map((ref) => <button key={ref.id} className={styles.textButton} onClick={() => toPlace(ref)}>Ir a {item.nombre} <ArrowRight size={14} /></button>)}
      </Way>)} />

    <List key={`city-${query}`} title={`Líneas de Montevideo en ${name}`} note={<p>Líneas del STM con al menos una parada en el barrio.</p>}
      rows={urban.map((route) => <Way key={route.id} code={route.id} title={route.name ?? `Línea ${route.id}`} onToggle={toggle(`stm-${route.id}`, stopsOf(Object.keys(route.stops).map((id) => `barrio.${id}`)))}>
        <p>Para en {Object.keys(route.stops).map((id) => placeName(`barrio.${id}`)).toSorted((a, b) => a.localeCompare(b, "es")).join(", ")}.</p>
        <Link className={styles.textButton} href={`/montevideo?linea=${encodeURIComponent(route.id)}`}>Ver el recorrido y los ómnibus en vivo <ArrowRight size={14} /></Link>
      </Way>)} />

    <List key={`places-${query}`} title="A dónde llegás sin trasbordo" rows={places.map(({ lugar, lineas }) => <Way key={lugar} title={placeName(lugar)} detail={lineas.length === 1 ? `Línea ${lineas[0]}` : `${lineas.length} líneas`} onToggle={toggle(lugar, [refOf(lugar)])}>
      <p className={styles.lines}>{lineas.map((line) => <span key={line}>{line}</span>)}</p>
      <button className={styles.textButton} onClick={() => toPlace(refOf(lugar))}>Ir a {placeName(lugar)} <ArrowRight size={14} /></button>
    </Way>)} />

    <List key={`near-${query}`} title={here.division === "departamento" ? "Suburbanos" : `Suburbanos en ${name}`}
      note={<p>Líneas metropolitanas, con los viajes de un día hábil que paran en {name}. Horarios del Ministerio de Transporte del {date(suburbano.desde)} al {date(suburbano.hasta)}.</p>}
      rows={suburban.map(({ linea, viajes }) => <Way key={`${linea.empresa}-${linea.codigo}`} code={linea.codigo} title={linea.nombre ?? linea.empresa} detail={`${whole.format(viajes)} por día`} onToggle={toggle(`${linea.empresa}-${linea.codigo}`, stopsOf(Object.keys(linea.lugares)))}>
        <p><b>{linea.empresa}</b> · Toda la línea hace {linea.viajes[0]} viajes por día hábil, {linea.viajes[1]} los sábados y {linea.viajes[2]} los domingos.</p>
        <p>Para en {Object.keys(linea.lugares).filter((key) => !key.startsWith("departamento.")).map(placeName).toSorted((a, b) => a.localeCompare(b, "es")).join(", ")}.</p>
      </Way>)} />
    {onGraph && <p className={styles.actions}><button onClick={onGraph}>Grafo de barrios y líneas <Expand size={14} /></button></p>}
  </>;
}

function List({ title, note, rows }: { title: string; note?: ReactNode; rows: ReactNode[] }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  return <section className={styles.facts}><h3><BusFront size={16} aria-hidden="true" />{title}{note && <Info label={`De dónde sale: ${title}`}>{note}</Info>}</h3>
    <ul>{all ? rows : rows.slice(0, few)}</ul>
    {rows.length > few && !all && <button className={styles.textButton} onClick={() => setAll(true)}>Ver {rows.length === few + 1 ? "uno" : `${rows.length - few}`} más</button>}
  </section>;
}

function Way({ code, title, detail, onToggle, children }: { code?: string; title: string; detail?: string; onToggle: (open: boolean) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <li><details name="conexion" onToggle={(event) => { setOpen(event.currentTarget.open); onToggle(event.currentTarget.open); }}>
    <summary className={styles.way}>{code && <b className={styles.code}>{code}</b>}<span>{title}</span>{detail && <small>{detail}</small>}<ChevronDown size={15} /></summary>
    {open && <div>{children}</div>}
  </details></li>;
}

function Trips({ item, from }: { item: Destination; from: string }) {
  const [back, setBack] = useState(!item.ida.length);
  const [all, setAll] = useState(false);
  const list = back ? item.vuelta : item.ida;
  const stops = (service: Service) => `${service.sale.parada} a ${service.llega.parada}`;
  return <>
    <div className={styles.direction} role="group" aria-label="Sentido">
      <button aria-pressed={!back} disabled={!item.ida.length} onClick={() => { setBack(false); setAll(false); }}>Hacia {item.nombre}</button>
      <button aria-pressed={back} disabled={!item.vuelta.length} onClick={() => { setBack(true); setAll(false); }}>Hacia {from}</button>
    </div>
    <ol className={styles.trips}>{(all ? list : list.slice(0, 10)).map((service, i) => <li key={i}>
      <b>{clock(service.sale.minuto)} <ArrowRight size={12} aria-label="llega" /> {clock(service.llega.minuto)}</b><span>{service.empresa}</span>
      <small>{daysOf(service.dias)} · {stops(service)}</small></li>)}</ol>
    {list.length > 10 && !all && <button className={styles.textButton} onClick={() => setAll(true)}>Ver los {list.length} horarios</button>}
  </>;
}
