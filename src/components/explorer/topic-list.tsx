"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Search } from "lucide-react";
import { normalizeName } from "@/lib/data";
import type { Topic } from "@/lib/explorar";
import styles from "./explorer.module.css";

const show = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" });

/** What to look at. Every topic says how far down it goes. */
export default function TopicList({ topics, active, onChoose }: { topics: Topic[]; active: Topic; onChoose: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(active.grupo);
  const search = normalizeName(query);
  const groups = [...new Set(topics.map((topic) => topic.grupo))];
  const row = (topic: Topic) => <li key={topic.id}><button aria-pressed={topic.id === active.id} ref={topic.id === active.id ? show : undefined} onClick={() => onChoose(topic.id)}>
    <span>{topic.etiqueta}</span><small data-city={!!topic.mvd}>{topic.detalle}</small>
  </button></li>;
  const found = search ? topics.filter((topic) => normalizeName(`${topic.etiqueta} ${topic.grupo}`).includes(search)) : [];
  return <nav className={styles.topics} aria-label="Qué mirar">
    <label className={styles.topicSearch}><Search size={15} /><span className="sr-only">Buscar un tema</span>
      <input placeholder="Buscar un tema" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    {search ? found.length ? <ul>{found.map(row)}</ul> : <p>No hay temas con ese nombre.</p>
      : groups.map((group) => <section key={group}>
        <button className={styles.group} aria-expanded={open === group} onClick={() => setOpen(open === group ? null : group)}>
          {group}{open !== group && active.grupo === group && <em>{active.etiqueta}</em>}<ChevronDown size={16} />
        </button>
        {open === group && <ul>{topics.filter((topic) => topic.grupo === group).map(row)}
          {group === "Transporte y tránsito" && <li><Link href="/montevideo?omnibus=1"><span>Próximos ómnibus en una parada</span><ArrowRight size={15} /></Link></li>}
          {group === "Ciudad" && <li><Link href="/montevideo"><span>Combinar reclamos y sumar datos propios</span><ArrowRight size={15} /></Link></li>}
        </ul>}
      </section>)}
  </nav>;
}
