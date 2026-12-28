"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowUpRight, BusFront, Camera, Check, ChevronRight, CircleHelp, Construction,
  Download, Droplets, Landmark, Lightbulb, Link2, MapPinned, PersonStanding, Search, Trash2, X,
} from "lucide-react";
import { actionPath, filterCases, type ActionData, type ActionCase } from "@/lib/action";
import { MONTHS } from "@/lib/data";
import { busesUrl } from "@/lib/explorar";
import { project } from "./project";
import styles from "./action.module.css";

const Street = dynamic(() => import("./street"), { ssr: false });
const icons = { "401": Construction, "441": Droplets, "821": Lightbulb, "1421": Trash2, "1422": PersonStanding };
const legend = { "401": "Baches", "441": "Bocas de tormenta", "821": "Alumbrado", "1421": "Contenedor roto", "1422": "Paso obstruido" };
const mapLabels = [
  { x: 227, y: 207, label: "PASO DE LA ARENA" }, { x: 496, y: 231, label: "CASAVALLE" },
  { x: 341, y: 342, label: "CERRO" }, { x: 578, y: 343, label: "MALVÍN" },
];

function validCode(data: ActionData, code: string | undefined, id?: string) {
  return typeof code === "string" && Object.hasOwn(data.totals, code) && (!id || id.startsWith(code + "-")) ? code : "";
}

function actionUrl(code: string, id?: string) {
  const params = new URLSearchParams();
  if (id) params.set("caso", id);
  if (code) params.set("motivo", code);
  return "/accion?" + (params.size ? params : "tema=reclamos");
}

function dateLabel(value: string) {
  const [year, month, day] = value.split("-");
  return Number(day) + " " + MONTHS[Number(month) - 1] + " " + year;
}

function Category({ item }: { item: ActionCase }) {
  const Icon = icons[item.code as keyof typeof icons];
  return <span data-code={item.code} className={styles.icon}><Icon size={19} /></span>;
}

function Markers({ cases, current, onPick, data }: {
  cases: ActionCase[]; current: ActionCase; onPick: (id: string) => void; data: ActionData;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [expanded, setExpanded] = useState("");
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(layer.current!);
    return () => observer.disconnect();
  }, []);
  const groups: { x: number; y: number; items: ActionCase[] }[] = [];
  for (const item of cases) {
    const [x, y] = project(item.coordinates);
    const near = groups.find(g => Math.hypot(g.x - x, g.y - y) * width / 800 < 28);
    if (near) near.items.push(item);
    else groups.push({ x, y, items: [item] });
  }
  const choices = groups.find(g => g.items[0].id === expanded && g.items.length > 1);
  return <div ref={layer} className={styles.markers} onKeyDown={e => { if (e.key === "Escape") setExpanded(""); }}>
    <svg viewBox="0 0 800 430" className={styles.chart} aria-hidden="true">
      <g className={styles.labels}>
        {mapLabels.map(({ x, y, label }) => {
          const radius = 16 * 800 / width;
          const covered = groups.some(g => Math.abs(g.x - x) < radius + label.length * 6 && Math.abs(g.y - y + 6) < radius + 10);
          return covered ? null : <text key={label} x={x} y={y}>{label}</text>;
        })}
        <text x="302" y="406">Río de la Plata</text>
      </g>
    </svg>
    {groups.map(({ x, y, items }) => {
      const [c] = items;
      const several = items.length > 1;
      const label = several ? items.length + " casos cerca de " + c.name : "Ver " + c.name + ", " + data.totals[c.code].label;
      return <button key={c.id} className={several ? styles.cluster : styles.pin}
        aria-pressed={items.includes(current)} aria-expanded={several ? expanded === c.id : undefined}
        data-code={c.code} title={label} aria-label={label}
        style={{ left: x / 8 + "%", top: y / 4.3 + "%" }}
        onClick={() => several ? setExpanded(c.id) : onPick(c.id)}>{several && items.length}</button>;
    })}
    {choices && <div className={styles.choices}>
      <button onClick={() => setExpanded("")} autoFocus><X size={15} /> Cerrar</button>
      {choices.items.map(c => <button key={c.id} onClick={() => { setExpanded(""); onPick(c.id); }}>
        <Category item={c} /> <span>{c.name}<small>{data.totals[c.code].label} · Parada {c.stop}</small></span>
      </button>)}
    </div>}
  </div>;
}

