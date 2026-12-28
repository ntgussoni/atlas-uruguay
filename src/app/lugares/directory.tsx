"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { formatCount, normalizeName } from "@/lib/data";
import styles from "@/app/barrios/profiles.module.css";

type Entry = { nombre: string; poblacion: number; href: string };

export default function Directory({ departments }: { departments: (Entry & { lugares: Entry[] })[] }) {
  const [query, setQuery] = useState("");
  const search = normalizeName(query);
  const found = search ? departments.flatMap((area) => [{ ...area, detalle: "Departamento" },
    ...area.lugares.map((item) => ({ ...item, detalle: area.nombre === "Montevideo" ? "Barrio de Montevideo" : area.nombre }))])
    .filter((item) => normalizeName(item.nombre).includes(search))
    .sort((a, b) => Number(normalizeName(b.nombre).startsWith(search)) - Number(normalizeName(a.nombre).startsWith(search)) || b.poblacion - a.poblacion).slice(0, 60)
    : departments.map((area) => ({ ...area, detalle: `${area.lugares.length} ${area.nombre === "Montevideo" ? "barrios" : "localidades"}` }));
  return <section aria-label="Directorio de lugares">
    <label className={styles.search}><Search size={20} aria-hidden="true" />
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscá un lugar, por ejemplo Tacuarembó o Cordón" aria-label="Buscar un lugar" /></label>
    <p className={styles.results} aria-live="polite">{search ? `${found.length} ${found.length === 1 ? "lugar" : "lugares"}` : "19 departamentos"}</p>
    {found.length ? <ul className={styles.directory}>{found.map((item) => <li key={item.href}><Link href={item.href}>
      <span><strong>{item.nombre}</strong><small>{item.detalle} · {formatCount(item.poblacion)} habitantes</small></span><ArrowUpRight size={17} aria-hidden="true" /></Link></li>)}</ul>
      : <p>No encontramos un lugar con ese nombre. Probá con otro.</p>}
  </section>;
}
