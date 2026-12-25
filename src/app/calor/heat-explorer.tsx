"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import { InvestmentControls, InvestmentGuide, investmentUrl } from "./investment-controls";
import { ageKeys, ages, type FirstSite, factors, investmentFile, servicePoints, serviceInventory, trendPeriods, windows, type Urban } from "@/lib/urban";
import { Factors, serviceLabels, UrbanDetails, UrbanSummary } from "./urban-details";
import { BrickWall, Car, HeartCrack, ReceiptText, MapPinned, Grid3X3, Lightbulb, Motorbike, PersonStanding, ShieldAlert, Hand, Layers, ChartNoAxesCombined, Footprints, MapPinPlus, BusFront, ArrowDownToLine, Bus, Check, ChevronLeft, ChevronRight, CircleHelp, Grid2X2, List, Map as MapIcon,
  MapPin, Moon, Route, GraduationCap, Hospital, Trees, Baby, Recycle, TrendingUp, MessageSquare, Signpost, Pause, Play, Shield, Trash2, Users, X } from "lucide-react";
import { MONTHS, normalizeName, type Neighborhoods } from "@/lib/data";
import { isLighting } from "@/lib/lighting";
import { isReport, isSecurity, reportKeys } from "@/lib/security";
import { isTraffic, trafficOption, trafficOptions } from "@/lib/traffic";
import { isSidewalkState, sidewalkStates } from "@/lib/sidewalks";
import { SidewalkDetails } from "./sidewalk-details";
import { lowerBound, heatReports, days, frequencyZones, heatFiles, heatGroups, heatKeys, heatLabels, heatView, nightHours, radii,
  type HeatData, type HeatFilters, type HeatKey, type DisplayRow, type HeatView } from "@/lib/heatmaps";
import HeatMap, { busRamp, heatColors } from "./heat-map";
import styles from "./heat.module.css";

const icons = {
  veredas: BrickWall, siniestros: Car, multas: ReceiptText, fallecidos: HeartCrack,
  microzonas: MapPinned, "alumbrado-100m": Grid3X3,
  arrebatos: Hand, "rapinas-peatones": PersonStanding, "rapinas-motociclistas": Motorbike, homicidios: ShieldAlert, alumbrado: Lightbulb,
  tendencias: ChartNoAxesCombined, brechas: Layers, transporte: BusFront, caminata: Footprints, inversion: MapPinPlus, nocturno: Moon, lineas: Route, paradas: Signpost, educacion: GraduationCap, salud: Hospital, caif: Baby,
  espacios: Trees, reciclaje: Recycle, cambio: TrendingUp, reclamos: MessageSquare, frecuencia: Bus, suelo: Grid2X2, servicios: MapPin, delitos: Shield, recoleccion: Trash2, poblacion: Users };
const number = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 2 });
const displayValue = (row: DisplayRow) => row.estado ? sidewalkStates[row.estado] : row.valor === null ? row.rango.join("–") : number.format(row.valor);
const hour = (value: number) => String(value).padStart(2, "0") + ":00";
const month = (value: string) => MONTHS[Number(value.slice(5)) - 1] + " " + value.slice(0, 4);
// One plain name for what each map counts, so lists and footers use the same word.
const rowNoun = (key: HeatKey, zones: boolean) => key === "recoleccion" ? "contenedores" : key === "frecuencia" ? "paradas"
  : key === "veredas" ? "veredas" : key === "microzonas" ? "microzonas" : key === "alumbrado-100m" ? "cuadros"
  : key === "homicidios" ? "seccionales" : isSecurity(key) || isLighting(key) || ["fallecidos", "cambio", "poblacion", "reclamos", "delitos", "tendencias"].includes(key) ? "barrios" : zones ? "zonas" : "cuadrados";