function CaseInfo({ item, data }: { item: ActionCase; data: ActionData }) {
  const [copied, setCopied] = useState(false);
  const photos = item.events.filter(e => e.photo);
  const days = item.reports.toReversed();
  async function share() {
    const url = location.origin + "/accion?caso=" + item.id;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { window.prompt("Copiá el enlace del caso", url); }
  }
  return <article className={styles.detail}>
    <div className={styles.meta}>
      <span className={styles.status} data-status={item.status}>{item.status}</span>
      <span>Caso {item.id}</span>
      <button onClick={share}>{copied ? <Check size={15} /> : <Link2 size={16} />}{copied ? "Copiado" : "Compartir"}</button>
    </div>
    <h2>{item.name}</h2>
    <div className={styles.location}>
      <BusFront size={15} /> Parada {item.stop} · {item.neighborhood ?? "Montevideo"}
      <a href={busesUrl({ parada: item.stop })}>Ver en Atlas <ArrowUpRight size={14} /></a>
    </div>
    {!item.active && <p className={styles.archived}>Fuera del corte actual. Última cobertura hasta el {dateLabel(item.through)}. Salir del filtro no acredita una reparación.</p>}
    <div className={styles.explanation}>
      <Category item={item} />
      <div>
        <h3>{data.totals[item.code].label}</h3>
        <p>{item.summary}</p>
        {item.code === "821"
          ? <a href="/hechos?tema=noche">Comparar alumbrado y denuncias nocturnas entre barrios <ArrowUpRight size={14} /></a>
          : <small>Resumen asistido por IA · Plantilla revisada</small>}
      </div>
    </div>
    <div className={styles.office}>
      <Landmark size={18} />
      <div><small>Área municipal de referencia</small>
        <a href={item.officeUrl} target="_blank" rel="noreferrer">{item.office} <ArrowUpRight size={15} /></a>
      </div>
    </div>
    <section>
      <h3>Historial del caso</h3>
      <ol className={styles.steps}>
        {item.events.length > 0 && item.last > item.events[item.events.length - 1].date && (
          <li><div><strong>Nueva detección por reclamos posteriores</strong><time>{dateLabel(item.last)}</time></div></li>
        )}
        {item.events.toReversed().map((e, i) => <li key={i}>
          <div><strong>{e.status}</strong><time dateTime={e.date}>{dateLabel(e.date)}</time></div>
          <p>{e.text}</p>
        </li>)}
        <li><div><strong>Atlas detectó la coincidencia</strong><time dateTime={item.detected}>{dateLabel(item.detected)}</time></div>
          {!item.events.length && <p>Pendiente de verificación en el lugar. Aún no hay gestiones ni respuestas publicadas por Atlas.</p>}
        </li>
      </ol>
    </section>
    <section>
      <h3>Reclamos que sustentan el caso</h3>
      <p>Estado registrado al corte para cada fecha de ingreso. Varios reclamos pueden referirse al mismo problema.</p>
      <table>
        <thead><tr><th>Ingreso</th><th>Ingresados</th><th>En proceso</th><th>Total</th></tr></thead>
        <tbody>{days.map(d => <tr key={d.date}><td>{dateLabel(d.date)}</td><td>{d.received}</td><td>{d.processing}</td><td>{d.received + d.processing}</td></tr>)}</tbody>
        <tfoot><tr><th>{item.days} días</th><td>{days.reduce((n,d) => n + d.received,0)}</td><td>{days.reduce((n,d) => n + d.processing,0)}</td><td>{item.count}</td></tr></tfoot>
      </table>
    </section>
    <section>
      <h3><Camera size={17} /> Fotos de verificación</h3>
      {photos.length ? photos.map(e => <figure key={e.photo}>
        <a href={e.photo} target="_blank" rel="noreferrer"><img src={e.photo} alt={e.alt} loading="lazy" /></a>
        <figcaption>{dateLabel(e.date)} · {e.alt} · {e.credit}</figcaption>
      </figure>) : <p>Aún no hay fotos verificadas de este lugar.</p>}
    </section>
    <div className={styles.foot}>
      <span>SUR hasta el {dateLabel(item.through)} · Paradas STM del {dateLabel(item.stopsDate)}</span>
      <a href="/fuentes#accion">Fuentes y licencias <ArrowUpRight size={14} /></a>
    </div>
  </article>;
}

