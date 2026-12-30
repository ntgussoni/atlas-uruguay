"use client";

import { useState } from "react";
import { ChartScatter, Search, X } from "lucide-react";
import { normalizeName } from "@/lib/data";
import type { Topic } from "@/lib/explorar";
import { TopicIcon } from "./topic-icons";
import styles from "./explorer.module.css";

/** The topics of one group, by section. What only Montevideo publishes says so, and hides while another department is in focus. */
export default function TopicList({ group, topics, active, lugar, onChoose, onCompare, onClose }: {
  group: string; topics: Topic[]; active: Topic; lugar: string | null; onChoose: (id: string) => void;
  /** Opens the reviewed comparisons of Montevideo about this group, when there are some. */
  onCompare?: () => void; onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = normalizeName(query), city = !lugar || lugar === "MO";
  const list = (search ? topics.filter((topic) => normalizeName(`${topic.etiqueta} ${topic.seccion} ${topic.grupo}`).includes(search)) : topics.filter((topic) => topic.grupo === group))
    .filter((topic) => !topic.mvd || city || topic.id === active.id);
  // Two groups can have a section with the same name, and a search mixes them.
  const sections = Map.groupBy(list, (topic) => search ? topic.grupo : topic.seccion);
  return <section className={styles.topics} aria-label={`Temas: ${group}`} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <header><h2>{search ? "Todos los temas" : group}</h2><button aria-label="Cerrar los temas" onClick={onClose}><X size={18} /></button></header>
    <label className={styles.topicSearch}><Search size={15} /><span className="sr-only">Buscar en todos los temas</span>
      <input placeholder="Buscar en todos los temas" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    {!list.length && <p>{search ? "No hay temas con ese nombre." : "Estos datos solo se publican en Montevideo."}</p>}
    {[...sections].map(([name, items]) => <section key={name} aria-label={name}><h3>{name}</h3>
      <ul>{items.map((topic) => <li key={topic.id}><button aria-pressed={topic.id === active.id} onClick={() => onChoose(topic.id)}>
        <TopicIcon id={topic.id} grupo={topic.grupo} /><span>{topic.etiqueta}</span>{topic.mvd && <small>Montevideo</small>}</button></li>)}</ul></section>)}
    {!search && city && onCompare && <button className={styles.compare} onClick={onCompare}><ChartScatter size={18} />Comparaciones de Montevideo</button>}
  </section>;
}
