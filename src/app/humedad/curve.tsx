"use client";

import { useState, type PointerEvent } from "react";
import type { MoistureRow } from "@/lib/humedad";
import styles from "./moisture.module.css";

const width = 640, height = 220, left = 40, right = 12, top = 12, bottom = 24;
const date = (value: string, options: Intl.DateTimeFormatOptions) => new Date(`${value}T12:00:00Z`).toLocaleDateString("es-UY", { ...options, timeZone: "UTC" });
const mm = (value: number) => Math.round(value * 1000);

/** The last year of a department over the range of the other years. A week without data leaves a gap. */
export default function Curve({ rows, name }: { rows: MoistureRow["curva"]; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  const known = rows.flatMap(([, ...values]) => values.filter((value) => value !== null));
  const low = Math.floor(mm(Math.min(...known)) / 50) * 50, high = Math.ceil(mm(Math.max(...known)) / 50) * 50;
  const x = (i: number) => left + i / (rows.length - 1) * (width - left - right), y = (value: number) => top + (high - mm(value)) / (high - low) * (height - top - bottom);
  const line = (column: 1 | 3) => rows.map((row, i) => row[column] === null ? "" : `${i && rows[i - 1][column] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(row[column]).toFixed(1)}`).join("");
  const spans: number[][] = [];
  rows.forEach((row, i) => { if (row[2] === null || row[4] === null) return; if (i && rows[i - 1][2] !== null) spans.at(-1)!.push(i); else spans.push([i]); });
  const band = spans.map((span) => `M${[...span.map((i) => `${x(i).toFixed(1)} ${y(rows[i][4]!).toFixed(1)}`), ...span.toReversed().map((i) => `${x(i).toFixed(1)} ${y(rows[i][2]!).toFixed(1)}`)].join("L")}Z`).join("");
  const ticks = Array.from({ length: (high - low) / 50 + 1 }, (_, i) => low + i * 50).filter((tick, _, all) => all.length <= 6 || tick % 100 === 0);
  const months = rows.flatMap(([day], i) => i > 1 && i < rows.length - 1 && day.slice(5, 7) !== rows[i - 1][0].slice(5, 7) && Number(day.slice(5, 7)) % 2 === 1 ? [[i, date(day, { month: "short" })] as const] : []);
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(rows.length - 1, Math.round(((event.clientX - box.left) / box.width * width - left) / (width - left - right) * (rows.length - 1)))));
  };
  const [day, value, minimum, median, maximum] = rows[at ?? rows.length - 1];
  return <figure className={styles.figure}>
    <figcaption><b>Agua en el primer metro de suelo, en mm</b>
      <span className={styles.keys}><span><i data-key="now" />Último año</span><span><i data-key="usual" />Lo habitual</span><span><i data-key="range" />Del año más seco al más húmedo</span></span></figcaption>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${name}: humedad del suelo por semana en el último año. Última semana, ${value === null ? "sin dato" : `${mm(value)} mm`}.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
      {ticks.map((tick) => <g key={tick}><line x1={left} x2={width - right} y1={y(tick / 1000)} y2={y(tick / 1000)} className={styles.grid} /><text x={left - 6} y={y(tick / 1000) + 4} textAnchor="end">{tick}</text></g>)}
      {months.map(([i, label]) => <text key={i} x={x(i)} y={height - 6} textAnchor="middle">{label}</text>)}
      <path d={band} className={styles.band} /><path d={line(3)} className={styles.usual} /><path d={line(1)} className={styles.now} />
      {at !== null && <line x1={x(at)} x2={x(at)} y1={top} y2={height - bottom} className={styles.cross} />}
      {value !== null && <circle cx={x(at ?? rows.length - 1)} cy={y(value)} r="4.5" className={styles.dot} />}
    </svg>
    <p className={styles.reading}><b>Semana al {date(day, { day: "numeric", month: "short", year: "numeric" })}:</b> {value === null ? "sin dato" : `${mm(value)} mm`}{median !== null && `. Lo habitual: ${mm(median)} mm (entre ${mm(minimum!)} y ${mm(maximum!)})`}</p>
  </figure>;
}
