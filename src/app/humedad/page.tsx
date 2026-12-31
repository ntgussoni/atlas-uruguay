import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown, Map as MapIcon, Minus, TrendingDown, TrendingUp } from "lucide-react";
import Info from "@/components/explorer/info";
import ExplorerNav from "@/components/explorer-nav";
import { countText, differenceText, dryBefore, moistureClasses, moistureGroups, moistureHeadline, moistureInfo, moistureLimits, moisturePath, quote, trendText, weekText, yearSpan, type Moisture } from "@/lib/humedad";
import { drawing, mapSize } from "@/lib/og-map";
import { readPublicData } from "@/lib/public-data";
import { pageMetadata } from "@/lib/site";
import Copy from "./copy";
import Curve from "./curve";
import styles from "./moisture.module.css";

const load = () => readPublicData<Moisture>(moisturePath).catch(() => null);
const trendIcons = { "mas-seco": TrendingDown, "mas-humedo": TrendingUp, estable: Minus };

export async function generateMetadata(): Promise<Metadata> {
  const data = await load();
  return pageMetadata({
    title: "¿Qué tan seco está el suelo en tu departamento?",
    description: `${data ? `${moistureHeadline(data.departamentos)} (${weekText(data.semana)}). ` : ""}La humedad del suelo de cada departamento, cada semana, frente a las mismas fechas de otros años.`,
    path: "/humedad",
    // The apps that kept the image of another week ask again.
    image: { url: `/og/humedad?v=${data?.semana.hasta ?? 0}`, alt: "Mapa de la humedad del suelo por departamento, en Atlas Uruguay" },
  });
}

