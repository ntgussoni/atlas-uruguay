"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown, Expand, Map as MapIcon, X } from "lucide-react";
import { localityName, type Parcel, type ParcelsManifest } from "@/lib/catastro";
import { around, type Place, type Tab, type Topic } from "@/lib/explorar";
import { placePath, profile } from "@/lib/lugares";
import { areaOf, cardsPath, countryReading, divisionNames, minResidents, periodName, reading, yearsOf, type AreaRef, type National, type NationalCards, type NationalView, type Reading } from "@/lib/pais";
import Connections, { type MapLinks } from "./connections";
import { formatter, ranked, signed, unit, whole, type Value } from "./format";
import Info from "./info";
import { groupIcons, TopicIcon } from "./topic-icons";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";

const tabNames: Record<Tab, string> = { datos: "Datos", conexiones: "Conexiones" };
const regimes: Record<string, string> = { CO: "Propiedad común", PH: "Propiedad horizontal", UH: "Urbanización en propiedad horizontal" };

function where(item: Value, data: National) {
  const name = item.division === "departamento" ? "departamentos" : `${divisionNames[item.division!].plural} de ${areaOf(data, { division: "departamento", id: item.area!.departamento })!.nombre}`;
  return `Puesto ${whole.format(item.puesto!)} de ${whole.format(item.de!)} ${name}, de mayor a menor`;
}
export type CardProps = {
  /** Opens the panel on a phone, whatever the person chose. */
  shown: boolean;
  data: National; place: Place; topic: Topic; view: NationalView | null; manifest?: ParcelsManifest; parcel: Parcel | null;
  heatSlot: (element: HTMLElement | null) => void; heatSelected: boolean;
  /** The bus stop or line that takes the card while it is open. */
  stop: string | null; onLine: (line: string) => void;
  onTab: (tab: Tab) => void; onTopic: (id: string) => void; onArea: (area: AreaRef) => void; onDepartment: (id: string) => void;
  onClear: () => void; onExpand: (tab: Tab) => void; onLinks: (links: MapLinks) => void;
};