export default function ActionExplorer({ data, initial, motivo, children }: {
  data: ActionData; initial?: string; motivo?: string; children: ReactNode;
}) {
  const [selected, setSelected] = useState(initial);
  const [search, setSearch] = useState("");
  const [code, setCode] = useState(() => validCode(data, motivo, initial));
  const [status, setStatus] = useState("");
  const [street, setStreet] = useState(false);
  const [archive, setArchive] = useState(data.cases.find(c => c.id === initial)?.active === false);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const returnRow = useRef<HTMLButtonElement | null>(null);
  const results = filterCases(data.cases, { buscar: search, motivo: code, estado: status, vigente: !archive });
  const current = results.find(c => c.id === selected) ?? results[0];
  const open = selected && current?.id === selected;
  const active = data.cases.filter(c => c.active);
  const scope = archive ? data.cases.filter(c => !c.active) : active;
  const reset = () => { setSearch(""); setStatus(""); changeFilter(""); };
  useEffect(() => {
    function restore() {
      const params = new URL(location.href).searchParams;
      const id = params.get("caso") ?? undefined;
      setSelected(id);
      setArchive(data.cases.find(c => c.id === id)?.active === false);
      setCode(validCode(data, params.get("motivo") ?? undefined, id));
      setSearch("");
      setStatus("");
      setStreet(false);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [data]);
  function select(id?: string) {
    if (selected !== id) {
      window.history.pushState(null, "", actionUrl(code, id));
      setSelected(id);
    }
    if (!id) {
      setStreet(false);
      requestAnimationFrame(() => {
        returnRow.current?.focus({ preventScroll: true });
        returnRow.current?.scrollIntoView({ block: "center" });
      });
    }
    if (id) requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
      const box = list.current;
      if (row && box && (row.offsetTop < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight))
        box.scrollTop = row.offsetTop - box.clientHeight / 3;
      if (matchMedia("(max-width: 800px)").matches)
        panel.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
      if (panel.current && (panel.current.getBoundingClientRect().top < 0 || matchMedia("(max-width: 800px)").matches))
        panel.current.scrollIntoView({ block: "start" });
    });
  }
  function changeFilter(nextCode = code) {
    if (selected || nextCode !== code) window.history.replaceState(null, "", actionUrl(nextCode));
    setCode(nextCode);
    setSelected(undefined);
    setStreet(false);
    if (list.current) list.current.scrollTop = 0;
  }
  return <main className={styles.main}>
    <header className={styles.intro}>
      <div>
        <h1>Atlas Acción</h1>
        <p>Seguimiento de reclamos que se repiten cerca de paradas de Montevideo.</p>
      </div>
      <div className={styles.period}>
        <strong>{dateLabel(data.start)} – {dateLabel(data.through)}</strong>
        <a href={actionPath} download><Download size={15} /> Descargar casos</a>
      </div>
    </header>
    <details className={styles.method}>
      <summary><CircleHelp size={15} /> Cómo se detectan los casos</summary>
      <p>Atlas agrupa los reclamos ingresados o en proceso del Sistema Único de Respuesta (SUR) por motivo y parada STM más cercana, a un máximo de 40 metros. Se necesitan al menos dos fechas de ingreso distintas en los tres meses del corte. La ubicación es la de la parada y no demuestra que el problema afecte al transporte o siga presente.</p>
      <p>El estado del caso refleja el seguimiento de Atlas. Solo una comprobación publicada permite marcarlo como resuelto. Las explicaciones usan una plantilla local para alumbrado y plantillas revisadas de {data.model} para los demás motivos. <a href="/fuentes#accion">Consultar fuentes</a></p>
    </details>
    <div className={styles.grid} data-open={!!open}>
      <aside className={styles.sidebar}>
        <div className={styles.filters}>
          <div className={styles.listTitle}><h2 aria-live="polite">{results.length} {results.length === 1 ? "caso" : "casos"}</h2>
            {scope.length !== data.cases.length && <button onClick={() => { reset(); setArchive(!archive); }}>{archive ? "Ver actuales" : "Ver archivo"}</button>}
            {(code || status || search) && <button onClick={reset}>Limpiar</button>}
          </div>
          <div className={styles.search}>
            <Search size={17} />
            <input aria-label="Buscar por barrio, calle, parada o caso" maxLength={96} value={search}
              placeholder="Barrio, calle, parada o caso" onChange={e => { setSearch(e.target.value); changeFilter(); }} />
            {search && <button aria-label="Borrar búsqueda" onClick={() => { setSearch(""); changeFilter(); }}><X size={15}/></button>}
          </div>
          <div className={styles.selects}>
            <select aria-label="Motivo" autoComplete="off" value={code} onChange={e => changeFilter(e.target.value)}>
              <option value="">Todos los motivos</option>
              {Object.entries(data.totals).map(([k,t]) => <option key={k} value={k}>{t.label} ({scope.filter(c => c.code === k).length})</option>)}
            </select>
            <select aria-label="Estado" value={status} onChange={e => { setStatus(e.target.value); changeFilter(); }}>
              <option value="">Estado</option>
              {data.stages.map(s => <option key={s} value={s}>{s} ({scope.filter(c => c.status === s).length})</option>)}
            </select>
          </div>
        </div>
        <div ref={list} className={styles.list}>
          {results.map(c => <button key={c.id} aria-current={current === c} onClick={e => { returnRow.current = e.currentTarget; select(c.id); }}>
            <Category item={c} />
            <span className={styles.row}>
              <small>{c.neighborhood ?? "Montevideo"} · {c.status}</small>
              <strong>{c.name}</strong>
              <span>{data.totals[c.code].label} · {c.count} reclamos</span>
            </span>
            <ChevronRight size={16} />
          </button>)}
        </div>
      </aside>
      {!current ? <div className={styles.empty}>
        <Search size={28} /><h2>Sin coincidencias</h2><p>Probá con otra calle, motivo o estado.</p>
        <button onClick={reset}>Quitar filtros</button>
      </div> : <div className={styles.panel} ref={panel}>
        <button className={styles.back} onClick={() => select()}><ArrowLeft size={16} /> Volver a los casos</button>
        <div className={styles.map} role="region" aria-label="Mapa de casos">
          <button className={styles.toggle} onClick={() => setStreet(!street)}>
            <MapPinned size={15} />{street ? "Ver barrios" : "Ver calles"}
          </button>
          {street ? <Street item={current} /> : <>
            <svg viewBox="0 0 800 430" className={styles.chart} aria-hidden="true">
              <g fill="var(--paper)" stroke="var(--line-strong)" strokeWidth="1.25">{children}</g>
            </svg>
            <Markers key={[search, code, status, archive].join("/")} cases={results} data={data} current={current}
              onPick={id => { returnRow.current = null; select(id); }} />
          </>}
        </div>
        {!street && <div className={styles.key} aria-label="Motivos del mapa">
          {Object.entries(legend).filter(([id]) => !code || id === code).map(([id, label]) => <span key={id} data-code={id}>{label}</span>)}
        </div>}
        <CaseInfo key={current.id} data={data} item={current} />
      </div>}
    </div>
  </main>;
}
