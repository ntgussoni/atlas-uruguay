"use client";

import { useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { normalizeName } from "@/lib/data";
import type { ProfileReport } from "@/lib/profiles";
import { typesPath, type ReportSource, type ReportType } from "@/lib/report-types";
import styles from "./report-picker.module.css";

const number = new Intl.NumberFormat("es-UY");
const gap = 8;
const totalOf = (report: ProfileReport) => Object.values(report.values).flat().reduce((sum, n) => sum + n, 0);
const yearsAgo = (month: string, newest: string) => Number(newest.slice(0, 4)) - Number(month.slice(0, 4)) + (newest.slice(5) < month.slice(5) ? -1 : 0);

/** The usual types first, and every other one by group or by name. The complete list loads when it opens. */
export default function ReportPicker({ source, usual, value, pending, onPick }: {
  source: ReportSource; usual: ProfileReport[]; value: ProfileReport; pending: boolean; onPick: (id: string) => void;
}) {
  const id = useId(), noun = source === "crime" ? "denuncia" : "reclamo";
  const button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [types, setTypes] = useState<ReportType[]>();
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try {
      const response = await fetch(typesPath(source));
      if (!response.ok) throw new Error();
      setTypes(await response.json());
    } catch { setFailed(true); }
  }
  function toggled(now: boolean) {
    setOpen(now);
    if (!now) return setQuery("");
    if (!types) void load();
    const from = button.current!.getBoundingClientRect(), panel = box.current!;
    const width = Math.min(340, innerWidth - 2 * gap);
    const under = innerHeight - from.bottom - 2 * gap, over = from.top - 2 * gap;
    const below = under >= 320 || under >= over;
    panel.style.width = `${width}px`;
    panel.style.left = `${Math.max(gap, Math.min(from.left, innerWidth - width - gap))}px`;
    panel.style.maxHeight = `${Math.min(480, Math.max(220, below ? under : over))}px`;
    panel.style.top = below ? `${from.bottom + 4}px` : "auto";
    panel.style.bottom = below ? "auto" : `${innerHeight - from.top + 4}px`;
  }
  function pick(type: string) { box.current?.hidePopover(); button.current?.focus(); onPick(type); }

  const words = normalizeName(query).split(" ").filter(Boolean);
  const names = new Map(usual.map((report) => [report.id, report.label]));
  const all = (types ?? []).map((type) => ({ ...type, nombre: names.get(type.id) ?? type.nombre }));
  const matches = words.length ? all.filter((type) => { const text = normalizeName(`${type.nombre} ${type.grupo} ${type.detalle ?? ""}`); return words.every((word) => text.includes(word)); }) : [];
  const groups = Map.groupBy(all, (type) => type.grupo);
  const newest = value.periods.at(-1)!;
  const row = (type: { id: string; nombre: string; ultimo?: string; detalle?: string }, group?: string) => {
    const old = type.ultimo && yearsAgo(type.ultimo, newest) >= 1 ? `último en ${type.ultimo.slice(0, 4)}` : undefined;
    const small = [group, type.detalle, old].filter(Boolean).join(" · ");
    return <li key={type.id}><button type="button" aria-current={type.id === value.id || undefined} onClick={() => pick(type.id)}>
      <span>{type.nombre}{small && <small>{small}</small>}</span>{type.id === value.id && <Check size={16} aria-hidden="true" />}</button></li>;
  };

  return <>
    <button ref={button} type="button" className={styles.button} popoverTarget={id} aria-expanded={open} aria-busy={pending} aria-label={`Tipo de ${noun}: ${value.label}`}>
      <span>{pending ? "Cargando…" : value.label}</span><ChevronDown size={16} aria-hidden="true" /></button>
    <div ref={box} id={id} popover="auto" role="dialog" aria-label={`Elegir el tipo de ${noun}`} className={styles.box} onToggle={(event) => toggled(event.newState === "open")}>
      {open && <>
        <label className={styles.search}><Search size={15} aria-hidden="true" /><span className="sr-only">Buscar un tipo de {noun}</span>
          <input placeholder={types ? `Buscar entre ${number.format(types.length)} tipos` : "Buscar un tipo"} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className={styles.list}>
          {words.length > 0 && types ? matches.length ? <ul>{matches.map((type) => row(type, type.grupo))}</ul> : <p>No hay tipos con ese nombre.</p> : <>
            <h3>Frecuentes</h3>
            <ul>{usual.toSorted((a, b) => totalOf(b) - totalOf(a)).slice(0, 6).map((report) => row({ id: report.id, nombre: report.label }))}</ul>
            <h3>Todos, por tema</h3>
            {[...groups].sort(([a], [b]) => a.localeCompare(b, "es")).map(([group, items]) => <details key={group}>
              <summary><span>{group}</span><small>{items.length}</small><ChevronDown size={15} aria-hidden="true" /></summary>
              <ul>{items.map((type) => row(type))}</ul>
            </details>)}
            {failed ? <p role="alert">No se pudo cargar la lista completa. <button type="button" onClick={load}>Reintentar</button></p> : !types && <p role="status">Cargando los demás tipos…</p>}
          </>}
        </div>
      </>}
    </div>
  </>;
}