function useFile<T>(path?: string) {
  const [file, setFile] = useState<{ path: string; data?: T }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    fetch(path, { signal: controller.signal }).then(async r => {
      if (!r.ok) throw new Error();
      const data = await r.json();
      if (!controller.signal.aborted) setFile({ path, data });
    }).catch(() => { if (!controller.signal.aborted) setFile({ path }); });
    return () => controller.abort();
  }, [path]);
  return file?.path === path ? file : undefined;
}

function controlsFromUrl(raw: Record<string, string>, data: HeatData, key: HeatKey): HeatFilters {
  if (isTraffic(key)) return { indicador: trafficOption(key, raw.indicador) };
  if (key === "veredas") return { indicador: isSidewalkState(raw.indicador) ? raw.indicador : "todas" };
  if (key === "caminata") return { edad: ageKeys.find(id => id === raw.edad), veredas: raw.veredas === "true" };
  if (key === "alumbrado-100m") return { indicador: raw.indicador === "meses" ? "meses" : "reclamos" };
  if (key === "microzonas") return { indicador: isReport(raw.indicador) ? raw.indicador : "todos",
    franja: raw.franja === "noche" ? "noche" : "todo" };
  if (isReport(key)) return { franja: raw.franja === "noche" ? "noche" : "todo" };
  if (key === "tendencias") {
    const reports = heatReports(data, "reclamos");
    const report = reports.find(r => r.id === raw.indicador) ?? reports.find(r => r.id === "lighting")!;
    const meses = windows.find(n => n === Number(raw.meses)) ?? 12;
    return { indicador: report.id, meses, mes: trendPeriods(report, meses).includes(raw.mes) ? raw.mes : undefined };
  }
  if (key === "delitos" || key === "reclamos") {
    const reports = heatReports(data, key);
    const report = reports.find(r => r.id === raw.indicador) ?? reports[0];
    return { indicador: report.id, mes: report.periods.includes(raw.mes) ? raw.mes : undefined };
  }
  const chosen = factors.filter(id => raw.factores?.split(",").includes(id));
  return { factores: chosen.length ? chosen : undefined,
    dia: days.find(d => d === raw.dia), hora: /^(?:[01]?\d|2[0-3])$/.test(raw.hora) ? Number(raw.hora) : undefined,
    radio: radii.find(r => r === Number(raw.radio)), anio: raw.anio === "2011" ? 2011 : 2023 };
}

function slot(h: number) {
  return hour(h) + "–" + hour((h + 1) % 24);
}

function bandLabel(cuts: number[], index: number) {
  const value = cuts[index], next = cuts[index + 1];
  return next === undefined ? value + "+" : next === value + 1 ? value : value + "–" + (next - 1);
}

