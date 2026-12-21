"use client";

import { useState } from "react";
import { ArrowLeft, BusFront, LocateFixed, Search, X } from "lucide-react";
import { clock, distance, followingStops, formatMeters, isTomorrow, returnTrip, searchBuses, serviceEnd, stopPoint, type DepartureGroup, type Pass, type SearchPlace, type SearchResult } from "@/lib/bus-times";
import { loadSearchPlaces, type Approaching, type BusFinderState } from "@/lib/use-bus-finder";

type Props = { finder: BusFinderState; approaching: Approaching; liveMissing: boolean; onClose: () => void };
const VISIBLE_GROUPS = 8, VISIBLE_STOPS = 5;

function Time({ pass, minute, main = false }: { pass: Pass; minute: number; main?: boolean }) {
  const text = clock(pass.minute);
  return <span className={main ? "bus-time-next" : "bus-time-later"}>{text}{isTomorrow(pass.minute, minute) && <small> mañana</small>}</span>;
}

function SearchBox({ finder, onDone }: { finder: BusFinderState; onDone?: () => void }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<SearchPlace[] | null>(null);
  const [message, setMessage] = useState("");
  const [locating, setLocating] = useState(false);
  const results = finder.index ? searchBuses(finder.index, places ?? [], query) : [];
  const typed = query.trim().length > 1 || /^\d$/.test(query.trim());

  function choose(result: SearchResult) {
    setMessage("");
    if (result.type === "line") { finder.clear(); finder.chooseLine(result.line); }
    else if (result.type === "stop") finder.chooseStop(result.stop[0]);
    else if (!finder.choosePlace(result.place.point, `de ${result.place.name}`)) {
      setMessage(`No hay paradas urbanas a menos de 2 km de ${result.place.name}.`);
      return;
    }
    setQuery("");
    onDone?.();
  }
  function locate() {
    setMessage("");
    if (!navigator.geolocation) { setMessage("Este navegador no permite usar tu ubicación. Buscá una esquina o tocá el mapa."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false);
      if (finder.choosePlace([coords.longitude, coords.latitude], "de tu ubicación")) onDone?.();
      else setMessage("No hay paradas urbanas de Montevideo a menos de 2 km de tu ubicación.");
    }, error => {
      setLocating(false);
      setMessage(error.code === error.PERMISSION_DENIED
        ? "El navegador no dio permiso para ver tu ubicación. Buscá una esquina o tocá el mapa."
        : "No pudimos obtener tu ubicación. Buscá una esquina o tocá el mapa.");
    }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  }

  return <div className="bus-search">
    <form className="bus-search-row" onSubmit={event => { event.preventDefault(); if (results[0]) choose(results[0]); }}>
      <Search size={17} aria-hidden="true" />
      <input type="search" value={query} autoComplete="off" aria-label="Buscar esquina, lugar o línea" placeholder="Esquina, lugar o línea"
        onFocus={() => { if (!places) void loadSearchPlaces().then(setPlaces); }} onChange={event => { setQuery(event.target.value); setMessage(""); }} />
    </form>
    {typed && finder.index && <ul className="bus-results">
      {results.map(result => {
        const [key, title, detail] = result.type === "line" ? [`l${result.line}`, `Línea ${result.line}`, result.destinations.slice(0, 2).join(" · ")]
          : result.type === "stop" ? [`s${result.stop[0]}`, result.stop[1], `Parada ${result.stop[0]} · ${result.stop[4].slice(0, 6).join(", ")}${result.stop[4].length > 6 ? "…" : ""}`]
          : [`p${result.place.name}${result.place.point}`, result.place.name, result.place.kind];
        return <li key={key}><button onClick={() => choose(result)}><strong>{title}</strong><span>{detail}</span></button></li>;
      })}
      {!results.length && <li className="bus-note">No encontramos esa esquina, lugar o línea. Solo están las líneas urbanas de Montevideo.</li>}
    </ul>}
    {!typed && <button className="bus-locate" onClick={locate} disabled={locating || !finder.index}><LocateFixed size={16} /> {locating ? "Buscando tu ubicación…" : "Usar mi ubicación"}</button>}
    {message && <p className="bus-note" role="alert">{message}</p>}
  </div>;
}

function Departures({ finder, approaching }: Pick<Props, "finder" | "approaching">) {
  const [all, setAll] = useState(false);
  const { stop, groups, nearby, origin, time } = finder;
  if (!stop) return null;
  const visible = all ? groups : groups?.slice(0, VISIBLE_GROUPS);
  return <>
    <h2>{stop[1]}</h2>
    <p className="bus-note">Parada {stop[0]}{origin && ` · a ${formatMeters(distance(origin.point, stopPoint(stop)))} ${origin.label}`}</p>
    {!groups && <p className="bus-note" role="status">Cargando horarios…</p>}
    {groups?.length === 0 && <p className="bus-note">No hay ómnibus previstos en las próximas 24 horas.</p>}
    <ul className="bus-departures">{visible?.map(group => {
      const bus = approaching.get(group);
      return <li key={`${group.line}:${group.destination}`}><button onClick={() => finder.chooseLine(group.line, group.destination)}>
        <span className="bus-badge">{group.line}</span>
        <span className="bus-destination">{group.destination}{bus && <small>Visto por GPS a {formatMeters(bus.meters)}</small>}</span>
        <Time pass={group.passes[0]} minute={time.minute} main />
        {group.passes[1] && <Time pass={group.passes[1]} minute={time.minute} />}
      </button></li>;
    })}</ul>
    {groups && groups.length > VISIBLE_GROUPS && !all && <button className="bus-more" onClick={() => setAll(true)}>Ver {groups.length - VISIBLE_GROUPS} más</button>}
    {nearby.length > 0 && <section className="bus-nearby"><h3>Otras paradas cerca</h3><ul>{nearby.map(({ stop: other, meters }) =>
      <li key={other[0]}><button onClick={() => finder.chooseStop(other[0], true)}><strong>{other[1]}</strong>
        <span>{formatMeters(meters)} · {other[4].slice(0, 5).join(", ")}{other[4].length > 5 && ` y ${other[4].length - 5} más`}</span></button></li>)}</ul></section>}
  </>;
}

