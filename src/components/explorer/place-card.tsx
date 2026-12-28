"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowRight, ChevronDown, Expand, X } from "lucide-react";
import { compareNames, routesAt, type AtlasGraph } from "@/lib/explorer";
import { localityName, type Parcel, type ParcelsManifest } from "@/lib/catastro";
import { around, type Place, type Tab, type Topic } from "@/lib/explorar";
import { areaOf, cardsPath, divisionNames, minResidents, periodName, reading, type AreaRef, type National, type NationalCards, type NationalView, type Reading } from "@/lib/pais";
import { formatter, whole } from "./format";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";

const tabNames: Record<Tab, string> = { resumen: "Resumen", hechos: "Hechos", conexiones: "Conexiones" };
/** The short profile of any place. Each value comes from the finest area that has it. */
const profile = ["hurtos", "rapinas", "violencia-domestica", "a-pie-espacios-publicos", "a-pie-salud-asse", "a-pie-escuelas", "a-pie-supermercados", "valor-terreno", "anio-construccion", "roturas-agua", "saneamiento", "universidad"];
const series = ["hurtos", "rapinas", "lesiones", "violencia-domestica", "abigeato", "homicidios", "roturas-agua"];
const hourNames: Record<string, string> = { rapinas: "Rapiñas", lesiones: "Lesiones", hurtos: "Hurtos" };
const regimes: Record<string, string> = { CO: "Propiedad común", PH: "Propiedad horizontal", UH: "Urbanización en propiedad horizontal" };

function where(item: Reading, data: National) {
  const name = item.division === "departamento" ? "departamentos" : `${divisionNames[item.division].plural} de ${areaOf(data, { division: "departamento", id: item.area.departamento })!.nombre}`;
  return `Puesto ${whole.format(item.puesto!)} de ${whole.format(item.de)} ${name}`;
}
/** The name already says what is counted, so the list only needs the base of a rate. */
const unit = (item: Reading) => item.medida === "tasa" ? `cada ${whole.format(item.indicador.por!)} hab.` : item.unidad;
const label = (item: Reading["indicador"]) => item.id.startsWith("a-pie-") ? `${item.etiqueta}, a pie` : item.etiqueta;

export type CardProps = {
  data: National; place: Place; topic: Topic; view: NationalView | null; manifest?: ParcelsManifest; parcel: Parcel | null;
  heatSlot: (element: HTMLElement | null) => void; heatSelected: boolean;
  onTab: (tab: Tab) => void; onTopic: (id: string) => void; onArea: (area: AreaRef) => void; onDepartment: (id: string) => void;
  onClear: () => void; onExpand: (tab: Tab) => void;
};

export default function PlaceCard(props: CardProps) {
  const { data, place, topic, view, heatSelected } = props;
  const [open, setOpen] = useState(false);
  const chain = around(data, place);
  const area = chain[0] && areaOf(data, chain[0]);
  const main = view && reading(data, view.indicador.id, chain, { periodo: view.periodo.id, medida: view.medida });
  const title = place.padron ? `Padrón ${place.padron.padron}` : area?.nombre ?? "Uruguay";
  const kind = place.padron ? "Padrón" : !area ? "Todo el país" : chain[0].division === "departamento" ? "Departamento" : `${divisionNames[chain[0].division].singular[0].toUpperCase()}${divisionNames[chain[0].division].singular.slice(1)}`;
  const people = area ?? { poblacion: data.areas.departamento.reduce((sum, item) => sum + item.poblacion, 0), km2: data.areas.departamento.reduce((sum, item) => sum + item.km2, 0) };
  return <section className={styles.card} data-open={open || heatSelected} aria-label="Lugar elegido">
    <button className={styles.grip} aria-expanded={open} onClick={() => setOpen(!open)}>
      <span><b>{title}</b>{main && main.valor !== null && <small>{topic.etiqueta}: {formatter(main)(main.valor)} {main.unidad !== "año" && main.unidad}</small>}</span><ChevronDown size={18} />
    </button>
    <div className={styles.cardBody}>
      <div ref={props.heatSlot} className={styles.heatDetail} />
      <header>
        <small>{kind}</small><h2 aria-live="polite">{title}</h2>
        {(place.area || place.padron) && <button aria-label="Cerrar este lugar" onClick={props.onClear}><X size={17} /></button>}
        {!place.padron && <p>{chain[0]?.division === "seccional" && "≈ "}{whole.format(people.poblacion)} habitantes en 2023 · {people.km2 < 10 ? people.km2.toLocaleString("es-UY", { maximumFractionDigits: 2 }) : whole.format(people.km2)} km²</p>}
        {!place.padron && chain.length > 1 && <p className={styles.parents}>{chain.slice(1).map((ref) => {
          const parent = areaOf(data, ref);
          return parent && <button key={ref.division} onClick={() => ref.division === "departamento" ? props.onDepartment(ref.id) : props.onArea(ref)}>{parent.nombre}</button>;
        })}</p>}
      </header>
      <div className={styles.tabs} role="tablist" aria-label="Qué ver de este lugar">
        {(Object.keys(tabNames) as Tab[]).map((tab) => <button key={tab} role="tab" aria-selected={place.ver === tab} onClick={() => props.onTab(tab)}>{tabNames[tab]}</button>)}
      </div>
      {place.ver === "resumen" ? <Summary {...props} chain={chain} main={main ?? undefined} />
        : place.ver === "hechos" ? <Facts {...props} chain={chain} /> : <Connections {...props} chain={chain} />}
    </div>
  </section>;
}