function Legend({ view, proposal }: { view: HeatView; proposal?: DisplayRow }) {
  if (proposal?.sitio) return <div className={styles.legend}>
    <strong>{serviceLabels[view.filtros.servicio!]} · {proposal.nombre}</strong>
    <div><span style={{ borderColor: "#ffb322" }}>Lugar propuesto</span>
      <span style={{ borderColor: "#0a9980" }}>{view.filtros.orden === "tiempo" ? "Ahorrarían tiempo" : view.filtros.orden === "mejora" ? "Ahorrarían " + view.filtros.ahorro + " min o más" : "Se sumarían"}</span>
      <span style={{ borderColor: "#cdd6df" }}>No se cuentan</span></div>

  </div>;
  if (view.filtros.vista === "zonas") {
    const { dia, hora } = view.filtros;
    return <div className={styles.legend}>
      <strong>Ómnibus por hora · {dia} {slot(hora!)}</strong>
      <div>{view.cortes.slice(1).map((value, i) =>
        <span key={value} style={{ borderColor: busRamp[i + 1] }}>{bandLabel(view.cortes, i + 1)}</span>)}</div>
      <p className={styles.hint}>Cada cuadrado de 400 m muestra la parada con más ómnibus. Tocá un cuadrado para ver todas sus paradas.</p>
    </div>;
  }
  const ramp = heatColors(view);
  if ("reserva" in view.cobertura) return <div className={styles.legend}>
    <strong>{view.unidad} por seccional</strong>
    <div>{view.cortes.map((value, i) =>
      <span key={value} style={{ borderColor: ramp[i] }}>{bandLabel(view.cortes, i)}</span>)}</div>
  </div>;
  // Each chip shows the change closest to zero in its band, read outward: −50 means 50 or more fewer.
  const trend = ["−50", "−10", "−1", "0", "+1", "+10", "+50"];
  const changes = ["−10", "−5", "−1", "0", "+1", "+5", "+10"];
  return <div className={styles.legend}>
    <strong>{view.escala === "inversion" ? view.filtros.orden === "tiempo" ? "Minutos ahorrados en total" :
      view.filtros.orden === "mejora" ? "Personas que ahorrarían " + view.filtros.ahorro + " min o más" : "Personas que se sumarían" : view.unidad}</strong>
    <div>{view.cortes.map((value, i) => <span key={value} style={{ borderColor: ramp[i], ...(view.escala === "veredas" && { flex: "1 1 auto" }) }}>
      {view.escala === "veredas" ? Object.values(sidewalkStates)[i] : view.escala === "tendencias" ? trend[i] : view.escala === "cambio" ? changes[i] : view.escala === "inversion" && value >= 1000 ? value / 1000 + " mil" : number.format(value)}
      {i === view.cortes.length - 1 && !["veredas", "noche", "cambio", "tendencias", "brechas", "caminata"].includes(view.escala ?? "") && (!view.filtros.radio || view.escala === "lineas") && "+"}
    </span>)}</div>
    {view.escala && view.escala !== "inversion" && <p className={styles.hint}>{{
      tendencias: "Verde: menos reclamos que en los mismos meses del año anterior. Rojo: más reclamos.",
      transporte: "Rojo: pocos ómnibus cerca. Verde: muchos ómnibus. Tocá una zona para compararla con el lunes a las 8.",
      brechas: "Rojo: faltan más servicios. Cada servicio que elegiste cuenta uno. Tocá una zona para ver qué le falta.",
      caminata: "Verde: más servicios cerca. Tocá una zona para ver cuántos minutos hay a pie hasta cada uno.",
      veredas: "Acercá el mapa y tocá una vereda para ver qué problemas tiene.",
      cambio: "Naranja: el barrio perdió gente. Azul: el barrio ganó gente.",
      noche: "Cada cuadrado muestra en cuántas de las 7 horas pasa al menos un ómnibus.",
      distancia: "Más oscuro es más lejos. Tocá un cuadrado para ver cuál es el más cercano.",
      lineas: "Cada línea cuenta una vez. Tocá un cuadrado para ver qué líneas pasan cerca.",
    }[view.escala]}</p>}
    {view.escala !== "inversion" && <UrbanSummary view={view}/>}
  </div>;
}

