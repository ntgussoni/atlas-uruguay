"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BusFront, ChevronDown, ChevronUp, Eye, EyeOff, MapPin, Maximize, Plus, Search, X } from "lucide-react";
import { normalizeName } from "@/lib/data";
import { days } from "@/lib/heatmaps";
import { hasBusLine, normalizeBusLine, transitColors, transitDensityColors, transitModes, type GtfsManifest, type LiveBuses, type TransitLine, type TransitLineDetails, type TransitMapHit, type TransitMode, type TransitSelection } from "@/lib/transit";

const modeLabels: Record<TransitMode, string> = { recorridos: "Recorridos", corredores: "Corredores", frecuencia: "Frecuencia", envivo: "En vivo" };
const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

type Props = {
  lines: string[];
  selections: TransitSelection[];
  details: TransitLineDetails | null;
  manifest: GtfsManifest | null;
  mode: TransitMode;
  day: number;
  hour: number;
  hit: TransitMapHit | null;
  focused: string | null;
  expanded: boolean;
  showStops: boolean;
  background: boolean;
  liveEnabled: boolean;
  live: LiveBuses | null;
  liveStatus: string;
  routesStatus: string;
  detailsError: string;
  modeLoading: boolean;
  modeError: string;
  onMode: (mode: TransitMode) => void;
  onAdd: (line: string) => void;
  onUpdate: (line: string, value: Partial<Pick<TransitSelection, "visible" | "variant">>) => void;
  onRemove: (line: string) => void;
  onClear: () => void;
  onDay: (day: number) => void;
  onHour: (hour: number) => void;
  onDismissHit: () => void;
  onFocus: (line: string | null) => void;
  onExpand: (expanded: boolean) => void;
  onStops: (enabled: boolean) => void;
  onBackground: (enabled: boolean) => void;
  onLive: (enabled: boolean) => void;
  onFit: () => void;
  onStop: (id: string) => void;
  onClose: () => void;
};

function HourChart({ departures, day, color }: { departures: number[]; day: number; color: string }) {
  const values = departures.slice(day * 24, day * 24 + 24);
  const total = values.reduce((sum, value) => sum + value, 0);
  const maximum = Math.max(1, ...values);
  return <div className="stm-schedule">
    <div className="stm-schedule-heading"><span>Salidas desde origen</span><strong>{total} el {days[day]}</strong></div>
    <div className="stm-chart" role="img" aria-label={`Salidas programadas por hora el ${days[day]}. ${values.map((value, hour) => `${hourLabel(hour)}: ${value}`).join("; ")}`}>
      {values.map((value, hour) => <div key={hour} title={`${hourLabel(hour)} · ${value} salidas`} style={{ height: `${Math.max(3, value / maximum * 100)}%`, background: value ? color : "#e4e9ec" }} />)}
    </div>
    <div className="stm-chart-axis"><span>00 h</span><span>06 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div>
    <small>Horario previsto de una semana normal.</small>
  </div>;
}

function LineDetails({ record, selection, props, stopNames }: { record: TransitLine; selection: TransitSelection; props: Props; stopNames: Map<string, string> }) {
  const variant = selection.variant === null ? undefined : record.variants[selection.variant];
  const departures = variant?.departures ?? record.departures;
  const stops = variant?.stopIds ?? record.stopIds;
  const stopName = (id: string) => stopNames.get(id) ?? `Parada ${id}`;
  const liveCount = props.live?.features.filter(bus => hasBusLine([bus.properties.line], selection.line)).length;
  return <div className="stm-line-details">
    <label className="stm-field"><span>Recorrido y sentido</span>
      <select value={variant ? selection.variant! : "all"} onChange={event => props.onUpdate(selection.line, { variant: event.target.value === "all" ? null : Number(event.target.value) })}>
        <option value="all">Todas las variantes ({record.variants.length})</option>
        {record.variants.map((item, index) => <option value={index} key={index}>
          {item.destination ? `Hacia ${item.destination} · ` : ""}{item.name || `Recorrido ${item.routeId}`}{item.direction && ` · sentido ${item.direction}`}
        </option>)}
      </select>
    </label>
    {variant && <div className="stm-endpoints"><div><span>Desde</span>{variant.originIds.map(stopName).join(" · ") || "Sin dato"}</div><div><span>Hacia</span>{variant.destination || variant.terminalIds.map(stopName).join(" · ") || "Sin dato"}</div></div>}
    <div className="stm-line-stats"><span><MapPin size={14} /> {stops.length} paradas</span>{props.liveEnabled && <span><BusFront size={14} /> {liveCount === undefined ? "GPS sin datos" : `${liveCount} buses en vivo`}</span>}</div>
    <label className="stm-field stm-day"><span>Día del horario</span><select value={props.day} onChange={event => props.onDay(Number(event.target.value))}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
    <HourChart departures={departures} day={props.day} color={selection.color} />
    <details className="stm-stop-list"><summary>Ver paradas ({stops.length})</summary>
      <ul>{[...stops].sort((a, b) => stopName(a).localeCompare(stopName(b), "es-UY")).map(id => <li key={id}><button disabled={!selection.visible} onClick={() => { props.onStops(true); props.onStop(id); }}><MapPin size={12} />{stopName(id)}</button></li>)}</ul>
    </details>
  </div>;
}