export default async function MoisturePage({ searchParams }: { searchParams: Promise<{ lugar?: string }> }) {
  const [data, { lugar }] = await Promise.all([load(), searchParams]);
  if (!data) return <div className="explorer-shell"><ExplorerNav /><main className="explorer-main"><h1>Humedad del suelo</h1><p>Todavía no publicamos estos datos. Probá de nuevo más tarde.</p></main></div>;
  const rows = data.departamentos, { areas } = await drawing("departamento"), before = dryBefore(rows);
  const byId = new Map(rows.map((row) => [row.id, row])), used = new Set(rows.map((row) => row.clase));
  return <div className="explorer-shell">
    <ExplorerNav />
    <main className={`explorer-main ${styles.page}`}>
      <h1>¿Qué tan seco está el suelo en tu departamento?</h1>
      <div className={styles.top}>
        <div>
          <p className={styles.headline}>{moistureHeadline(rows)}.</p>
          {before !== null && <p>Hace cuatro semanas, {before === 0 ? "ninguno estaba más seco" : before === rows.length ? "todos estaban más secos" : before === 1 ? "había 1 más seco" : `había ${before} más secos`} que lo habitual.</p>}
          <div className={styles.week}>Semana del {weekText(data.semana)}, comparada con las mismas fechas de {yearSpan(rows[0])}. <Info label="Cómo se compara">
            <p>Promediamos la humedad del primer metro de suelo durante siete días y la comparamos con esos mismos días de cada año con datos. Lo habitual es el valor del medio de esos años.</p>
            <p>Si la diferencia con un año es de 3 mm o menos, los contamos como similares.</p>
            <p>Más seco que lo habitual quiere decir más seco que en al menos 6 de cada 10 años. Entre los más secos, que en al menos 8 de cada 10.</p>
            <p>Los milímetros son de agua en el primer metro de suelo, como los de la lluvia: 10 mm son 10 litros por metro cuadrado.</p></Info></div>
          <p className={styles.notice}>Es una estimación de un modelo de la NASA con datos de satélite. <strong>No es una declaración de sequía.</strong></p>
          <ol className={styles.legend}>{moistureClasses.map((kind) => <li key={kind} data-empty={!used.has(kind) || undefined}><i style={{ background: moistureInfo[kind].color }} />{moistureInfo[kind].nombre}</li>)}</ol>
        </div>
        <svg className={styles.map} viewBox={`0 0 ${mapSize.width} ${mapSize.height}`} role="group" aria-label="Mapa de los departamentos. Elegí uno para ver su detalle.">
          {areas.toSorted((a, b) => Number(a.id === lugar) - Number(b.id === lugar)).map(({ id, d }) => { const row = byId.get(id); return row && <a key={id} href={`/humedad?lugar=${id}#${id}`} aria-label={`${row.nombre}: ${moistureInfo[row.clase].nombre.toLowerCase()}`}>
            <title>{`${row.nombre}: ${countText(row)}`}</title><path d={d} fill={moistureInfo[row.clase].color} data-selected={id === lugar || undefined} /></a>; })}
        </svg>
      </div>

      {moistureGroups(rows).map(({ clase, nombre, color, filas }) => <section key={clase} className={styles.group}>
        <h2><i style={{ background: color }} />{nombre} <small>{filas.length}</small></h2>
        {filas.map((row) => { const Trend = row.tendencia && trendIcons[row.tendencia]; return <details key={row.id} id={row.id} open={row.id === lugar}>
          <summary><span className={styles.name}>{row.nombre}</span><span className={styles.count}>{countText(row)}</span><span className={styles.mm}>{differenceText(row.diferenciaMm)}</span>
            {Trend && <span className={styles.trend} title={trendText[row.tendencia!]}><Trend size={18} aria-hidden="true" /><span className="sr-only">{trendText[row.tendencia!]}</span></span>}<ChevronDown className={styles.chevron} size={18} aria-hidden="true" /></summary>
          <div className={styles.body}>
            <Curve rows={row.curva} name={row.nombre} />
            <ul className={styles.facts}>
              {row.tendencia && <li>{trendText[row.tendencia]} ({row.cambioMm! > 0 ? "+" : row.cambioMm! < 0 ? "−" : ""}{Math.abs(row.cambioMm!)} mm).</li>}
              <li>{row.superficieSecaPorcentaje === 0 ? "Casi ninguna parte" : `El ${row.superficieSecaPorcentaje} %`} del departamento está más {row.superficieSecaPorcentaje === 0 ? "seca" : "seco"} que lo habitual.</li>
              {row.id === "MO" && <li>Montevideo ocupa pocos cuadros del modelo, así que su dato es menos preciso.</li>}
            </ul>
            <details className={styles.years}><summary>Ver las mismas fechas de cada año</summary>
              <table><thead><tr><th scope="col">Año</th><th scope="col">Agua en el primer metro</th></tr></thead>
                <tbody>{[...Object.entries(row.anios), [data.semana.hasta.slice(0, 4), row.humedad] as const].map(([year, value], i, all) => <tr key={year} data-now={i === all.length - 1 || undefined}><th scope="row">{year}</th><td>{Math.round(value * 1000)} mm</td></tr>)}</tbody></table></details>
            <div className={styles.actions}><Copy text={quote(data, row)} /><Link href={`/?mapa=sat-humedad&lugar=${row.id}`}><MapIcon size={16} aria-hidden="true" /> Ver el mapa de humedad</Link></div>
          </div></details>; })}
      </section>)}

      <section className={styles.limits}><h2>Para tener en cuenta</h2>
        <ul>{moistureLimits.map((text) => <li key={text}>{text}</li>)}<li>En algunos meses el dato importa más que en otros. Un suelo seco en primavera o verano suele pesar más, porque pasturas y cultivos usan más agua.</li></ul>
        <h3>Dónde seguir</h3>
        <ul><li><a href="https://www.gub.uy/ministerio-ganaderia-agricultura-pesca/" target="_blank" rel="noreferrer">Ministerio de Ganadería</a>: si hay sequía o emergencia agropecuaria declarada, y qué apoyos hay.</li>
          <li><a href="https://inia.uy/gras/Monitoreo-Ambiental/Balance-H%C3%ADdrico/Porcentaje-agua-disponible-por-secci%C3%B3n-policial" target="_blank" rel="noreferrer">INIA GRAS</a>: el agua disponible en el suelo por seccional policial, con más detalle para el campo.</li></ul>
        <p>Datos: <a href="https://nsidc.org/data/spl4smgp" target="_blank" rel="noreferrer">NASA SMAP L4</a>, desde {weekText({ desde: data.serie.desde, hasta: data.serie.desde }).replace(/^\d+ al /, "el ")}. Los valores se leen de sus imágenes, en pasos de 3 mm. <a href="/data/humedad-diaria.json" download>Descargar los valores por día</a></p>
      </section>
    </main>
  </div>;
}
