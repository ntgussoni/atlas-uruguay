"use client";

import { useEffect, useRef, useState } from "react";
import { ChartColumn, MapPin, X } from "lucide-react";
import DatasetIcon from "@/components/dataset-icon";
import type { National, PlaceLayer } from "@/lib/pais";
import { whole } from "./format";
import styles from "./explorer.module.css";

/** What people look for most, with a short name. The rest is one click away. */
const common: Record<string, string> = { escuelas: "Escuelas", "salud-asse": "Centros de salud", "espacios-publicos": "Plazas y parques", supermercados: "Supermercados", comisarias: "Comisarías" };

export default function PlaceLayers({ data, shown, own, failed, onToggle, onCount }: {
  data: National; shown: string[]; own: string | null; failed: boolean; onToggle: (id: string) => void; onCount: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const active = (layer: PlaceLayer) => layer.id === own || shown.includes(layer.id);
  const others = data.lugares.filter((layer) => active(layer) && !(layer.id in common));
  const chips = [...others, ...Object.keys(common).flatMap((id) => data.lugares.find((layer) => layer.id === id) ?? [])];
  return <div ref={box} className={styles.places} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
    <div className={styles.chips} role="group" aria-label="Mostrar lugares en el mapa">
      <button className={styles.morePlaces} aria-expanded={open} onClick={() => setOpen(!open)}><MapPin size={16} />Mostrar lugares</button>
      {chips.map((layer) => <button key={layer.id} aria-pressed={active(layer)} disabled={layer.id === own} onClick={() => onToggle(layer.id)}>
        <DatasetIcon name={layer.icono} color={layer.color} />{common[layer.id] ?? layer.etiqueta}{active(layer) && layer.id !== own && <X size={13} />}</button>)}
    </div>
    {open && <section className={styles.placePanel} aria-label="Todos los lugares">
      <header><h2>Mostrar lugares en el mapa</h2><button aria-label="Cerrar los lugares" onClick={() => setOpen(false)}><X size={18} /></button></header>
      {[...new Set(data.lugares.map((layer) => layer.grupo))].map((group) => <fieldset key={group}><legend>{group}</legend>
        {data.lugares.filter((layer) => layer.grupo === group).map((layer) => <div key={layer.id}>
          <label><input type="checkbox" checked={active(layer)} disabled={layer.id === own} onChange={() => onToggle(layer.id)} />
            <DatasetIcon name={layer.icono} color={layer.color} /><span>{layer.etiqueta}</span><small>{whole.format(layer.total)}</small></label>
          <button title="Colorear el mapa según cuántos hay" aria-label={`Colorear el mapa según cuántos hay: ${layer.etiqueta}`} onClick={() => { onCount(layer.id); setOpen(false); }}><ChartColumn size={16} /></button>
        </div>)}
      </fieldset>)}
      {failed && <p className={styles.error} role="alert">No se pudieron cargar algunos lugares.</p>}
    </section>}
  </div>;
}