type Part = CardProps & { chain: AreaRef[] };

function Summary({ data, place, topic, view, manifest, parcel, chain, main, onTopic, onDepartment, onArea }: Part & { main?: Reading }) {
  const barrio = chain.find((ref) => ref.division === "barrio");
  const rows = profile.flatMap((id) => {
    if (id === topic.id) return [];
    const item = reading(data, id, chain);
    return item && item.valor !== null ? [item] : [];
  });
  return <>
    {place.padron && manifest && <ParcelFacts place={place.padron} parcel={parcel} manifest={manifest} />}
    {view && (main ? <div className={styles.main}>
      <small>{topic.etiqueta} · {periodName(main.periodo)}</small>
      {(place.padron || main.division !== chain[0]?.division) && <small>Dato de {main.division === "departamento" ? `todo el departamento de ${main.area.nombre}` : main.area.nombre}</small>}
      <p><strong>{formatter(main)(main.valor)}</strong> {main.valor !== null && main.unidad !== "año" && main.unidad}</p>
      {main.puesto && main.de > 1 && main.indicador.id !== "anio-construccion" && <p>{where(main, data)}, de mayor a menor.</p>}
      {main.valor === null && main.total !== null && <p>No calculamos la tasa porque viven menos de {minResidents} personas.</p>}
      {main.medida === "tasa" && main.total !== null && <p>Son {whole.format(main.total)} {main.indicador.unidad} en total.</p>}
    </div> : !place.lugar && <Top view={view} choose={(id) => view.division === "departamento" ? onDepartment(id) : onArea({ division: view.division, id })} />)}
    {rows.length > 0 && <div className={styles.profile}>
      <h3>Más datos de este lugar</h3>
      <ul>{rows.map((item) => <li key={item.indicador.id}><button onClick={() => onTopic(item.indicador.id)}>
        <span>{label(item.indicador)}<small>{item.division !== chain[0]?.division && `${item.division === "departamento" ? "Todo el departamento" : item.area.nombre} · `}{item.puesto && item.de > 1 && item.indicador.id !== "anio-construccion" && where(item, data)}</small></span>
        <b>{formatter(item)(item.valor)}{item.indicador.id !== "anio-construccion" && <small>{unit(item)}</small>}</b>
      </button></li>)}</ul>
    </div>}
    {barrio && <Link className={styles.action} href={`/barrios/${barrio.id}`}>Ficha completa del barrio <ArrowRight size={15} /></Link>}
  </>;
}

function Top({ view, choose }: { view: NationalView; choose: (id: string) => void }) {
  const format = formatter(view), rows = view.filas.filter((row) => row.valor !== null);
  return <div className={styles.profile}>
    <h3>{view.indicador.etiqueta}: los valores más altos</h3>
    <ol>{rows.slice(0, 5).map((row) => <li key={row.id}><button onClick={() => choose(row.id)}>
      <span>{row.puesto}. {row.nombre}</span><b>{format(row.valor)}</b></button></li>)}</ol>
    <p>{view.unidad} · {periodName(view.periodo)}. Tocá un departamento para ver sus barrios, localidades y zonas.</p>
  </div>;
}