export default function PlaceCard(props: CardProps) {
  const { data, place, topic, view, heatSelected, shown, stop } = props;
  const [open, setOpen] = useState(place.ver === "conexiones");
  // Each stop opens the card, and on a phone it can close again to see the route.
  const [folded, setFolded] = useState<string | null>(null);
  if (!stop && folded) setFolded(null);
  const expanded = stop ? folded !== stop : open || heatSelected || shown;
  const { area: at, lugar } = place;
  const chain = useMemo(() => around(data, { area: at, lugar }), [data, at, lugar]);
  const area = chain[0] && areaOf(data, chain[0]);
  const main = view && reading(data, view.indicador.id, chain, { periodo: view.periodo.id, medida: view.medida });
  const title = place.padron ? `Padrón ${place.padron.padron}` : area?.nombre ?? "Uruguay";
  const kind = place.padron ? "Padrón" : !area ? "Todo el país" : chain[0].division === "departamento" ? "Departamento" : `${divisionNames[chain[0].division].singular[0].toUpperCase()}${divisionNames[chain[0].division].singular.slice(1)}`;
  const people = area ?? { poblacion: data.areas.departamento.reduce((sum, item) => sum + item.poblacion, 0), km2: data.areas.departamento.reduce((sum, item) => sum + item.km2, 0) };
  return <section className={styles.card} data-tour="lugar" data-open={expanded} aria-label="Lugar elegido">
    <button className={styles.grip} aria-expanded={expanded} onClick={() => stop ? setFolded(expanded ? stop : null) : setOpen(!open)}>
      <span><b>{stop ?? title}</b>{!stop && main && main.valor !== null && <small>{topic.etiqueta}{place.padron && main.area ? ` en ${main.division === "zona" ? "su zona" : main.division === "cuadro" ? "su cuadrado" : main.area.nombre}` : ""}: {signed(main)} {unit(main)}</small>}</span><ChevronDown size={18} />
    </button>
    <div className={styles.cardBody}>
      {!stop && <header>
        <small>{kind}</small><h2 aria-live="polite">{title}</h2>
        {(place.area || place.padron) && <button aria-label="Cerrar este lugar" onClick={props.onClear}><X size={17} /></button>}
        {!place.padron && area?.padrones !== undefined && <p>{whole.format(area.padrones)} padrones con valor</p>}
        {!place.padron && area?.explotaciones !== undefined && <p>{whole.format(area.explotaciones)} explotaciones con {whole.format(area.hectareas!)} ha · la zona mide {whole.format(area.km2)} km²</p>}
        {!place.padron && area?.padrones === undefined && area?.explotaciones === undefined && <p>{chain[0]?.division === "seccional" && "≈ "}{whole.format(people.poblacion)} habitantes · {people.km2 < 10 ? people.km2.toLocaleString("es-UY", { maximumFractionDigits: 2 }) : whole.format(people.km2)} km²</p>}
        {!place.padron && chain.length > 1 && <p className={styles.parents}>{chain.slice(1).map((ref) => {
          const parent = areaOf(data, ref);
          return parent && <button key={ref.division} onClick={() => ref.division === "departamento" ? props.onDepartment(ref.id) : props.onArea(ref)}>{parent.nombre}</button>;
        })}</p>}
      </header>}
      <div ref={props.heatSlot} className={styles.heatDetail} />
      {!stop && <><div className={styles.tabs} role="tablist" aria-label="Qué ver de este lugar">
        {(Object.keys(tabNames) as Tab[]).map((tab) => <button key={tab} role="tab" aria-selected={place.ver === tab} onClick={() => props.onTab(tab)}>{tabNames[tab]}</button>)}
      </div>
      {place.ver === "datos" ? <Data {...props} chain={chain} main={main ?? undefined} />
        : <Connections key={chain.map((ref) => ref.id).join()} data={data} chain={chain} onArea={props.onArea} onDepartment={props.onDepartment} onLinks={props.onLinks} onLine={props.onLine}
          onGraph={place.lugar === "MO" ? () => props.onExpand("conexiones") : undefined} />}</>}
    </div>
  </section>;
}

