"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Cable, CarTaxiFront, Check, Gauge, Hourglass, LocateFixed, Map as MapIcon, Minus, Navigation, Plug, RotateCw, Search, Share2, TriangleAlert, X, Zap, type LucideIcon } from "lucide-react";
import { AtlasMark } from "@/components/atlas-brand";
import { Map as BaseMap, type MapRef } from "@/components/ui/map";
import { ageText, cableNames, chargerNetworks, chargerSourceUrl, connectorStateNames, connectorStateText, connectorText, connectorTypes, directions, distance, distanceText, doubt, fastFrom, filterChargers, howMany, isFree, momentText, nearest, needOf, noFilter, typesFor, pastStateNames, powerFor, otherConnectors, refreshMs, savedFilter, saveFilter, seenWith, stateNames, uteAppAndroid,
  type Charger, type ChargerFilter, type ChargerState, type Need } from "@/lib/chargers";
import { useBaseStyle } from "@/lib/use-base-style";
import ChargerLayer from "./charger-layer";
import InstallCard from "./install-card";
import { useChargers, useLocation } from "./use-chargers";
import styles from "./finder.module.css";

const start: [number, number] = [-56.165, -34.89];
const icons: Record<ChargerState, typeof Zap> = { libre: Zap, ocupado: Hourglass, "no-disponible": Minus, "con-falla": TriangleAlert };
const wide = () => window.innerWidth > 820;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Snap = "peek" | "half" | "full";
const snaps: Snap[] = ["peek", "half", "full"];
const covered = (side: "top" | "bottom") => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--safe-${side}`)) || 0;
/** The same heights as in the style sheet. */
const heightOf = (snap: Snap) => snap === "peek" ? 148 + covered("bottom") : snap === "half" ? innerHeight * 0.52 : innerHeight - 64 - covered("top");

/** A panel that slides over the map on a phone. On a wide screen it is a card at the side. */
function Sheet({ snap, onSnap, head, children, label }: { snap: Snap; onSnap: (snap: Snap) => void; head: ReactNode; children: ReactNode; label: string }) {
  const [height, setHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; from: number; last: number; time: number; speed: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const down = (event: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    if (wide() || (event.target as HTMLElement).closest("a, button:not([data-grip])")) return;
    drag.current = { y: event.clientY, from: heightOf(snap), last: event.clientY, time: event.timeStamp, speed: 0, moved: false };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const state = drag.current;
    if (!state) return;
    if (!state.moved && Math.abs(event.clientY - state.y) < 5) return;
    // Only a drag is captured. Otherwise the tap would not reach the button.
    if (!state.moved) event.currentTarget.setPointerCapture(event.pointerId);
    state.moved = true;
    state.speed = (state.last - event.clientY) / Math.max(1, event.timeStamp - state.time);
    state.last = event.clientY; state.time = event.timeStamp;
    setHeight(Math.min(heightOf("full"), Math.max(110, state.from + state.y - event.clientY)));
  };
  const up = () => {
    const state = drag.current;
    drag.current = null;
    setHeight(null);
    if (!state?.moved) return;
    dragged.current = true;
    // A flick goes further than the finger did.
    const goal = state.from + state.y - state.last + state.speed * 180;
    onSnap(snaps.toSorted((a, b) => Math.abs(heightOf(a) - goal) - Math.abs(heightOf(b) - goal))[0]);
  };
  return <section className={styles.sheet} data-snap={snap} data-dragging={height !== null} style={height === null ? undefined : { height }} aria-label={label}>
    <div className={styles.head} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <button data-grip className={styles.grip} aria-label={snap === "full" ? "Achicar el panel" : "Agrandar el panel"}
        onClick={() => { if (!dragged.current) onSnap(snap === "peek" ? "half" : snap === "half" ? "full" : "half"); }}><i /></button>
      {head}
    </div>
    <div className={styles.body}>{children}</div>
  </section>;
}

function StateIcon({ state, size = 18 }: { state: ChargerState; size?: number }) {
  const Icon = icons[state];
  return <span className={styles.state} data-state={state} aria-hidden="true"><Icon size={size} strokeWidth={2.4} fill={state === "libre" ? "currentColor" : "none"} /></span>;
}

/** What changes the plan of the driver: bringing a cable, or a connector that is not like the rest of the station. */
function Heads({ charger, old, need }: { charger: Charger; old: boolean; need?: Need }) {
  const others = old ? [] : otherConnectors(charger), unsure = old || !need ? null : doubt(charger, need);
  if (charger.cable !== "propio" && !others.length && !unsure) return null;
  return <span className={styles.heads}>{charger.cable === "propio" && <em><Cable size={13} aria-hidden="true" /> {cableNames.propio}</em>}
    {others.map(({ tipo, estado }) => <em key={tipo} data-other>{tipo} {connectorStateNames[estado].toLowerCase()}</em>)}
    {unsure && <em>El libre {unsure}</em>}</span>;
}

function Row({ charger, old = false, need, meters, onSelect }: { charger: Charger; old?: boolean; need?: Need; meters: number | null; onSelect: (id: string) => void }) {
  return <li><button className={styles.row} onClick={() => onSelect(charger.id)}>
    <StateIcon state={charger.estado} />
    <span className={styles.what}><strong>{charger.nombre}</strong><small>{[charger.red !== "PUBLIC" && chargerNetworks[charger.red], powerFor(charger, need) && `${powerFor(charger, need)} kW`, typesFor(charger, need).map((type) => connectorText(charger, type, need)).join(" · "), charger.lugar].filter(Boolean).join(" · ") || "Cargador público"}</small><Heads charger={charger} old={old} need={need} /></span>
    <span className={styles.much}>{meters !== null && <b>{distanceText(meters)}</b>}<small data-state={charger.estado}>{(old ? pastStateNames : stateNames)[charger.estado]}</small></span>
  </button></li>;
}

/** A filter. When it is on it changes color and icon, so it is clear without reading. */
function Chip({ on, icon: Icon, onClick, children }: { on: boolean; icon: LucideIcon; onClick: () => void; children: ReactNode }) {
  return <button aria-pressed={on} onClick={onClick}>{on ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />} {children}</button>;
}

/** The apps of this device. It is only known in the browser. */
function useDevice() {
  const [device, setDevice] = useState<"apple" | "android" | null>(null);
  useEffect(() => { setDevice(/android/i.test(navigator.userAgent) ? "android" : /iphone|ipad|macintosh/i.test(navigator.userAgent) ? "apple" : null); }, []);
  return device;
}

function Detail({ charger, old, need, moment, meters, near, onSelect, onBack }: { charger: Charger; old: boolean; need: Need; /** When Atlas got the state. */ moment: string; meters: number | null; near: Charger[]; onSelect: (id: string) => void; onBack: () => void }) {
  const [copied, setCopied] = useState(false);
  const device = useDevice();
  const links = directions(charger);
  const several = !old && charger.estado === "libre" && typesFor(charger, need).some((type) => (howMany(charger, type) ?? 0) > 1);
  const share = async () => {
    const url = `${location.origin}/cargadores?cargador=${charger.id}`;
    if (navigator.share && !wide()) { await navigator.share({ title: `Cargador ${charger.nombre}`, url }).catch(() => {}); return; }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copiá el enlace", url); }
  };
  return <div className={styles.detail}>
    <div className={styles.ways}>
      <a className={styles.primary} href={links.google} target="_blank" rel="noreferrer"><Navigation size={18} fill="currentColor" /> Google Maps</a>
      <a className={styles.primary} href={links.waze} target="_blank" rel="noreferrer"><Navigation size={18} fill="currentColor" /> Waze</a>
      {device === "apple" && <a href={links.apple} target="_blank" rel="noreferrer"><MapIcon size={17} /> Apple Maps</a>}
      {device === "android" && <a href={links.geo}><MapIcon size={17} /> Otra app</a>}
      <button onClick={share}>{copied ? <Check size={17} /> : <Share2 size={17} />} {copied ? "Copiado" : "Compartir"}</button>
    </div>
    <dl className={styles.facts}>
      {(charger.direccion ?? charger.lugar) && <div><dt>{charger.direccion ? "Dirección" : "Lugar"}</dt><dd>{charger.direccion ?? charger.lugar}</dd></div>}
      {charger.potencia && <div><dt>Potencia</dt><dd>Hasta {charger.potencia} kW</dd></div>}
      {charger.cable && <div><dt>Cable</dt><dd>{cableNames[charger.cable]}</dd></div>}
      {!!charger.conectores?.length && <div><dt>Conectores</dt><dd className={styles.plugs}>{charger.conectores.map((type) => {
        const groups = charger.grupos?.filter(({ tipo }) => tipo === type) ?? [];
        const state = old ? undefined : charger.porConector?.[type];
        return <span key={type} data-off={!typesFor(charger, need).includes(type)}><Plug size={14} /> {connectorText(charger, type)}{state && <small data-state={state === "parcial" ? "libre" : state}>{connectorStateText(charger, type, state)}</small>}
          {groups.length > 1 && <em>{groups.map(({ cantidad, potencia, cable }) => `${cantidad} de ${potencia} kW${groups.some((other) => other.cable !== cable) ? cable ? " con cable" : " sin cable" : ""}`).join(" y ")}</em>}</span>;
      })}</dd></div>}
      {charger.red !== "PUBLIC" && <div><dt>Red</dt><dd>{chargerNetworks[charger.red]}</dd></div>}
      <div><dt>Última actualización</dt><dd>{moment}</dd></div>
      {meters !== null && <div><dt>Distancia</dt><dd>{distanceText(meters)} en línea recta</dd></div>}
    </dl>
    {charger.estado !== "libre" && near.length > 0 && <><h2>Libres cerca de este</h2>
      <ul className={styles.list}>{near.map((item) => <Row key={item.id} charger={item} meters={distance(charger.coordenadas, item.coordenadas)} onSelect={onSelect} />)}</ul></>}
    <p className={styles.note}>{!!charger.conectores?.length && !charger.grupos && "No sabemos cuántos conectores hay en este lugar. "}{several && "Sabemos si hay alguno libre, pero no cuántos. "}El estado puede cambiar mientras vas en camino. La carga se inicia y se paga en{" "}
      <a href={device === "android" ? uteAppAndroid : chargerSourceUrl} target="_blank" rel="noreferrer">la app de carga <ArrowUpRight size={13} /></a>.</p>
    <button className={styles.back} onClick={onBack}><ArrowLeft size={16} /> Ver todos los cargadores</button>
  </div>;
}

export default function Finder({ initial }: { initial: string | null }) {
  const { live, error, age, now, old, retry } = useChargers();
  const [filter, setFilter] = useState<ChargerFilter>(noFilter);
  // Only the browser knows what this device remembers.
  useEffect(() => { setFilter(savedFilter()); }, []);
  const change = (patch: Partial<ChargerFilter>) => { const next = { ...filter, ...patch }; setLimit(25); setFilter(next); saveFilter(next); };
  const [selected, setSelected] = useState<string | null>(initial);
  const [snap, setSnap] = useState<Snap>("half");
  const [limit, setLimit] = useState(25);
  const [center, setCenter] = useState(start);
  /** A place the person chose to look at, away from where they are. */
  const [elsewhere, setElsewhere] = useState<[number, number] | null>(null);
  const [panned, setPanned] = useState(false);
  const map = useRef<MapRef>(null);
  const base = useBaseStyle();
  const padding = useCallback((at: Snap) => wide() ? { left: 408, top: 0, right: 0, bottom: 0 } : { left: 0, right: 0, top: 104, bottom: Math.min(heightOf(at), heightOf("half")) }, []);
  const need = useMemo(() => needOf(filter), [filter]);
  /** With the state that matters for the chosen connector, everywhere: list, pins, counts and the open charger. */
  const everyone = useMemo(() => (live?.cargadores ?? []).map((row) => seenWith(row, need)), [live, need]);
  const rows = useMemo(() => filterChargers(everyone, filter), [everyone, filter]);

  /** Shows the person and the free chargers around them in one view. */
  const frame = useCallback((at: [number, number]) => {
    const around = nearest(rows, at), free = around.filter((row) => row.estado === "libre");
    const points = [at, ...(free.length ? free : around).slice(0, 3).map((row) => row.coordenadas)];
    const x = points.map(([lon]) => lon), y = points.map(([, lat]) => lat);
    map.current?.setPadding(padding(snap));
    map.current?.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: 46, maxZoom: 15, duration: still() ? 0 : 900 });
  }, [rows, padding, snap]);
  const waiting = useRef(false);
  const [ready, setReady] = useState(false);
  const { where, locate } = useLocation((at) => {
    setElsewhere(null); setPanned(false);
    if (!live || !ready) { waiting.current = true; return; }
    frame(at);
  });
  const here = where.status === "found" ? where.at : null;
  // The center of the map is the center of what the panel leaves free.
  useEffect(() => { if (ready) map.current?.jumpTo({ padding: padding("half") }); }, [ready, padding]);
  useEffect(() => {
    if (!waiting.current || !live || !ready || !here || selected !== null) return;
    waiting.current = false;
    frame(here);
  }, [live, ready, here, selected, frame]);

  const origin = elsewhere ?? here ?? center;
  const list = useMemo(() => nearest(rows, origin), [rows, origin]);
  const charger = everyone.find((row) => row.id === selected) ?? null;
  // The chosen one stays on the map even when the filters leave it out.
  const pins = useMemo(() => charger && !rows.includes(charger) ? [...rows, charger] : rows, [rows, charger]);
  const best = here && !elsewhere && !old ? list.find((row) => row.estado === "libre" && !doubt(row, need)) : undefined;
  const alternatives = useMemo(() => charger ? nearest((filter.conector || filter.rapidos || filter.cable ? rows : everyone).filter((row) => row.estado === "libre" && row.red !== "TAXI" && row.id !== charger.id
    && (!charger.conectores?.length || !row.conectores || row.conectores.some((type) => charger.conectores!.includes(type) && typesFor(row, need).includes(type) && isFree(row, { ...need, conector: type })))), charger.coordenadas).slice(0, 3) : [], [charger, everyone, rows, filter, need]);
  const fromHere = (row: Charger) => here ? distance(here, row.coordenadas) : null;
  const free = rows.filter((row) => row.estado === "libre").length;

  const select = useCallback((id: string | null) => {
    setSelected(id);
    if (id !== null) setSnap("half");
  }, []);
  const target = charger?.coordenadas;
  const [lon, lat] = target ?? [];
  useEffect(() => {
    if (!ready || lon === undefined || lat === undefined) return;
    map.current?.easeTo({ center: [lon, lat], zoom: Math.max(map.current.getZoom(), 14), padding: padding("half"), duration: still() ? 0 : 700 });
  }, [ready, lon, lat, padding]);
  useEffect(() => { window.history.replaceState(null, "", selected === null ? "/cargadores" : `/cargadores?cargador=${selected}`); }, [selected]);
  const slide = (next: Snap) => {
    setSnap(next);
    if (next !== "full") map.current?.easeTo({ padding: padding(next), duration: still() ? 0 : 300 });
  };
  const toMe = () => { setSelected(null); setElsewhere(null); setPanned(false); locate(); };
  const onMove = useCallback((at: [number, number], byHand: boolean) => { setReady(true); setCenter(at); if (byHand) setPanned(true); }, []);

  const connectors = connectorTypes.filter((type) => everyone.some((row) => row.conectores?.includes(type)));
  const hasTaxis = everyone.some((row) => row.red === "TAXI");
  const active: { label: string; off: Partial<ChargerFilter> }[] = [
    ...filter.conector ? [{ label: filter.conector, off: { conector: null } }] : [],
    ...filter.rapidos ? [{ label: `${fastFrom}+ kW`, off: { rapidos: false } }] : [],
    ...filter.cable ? [{ label: "Con cable", off: { cable: false } }] : [],
    ...filter.libres ? [{ label: old ? "Estaban libres" : "Libres", off: { libres: false } }] : [],
    ...filter.taxis ? [{ label: "También los de taxis", off: { taxis: false } }] : [],
  ];
  const status = live ? <span className={styles.live} data-stale={old || !!error}><i />{old || error ? "Último dato" : "Actualizado"} {ageText(age)}</span> : null;

  return <main className={styles.shell} data-old={old}>
    <div className={styles.map}>
      {base !== undefined && <BaseMap ref={map} theme="light" blank={!base} styles={base ? { light: base } : undefined} center={start} zoom={11.3} minZoom={5} maxZoom={18.5}
        dragRotate={false} pitchWithRotate={false} touchPitch={false}>
        <ChargerLayer rows={pins} old={old} selected={selected} at={here} onSelect={select} onMove={onMove} />
      </BaseMap>}
    </div>
    <header className={styles.top}>
      <Link href="/" className={styles.home} aria-label="Volver al mapa de Atlas Uruguay"><AtlasMark size={26} /></Link>
      <div className={styles.chips} role="group" aria-label="Filtros">
        <Chip on={filter.libres} icon={Zap} onClick={() => change({ libres: !filter.libres })}>{old ? "Estaban libres" : "Libres ahora"}</Chip>
        {connectors.map((type) => <Chip key={type} on={filter.conector === type} icon={Plug} onClick={() => change({ conector: filter.conector === type ? null : type })}>{type}</Chip>)}
        {everyone.some((row) => row.potencia) && <Chip on={filter.rapidos} icon={Gauge} onClick={() => change({ rapidos: !filter.rapidos })}>Rápidos · {fastFrom}+ kW</Chip>}
        {everyone.some((row) => row.cable) && <Chip on={filter.cable} icon={Cable} onClick={() => change({ cable: !filter.cable })}>Con cable</Chip>}
        {hasTaxis && <Chip on={filter.taxis} icon={CarTaxiFront} onClick={() => change({ taxis: !filter.taxis })}>Incluir los de taxis</Chip>}
      </div>
    </header>
    {here && panned && selected === null && distance(center, origin) > 1500 && <button className={styles.area} onClick={() => { setElsewhere(center); setPanned(false); setSnap("half"); }}><Search size={15} /> Buscar en esta zona</button>}
    <button className={styles.locate} data-snap={snap} aria-label="Ir a mi ubicación" disabled={where.status === "asking"} onClick={toMe}><LocateFixed size={21} /></button>

    {charger ? <Sheet key="detail" snap={snap} onSnap={slide} label={`Cargador ${charger.nombre}`} head={<div className={styles.hero} data-state={charger.estado}>
      <StateIcon state={charger.estado} size={26} />
      <div><p data-state={charger.estado}>{(old ? pastStateNames : stateNames)[charger.estado]}{!old && otherConnectors(charger).map(({ tipo, estado }) => ` · ${tipo} ${connectorStateNames[estado].toLowerCase()}`)}{!old && doubt(charger, need) && ` · ${doubt(charger, need)}`}{charger.red === "TAXI" && " · solo taxis"}</p><h1>{charger.nombre}</h1>
        <small>{[fromHere(charger) !== null && `a ${distanceText(fromHere(charger)!)}`, `${old || error ? "último dato" : "actualizado"} ${ageText(age)}`].filter(Boolean).join(" · ")}</small></div>
      <button className={styles.close} aria-label="Volver a la lista" onClick={() => setSelected(null)}><ArrowLeft size={20} /></button>
    </div>}>
      <Detail key={charger.id} charger={charger} old={old} need={need} moment={momentText(live!.actualizado, now)} meters={fromHere(charger)} near={old ? [] : alternatives} onSelect={select} onBack={() => setSelected(null)} />
    </Sheet> : <Sheet key="list" snap={snap} onSnap={slide} label="Cargadores por cercanía" head={<div className={styles.title}>
      <h1>{old ? <><b>{rows.length}</b> {rows.length === 1 ? "cargador" : "cargadores"}</> : live ? <><b>{free}</b> {free === 1 ? "libre" : "libres"} <span>de {rows.length}</span></> : "Cargadores"}</h1>{status}
    </div>}>
      {live && active.length > 0 && <div className={styles.active} role="group" aria-label="Filtros puestos"><span>Filtros</span>
        {active.map(({ label, off }) => <button key={label} aria-label={`Quitar el filtro ${label}`} onClick={() => change(off)}>{label} <X size={14} strokeWidth={2.6} aria-hidden="true" /></button>)}
        {active.length > 1 && <button className={styles.clear} aria-label="Quitar todos los filtros" onClick={() => change(noFilter)}>Quitar</button>}</div>}
      {!live && !error && <p className={styles.message} role="status"><span className="loader" /> Buscando cargadores…</p>}
      {error && <p className={styles.warning} role="alert">{old && `Son los últimos estados que tenemos (${ageText(age)}) y pueden haber cambiado. `}{error} <button onClick={retry}><RotateCw size={14} /> Reintentar</button></p>}
      {old && !error && <p className={styles.warning} role="status">Son los últimos estados que tenemos ({ageText(age)}) y pueden haber cambiado. <button onClick={retry}><RotateCw size={14} /> Actualizar</button></p>}
      {live && selected !== null && !charger && <p className={styles.warning} role="status">El cargador de ese enlace ya no está disponible.</p>}
      {live && !here && <div className={styles.ask}>
        <button className={styles.primary} onClick={toMe} disabled={where.status === "asking"}><LocateFixed size={19} /> {where.status === "asking" ? "Buscándote…" : "Encontrar el más cercano"}</button>
        <small>{where.status === "denied" ? "El navegador tiene bloqueada tu ubicación. Habilitala en los permisos del sitio, o mové el mapa hasta donde estés."
          : where.status === "failed" ? "No pudimos saber dónde estás. Probá de nuevo o mové el mapa hasta donde estés."
          : "Tu ubicación no sale de este dispositivo. También podés mover el mapa."}</small></div>}
      {best && <button className={styles.best} onClick={() => select(best.id)}><StateIcon state="libre" size={24} />
        <span><small>El libre más cerca</small><strong>{best.nombre}</strong><em>{[`a ${distanceText(best.metros)}`, !otherConnectors(best).length && powerFor(best, need) && `${powerFor(best, need)} kW`, best.cable === "propio" && "llevá tu cable"].filter(Boolean).join(" · ")}</em></span><Navigation size={20} fill="currentColor" /></button>}
      {live && !old && !error && <InstallCard />}
      {live && <h2>{elsewhere ? "Cerca de esta zona" : here ? "Todos, por cercanía" : "Cerca del centro del mapa"}</h2>}
      {live && !list.length && <p className={styles.message}>No hay cargadores con esos filtros. <button onClick={() => change(noFilter)}>Quitar filtros</button></p>}
      <ul className={styles.list}>{list.slice(0, limit).map((row) => <Row key={row.id} charger={row} old={old} need={need} meters={fromHere(row)} onSelect={select} />)}</ul>
      {list.length > limit && <button className={styles.back} onClick={() => setLimit(limit + 50)}>Ver más</button>}
      {live && <p className={styles.note}><b>Última actualización: {momentText(live.actualizado, now)}.</b> Se renueva cada {refreshMs / 60_000 === 1 ? "minuto" : `${refreshMs / 60_000} minutos`} mientras tengas la página abierta. Atlas no opera los cargadores. <Link href="/fuentes">Fuentes de los datos</Link>. Las distancias son en línea recta.</p>}
    </Sheet>}
  </main>;
}
