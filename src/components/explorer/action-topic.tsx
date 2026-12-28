"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import type { MapMouseEvent } from "maplibre-gl";
import { useMap } from "@/components/ui/map";
import { actionPath, type ActionData } from "@/lib/action";
import type { Slots } from "@/app/calor/heat-explorer";
import heat from "@/app/calor/heat.module.css";
import Info from "./info";
import styles from "./explorer.module.css";
import { useFile } from "./use-file";

const colors: Record<string, string> = { "401": "#8c4a3c", "441": "#2276b5", "821": "#d99100", "1421": "#2b7a63", "1422": "#a33490" };

const date = (value: string) => value.split("-").reverse().join("/");

/** Complaints that repeat near a bus stop. The full follow-up of each case is in Acción. */
export default function ActionTopic({ initial, slots, onUrl, onSelected }: {
  initial: Record<string, string>; slots: Slots; onUrl: (params: Record<string, string>) => void; onSelected: (selected: boolean) => void;
}) {
  const { map, isLoaded } = useMap();
  const { data, failed } = useFile<ActionData>(actionPath);
  const [motivo, setMotivo] = useState(initial.motivo ?? "");
  const [selected, setSelected] = useState(initial.caso ?? "");
  const cases = useMemo(() => data?.cases.filter((item) => item.active && (!motivo || item.code === motivo)) ?? [], [data, motivo]);
  const current = cases.find((item) => item.id === selected);
  useEffect(() => { onUrl({ ...(motivo && { motivo }), ...(current && { caso: current.id }) }); }, [motivo, current, onUrl]);
  useEffect(() => { onSelected(!!current); }, [current, onSelected]);
  useEffect(() => {
    if (!map || !isLoaded) return;
    map.addSource("cases", { type: "geojson", data: { type: "FeatureCollection", features: cases.map((item) => ({
      type: "Feature", properties: { id: item.id, color: colors[item.code] ?? "#174fe4" }, geometry: { type: "Point", coordinates: item.coordinates } })) } });
    map.addLayer({ id: "cases", source: "cases", type: "circle", paint: { "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 13, 7, 16, 11] } });
    const click = (event: MapMouseEvent) => {
      const { x, y } = event.point;
      setSelected(map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: ["cases"] })[0]?.properties.id ?? "");
    };
    map.on("click", click);
    return () => {
      map.off("click", click);
      if (map.getLayer("cases")) map.removeLayer("cases");
      if (map.getSource("cases")) map.removeSource("cases");
    };
  }, [map, isLoaded, cases]);
  return <>
    {createPortal(<div className={heat.about}>
      {failed && <p role="alert">No se pudieron cargar los casos.</p>}
      {data && <>
        <div>{cases.length} casos <Info label="Qué es un caso"><p>Varios reclamos por el mismo motivo cerca de una misma parada de ómnibus, entre el {date(data.start)} y el {date(data.through)}.</p></Info></div>
        <ul className={styles.codes}>{Object.entries(data.totals).map(([code, total]) => <li key={code}><i style={{ background: colors[code] }} />{total.label}</li>)}</ul>
        <div><Link href="/accion?tema=reclamos">Cómo se eligen y se siguen los casos <ArrowRight size={14} /></Link></div>
      </>}
    </div>, slots.panel)}
    {data && createPortal(<div className={heat.controls}><select aria-label="Motivo del reclamo" value={motivo} onChange={(event) => setMotivo(event.target.value)}>
      <option value="">Todos los motivos</option>
      {Object.entries(data.totals).map(([code, total]) => <option key={code} value={code}>{total.label}</option>)}
    </select></div>, slots.controls)}
    {current && data && createPortal(<section className={heat.info} aria-label="Caso">
      <button aria-label="Cerrar detalle" onClick={() => setSelected("")}><X size={17} /></button>
      <h2>{current.name}</h2><small>{data.totals[current.code]?.label} · Parada {current.stop}</small>
      <strong>{current.count}</strong> reclamos en {current.days} días
      <p>{current.summary}</p>
      <Link className={heat.series} href={`/accion?caso=${current.id}`}>Ver el caso y su seguimiento</Link>
    </section>, slots.card)}
  </>;
}
