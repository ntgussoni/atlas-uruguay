"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import { InvestmentControls, InvestmentGuide, investmentUrl } from "./investment-controls";
import { type FirstSite, factors, investmentFile, servicePoints, serviceInventory, trendPeriods, windows, type Urban } from "@/lib/urban";
import { Factors, serviceLabels, UrbanDetails, UrbanSummary } from "./urban-details";
import { Layers, ChartNoAxesCombined, Footprints, MapPinPlus, BusFront, ArrowDownToLine, Bus, Check, ChevronLeft, ChevronRight, CircleHelp, Grid2X2, List, Map as MapIcon,
  MapPin, Moon, Route, GraduationCap, Hospital, Trees, Baby, Recycle, TrendingUp, MessageSquare, Signpost, Pause, Play, Shield, Trash2, Users, X } from "lucide-react";
import { MONTHS, normalizeName, type Neighborhoods } from "@/lib/data";
import { heatReports, days, frequencyZones, heatFiles, heatGroups, heatKeys, heatLabels, heatView, nightHours, radii,
  type HeatData, type HeatFilters, type HeatKey, type HeatRow, type HeatView } from "@/lib/heatmaps";
import HeatMap, { busRamp, heatColors } from "./heat-map";
import styles from "./heat.module.css";

const icons = { tendencias: ChartNoAxesCombined, brechas: Layers, transporte: BusFront, caminata: Footprints, inversion: MapPinPlus, nocturno: Moon, lineas: Route, paradas: Signpost, educacion: GraduationCap, salud: Hospital, caif: Baby,
  espacios: Trees, reciclaje: Recycle, cambio: TrendingUp, reclamos: MessageSquare, frecuencia: Bus, suelo: Grid2X2, servicios: MapPin, delitos: Shield, recoleccion: Trash2, poblacion: Users };
const number = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 2 });
const hour = (value: number) => String(value).padStart(2, "0") + ":00";
const month = (value: string) => MONTHS[Number(value.slice(5)) - 1] + " " + value.slice(0, 4);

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

function Legend({ view, proposal }: { view: HeatView; proposal?: HeatRow }) {
  if (proposal?.sitio) return <div className={styles.legend}>
    <strong>{serviceLabels[view.filtros.servicio!]} · {proposal.nombre}</strong>
    <div><span style={{ borderColor: "#ffb322" }}>Sitio simulado</span>
      <span style={{ borderColor: "#0a9980" }}>{view.filtros.orden === "tiempo" ? "Con ahorro" : view.filtros.orden === "mejora" ? "Ahorro ≥" + view.filtros.ahorro + " min" : "Nueva cobertura"}</span>
      <span style={{ borderColor: "#cdd6df" }}>Fuera del criterio</span></div>

  </div>;
  if (view.filtros.vista === "zonas") {
    const { dia, hora } = view.filtros;
    return <div className={styles.legend}>
      <strong>Salidas programadas · {dia} {slot(hora!)}</strong>
      <div>{view.cortes.slice(1).map((value, i) => {
        const next = view.cortes[i + 2];
        return <span key={value} style={{ borderColor: busRamp[i + 1] }}>
          {!next ? value + "+" : next === value + 1 ? value : value + "–" + (next - 1)}
        </span>;
      })}</div>
      <p className={styles.hint}>Cada cuadro de 400 m muestra la parada con más salidas. Tocá el cuadro para comparar las paradas.</p>
    </div>;
  }
  const ramp = heatColors(view);
  const trend = ["≤−50", "−49…", "−9…", "0", "+1…", "+10…", "≥50"];
  const changes = ["<−10", "−10", "−5", "−1", "+1", "+5", "≥10"];
  return <div className={styles.legend}>
    <strong>{view.escala === "inversion" ? view.filtros.orden === "tiempo" ? "Minutos ahorrados en total" :
      view.filtros.orden === "mejora" ? "Personas que ahorrarían tiempo" : "Personas que se sumarían" : view.unidad}</strong>
    <div>{view.cortes.map((value, i) => <span key={value} style={{ borderColor: ramp[i] }}>
      {view.escala === "tendencias" ? trend[i] : view.escala === "cambio" ? changes[i] : view.escala === "inversion" && value >= 1000 ? value / 1000 + " mil" : number.format(value)}
      {i === view.cortes.length - 1 && !["noche", "cambio", "tendencias", "brechas", "caminata"].includes(view.escala ?? "") && (!view.filtros.radio || view.escala === "lineas") && "+"}
    </span>)}</div>
    {view.escala && view.escala !== "inversion" && <p className={styles.hint}>{{
      tendencias: "Verde · menos reclamos. Rojo · más reclamos que en los mismos meses del año anterior.",
      transporte: "Rojo · pocas salidas a 400 m. Verde · servicio frecuente. Tocá una zona para comparar con el lunes a las 8.",
      brechas: "Rojo · más carencias. Cada factor elegido cuenta una vez. Tocá una zona para ver qué falta.",
      caminata: "Verde · más servicios cerca. Tocá una zona para ver los tiempos estimados a pie.",
      cambio: "Naranja · menos residentes. Azul · más residentes.",
      noche: "Cada cuadro muestra cuántas de las 7 horas tienen al menos una salida.",
      distancia: "Más oscuro significa más lejos. Tocá un cuadro para ver el punto más cercano.",
      lineas: "Cada línea cuenta una vez. Tocá un cuadro para ver cuáles pasan cerca.",
    }[view.escala]}</p>}
    {view.escala !== "inversion" && <UrbanSummary view={view}/>}
  </div>;
}