/** A line opened from the search has no stop yet, so the direction comes first. */
function Directions({ finder }: { finder: BusFinderState }) {
  const { route, lines, stops, index } = finder;
  if (!route) return null;
  const record = lines.get(route.line);
  if (!record) return <p className="bus-note" role="status">{index && !index.lines.some(({ line }) => line === route.line)
    ? `La línea ${route.line} no está en el horario urbano de Montevideo.` : "Cargando horarios…"}</p>;
  const main = [...new Set(record.variants.map(variant => variant.direction))].map(direction =>
    record.variants.filter(variant => variant.direction === direction).sort((a, b) => b.trips.length - a.trips.length)[0]);
  return <>
    <h2><span className="bus-badge">{route.line}</span> ¿Hacia dónde?</h2>
    <ul className="bus-nearby">{main.map(variant => <li key={variant.id}><button onClick={() => finder.chooseLine(route.line, variant.destination, variant.stops[0])}>
      <strong>{variant.destination}</strong><span>Sale de {stops.get(variant.stops[0])?.[1] ?? "origen"}</span></button></li>)}</ul>
  </>;
}

function Line({ finder, group, approaching }: { finder: BusFinderState; group: DepartureGroup; approaching: Approaching }) {
  const [all, setAll] = useState(false);
  const { stop, stops, lines, time } = finder;
  const [next] = group.passes;
  const last = group.passes.filter(pass => pass.minute < serviceEnd(time.minute)).at(-1);
  const following = followingStops(next, time.weekday);
  const hidden = all ? 0 : Math.max(0, following.length - VISIBLE_STOPS - 1);
  const shown = hidden > 1 ? [...following.slice(0, VISIBLE_STOPS), ...following.slice(-1)] : following;
  const back = stop && returnTrip(lines.get(group.line)!, next.variant, stops, stop);
  const bus = approaching.get(group);
  return <>
    <h2><span className="bus-badge">{group.line}</span> a {group.destination}</h2>
    <dl className="bus-times">
      <div><dt>Próximos</dt><dd>{group.passes.slice(0, 3).map((pass, i) => <span key={`${pass.minute}:${i}`}>{i > 0 && " · "}{clock(pass.minute)}{i === 0 && isTomorrow(pass.minute, time.minute) && " mañana"}</span>)}</dd></div>
      <div><dt>Último hoy</dt><dd>{last ? clock(last.minute) : "Ya pasó"}</dd></div>
    </dl>
    {bus && <p className="bus-gps">Visto por GPS a {formatMeters(bus.meters)}</p>}
    <ol className="bus-stops">{shown.map(({ id, minute }, i) => <li key={`${id}:${i}`}>
      {hidden > 1 && i === VISIBLE_STOPS && <button className="bus-more" onClick={() => setAll(true)}>{hidden} paradas más</button>}
      <div><span>{stops.get(id)?.[1] ?? `Parada ${id}`}</span>{minute !== undefined && <time>{clock(minute)}</time>}</div>
    </li>)}</ol>
    {back && <button className="bus-return" onClick={() => finder.chooseLine(back.line, back.destination, back.stop[0])}>
      <strong>Hacia {back.destination}</strong><span>Parada más cercana: {back.stop[1]}, a {formatMeters(back.meters)}</span></button>}
  </>;
}

export default function BusFinder({ finder, approaching, liveMissing, onClose }: Props) {
  const { stop, route, group, groups, index, error, time } = finder;
  const choosing = !stop && !route;
  return <section className="bus-finder" aria-label="Ómnibus" data-empty={choosing}>
    <header>
      {choosing ? <strong><BusFront size={18} /> Ómnibus</strong>
        : <button className="bus-back" onClick={() => { if (route && stop) finder.setRoute(null); else finder.clear(); }}><ArrowLeft size={16} /> {route && stop ? "Volver a la parada" : "Buscar otro lugar"}</button>}
      <button className="bus-close" aria-label="Cerrar ómnibus" onClick={onClose}><X size={18} /></button>
    </header>
    <div className="bus-body">
      {error && <p className="bus-note" role="alert">{error} <button className="bus-more" onClick={finder.retry}>Reintentar</button></p>}
      {time.holiday && !choosing && <p className="bus-warning">Hoy es {time.holiday}. El STM cambia el servicio en esta fecha y estos horarios pueden no valer.</p>}
      {choosing && <><SearchBox finder={finder} /><p className="bus-note">También podés tocar el mapa.</p></>}
      {!choosing && !route && <Departures key={stop?.[0]} finder={finder} approaching={approaching} />}
      {route && !stop && <Directions finder={finder} />}
      {route && stop && (group ? <Line key={`${group.line}:${group.destination}:${stop[0]}`} finder={finder} group={group} approaching={approaching} />
        : <p className="bus-note" role="status">{groups ? `La línea ${route.line} no pasa por esta parada en las próximas 24 horas.` : "Cargando horarios…"}</p>)}
    </div>
    {index && !choosing && <footer>Horario previsto, publicado el {index.date.split("-").reverse().join("/")}. No contempla demoras ni desvíos.{liveMissing && " El GPS no responde ahora."} <a href="/fuentes#stm-horarios">Fuente</a></footer>}
  </section>;
}
