"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as MapLibreMap, MapMouseEvent, PaddingOptions } from "maplibre-gl";
import type { Slots } from "@/app/calor/heat-explorer";
import BusCard, { BusSearch } from "@/components/bus-finder";
import BusMapLayer, { busStopAt, busStopLayer } from "@/components/bus-map-layer";
import { useMap } from "@/components/ui/map";
import type { BusFilters } from "@/lib/explorar";
import { livePositionStatus, normalizeBusLine } from "@/lib/transit";
import { approachingBuses, busMapData, useBusFinder, type BusStart } from "@/lib/use-bus-finder";
import { useLiveBuses } from "@/lib/use-transit";
import type { Hover } from "./national-layers";
import styles from "./explorer.module.css";

/** Stops are too close together to tap below this zoom. */
const stopsZoom = 12.5;
const downtown: [number, number] = [-56.176, -34.895];

function startOf({ parada, recorrido, destino }: BusFilters): BusStart {
  return { stopId: parada && /^\d{1,8}$/.test(parada) ? parada : null,
    route: recorrido && recorrido.length <= 16 ? { line: normalizeBusLine(recorrido), destination: destino ?? null } : null };
}

/** The next buses at a stop, the route of a line and the live buses, on the shared map. */
export default function BusTopic({ initial, slots, center, padding, onUrl, onStop, onHover }: {
  initial: BusFilters; slots: Slots; center?: [number, number]; padding: () => PaddingOptions;
  onUrl: (params: Record<string, string>) => void;
  /** The name of the chosen stop or line, for the card. */
  onStop: (name: string | null) => void; onHover: (value: Hover) => void;
}) {
  const { map, isLoaded } = useMap();
  const finder = useBusFinder(startOf(initial));
  const [fleet, setFleet] = useState(initial.vivo === "1");
  const [message, setMessage] = useState("");
  const { stop, stopId, route, index } = finder;
  const chosen = !!stopId || !!route;
  const { live, liveError } = useLiveBuses(fleet || chosen);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- The rest of the finder changes with every tick of the clock.
  const approaching = useMemo(() => approachingBuses(finder, live), [finder.stop, finder.groups, live]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- The same.
  const data = useMemo(() => busMapData(finder, approaching, live, fleet), [finder.index, finder.stop, finder.origin, finder.group, finder.route, finder.lines, approaching, live, fleet]);

  useEffect(() => {
    onUrl({ ...(stopId && { parada: stopId }), ...(route && { recorrido: route.line }), ...(route?.destination && { destino: route.destination }), ...(fleet && { vivo: "1" }) });
  }, [stopId, route, fleet, onUrl]);
  const name = route ? `Línea ${route.line}` : stopId ? stop?.[1] ?? `Parada ${stopId}` : null;
  useEffect(() => { onStop(name); }, [name, onStop]);
  useEffect(() => () => onStop(null), [onStop]);

  // Without a stop that exists in the link, the map opens where the stops can be told apart.
  const opening = useRef(true);
  const nowhere = !chosen || (!!index && !!stopId && !stop);
  useEffect(() => { if (stop || route) opening.current = false; }, [stop, route]);
  useEffect(() => {
    if (!map || !isLoaded || !nowhere || !opening.current) return;
    const timer = setTimeout(() => {
      opening.current = false;
      const { top, bottom, left, right } = padding() as Required<PaddingOptions>;
      if (map.getZoom() < stopsZoom) map.easeTo({ center: center ?? downtown, zoom: stopsZoom + 0.5, offset: [(left - right) / 2, (top - bottom) / 2],
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700 });
    }, 80);
    return () => clearTimeout(timer);
  }, [map, isLoaded, nowhere, center, padding]);

  const click = useCallback((event: MapMouseEvent) => {
    const target = event.target;
    if (!target.getLayer(busStopLayer)) return;
    setMessage("");
    const hit = busStopAt(target, event.point);
    if (hit) {
      // From a whole line, a stop shows when that line passes there.
      if (route && !stopId) finder.chooseLine(route.line, null, hit.id); else finder.chooseStop(hit.id);
    } else if (!route && !finder.choosePlace([event.lngLat.lng, event.lngLat.lat], "del punto elegido")) setMessage("No hay paradas urbanas a menos de 2 km de ese punto.");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- The actions of the finder only depend on its index.
  }, [route, stopId, index]);
  useEffect(() => {
    if (!map || !isLoaded) return;
    const move = (event: MapMouseEvent) => {
      const hit = map.getLayer(busStopLayer) ? busStopAt(map, event.point) : undefined;
      map.getCanvas().style.cursor = hit ? "pointer" : "";
      onHover(hit ? { title: hit.name, detail: `Líneas ${hit.lines}` } : null);
    };
    const leave = () => onHover(null);
    map.on("click", click);
    map.on("mousemove", move);
    map.on("mouseout", leave);
    return () => { map.off("click", click); map.off("mousemove", move); map.off("mouseout", leave); map.getCanvas().style.cursor = ""; onHover(null); };
  }, [map, isLoaded, click, onHover]);

  /** On a phone the card covers the bottom of the map. */
  const free = useCallback((target: MapLibreMap) => {
    const box = target.getContainer().getBoundingClientRect(), card = slots.card.closest("section")!.getBoundingClientRect();
    const covered = card.left < box.right - 1 ? Math.max(0, box.bottom - card.top) : 0;
    const { top, left, right, bottom } = padding() as Required<PaddingOptions>;
    return { left: left + 12, right: right + 24, top: Math.min(top, box.height / 4), bottom: Math.min(covered + bottom, box.height * 0.7) };
  }, [slots, padding]);

  return <>
    <BusMapLayer data={data} padding={free} />
    {createPortal(<div className={styles.buses}>
      <BusSearch finder={finder} />
      {finder.error && !chosen && <p className="bus-note" role="alert">{finder.error} <button className="bus-more" onClick={finder.retry}>Reintentar</button></p>}
      <p className="bus-note" role="status">{message || "También podés tocar una parada en el mapa."}</p>
      <label><input type="checkbox" checked={fleet} onChange={(event) => setFleet(event.target.checked)} />Ver todos los ómnibus en vivo</label>
      {fleet && <p className="bus-note" role="status">{live ? livePositionStatus(live) : liveError || "Consultando posiciones…"}</p>}
    </div>, slots.panel)}
    {chosen && createPortal(<BusCard finder={finder} approaching={approaching} liveMissing={!live && !!liveError} />, slots.card)}
  </>;
}