export default function TransitExplorer(props: Props) {
  const [query, setQuery] = useState("");
  const [showResults, setShowResults] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (props.hit && bodyRef.current) bodyRef.current.scrollTop = 0; }, [props.hit]);
  const byLine = useMemo(() => new Map(props.details?.lines.map(record => [record.line, record])), [props.details]);
  const stopNames = useMemo(() => new Map(props.manifest?.stops.map(stop => [stop.id, stop.name])), [props.manifest]);
  const names = useMemo(() => new Map(props.lines.map(line => {
    const counts = new Map<string, number>();
    for (const variant of byLine.get(line)?.variants ?? []) {
      if (variant.name) counts.set(variant.name, (counts.get(variant.name) ?? 0) + variant.departures.reduce((sum, value) => sum + value, 0));
    }
    return [line, [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name)];
  })), [props.lines, byLine]);
  const normalized = normalizeName(query);
  const matching = props.lines.filter(line => !normalized || normalizeBusLine(line).includes(normalizeBusLine(query)) || normalizeName((names.get(line) ?? []).join(" ")).includes(normalized) ||
    normalizeName(byLine.get(line)?.variants.map(variant => variant.destination).join(" ") ?? "").includes(normalized));
  const selected = new Set(props.selections.map(selection => selection.line));
  const focusedSelection = props.selections.find(selection => selection.line === props.focused);
  const focusedRecord = focusedSelection && byLine.get(focusedSelection.line);
  const atLimit = props.selections.length >= transitColors.length;
  const routeMode = props.mode === "recorridos" || props.mode === "envivo";
  const legendLabels = ["0", "1–2", "3–5", "6–11", "12–23", "24+"];
  return <section className="stm-explorer" aria-label="Explorar transporte STM" data-expanded={props.expanded}>
    <header className="stm-explorer-header">
      <div className="stm-title"><BusFront size={18} /><div><h2>Transporte STM</h2><p>{props.details ? `${props.details.lines.length} líneas con recorridos GTFS` : "Red de ómnibus"}</p></div></div>
      <button className="stm-icon-button" aria-label={props.expanded ? "Minimizar explorador STM" : "Expandir explorador STM"} aria-expanded={props.expanded} onClick={() => props.onExpand(!props.expanded)}>{props.expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
      <button className="stm-icon-button" aria-label="Cerrar explorador STM" onClick={props.onClose}><X size={18} /></button>
    </header>
    {props.expanded && <>
      <div className="stm-mode-tabs" aria-label="Vista de transporte">{transitModes.map(mode => <button key={mode} aria-pressed={props.mode === mode} onClick={() => props.onMode(mode)}>{modeLabels[mode]}</button>)}</div>
      <div className="stm-explorer-body" ref={bodyRef}>
        {props.hit && <div className="stm-map-hit">
          <div className="stm-section-heading"><h3>{props.hit.bus?.title || props.hit.stop || (props.hit.count !== undefined ? `${props.hit.count} líneas en esta celda` : `${props.hit.lines.length} líneas cerca del punto`)}</h3><button className="stm-icon-button" aria-label="Cerrar detalle del mapa" onClick={props.onDismissHit}><X size={16} /></button></div>
          {props.hit.bus && <p>{props.hit.bus.detail}</p>}
          {props.hit.departures !== undefined && <p><strong>{props.hit.departures}</strong> salidas programadas · {days[props.day]} {hourLabel(props.hour)}</p>}
          {props.hit.lines.length > 0 && <div className="stm-hit-lines">{props.hit.lines.map(line => <button key={line} aria-label={`Elegir línea ${line}`} disabled={!selected.has(line) && atLimit} onClick={() => props.onAdd(line)} style={{ borderColor: props.selections.find(selection => selection.line === line)?.color }}>
            {line} {selected.has(line) ? "✓" : "+"}</button>)}</div>}
        </div>}
        {routeMode ? <>
          {props.liveEnabled && <p className="stm-status stm-live-status" role="status">{props.liveStatus}</p>}
          <div className="stm-search-row">
            <label className="stm-search"><Search size={16} /><input type="search" value={query} placeholder="Buscar línea o destino" aria-label="Buscar línea o destino" onFocus={() => setShowResults(true)} onChange={event => { setQuery(event.target.value); setShowResults(true); }} onKeyDown={event => {
              if (event.key === "Escape") setShowResults(false);
              if (event.key === "Enter") {
                const line = matching.find(line => line === normalizeBusLine(query)) ?? (matching.length === 1 ? matching[0] : undefined);
                if (line && (selected.has(line) || !atLimit)) { props.onAdd(line); setQuery(""); setShowResults(false); }
              }
            }} /></label>
            <button type="button" className="stm-icon-button stm-search-toggle" aria-label="Mostrar lista de líneas" aria-expanded={showResults} onClick={() => setShowResults(!showResults)}>{showResults ? <ChevronUp size={17} /> : <ChevronDown size={17} />}</button>
          </div>
          {showResults && <div className="stm-search-results" aria-label="Líneas encontradas">
            {matching.length ? matching.map(line => <button key={line} onClick={() => { props.onAdd(line); setQuery(""); setShowResults(false); }} disabled={!selected.has(line) && atLimit}>
              <strong>{line}</strong><span>{names.get(line)?.[0] || "Recorrido STM"}</span>{selected.has(line) ? <span className="stm-added">Elegida</span> : <Plus size={16} />}
            </button>) : <p>{props.lines.length ? "No encontramos líneas con esa búsqueda." : props.routesStatus}</p>}
          </div>}
          <div className="stm-section-heading"><h3>{props.selections.length ? `Líneas elegidas (${props.selections.length}/${transitColors.length})` : "Elegí una o más líneas"}</h3>{props.selections.length > 0 && <button onClick={props.onClear}>Limpiar</button>}</div>
          {!props.selections.length && <p className="stm-hint">Buscá una línea o tocá un recorrido en el mapa. Podés comparar hasta {transitColors.length} líneas.</p>}
          {props.selections.map(selection => {
            const focused = props.focused === selection.line;
            const record = byLine.get(selection.line);
            return <article className="stm-line" key={selection.line} data-visible={selection.visible}>
              <div className="stm-line-row">
                <button className="stm-line-summary" aria-expanded={focused} onClick={() => props.onFocus(focused ? null : selection.line)}><span className="stm-line-badge" style={{ backgroundColor: selection.color }}>{selection.line}</span><span>{(selection.variant !== null && record?.variants[selection.variant]?.destination ? `Hacia ${record.variants[selection.variant].destination}` : names.get(selection.line)?.[0]) || "Línea STM"}</span>{focused ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
                <button className="stm-icon-button" aria-label={`${selection.visible ? "Ocultar" : "Mostrar"} línea ${selection.line}`} onClick={() => props.onUpdate(selection.line, { visible: !selection.visible })}>{selection.visible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
                <button className="stm-icon-button" aria-label={`Quitar línea ${selection.line}`} onClick={() => props.onRemove(selection.line)}><X size={15} /></button>
              </div>
            </article>;
          })}
          {props.selections.length > 0 && <div className="stm-map-actions"><button onClick={props.onFit} disabled={!props.selections.some(selection => selection.visible)}><Maximize size={14} /> Encuadrar</button><label><input type="checkbox" checked={props.background} onChange={event => props.onBackground(event.target.checked)} /> Red de fondo</label></div>}
          <div className="stm-options"><label title="Acercá el mapa para ver las paradas"><input type="checkbox" checked={props.showStops} onChange={event => props.onStops(event.target.checked)} /> Paradas al acercar</label><label><input type="checkbox" checked={props.liveEnabled} onChange={event => props.onLive(event.target.checked)} /> Ómnibus GPS</label></div>
          {focusedSelection && <article className="stm-details-card">
            <h3>Detalle de la línea {focusedSelection.line}</h3>
            {focusedRecord ? <LineDetails record={focusedRecord} selection={focusedSelection} props={props} stopNames={stopNames} /> : <p className="stm-hint stm-unavailable">{props.detailsError || (props.details ? "El trazado de esta línea no figura en el GTFS publicado. Las posiciones GPS están disponibles en la vista en vivo." : "Cargando detalles de la línea…")}</p>}
          </article>}
        </> : <>
          <h3 className="stm-view-heading">{props.mode === "corredores" ? "Líneas por corredor" : "Ómnibus por hora"}</h3>
          <p className="stm-hint">{props.mode === "corredores" ? "Líneas distintas que atraviesan cada celda de unos 110 m. Una celda puede abarcar varias calles." : "Salidas programadas por parada en una semana normal. No incluye feriados ni cambios especiales."}</p>
          {props.mode === "frecuencia" && <div className="stm-frequency-controls">
            <label className="stm-field"><span>Día</span><select value={props.day} onChange={event => props.onDay(Number(event.target.value))}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
            <label className="stm-field"><span>Hora local</span><select value={props.hour} onChange={event => props.onHour(Number(event.target.value))}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{hourLabel(hour)}</option>)}</select></label>
          </div>}
          <div className="stm-density-legend" aria-label={props.mode === "corredores" ? "Líneas por celda" : "Salidas por hora"}>{legendLabels.map((label, index) => <span key={label} hidden={props.mode === "corredores" && index === 0}><i style={{ backgroundColor: transitDensityColors[index] }} />{label}</span>)}</div>
          <p className="stm-hint">{props.mode === "corredores" ? "Tocá una celda para ver qué líneas pasan." : "Tocá una parada para consultar su frecuencia."}</p>
          {(props.modeError || props.modeLoading) && <p className="stm-status" role="status">{props.modeError || "Cargando datos del mapa…"}</p>}
        </>}
      </div>
      <footer className="stm-explorer-footer"><p>{props.routesStatus}</p><a href="/fuentes#stm-gtfs">Fuente y método</a></footer>
    </>}
  </section>;
}