function ParcelFacts({ place, parcel, manifest }: { place: NonNullable<Place["padron"]>; parcel: Parcel | null; manifest: ParcelsManifest }) {
  const row = (name: string, value: string | false | undefined) => value && <div><dt>{name}</dt><dd>{value}</dd></div>;
  const units = parcel?.unidades && parcel.unidades > 1 ? parcel.unidades : 0;
  return <div className={styles.parcel}>
    <p>{localityName(manifest, place.departamento, place.loc)}{parcel?.reg && ` · ${regimes[parcel.reg] ?? parcel.reg}`}</p>
    {!parcel ? <p role="status">Buscando el padrón en el mapa…</p> : <dl>
      {row("Superficie del terreno", parcel.ha !== undefined ? `${parcel.ha.toLocaleString("es-UY", { maximumFractionDigits: 1 })} ha` : parcel.terreno ? `${whole.format(parcel.terreno)} m²` : undefined)}
      {row("Superficie construida", !!parcel.edificado && `${whole.format(parcel.edificado)} m²`)}
      {row("Unidades", !!units && whole.format(units))}
      {row("Año de la construcción más antigua", !!parcel.anio && String(parcel.anio))}
      {row("Valor catastral del terreno", !units && !!parcel.vterreno && `$ ${whole.format(parcel.vterreno)}`)}
      {row(units ? "Valor catastral de todas las unidades" : "Valor catastral total", !!parcel.vtotal && `$ ${whole.format(parcel.vtotal)}`)}
      {row("Sección catastral", parcel.sec !== undefined && String(parcel.sec))}
    </dl>}
    <p>El valor catastral se usa para calcular impuestos. No es el precio de venta. {parcel && parcel.vtotal === undefined && "El registro publicado no trae el valor de este padrón. "}
      <a href={manifest.fuente} target="_blank" rel="noreferrer">{manifest.organismo}</a></p>
  </div>;
}

function Bars({ title, note, values, format }: { title: string; note?: string; values: { id: string; texto: string; valor: number; parcial?: boolean }[]; format: (value: number) => string }) {
  const top = Math.max(...values.map((item) => item.valor), 1);
  return <figure className={styles.bars}>
    <figcaption><b>{title}</b>{note && <small>{note}</small>}</figcaption>
    <ol>{values.map((item) => <li key={item.id} title={`${item.texto}: ${format(item.valor)}`}>
      <span className="sr-only">{item.texto}: {format(item.valor)}</span>
      {values.length < 13 && <b aria-hidden="true">{format(item.valor)}</b>}
      <i style={{ height: `${Math.max(item.valor / top * 64, item.valor ? 2 : 0)}px` }} />
      <small aria-hidden="true">{values.length > 13 ? Number(item.id) % 6 ? "" : item.texto : item.texto}</small></li>)}</ol>
  </figure>;
}

function Facts({ data, place, chain, onExpand }: Part) {
  const cards = useFile<NationalCards>(cardsPath);
  // Only full years: the last one is still growing.
  const found = series.flatMap((id) => {
    const indicator = data.indicadores.find((item) => item.id === id)!;
    const country = !chain.length;
    const ref = country ? undefined : chain.find((item) => indicator.valores[item.division]);
    if (!country && !ref) return [];
    const index = ref ? data.areas[ref.division]!.findIndex((area) => area.id === ref.id) : -1;
    const years = indicator.periodos.filter((item) => /^\d{4}$/.test(item.id) && item.hasta.slice(5, 7) === "12").sort((a, b) => a.id.localeCompare(b.id)).slice(-8);
    const values = years.map((year) => {
      const list = indicator.valores[ref?.division ?? "departamento"]![year.id];
      return { id: year.id, texto: year.id, valor: ref ? list[index] ?? 0 : list.reduce<number>((sum, value) => sum + (value ?? 0), 0) };
    });
    return values.length > 1 && values.some((item) => item.valor) ? [{ indicator, ref, values }] : [];
  });
  const hours = place.lugar ? cards.data?.horas.valores[place.lugar] : undefined;
  const department = place.lugar && areaOf(data, { division: "departamento", id: place.lugar })!.nombre;
  return <>
    {place.lugar === "MO" && <button className={styles.expand} onClick={() => onExpand("hechos")}><Expand size={16} /><span>Abrir las comparaciones de Montevideo<small>Reclamos, denuncias, tránsito y veredas, con sus límites</small></span></button>}
    {found.map(({ indicator, ref, values }) => <Bars key={indicator.id} title={indicator.etiqueta} format={whole.format} values={values}
      note={`${indicator.unidad} por año${ref && ref !== chain[0] ? ` · ${areaOf(data, ref)?.nombre}` : ""}`} />)}
    {cards.data && hours && Object.entries(hours).map(([id, list]) => <Bars key={id} title={`${hourNames[id]} según la hora`} format={whole.format}
      note={`Denuncias de ${cards.data!.horas.anio} · ${department}`} values={list.map((valor, hour) => ({ id: String(hour), texto: `${hour} h`, valor }))} />)}
    {hours && <p className={styles.small}>No mostramos la hora de los hurtos, porque la mayoría de las denuncias no la registra.</p>}
    {cards.failed && <p role="alert" className={styles.error}>No se pudieron cargar las horas.</p>}
  </>;
}