/** Everything known about a place in one list: one line per value, and its history inside. */
function Data({ data, place, topic, view, manifest, parcel, chain, main, onTopic, onDepartment, onArea, onExpand }: CardProps & { chain: AreaRef[]; main?: Reading }) {
  const cards = useFile<NationalCards>(cardsPath).data;
  const read = (id: string): Value | undefined => chain.length ? reading(data, id, chain) : countryReading(data, id);
  const finest = chain[0]?.division;
  const groups = profile.map(({ grupo, ids }) => ({ grupo, rows: ids.flatMap((id) => {
    const item = id === topic.id ? undefined : read(id);
    return item && item.valor !== null ? [item] : [];
  }) }));
  // Inside a department, a value of the whole department is not about this place. It waits in its own list.
  const wide = finest && finest !== "departamento" ? groups.flatMap(({ rows }) => rows.filter((item) => item.division === "departamento")) : [];
  const rows = (list: Value[], common?: string) => <ul>{list.map((item) => <Row key={item.indicador.id} item={item} common={common} data={data} cards={cards} lugar={place.lugar} own={!finest || item.division === finest} onTopic={onTopic} />)}</ul>;
  const page = chain.map((ref) => placePath(data, ref)).find(Boolean);
  const current: Value | undefined = main ?? (view && !chain.length ? countryReading(data, view.indicador.id, { periodo: view.periodo.id, medida: view.medida }) : undefined);
  return <>
    {place.padron && manifest && <ParcelFacts place={place.padron} parcel={parcel} manifest={manifest} />}
    {current && <div className={styles.main}>
      <h3><TopicIcon id={topic.id} grupo={topic.grupo} size={16} />{topic.etiqueta}</h3>
      <p><strong>{signed(current)}</strong> {current.valor !== null && current.unidad !== "año" && current.unidad}</p>
      <small>{periodName(current.periodo)}{current.area && (place.padron || current.division !== finest) && ` · Dato de ${current.division === "departamento" ? `todo el departamento de ${current.area.nombre}` : current.area.nombre}`}</small>
      {ranked(current) && <small>{where(current, data)}.</small>}
      {current.valor === null && current.total !== null && <small>No calculamos la tasa porque viven menos de {minResidents} personas.</small>}
      <History item={current} data={data} cards={cards} lugar={place.lugar} />
    </div>}
    {view && !place.lugar && <Top view={view} choose={(id) => view.division === "departamento" ? onDepartment(id) : onArea({ division: view.division, id })} />}
    {finest && <p className={styles.key}><i className={styles.track}><em style={{ left: "75%" }} /></i>El punto compara con {finest === "departamento" ? "los otros departamentos" : `${finest === "barrio" || finest === "cuadro" ? "los otros" : "las otras"} ${divisionNames[finest].plural} del departamento`}: a la derecha, los valores más altos.</p>}
    {groups.map(({ grupo, rows: all }) => {
      const list = all.filter((item) => !wide.includes(item)), Icon = groupIcons[grupo];
      // The unit that most lines share is said once, in the heading.
      const units = list.map(unit), common = units.toSorted((a, b) => units.filter((item) => item === b).length - units.filter((item) => item === a).length)[0];
      const shared = units.filter((item) => item === common).length > 1 ? common : undefined;
      return list.length > 0 && <section key={grupo} className={styles.facts}><h3><Icon size={16} aria-hidden="true" />{grupo}{shared && <small>{shared}</small>}</h3>{rows(list, shared)}</section>;
    })}
    {wide.length > 0 && <details className={styles.wide}><summary>Datos de todo {areaOf(data, chain.at(-1)!)!.nombre}<ChevronDown size={16} /></summary><div className={styles.facts}>{rows(wide)}</div></details>}
    {(page || place.lugar === "MO") && <p className={styles.actions}>
      {page && <Link href={page}>Ficha completa y comparación <ArrowRight size={15} /></Link>}
      {place.lugar === "MO" && <button onClick={() => onExpand("datos")}>Comparaciones de Montevideo <Expand size={14} /></button>}
    </p>}
  </>;
}

function Row({ item, common, data, cards, lugar, own, onTopic }: { item: Value; common?: string; data: National; cards?: NationalCards; lugar: string | null; own: boolean; onTopic: (id: string) => void }) {
  const { indicador } = item, position = ranked(item) ? 1 - (item.puesto! - 1) / (item.de! - 1) : null;
  return <li><details name="dato">
    <summary data-ranked={position !== null}>
      <span>{indicador.etiqueta}{!own && item.area && item.division !== "departamento" && <small>{item.area.nombre}</small>}</span>
      <b>{signed(item)}{unit(item) !== common && <small>{unit(item)}</small>}</b>
      {position === null ? null : <i className={styles.track} title={where(item, data)}><em style={{ left: `${position * 100}%` }} /></i>}
    </summary>
    <div>
      {ranked(item) && <p>{where(item, data)}.</p>}
      {item.medida === "tasa" && item.total !== null && <p>{whole.format(item.total)} {indicador.unidad} en total. {periodName(item.periodo)}.</p>}
      <History item={item} data={data} cards={cards} lugar={lugar} />
      <div className={styles.rowActions}><button onClick={() => onTopic(indicador.id)}><MapIcon size={14} /> Ver en el mapa</button>{indicador.nota && <Info label={`Qué mide ${indicador.etiqueta}`}><p>{indicador.nota}</p></Info>}</div>
    </div>
  </details></li>;
}