function RecordList({ view, noun, choose }: { view: HeatView; noun: string; choose: (row: DisplayRow) => void }) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(50);
  const rows = useMemo(() => view.filas.filter(r => normalizeName([r.nombre, r.vereda && r.barrio, r.calle, r.id, r.cercano?.name].join(" ")).includes(normalizeName(filter)))
    .sort((a, b) => view.escala === "inversion" ? 0 : (view.escala === "transporte" || view.escala === "veredas" ? lowerBound(a) - lowerBound(b) : lowerBound(b) - lowerBound(a)) || (b.poblacion ?? 0) - (a.poblacion ?? 0)), [view, filter]);
  return <section className={styles.records}>
    <input aria-label="Buscar en la lista" placeholder="Buscar por nombre o código" value={filter}
      onChange={e => { setFilter(e.target.value); setLimit(50); }} />
    <p>{number.format(rows.length)} {view.escala === "inversion" ? "lugares posibles" : noun} · {view.unidad}
      {view.escala === "inversion" && <>. Cada fila es una opción distinta. No sumes los resultados de varias filas.</>}</p>
    {rows.slice(0, limit).map(row => <button key={row.id} onClick={() => choose(row)}>
      <span>{row.puesto && "#" + number.format(row.puesto) + " · "}{row.nombre} <small>{row.vereda && row.barrio + " ·"} {row.calle} {row.id}</small>
        {!!row.puesto && row.puesto <= 10 && row.sensibilidad?.filter(s => s.puesto > 10).map(s =>
          <small key={s.minutos} className={styles.unstable}>Con {s.minutos} min baja al puesto {number.format(s.puesto)}</small>)}
        {view.filtros.orden === "acceso" && row.nuevaCoberturaAlternativa !== undefined && <small>Con {view.filtros.modelo === "primaria" ? "toda ASSE" : "solo primer nivel"} se sumarían {number.format(row.nuevaCoberturaAlternativa)}</small>}
        {view.filtros.orden === "acceso" && row.nuevasZonas?.length === 1 && <small>Todas las personas que se sumarían viven en una sola zona</small>}</span><b>{displayValue(row)}</b>
    </button>)}
    {rows.length > limit && <button onClick={() => setLimit(limit + 50)}>Ver más</button>}
  </section>;
}