function Connections({ data, place, chain, onDepartment, onArea, onExpand }: Part) {
  const cards = useFile<NationalCards>(cardsPath);
  const barrio = chain.find((ref) => ref.division === "barrio");
  const graph = useFile<AtlasGraph>(barrio ? "/data/graph.json" : null);
  if (!place.lugar) return <p className={styles.small}>Elegí un departamento para ver con cuáles se conecta por ómnibus directo.</p>;
  const name = (id: string) => areaOf(data, { division: "departamento", id })!.nombre;
  const links = cards.data?.omnibus.servicios[place.lugar] ?? [];
  let near: ReactNode = null;
  if (barrio && graph.data) {
    const lines = routesAt(graph.data, barrio.id).sort((a, b) => compareNames(a.id, b.id));
    const ids = new Set(lines.map((line) => line.id)), shared = new Map<string, number>();
    for (const route of graph.data.routes) if (ids.has(route.id)) for (const other of Object.keys(route.stops)) if (other !== barrio.id) shared.set(other, (shared.get(other) ?? 0) + 1);
    const top = [...shared].sort((a, b) => b[1] - a[1]).slice(0, 8);
    near = <><div className={styles.profile}><h3>{lines.length} líneas paran en {areaOf(data, barrio)!.nombre}</h3>
      <p className={styles.lines}>{lines.map((line) => <Link key={line.id} href={`/montevideo?linea=${encodeURIComponent(line.id)}`}>{line.id}</Link>)}</p></div>
      <Links title="Barrios con más líneas en común" unit="líneas" rows={top.map(([id, value]) => ({ id, nombre: areaOf(data, { division: "barrio", id })?.nombre ?? id, value, choose: () => onArea({ division: "barrio", id }) }))} /></>;
  }
  return <>
    {place.lugar === "MO" && <button className={styles.expand} onClick={() => onExpand("conexiones")}><Expand size={16} /><span>Abrir el grafo de barrios y líneas<small>Qué líneas unen cada par de barrios</small></span></button>}
    {barrio && !graph.data && <p role={graph.failed ? "alert" : "status"}>{graph.failed ? "No se pudieron cargar las líneas." : "Cargando líneas…"}</p>}
    {near}
    {links.length > 0 && <><Links title={`Ómnibus directos desde ${name(place.lugar)}`} unit="por semana" rows={links.slice(0, 10).map(([id, value]) => ({ id, nombre: name(id), value, choose: () => onDepartment(id) }))} />
      <p className={styles.small}>Servicios interdepartamentales que paran en los dos departamentos, según los horarios del Ministerio de Transporte consultados el {cards.data!.omnibus.consultado.split("-").reverse().join("/")}. No incluye las líneas locales.</p></>}
    {cards.failed && <p role="alert" className={styles.error}>No se pudieron cargar los ómnibus.</p>}
  </>;
}

function Links({ title, unit, rows }: { title: string; unit: string; rows: { id: string; nombre: string; value: number; choose: () => void }[] }) {
  const top = Math.max(...rows.map((row) => row.value));
  return <div className={styles.profile}><h3>{title}</h3><ul>{rows.map((row) => <li key={row.id}><button className={styles.link} onClick={row.choose}>
    <span>{row.nombre}</span><i style={{ width: `${row.value / top * 100}%` }} /><b>{whole.format(row.value)}<small>{unit}</small></b></button></li>)}</ul></div>;
}
