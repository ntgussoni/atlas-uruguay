"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { formatCount, normalizeName } from "@/lib/data";
import styles from "@/app/barrios/profiles.module.css";

type Entry = { id: string; slug: string; name: string; residents: number };

export default function NeighborhoodDirectory({ areas }: { areas: Entry[] }) {
  const [query, setQuery] = useState("");
  const needle = normalizeName(query);
  const matches = areas.filter((area) => normalizeName(area.name).includes(needle) || area.id === needle);

  return (
    <section aria-label="Directorio de barrios">
      <label className={styles.search}>
        <Search size={20} aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscá un barrio, por ejemplo Cordón" aria-label="Buscar barrio" />
      </label>
      <p className={styles.results} aria-live="polite">{matches.length} {matches.length === 1 ? "barrio" : "barrios"} · Montevideo</p>
      {matches.length > 0 ? (
        <ul className={styles.directory}>
          {matches.map((area) => (
            <li key={area.id}>
              <Link href={`/barrios/${area.slug}`}>
                <span><strong>{area.name}</strong><small>{formatCount(area.residents)} residentes · Censo 2023</small></span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p>No encontramos un barrio con ese nombre. Probá con otro.</p>}
    </section>
  );
}
