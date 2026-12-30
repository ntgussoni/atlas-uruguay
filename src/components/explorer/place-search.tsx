"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { normalizeName } from "@/lib/data";
import { findParcels, localityName, type ParcelHit, type ParcelsManifest } from "@/lib/catastro";
import { parcelNumber } from "@/lib/parcels";
import type { Topic } from "@/lib/explorar";
import type { AreaRef, National } from "@/lib/pais";
import styles from "./explorer.module.css";

type Result = { key: string; nombre: string; detalle: string; elegir: () => void };

/** Finds departments, neighborhoods, localities, parcel numbers and subjects in one box. */
export default function PlaceSearch({ data, manifest, lugar, onDepartment, onArea, onParcel, topics, onTopic }: {
  data: National; manifest?: ParcelsManifest; lugar: string | null;
  onDepartment: (id: string) => void; onArea: (area: AreaRef) => void; onParcel: (padron: number, hit: ParcelHit) => void;
  topics: Topic[]; onTopic: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [parcels, setParcels] = useState<{ padron: number; hits?: ParcelHit[] }>();
  const padron = parcelNumber(query);
  const search = normalizeName(query);
  const names = useMemo(() => Object.fromEntries(data.areas.departamento.map((area) => [area.id, area.nombre])), [data]);

  useEffect(() => {
    if (!padron || !manifest) return;
    const controller = new AbortController();
    const number = Number(padron);
    const timer = setTimeout(() => findParcels(manifest, number, controller.signal).then((hits) => setParcels({ padron: number, hits }))
      .catch(() => { if (!controller.signal.aborted) setParcels({ padron: number }); }), 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [padron, manifest]);

  const results: Result[] = [];
  const done = (choose: () => void) => () => { choose(); setOpen(false); setQuery(""); };
  if (padron && manifest) {
    // The same number exists in many localities. The department in focus goes first.
    const hits = parcels?.padron === Number(padron) ? parcels.hits ?? [] : [];
    for (const hit of [...hits].sort((a, b) => Number(b[0] === lugar) - Number(a[0] === lugar) || names[a[0]].localeCompare(names[b[0]], "es")).slice(0, 60)) results.push({
      key: `${hit[0]}-${hit[1]}`, nombre: `Padrón ${padron}`, detalle: `${localityName(manifest, hit[0], hit[1])}, ${names[hit[0]]}`, elegir: done(() => onParcel(Number(padron), hit)) });
  } else if (search.length > 1) {
    const matches = <T extends { nombre: string; poblacion: number }>(list: T[]) => list.filter((item) => normalizeName(item.nombre).includes(search))
      .sort((a, b) => Number(normalizeName(b.nombre).startsWith(search)) - Number(normalizeName(a.nombre).startsWith(search)) || b.poblacion - a.poblacion);
    for (const item of matches(data.areas.departamento)) results.push({ key: item.id, nombre: item.nombre, detalle: "Departamento", elegir: done(() => onDepartment(item.id)) });
    for (const item of matches(data.areas.barrio).slice(0, 6)) results.push({ key: `b${item.id}`, nombre: item.nombre, detalle: "Barrio de Montevideo", elegir: done(() => onArea({ division: "barrio", id: item.id })) });
    for (const item of matches(data.areas.localidad.filter((item) => item.departamento !== "MO")).slice(0, 10)) results.push({ key: item.id, nombre: item.nombre, detalle: `Localidad de ${names[item.departamento]}`, elegir: done(() => onArea({ division: "localidad", id: item.id })) });
    // What only Montevideo publishes is left out while another department is in focus, as in the list of subjects.
    for (const topic of topics.filter((item) => normalizeName(item.etiqueta).includes(search) && (!item.mvd || !lugar || lugar === "MO")).slice(0, 6)) results.push({
      key: topic.id, nombre: topic.etiqueta, detalle: `Tema · ${topic.grupo}${topic.mvd ? ", solo Montevideo" : ""}`, elegir: done(() => onTopic(topic.id)) });
  }
  const searching = !!padron && parcels?.padron !== Number(padron);
  return <div className={styles.search} data-tour="buscar" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <Search size={17} aria-hidden="true" />
    <input aria-label="Buscar un lugar, un padrón o un tema" placeholder="Buscar un lugar, un padrón o un tema" value={query} role="combobox" aria-expanded={open && !!search} aria-controls="lugares-encontrados"
      onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); if (event.key === "Enter") results[0]?.elegir(); }} />
    {query && <button aria-label="Borrar la búsqueda" onClick={() => setQuery("")}><X size={15} /></button>}
    {open && (padron || search.length > 1) && <ul id="lugares-encontrados">
      {results.map((result) => <li key={result.key}><button onClick={result.elegir}><b>{result.nombre}</b><small>{result.detalle}</small></button></li>)}
      {!results.length && <li><p role="status">{searching ? "Buscando padrones…" : padron && !manifest ? "La búsqueda de padrones no está disponible."
        : padron && !parcels?.hits ? "No se pudo buscar el padrón. Probá de nuevo." : "No encontramos ese lugar ni ese tema."}</p></li>}
    </ul>}
  </div>;
}
