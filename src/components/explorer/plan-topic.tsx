"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import type { FeatureCollection } from "geojson";
import type { MapMouseEvent, PaddingOptions } from "maplibre-gl";
import type { Slots } from "@/app/calor/heat-explorer";
import heat from "@/app/calor/heat.module.css";
import { useMap } from "@/components/ui/map";
import { boundsOf } from "@/lib/explorar";
import { findPlanParcel, repairText, sidewalkPlanPath, type SidewalkPlan } from "@/lib/sidewalk-facts";
import { whole } from "./format";
import Info from "./info";
import styles from "./explorer.module.css";
import { useFile } from "./use-file";

export const planPage = "https://montevideo.gub.uy/plan-veredas";
const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-UY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const list = (items: string[]) => new Intl.ListFormat("es-UY").format(items);

/** The parcels whose sidewalk has to be repaired under the plan of the Intendencia, and a search to know if one is among them. */
export default function PlanTopic({ initial, slots, padding, onUrl, onSelected, onMore }: {
  initial: Record<string, string>; slots: Slots; padding: () => PaddingOptions;
  onUrl: (params: Record<string, string>) => void; onSelected: (selected: boolean) => void; onMore: () => void;
}) {
  const { map, isLoaded } = useMap();
  const { data: plan, failed } = useFile<SidewalkPlan>(sidewalkPlanPath);
  const [query, setQuery] = useState(initial.numero ?? "");
  const [asked, setAsked] = useState(initial.numero ?? "");
  const [zone, setZone] = useState(initial.zona ?? "");
  const answer = useMemo(() => plan && asked ? findPlanParcel(plan, asked) : null, [plan, asked]);
  const found = answer?.feature ?? null;
  const number = answer?.padron;
  const zones = useMemo(() => {
    const names = plan?.features.flatMap(({ properties }) => properties.barrio ?? []) ?? [];
    return [...Map.groupBy(names, (name) => name)].map(([name, all]) => ({ name, count: all.length })).sort((a, b) => b.count - a.count);
  }, [plan]);
  useEffect(() => { onUrl({ ...(number && { numero: number }), ...(zone && { zona: zone }) }); }, [number, zone, onUrl]);
  useEffect(() => { onSelected(!!answer); }, [answer, onSelected]);

  useEffect(() => {
    if (!map || !isLoaded || !plan) return;
    map.addSource("plan", { type: "geojson", data: { type: "FeatureCollection", features: plan.features.filter((row) => row.geometry) } as FeatureCollection });
    map.addLayer({ id: "plan-fill", source: "plan", type: "fill", paint: { "fill-color": "#2469b9", "fill-opacity": 0.55 } });
    // From far away the parcels are smaller than a pixel. The outline keeps them visible.
    map.addLayer({ id: "plan-line", source: "plan", type: "line", paint: { "line-color": "#174a87", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 3, 15, 1] } });
    map.addLayer({ id: "plan-selected", source: "plan", type: "line", filter: ["==", ["get", "padron"], ""], paint: { "line-color": "#d5281f", "line-width": 4 } });
    const at = ({ point: { x, y } }: MapMouseEvent) => map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ["plan-fill"] })[0]?.properties.padron as string | undefined;
    const click = (event: MapMouseEvent) => { const padron = at(event) ?? ""; setAsked(padron); setQuery(padron); };
    const move = (event: MapMouseEvent) => { map.getCanvas().style.cursor = at(event) ? "pointer" : ""; };
    map.on("click", click);
    map.on("mousemove", move);
    return () => {
      map.off("click", click); map.off("mousemove", move);
      map.getCanvas().style.cursor = "";
      for (const id of ["plan-selected", "plan-line", "plan-fill"]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource("plan")) map.removeSource("plan");
    };
  }, [map, isLoaded, plan]);
  useEffect(() => { if (map && isLoaded && plan) map.setFilter("plan-selected", ["==", ["get", "padron"], number ?? ""]); }, [map, isLoaded, plan, number]);

  // The list only covers a few streets, so the map goes to them.
  const target = useMemo(() => {
    const rows = found?.geometry ? [found] : plan?.features.filter(({ properties }) => !zone || properties.barrio === zone) ?? [];
    const boxes = rows.flatMap(({ geometry }) => geometry ? [boundsOf(geometry)] : []);
    return boxes.length ? boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : null;
  }, [plan, found, zone]);
  useEffect(() => {
    if (!map || !isLoaded || !target) return;
    // After the move of the explorer to Montevideo, which starts at the same time.
    const timer = setTimeout(() => map.fitBounds(target, { padding: padding(), maxZoom: 17, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700 }), 80);
    return () => clearTimeout(timer);
  }, [map, isLoaded, target, padding]);

  const search = (event: FormEvent) => { event.preventDefault(); setZone(""); setAsked(query.trim()); };
  const close = () => { setAsked(""); setQuery(""); };
  const dates = plan?.listas.flatMap(({ publicado }) => publicado ?? []).sort() ?? [];
  const published = dates.length ? ` publicada el ${day(dates.at(-1)!)}` : "";
  const parcel = found?.properties;
  const repair = parcel && repairText(parcel);
  const measured = plan?.features.some(({ properties }) => properties.metros != null);
  const toRepair = plan?.features.filter(({ properties }) => properties.metros).length ?? 0;
  return <>
    {createPortal(<div className={styles.plan}>
      {failed && <p role="alert">No se pudo cargar la lista. Probá de nuevo más tarde.</p>}
      {plan && <>
        <p>{whole.format(plan.features.length)} padrones en la lista{measured && `, ${whole.format(toRepair)} con metros de vereda por reparar`}, en {list(plan.calles)} y cerca. <Info label="Qué es el Plan Veredas">
          <p>Es el plan de la Intendencia para mejorar las veredas. Publica una lista{published} con los números de padrón. Atlas los ubica con el catastro.</p>
          <p>{measured ? "Buscá tu padrón para ver cuántos metros hay que reparar. El importe de cada unidad está en la lista oficial." : "Estar en la lista no dice cuántos metros hay que reparar ni cuánto cuesta."} El plan sigue y puede sumar otros padrones.</p>
          <p className={styles.links}><a href={planPage} target="_blank" rel="noreferrer">Página del plan</a><a href={sidewalkPlanPath} download>Descargar datos</a></p></Info></p>
        <form onSubmit={search}>
          <label htmlFor="padron-del-plan">¿Tu padrón está en la lista?</label>
          <div><input id="padron-del-plan" value={query} onChange={(event) => setQuery(event.target.value)} inputMode="numeric" autoComplete="off" placeholder="Ej.: 24949" /><button>Buscar</button></div>
        </form>
        {asked && answer === undefined && <p role="alert">Escribí solo el número. Está en la factura de la contribución inmobiliaria.</p>}
      </>}
    </div>, slots.panel)}
    {plan && createPortal(<div className={heat.controls}>
      <select aria-label="Barrio" value={zone} onChange={(event) => { close(); setZone(event.target.value); }}>
        <option value="">Todos los barrios del plan</option>
        {zones.map(({ name, count }) => <option key={name} value={name}>{name} · {whole.format(count)}</option>)}
      </select>
      <button className={styles.planMore} onClick={onMore}>Cómo están las veredas y los reclamos <ArrowRight size={14} /></button>
    </div>, slots.controls)}
    {answer && createPortal(<section className={heat.info} aria-label="Padrón en el Plan Veredas" aria-live="polite">
      <button aria-label="Cerrar detalle" onClick={close}><X size={17} /></button>
      <h2>El padrón {answer.padron} {parcel ? "está" : "no está"} en el Plan Veredas</h2>
      {parcel ? <>
        <p>{parcel.barrio ? `Queda en ${parcel.barrio}${parcel.calle ? `, sobre ${parcel.calle}` : ""}.` : "No figura en el catastro, así que no lo mostramos en el mapa."}{parcel.etapa && ` Etapa ${parcel.etapa}.`}</p>
        {repair && <p>{repair} El importe de cada unidad está en la <a href={parcel.lista} target="_blank" rel="noreferrer">lista oficial (PDF)</a>.</p>}
        <p>El arreglo lo paga el propietario. Si la rotura es por raíces de árboles públicos, paradas de ómnibus o redes como OSE o UTE, esa parte la paga la Intendencia. Confirmalo al 1950 3000. La Intendencia avisó que no cobra en persona.</p>
      </> : <p>Buscamos en la lista{published}. El plan sigue y puede sumar otros.</p>}
      <a className={heat.series} href={planPage} target="_blank" rel="noreferrer">Ver la página del plan</a>
    </section>, slots.card)}
  </>;
}