/** The years of a series and, for some crimes, the hours of the day. */
function History({ item, data, cards, lugar }: { item: Value; data: National; cards?: NationalCards; lugar: string | null }) {
  const years = yearsOf(data, item.indicador, item.area && { division: item.division!, id: item.area.id });
  const hours = item.division === "departamento" && lugar ? cards?.horas.valores[lugar]?.[item.indicador.id] : undefined;
  return <>
    {years.length > 1 && years.some((year) => year.valor) && <Bars title={`Total de ${item.indicador.unidad} por año`} values={years.map(({ id, valor }) => ({ id, texto: id, valor }))} />}
    {hours && <Bars title={`Según la hora, en ${cards!.horas.anio}`} values={hours.map((valor, hour) => ({ id: String(hour), texto: `${hour} h`, valor }))} />}
  </>;
}

function Bars({ title, values }: { title: string; values: { id: string; texto: string; valor: number }[] }) {
  const top = Math.max(...values.map((item) => item.valor), 1), few = values.length < 13;
  return <figure className={styles.bars}>
    <figcaption>{title}</figcaption>
    <ol>{values.map((item) => <li key={item.id} title={`${item.texto}: ${whole.format(item.valor)}`}>
      <span className="sr-only">{item.texto}: {whole.format(item.valor)}</span>
      {few && <b aria-hidden="true">{item.valor >= 10000 ? `${whole.format(item.valor / 1000)} mil` : whole.format(item.valor)}</b>}
      <i style={{ height: `${Math.max(item.valor / top * 44, item.valor ? 2 : 0)}px` }} />
      <small aria-hidden="true">{few || Number(item.id) % 6 === 0 ? item.texto : ""}</small></li>)}</ol>
  </figure>;
}

function Top({ view, choose }: { view: NationalView; choose: (id: string) => void }) {
  const format = formatter(view), rows = view.filas.filter((row) => row.valor !== null);
  return <section className={styles.facts}><h3>Dónde es más alto</h3>
    <ol className={styles.top}>{rows.slice(0, 5).map((row) => <li key={row.id}><button onClick={() => choose(row.id)}><span>{row.puesto}. {row.nombre}</span><b>{format(row.valor)}</b></button></li>)}</ol>
  </section>;
}

function ParcelFacts({ place, parcel, manifest }: { place: NonNullable<Place["padron"]>; parcel: Parcel | null; manifest: ParcelsManifest }) {
  const row = (name: string, value: string | false | undefined) => value && <div><dt>{name}</dt><dd>{value}</dd></div>;
  const units = parcel?.unidades && parcel.unidades > 1 ? parcel.unidades : 0;
  return <div className={styles.parcel}>
    <div className={styles.parcelName}>{localityName(manifest, place.departamento, place.loc)}{parcel?.reg && ` · ${regimes[parcel.reg] ?? parcel.reg}`}
      <Info label="Qué es el valor catastral"><p>El valor catastral se usa para calcular impuestos. No es el precio de venta.</p>
        {parcel && parcel.vtotal === undefined && <p>El registro publicado no trae el valor de este padrón.</p>}
        <p><a href={manifest.fuente} target="_blank" rel="noreferrer">{manifest.organismo}</a></p></Info></div>
    {!parcel ? <p role="status">Buscando el padrón en el mapa…</p> : <dl>
      {row("Terreno", parcel.ha !== undefined ? `${parcel.ha.toLocaleString("es-UY", { maximumFractionDigits: 1 })} ha` : parcel.terreno ? `${whole.format(parcel.terreno)} m²` : undefined)}
      {row("Construido", !!parcel.edificado && `${whole.format(parcel.edificado)} m²`)}
      {row("Unidades", !!units && whole.format(units))}
      {row("Construcción más antigua", !!parcel.anio && String(parcel.anio))}
      {row("Valor catastral del terreno", !units && !!parcel.vterreno && `$ ${whole.format(parcel.vterreno)}`)}
      {row(units ? "Valor catastral de todas las unidades" : "Valor catastral total", !!parcel.vtotal && `$ ${whole.format(parcel.vtotal)}`)}
      {row("Sección catastral", parcel.sec !== undefined && String(parcel.sec))}
    </dl>}
  </div>;
}