export default function HeatExplorer({ initial }: { initial: Record<string, string> }) {
  const [key, setKey] = useState<HeatKey>(() => heatKeys.find(k => k === initial.mapa) ?? "frecuencia");
  const group = Object.entries(heatGroups).find(([, keys]) => keys.some(id => id === key))!;
  const [options, setOptions] = useState<HeatFilters>();
  const saved = useRef(new Map<string, HeatFilters>());
  const [playing, setPlaying] = useState(false);
  const [list, setList] = useState(false);
  const [showPoints, setShowPoints] = useState(false);
  const [selected, select] = useState<string | null>(initial.zona ?? null);
  const initialZone = useRef(initial.zona);
  const [focus, setFocus] = useState<DisplayRow | null>(null);
  const geo = useFile<Neighborhoods>(key === "microzonas" ? "/data/microzonas.geojson" : key === "homicidios" ? "/data/seccionales.geojson" : "/data/neighborhoods.geojson");
  const needsZones = heatFiles[key] === "/data/urban.json";
  const census = useFile<FeatureCollection>(needsZones ? "/data/urban-census.geojson" : undefined);
  const investment = key === "inversion" ? options ?? investmentUrl(initial) : undefined;
  const path = investment ? investmentFile(investment) : heatFiles[key];
  const file = useFile<HeatData>(path);
  const data = file?.data;
  const view = useMemo(() => data && heatView(key, data, options ?? (key === "inversion" ? investmentUrl(initial, data as Urban) : controlsFromUrl(initial, data, key))), [key, data, options, initial]);
  const mapView = useMemo(() => key === "frecuencia" && view ? frequencyZones(view) : view, [view, key]);
  const filters = view?.filtros;
  const service = filters?.servicio;
  const inventory = data && service ? serviceInventory(data as Urban, service, filters?.modelo) : undefined;
  const existing = useMemo(() => showPoints && data && service ? servicePoints(data as Urban, service, filters?.modelo) : undefined,
    [data, service, showPoints, filters?.modelo]);
  const reports = (key === "delitos" || key === "reclamos" || key === "tendencias") && data
    ? heatReports(data, key === "delitos" ? key : "reclamos") : [];
  const report = reports.find(r => r.id === filters?.indicador);
  const periods = useMemo(() => report && filters?.meses ? trendPeriods(report, filters.meses) : report?.periods, [report, filters?.meses]);
  const index = periods ? periods.indexOf(filters!.mes!) : filters?.hora ?? 0;
  const length = periods?.length ?? 24;
  const row = selected ? view?.filas.find(r => r.id === selected) ?? mapView?.filas.find(r => r.id === selected) : undefined;
  function showStop(stop: DisplayRow) {
    setPlaying(false); setList(false); setFocus({ ...stop }); select(stop.id);
  }

  function choose(next: HeatKey) {
    initialZone.current = "";
    setPlaying(false); setList(false); select(null); setFocus(null);
    setOptions((isReport(next) || next === "microzonas") && filters?.franja ? { franja: filters.franja } : {});
    setKey(next);
  }
  function change(patch: HeatFilters) {
    if (filters?.servicio && patch.servicio && patch.servicio !== filters.servicio) {
      saved.current.set(filters.servicio, { modelo: filters.modelo, minutos: filters.minutos });
      patch = { ...patch, ...saved.current.get(patch.servicio), base: undefined };
    }
    setPlaying(false); setOptions({ ...filters, ...patch });
  }
  function seek(i: number) {
    const next = (i + length) % length;
    change(periods ? { mes: periods[next] } : { hora: next });
  }
  useEffect(() => {
    if (!playing || !filters) return;
    const timer = setTimeout(() => {
      const next = (index + 1) % length;
      setOptions({ ...filters, ...(periods ? { mes: periods[next] } : { hora: next }) });
    }, periods ? 650 : 1000);
    return () => clearTimeout(timer);
  }, [playing, index, length, periods, filters]);
  const zoneId = row && (row.centro || row.comparacion || isSecurity(key) || isLighting(key) || isTraffic(key)) ? row.id : undefined;
  useEffect(() => {
    if (initialZone.current && zoneId === initialZone.current && row) {
      initialZone.current = "";
      setFocus(row);
    }
  }, [row, zoneId]);
  useEffect(() => {
    if (!filters) return;
    const params = new URLSearchParams({ mapa: key });
    for (const [k, v] of Object.entries(filters)) if (k !== "vista") params.set(k, String(v));
    if (zoneId) params.set("zona", zoneId);
    window.history.replaceState(null, "", "/calor?" + params);
  }, [key, filters, zoneId]);

  const adjusted = filters && key === "inversion" && !options && Object.entries(initial).filter(([k, v]) =>
    ["servicio","modelo","minutos","ahorro","orden","base","zona"].includes(k) &&
    v !== String(k === "zona" ? zoneId : filters[k as keyof HeatFilters]));
  const showClock = filters?.dia && (!filters.factores || filters.factores.includes("frecuencia"));
  const timeline = filters && ((showClock && filters.hora !== undefined) || periods);
  const failure = (census && !census.data) || (file && !data) || (geo && !geo.data);
  const currentLabel = periods ? month(periods[index]) : hour(index);
  return <main className={styles.workspace}>
    <aside className={styles.panel} data-security={isSecurity(key)} data-investment={!!investment}>
      <h1>Mapas de calor</h1>
      <nav aria-label="Mapas de calor">
        <div className={styles.groups}>{Object.entries(heatGroups).map(([name, keys]) =>
          <button key={name} aria-pressed={name === group[0]} onClick={() => { if (name !== group[0]) choose(keys[0]); }}>{name}</button>
        )}</div>
        {group[1].map(id => {
          const Icon = icons[id];
          return <button key={id} onClick={() => choose(id)} aria-pressed={key === id}>
            <Icon size={18}/>{heatLabels[id]}{key === id && <Check size={16}/>}
          </button>;
        })}
      </nav>
      <select className={styles.picker} value={key} aria-label="Mapa de calor" onChange={e => choose(e.target.value as HeatKey)}>
        {Object.entries(heatGroups).map(([name, keys]) => <optgroup key={name} label={name}>
          {keys.map(id => <option key={id} value={id}>{heatLabels[id]}</option>)}
        </optgroup>)}
      </select>
      {adjusted && adjusted.length > 0 && <p className={styles.warning} role="alert">Algunos valores del enlace no se podían usar y los cambiamos: {adjusted.map(([k]) => k).join(", ")}.</p>}
        {filters && inventory && <InvestmentControls base={(view.cobertura as {base?: FirstSite}).base}
          missing={(data as Urban).unmatched[inventory.clave]} filters={filters} inventory={inventory} change={change}
          showPoints={showPoints} setShowPoints={setShowPoints} />}
      {view && mapView && <><Legend view={list ? view : mapView} proposal={list ? undefined : row} />
        {investment ? (!row || list) && <InvestmentGuide view={view}/> : <div className={styles.about}>
          {key === "frecuencia" && !list ? <>
            <p>En esta hora pasan ómnibus por <b>{number.format(view.filas.filter(stop => lowerBound(stop) > 0).length)} de {number.format(view.filas.length)} paradas</b>. Los cuadrados sin ómnibus quedan sin color.</p>
            <small>Horario previsto del STM · {view.fecha}</small>
          </> : <><p>{view.detalle}</p>
            {needsZones && <p>Usamos el Censo 2023 por zona. La suma de las zonas puede no coincidir con el total del barrio. Las zonas sin datos suficientes quedan sin color.</p>}
            <small>{view.fecha} · {number.format(view.filas.length)} {rowNoun(key, needsZones)}</small></>}
          <div>
            <a href={"/fuentes#calor-" + key}><CircleHelp size={15}/> Fuente y método</a>
            <a href={path} download><ArrowDownToLine size={15}/> Descargar datos</a>
          </div>
        </div>}</>}
    </aside>
    <div className={styles.stage}>
      <section className={styles.canvas} aria-label={heatLabels[key] + " en Montevideo"}>
        {geo?.data && <HeatMap existing={existing} geo={geo.data} census={census?.data} view={needsZones && !census?.data ? undefined : mapView} onSelect={select} selected={key === "inversion" && !row ? null : selected} focus={focus} />}
        {view && <button className={styles.toggle} onClick={() => { setList(!list); setPlaying(false); }}>
          {list ? <><MapIcon size={16}/> Mapa</> : <><List size={16}/> Lista</>}
        </button>}
        {failure ? <div className={styles.message} role="alert">No se pudieron cargar los datos. <button onClick={() => location.reload()}>Reintentar</button></div>
          : (!view || !geo?.data || (needsZones && !census?.data)) && <div className={styles.message} role="status">Cargando datos…</div>}
        {view && list && <RecordList key={investment ? JSON.stringify(filters) : key} view={view} noun={rowNoun(key, needsZones)} choose={showStop} />}
        {view && row && !list && <section className={styles.info} data-investment={!!row.sitio} aria-label="Detalle del mapa">
          <button aria-label={row.sitio ? "Volver a explorar" : "Cerrar detalle"} onClick={() => select(null)}><X size={17}/></button>
          <h2>{row.puesto && "#" + number.format(row.puesto) + " · "}{row.nombre}</h2>
          {row.sitio && <small>{row.calle}</small>}
          {row.sitio ? null : row.paradas ? <>
            <p>{filters!.dia} · {slot(index)}</p>
            <div className={styles.stopList}>
              {row.paradas.map(stop => <button key={stop.id} onClick={() => showStop(stop)}>
                <span>{stop.nombre}<small>Parada {stop.id}</small></span>
                <b>{stop.valor} ómnibus</b>
              </button>)}
            </div>
          </> : key === "cambio" ? <><strong>{lowerBound(row) > 0 && "+"}{displayValue(row)} %</strong> entre 2011 y 2023</>
            : row.vereda ? <SidewalkDetails row={row}/>
            : row.comparacion ? <><strong>{lowerBound(row) > 0 && "+"}{displayValue(row)}</strong> reclamos</>
            : <><strong>{displayValue(row)}</strong> {key === "frecuencia" ? "ómnibus en esta hora" : view.unidad}</>}
          {row.valor !== null && !row.vereda && <UrbanDetails row={row} view={view}/>}
          {row.seccionales && <p>Seccionales incluidas · {row.seccionales.join(", ")}<br/>{number.format(row.superficieKm2!)} km²</p>}
          {row.reclamos !== undefined ? <p>{number.format(row.reclamos)} reclamos en total.</p> :
            row.mesesConReclamos !== undefined && <p>Hubo reclamos en {row.mesesConReclamos} de los 12 meses.</p>}
          {row.rango && <p>Por privacidad se muestra un intervalo.</p>}
          {row.sitio && !filters?.base && <button className={styles.release} onClick={() => {
            change({base: row.id}); select(null); setFocus(null); setList(true);
          }}>Buscar un segundo lugar</button>}

          {row.cercano && <p><b>{row.cercano.name}</b>{key === "paradas" && " · Parada " + row.cercano.id}</p>}
          {row.lineas && <p>{row.lineas.length ? row.lineas.join(" · ") : "No hay líneas a esta distancia."}</p>}
          {row.horas && <>
            <p>Noche del {filters!.dia}. Elegí una hora para ver los ómnibus.</p>
            <div className={styles.hours}>{nightHours.map(h => {
              const dia = h < 5 ? days[(days.indexOf(filters!.dia!) + 1) % 7] : filters!.dia!;
              const active = row.horas!.includes(h);
              return <button key={h} title={dia + " " + slot(h)} onClick={() => {
                choose("frecuencia"); setOptions({ dia, hora: h }); select(row.id);
              }}>{hour(h)} <b>{active ? "Con ómnibus" : "Sin ómnibus"}</b></button>;
            })}</div>
          </>}
          {row.censo2011 !== undefined && <p>2011 · {number.format(row.censo2011)} personas<br/>2023 · {number.format(row.censo2023!)} personas</p>}
          {row.padrones && <p>{row.padrones} {row.padrones === 1 ? "terreno" : "terrenos"} con avalúo</p>}
          {row.metros && Object.entries(row.metros).map(([name, metres]) =>
            <p key={name}>{name} · {number.format(metres)} m {metres <= filters!.radio! && "✓"}</p>)}
          {row.residentes !== undefined && <p>{number.format(row.residentes)} personas · {number.format(row.superficieKm2!)} km²</p>}
          {key === "frecuencia" && !row.paradas && <p>Parada {row.id} · {filters!.dia} {slot(index)}</p>}
          {row.esquinas && !row.paradas && !row.horas && !row.cercano && <small>Cuadrado {row.id}</small>}
        </section>}
      </section>
      {view && filters && !investment && <div className={styles.controls}>
        {key === "microzonas" && <select className={styles.crimePicker} aria-label="Tipo de denuncia" value={filters.indicador}
          onChange={e => change({ indicador: e.target.value })}>
          <option value="todos">Las tres categorías</option>
          {reportKeys.map(id => <option key={id} value={id}>{heatLabels[id]}</option>)}
        </select>}
        {key === "alumbrado-100m" && <>
          <button aria-pressed={filters.indicador === "reclamos"} onClick={() => change({ indicador: "reclamos" })}>Reclamos</button>
          <button aria-pressed={filters.indicador === "meses"} onClick={() => change({ indicador: "meses" })}>Meses con reclamos</button>
        </>}
        {key === "veredas" && <select aria-label="Estado de la vereda" value={filters.indicador}
          onChange={e => { select(null); change({ indicador: e.target.value }); }}>
          <option value="todas">Todas las veredas</option>
          {Object.entries(sidewalkStates).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>}
        {filters.edad && <>Edad {ageKeys.map(id => <button key={id} aria-pressed={filters.edad === id}
          onClick={() => change({ edad: id })}>{ages[id].boton}</button>)}
          <label className={styles.switch}><input type="checkbox" role="switch" checked={!!filters.veredas}
            onChange={e => change({ veredas: e.target.checked })}/> Contar el estado de las veredas</label></>}
        {isTraffic(key) && Object.entries(trafficOptions[key]).map(([id, label]) =>
          <button key={id} aria-pressed={filters.indicador === id} onClick={() => change({ indicador: id })}>{label}</button>)}
        {filters.franja && <>
          <button aria-pressed={filters.franja === "todo"} onClick={() => change({ franja: "todo" })}>Todo el día</button>
          <button aria-pressed={filters.franja === "noche"} onClick={() => change({ franja: "noche" })}><Moon size={16}/> Noche · 22 a 5 h</button>
        </>}
        {key === "nocturno" && <span>Noche del</span>}
        {filters.factores && <Factors selected={filters.factores} onChange={factores => change({ factores })}/>}
        {showClock && <select aria-label="Día de la semana" value={filters.dia}
          onChange={e => change({ dia: days[e.target.selectedIndex] })}>
          {days.map(day => <option value={day} key={day}>{day[0].toUpperCase() + day.slice(1)}</option>)}
        </select>}
        {periods && <select aria-label={key !== "delitos" ? "Tipo de reclamo" : "Tipo de denuncia"} value={filters.indicador}
          onChange={e => { const report = reports.find(r => r.id === e.target.value)!;
            change({ indicador: report.id, mes: (filters.meses ? trendPeriods(report, filters.meses) : report.periods).includes(filters.mes!) ? filters.mes : undefined }); }}>
          {reports.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>}
        {filters.meses && report && <select aria-label="Meses a comparar" value={filters.meses} onChange={e => {
          const meses = windows[e.target.selectedIndex];
          change({ meses, mes: trendPeriods(report, meses).includes(filters.mes!) ? filters.mes : undefined });
        }}>{windows.map(n => <option key={n} value={n}>{n} meses</option>)}</select>}
        {timeline && <div className={styles.timeline}>
          <button aria-label={playing ? "Pausar" : "Reproducir"} onClick={() => setPlaying(!playing)}>
            {playing ? <Pause size={17}/> : <Play size={17}/>}
          </button>
          <button aria-label="Anterior" onClick={() => seek(index - 1)}><ChevronLeft size={17}/></button>
          <input type="range" min={0} max={length - 1} value={index} aria-label={periods ? "Mes" : "Hora"}
            aria-valuetext={currentLabel} onChange={e => seek(Number(e.target.value))} />
          <button aria-label="Siguiente" onClick={() => seek(index + 1)}><ChevronRight size={17}/></button>
          <output>{currentLabel}</output>
        </div>}
        {(key === "servicios" || key === "lineas") && <>Distancia {radii.map(r => <button key={r} aria-pressed={filters.radio === r}
          onClick={() => change({ radio: r })}>{r} m</button>)}</>}
        {key === "poblacion" && <>Censo {[2011, 2023].map(y => <button key={y} aria-pressed={filters.anio === y}
          onClick={() => change({ anio: y })}>{y}</button>)}</>}
        {key !== "veredas" && key !== "alumbrado-100m" && key !== "siniestros" && key !== "multas" && !timeline && !filters.franja && !filters.servicio && !filters.radio && !filters.anio && !filters.dia && !filters.edad && <span>{view.fecha} · {number.format(view.filas.length)} {rowNoun(key, needsZones)}</span>}
      </div>}
      {view && !investment && <details className={styles.mobileAbout}><summary>Cómo se calcula · {view.fecha}</summary>
        <p>{mapView?.detalle}</p>{needsZones && <p>Usamos el Censo 2023 por zona. La suma de las zonas puede no coincidir con el total del barrio. Las zonas sin datos suficientes quedan sin color.</p>}<a href={"/fuentes#calor-" + key}>Fuentes y datos</a>
      </details>}
    </div>
  </main>;
}