function RecordList({ view, choose }: { view: HeatView; choose: (row: HeatRow) => void }) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(50);
  const rows = useMemo(() => view.filas.filter(r => normalizeName([r.nombre, r.calle, r.id, r.cercano?.name].join(" ")).includes(normalizeName(filter)))
    .sort((a, b) => view.escala === "inversion" ? 0 : (view.escala === "transporte" ? a.valor - b.valor : b.valor - a.valor) || (b.poblacion ?? 0) - (a.poblacion ?? 0)), [view, filter]);
  return <section className={styles.records}>
    <input aria-label="Buscar registro" placeholder="Buscar por nombre o código" value={filter}
      onChange={e => { setFilter(e.target.value); setLimit(50); }} />
    <p>{number.format(rows.length)} {view.escala === "inversion" ? "alternativas" : "registros"} · {view.unidad}
      {view.escala === "inversion" && <>. Cada fila es una alternativa. No sumes sus resultados.</>}</p>
    {rows.slice(0, limit).map(row => <button key={row.id} onClick={() => choose(row)}>
      <span>{row.puesto && "#" + number.format(row.puesto) + " · "}{row.nombre} <small>{row.calle} {row.id}</small>
        {!!row.puesto && row.puesto <= 10 && row.sensibilidad?.filter(s => s.puesto > 10).map(s =>
          <small key={s.minutos} className={styles.unstable}>Con {s.minutos} min baja al puesto {number.format(s.puesto)}</small>)}
        {view.filtros.orden === "acceso" && row.nuevaCoberturaAlternativa !== undefined && <small>{view.filtros.modelo === "primaria" ? "Toda ASSE" : "Primer nivel"} · {number.format(row.nuevaCoberturaAlternativa)} con nueva cobertura</small>}
        {view.filtros.orden === "acceso" && row.nuevasZonas?.length === 1 && <small>Nueva cobertura en una sola zona</small>}</span><b>{number.format(row.valor)}</b>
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
  const [focus, setFocus] = useState<HeatRow | null>(null);
  const geo = useFile<Neighborhoods>("/data/neighborhoods.geojson");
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
  function showStop(stop: HeatRow) {
    setPlaying(false); setList(false); setFocus({ ...stop }); select(stop.id);
  }

  function choose(next: HeatKey) {
    initialZone.current = "";
    setPlaying(false); setList(false); select(null); setFocus(null); setOptions({}); setKey(next);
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
  const zoneId = row?.centro || row?.comparacion ? row.id : undefined;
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
    <aside className={styles.panel} data-investment={!!investment}>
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
      {adjusted && adjusted.length > 0 && <p className={styles.warning} role="alert">Enlace incompatible. Revisá los valores ajustados de {adjusted.map(([k]) => k).join(", ")}.</p>}
        {filters && inventory && <InvestmentControls base={(view.cobertura as {base?: FirstSite}).base}
          missing={(data as Urban).unmatched[inventory.clave]} filters={filters} inventory={inventory} change={change}
          showPoints={showPoints} setShowPoints={setShowPoints} />}
      {view && mapView && <><Legend view={list ? view : mapView} proposal={list ? undefined : row} />
        {investment ? (!row || list) && <InvestmentGuide view={view}/> : <div className={styles.about}>
          {key === "frecuencia" && !list ? <>
            <p>En esta hora, <b>{number.format(view.filas.filter(stop => stop.valor > 0).length)} de {number.format(view.filas.length)} paradas</b> tienen servicio. Las zonas sin salidas quedan sin pintar.</p>
            <small>Horario habitual del STM · {view.fecha}</small>
          </> : <><p>{view.detalle}</p>
            {needsZones && <p>INE · Censo 2023 por zona. Sin ajustar al total barrial. Zonas sin datos suficientes quedan sin pintar.</p>}
            <small>{view.fecha} · {number.format(view.filas.length)} registros</small></>}
          <div>
            <a href={"/fuentes#calor-" + key}><CircleHelp size={15}/> Fuente y método</a>
            <a href={path} download><ArrowDownToLine size={15}/> Datos</a>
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
        {view && list && <RecordList key={investment ? JSON.stringify(filters) : key} view={view} choose={showStop} />}
        {view && row && !list && <section className={styles.info} data-investment={!!row.sitio} aria-label="Detalle del mapa">
          <button aria-label={row.sitio ? "Volver a explorar" : "Cerrar detalle"} onClick={() => select(null)}><X size={17}/></button>
          <h2>{row.puesto && "#" + number.format(row.puesto) + " · "}{row.nombre}</h2>
          {row.sitio && <small>{row.calle}</small>}
          {row.sitio ? null : row.paradas ? <>
            <p>{filters!.dia} · {slot(index)}</p>
            <div className={styles.stopList}>
              {row.paradas.map(stop => <button key={stop.id} onClick={() => showStop(stop)}>
                <span>{stop.nombre}<small>Parada {stop.id}</small></span>
                <b>{stop.valor} {stop.valor === 1 ? "salida" : "salidas"}</b>
              </button>)}
            </div>
          </> : key === "cambio" ? <><strong>{row.valor > 0 && "+"}{number.format(row.valor)} %</strong> entre censos</>
            : row.comparacion ? <><strong>{row.valor > 0 && "+"}{number.format(row.valor)}</strong> reclamos</>
            : <><strong>{number.format(row.valor)}</strong> {key === "frecuencia" ? (row.valor === 1 ? "salida programada" : "salidas programadas") : view.unidad}</>}
          <UrbanDetails row={row} view={view}/>
          {row.sitio && !filters?.base && <button className={styles.release} onClick={() => {
            change({base: row.id}); select(null); setFocus(null); setList(true);
          }}>Buscar un segundo sitio</button>}

          {row.cercano && <p><b>{row.cercano.name}</b>{key === "paradas" && " · Parada " + row.cercano.id}</p>}
          {row.lineas && <p>{row.lineas.length ? row.lineas.join(" · ") : "Sin líneas en este radio."}</p>}
          {row.horas && <>
            <p>Noche del {filters!.dia}. Elegí una hora para ver las salidas.</p>
            <div className={styles.hours}>{nightHours.map(h => {
              const dia = h < 5 ? days[(days.indexOf(filters!.dia!) + 1) % 7] : filters!.dia!;
              const active = row.horas!.includes(h);
              return <button key={h} title={dia + " " + slot(h)} onClick={() => {
                choose("frecuencia"); setOptions({ dia, hora: h }); select(row.id);
              }}>{hour(h)} <b>{active ? "Con servicio" : "Sin servicio"}</b></button>;
            })}</div>
          </>}
          {row.censo2011 !== undefined && <p>2011 · {number.format(row.censo2011)} residentes<br/>2023 · {number.format(row.censo2023!)} residentes</p>}
          {row.padrones && <p>{row.padrones} {row.padrones === 1 ? "padrón" : "padrones"} con avalúo</p>}
          {row.metros && Object.entries(row.metros).map(([name, metres]) =>
            <p key={name}>{name} · {number.format(metres)} m {metres <= filters!.radio! && "✓"}</p>)}
          {row.residentes !== undefined && <p>{number.format(row.residentes)} residentes · {number.format(row.superficieKm2!)} km²</p>}
          {key === "frecuencia" && !row.paradas && <p>Parada {row.id} · {filters!.dia} {slot(index)}</p>}
          {row.esquinas && !row.paradas && !row.horas && !row.cercano && <small>Celda {row.id}</small>}
        </section>}
      </section>
      {view && filters && !investment && <div className={styles.controls}>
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
        {(key === "servicios" || key === "lineas") && <>Radio {radii.map(r => <button key={r} aria-pressed={filters.radio === r}
          onClick={() => change({ radio: r })}>{r} m</button>)}</>}
        {key === "poblacion" && <>Censo {[2011, 2023].map(y => <button key={y} aria-pressed={filters.anio === y}
          onClick={() => change({ anio: y })}>{y}</button>)}</>}
        {!timeline && !filters.servicio && !filters.radio && !filters.anio && !filters.dia && <span>{view.fecha} · {number.format(view.filas.length)} {key === "recoleccion" ? "posiciones" : key === "cambio" ? "barrios" : needsZones ? "zonas" : "celdas"}</span>}
      </div>}
      {view && !investment && <details className={styles.mobileAbout}><summary>Cómo se calcula · {view.fecha}</summary>
        <p>{mapView?.detalle}</p>{needsZones && <p>INE 2023 por zona, sin ajuste al total barrial. Se omiten zonas sin datos suficientes.</p>}<a href={"/fuentes#calor-" + key}>Fuentes y datos</a>
      </details>}
    </div>
  </main>;
}
