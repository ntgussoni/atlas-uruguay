"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Search, X } from "lucide-react";
import { normalizeName } from "@/lib/data";
import type { Topic } from "@/lib/explorar";
import { TopicIcon } from "./topic-icons";
import styles from "./explorer.module.css";

/** The topics of one group. What only Montevideo publishes is apart, and hides while another department is in focus. */
export default function TopicList({ group, topics, active, lugar, onChoose, onClose }: {
  group: string; topics: Topic[]; active: Topic; lugar: string | null; onChoose: (id: string) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = normalizeName(query);
  const list = (search ? topics.filter((topic) => normalizeName(`${topic.etiqueta} ${topic.grupo}`).includes(search)) : topics.filter((topic) => topic.grupo === group))
    .filter((topic) => !topic.mvd || !lugar || lugar === "MO" || topic.id === active.id);
  const national = list.filter((topic) => !topic.mvd), city = list.filter((topic) => topic.mvd);
  const row = (topic: Topic) => <li key={topic.id}><button aria-pressed={topic.id === active.id} onClick={() => onChoose(topic.id)}><TopicIcon id={topic.id} grupo={topic.grupo} /><span>{topic.etiqueta}</span></button></li>;
  return <section className={styles.topics} aria-label={`Temas: ${group}`} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <header><h2>{search ? "Todos los temas" : group}</h2><button aria-label="Cerrar los temas" onClick={onClose}><X size={18} /></button></header>
    <label className={styles.topicSearch}><Search size={15} /><span className="sr-only">Buscar en todos los temas</span>
      <input placeholder="Buscar en todos los temas" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    {!list.length && <p>{search ? "No hay temas con ese nombre." : "Estos datos solo se publican en Montevideo."}</p>}
    {national.length > 0 && <ul>{national.map(row)}</ul>}
    {city.length > 0 && <><h3>Solo en Montevideo</h3><ul>{city.map(row)}
      {!search && group === "Transporte y tránsito" && <li><Link href="/montevideo?omnibus=1"><span>Próximos ómnibus en una parada</span><ArrowRight size={15} /></Link></li>}
      {!search && group === "Ciudad" && <li><Link href="/montevideo"><span>Combinar reclamos y sumar datos propios</span><ArrowRight size={15} /></Link></li>}
    </ul></>}
  </section>;
}
