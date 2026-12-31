"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ChevronDown, Download, ExternalLink, Map as MapIcon } from "lucide-react";
import { formatCount, MONTHS } from "@/lib/data";
import {
  findPlanParcel, repairText, sidewalkFactsPath, sidewalkPlanPath,
  type SidewalkFacts, type SidewalkPlan, type SidewalkQuestion,
} from "@/lib/sidewalk-facts";

const PlanMap = dynamic(() => import("./sidewalk-plan-map"), { ssr: false });
const officialPage = "https://montevideo.gub.uy/plan-veredas";
const survey = "https://ckan.montevideo.gub.uy/dataset/datos-de-accesibilidad-de-veredas";
const complaints = "https://catalogodatos.gub.uy/dataset/intendencia-montevideo-reclamos-registrados-en-el-sistema-unico-de-reclamos-de-la-intendencia-d";
const percent = (part: number, total: number) => `${Math.round((part / total) * 100)}%`;
const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-UY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const month = (value: string) => new Date(`${value}-15T12:00:00Z`).toLocaleDateString("es-UY", { month: "long", year: "numeric", timeZone: "UTC" });
const list = (items: string[]) => new Intl.ListFormat("es-UY").format(items);

export default function SidewalkFactCards() {
  const [data, setData] = useState<SidewalkFacts | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(sidewalkFactsPath, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("sidewalk facts unavailable");
        return response.json() as Promise<SidewalkFacts>;
      })
      .then(setData)
      .catch((reason) => {
        if (reason.name !== "AbortError") setError(true);
      });
    return () => controller.abort();
  }, []);
  if (error) return <p className="form-error" role="alert">No se pudieron cargar los Hechos de veredas.</p>;
  if (!data) return <p role="status" className="facts-loading">Cargando veredas…</p>;
  const cards = { plan: PlanCard, accesibilidad: AccessCard, reclamos: ComplaintsCard };
  return data.preguntas.map((question) => {
    const Card = cards[question.id];
    return <Card key={question.id} data={data} question={question} />;
  });
}

function Card({ question, period, score, result, children, evidence }: {
  question: SidewalkQuestion; period: string; score: [string, string]; result: ReactNode; children?: ReactNode; evidence: ReactNode;
}) {
  return (
    <article className="fact-card" aria-labelledby={`pregunta-veredas-${question.id}`}>
      <div className="fact-overview">
        <div>
          <p className="fact-topic">{question.category}</p>
          <h2 id={`pregunta-veredas-${question.id}`}>{question.question}</h2>
          <p className="fact-period">{period}</p>
        </div>
        <div className="fact-result">
          <div className="fact-score"><strong>{score[0]}</strong><span>{score[1]}</span></div>
        </div>
      </div>
      {children}
      <dl className="fact-reading">
        <div><dt>Hipótesis</dt><dd>{question.hypothesis}</dd></div>
        <div><dt>Para qué sirve</dt><dd>{question.purpose}</dd></div>
        <div><dt>Resultado</dt><dd>{result}</dd></div>
        <div><dt>Límite</dt><dd>{question.note}</dd></div>
      </dl>
      <details className="fact-evidence">
        <summary>Cómo se calculó · tablas y datos <ChevronDown size={15} /></summary>
        <div className="fact-evidence-body">{evidence}</div>
      </details>
    </article>
  );
}

function Links({ items, map }: { items: string[][]; map?: string[] }) {
  return (
    <div className="facts-links">
      {map && <a href={map[1]}>{map[0]} <MapIcon size={13} /></a>}
      {items.map(([label, url]) => <a key={url} href={url} target="_blank" rel="noreferrer">{label} <ExternalLink size={13} /></a>)}
      <a href={sidewalkFactsPath} download>Descargar datos (JSON) <Download size={13} /></a>
    </div>
  );
}

function Bars({ rows, total, unit }: { rows: [string, number][]; total?: number; unit: string }) {
  const scale = total ?? Math.max(...rows.map(([, count]) => count));
  return (
    <div className="sidewalk-bars">
      <p className="traffic-unit">{unit}</p>
      <ol>
        {rows.map(([label, count]) => (
          <li key={label}>
            <span>{label}</span>
            <div><i style={{ width: `${(count / scale) * 100}%` }} /></div>
            <strong>{total ? percent(count, total) : formatCount(count)}</strong>
          </li>
        ))}
      </ol>
    </div>
  );
}

function PlanCard({ data, question }: { data: SidewalkFacts; question: SidewalkQuestion }) {
  const { plan } = data;
  const [parcels, setParcels] = useState<SidewalkPlan | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<ReturnType<typeof findPlanParcel> | null>(null);
  const [barrio, setBarrio] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The map and its outlines load only when the card is about to be seen.
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      fetch(sidewalkPlanPath, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("plan unavailable");
          return response.json() as Promise<SidewalkPlan>;
        })
        .then(setParcels)
        .catch((reason) => {
          if (reason.name !== "AbortError") setFailed(true);
        });
    }, { rootMargin: "300px" });
    observer.observe(box.current!);
    return () => { observer.disconnect(); controller.abort(); };
  }, []);
  const dates = plan.listas.flatMap(({ publicado }) => publicado ?? []).sort();
  const published = dates.length ? `publicada el ${day(dates.at(-1)!)}` : "oficial";
  const stages = [...new Set(plan.listas.flatMap(({ etapa }) => etapa ?? []))];
  const stage = stages.length ? `Etapa${stages.length > 1 ? "s" : ""} ${list(stages.map(String))} · ` : "";
  function search(event: FormEvent) {
    event.preventDefault();
    if (parcels) setAnswer(findPlanParcel(parcels, query));
  }
  const found = answer?.feature?.properties;
  const repair = found && repairText(found);
  return (
    <Card question={question} score={[formatCount(plan.padrones), "padrones en la lista"]}
      period={`${stage}Lista ${published}`}
      result={<>
        La Intendencia anuncia obras en {list(plan.calles)}. De los padrones de la lista, {formatCount(plan.enCalles)} dan a esas
        calles y {formatCount(plan.enOtras)} están en otras cercanas. Si vivís por ahí, fijate por número de padrón.
      </>}
      evidence={<>
        <div className="fact-reasoning">
          <p>
            Ubicamos cada número en el catastro. Contamos que un padrón da a una calle anunciada si su borde está a {plan.metrosFrente} m
            o menos del eje de la calle. {plan.sinUbicar > 0 && `${formatCount(plan.sinUbicar)} padrones de la lista no figuran en el catastro.`}
          </p>
          <p>
            Revisamos la lista cada semana. Última revisión: {new Date(plan.checkedAt).toLocaleDateString("es-UY", { timeZone: "America/Montevideo" })}.
          </p>
        </div>
        <div className="fact-table">
          <table>
            <caption>
              El plan también prioriza estas avenidas, pero solo por sectores que todavía no detalló. Así estaban en {data.accesibilidad.hasta.slice(0, 4)} las
              veredas que la Intendencia relevó en toda la avenida.
            </caption>
            <thead><tr><th scope="col">Avenida</th><th scope="col">Relevadas</th><th scope="col">Sin vereda o incompletas</th><th scope="col">Intransitables</th></tr></thead>
            <tbody>
              {plan.avenidas.map((row) => (
                <tr key={row.nombre}><th scope="row">{row.nombre}</th>
                  {row.relevadas ? <><td>{row.relevadas}</td><td>{row.faltan}</td><td>{row.inadecuadas}</td></> : <td colSpan={3}>No se relevó</td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <Links items={[["Plan Veredas", officialPage],
          ...plan.listas.map(({ etapa, nombre, url }) => [`Lista oficial${nombre ? ` de ${nombre}` : etapa ? ` de la etapa ${etapa}` : ""} (PDF)`, url])]}
          map={["Plan Veredas en el mapa", "/?mapa=mvd-plan-veredas&lugar=MO"]} />
      </>}>
      <div className="sidewalk-plan" ref={box}>
        <form onSubmit={search}>
          <label htmlFor="padron-plan">Número de padrón</label>
          <div>
            <input id="padron-plan" value={query} onChange={(event) => setQuery(event.target.value)} inputMode="numeric" autoComplete="off" placeholder="Ej.: 24949" />
            <button disabled={!parcels}>Buscar</button>
          </div>
        </form>
        <p role="status" className="sidewalk-answer" data-listed={found ? "" : undefined}>
          {failed ? "No se pudo cargar la lista. Probá de nuevo más tarde."
            : answer === undefined ? "Escribí solo el número. Está en la factura de la contribución inmobiliaria."
            : answer && (found
              ? <><strong>El padrón {answer.padron} está en la lista.</strong> {found.barrio
                ? `Queda en ${found.barrio}${found.calle ? `, sobre ${found.calle}` : ""}.` : "No figura en el catastro, así que no lo mostramos en el mapa."}
                {repair && <> {repair} El importe de cada unidad está en la <a href={found.lista} target="_blank" rel="noreferrer">lista oficial (PDF)</a>.</>}</>
              : <><strong>El padrón {answer.padron} no está en la lista {published}.</strong> El plan sigue y puede sumar otros.</>)}
        </p>
        <div className="facts-topics" role="group" aria-label="Barrio en el mapa">
          {plan.barrios.filter(([, count]) => count > 1).map(([name, count]) => (
            <button key={name} aria-pressed={!found && barrio === name} onClick={() => { setAnswer(null); setBarrio(barrio === name ? null : name); }}>
              {name} · {formatCount(count)}
            </button>
          ))}
        </div>
        <div className="sidewalk-map" role="region" aria-label="Mapa de los padrones de la lista">
          {parcels && <PlanMap plan={parcels} selected={found?.barrio ? found.padron : null} barrio={barrio} />}
        </div>
        <p className="fact-note">
          El arreglo lo paga el propietario. Si la rotura es por raíces de árboles públicos, paradas de ómnibus o redes como OSE o UTE, esa parte
          la paga la Intendencia. Confirmalo al 1950 3000 o en la <a href={officialPage} target="_blank" rel="noreferrer">página del plan</a>. La
          Intendencia avisó que no cobra en persona.
        </p>
      </div>
    </Card>
  );
}

function AccessCard({ data: { accesibilidad: data }, question }: { data: SidewalkFacts; question: SidewalkQuestion }) {
  return (
    <Card question={question} score={[percent(data.cumplen, data.completas), "cumple las cuatro condiciones"]}
      period={`${formatCount(data.completas)} veredas completas relevadas de ${month(data.desde)} a ${month(data.hasta)}`}
      result={<>
        {formatCount(data.cumplen)} de {formatCount(data.completas)} veredas completas cumplen las cuatro condiciones. En otras{" "}
        {formatCount(data.sinVeredaOIncompletas)} no había vereda o no llegaba de punta a punta. Desde entonces pudo haber arreglos o roturas.
      </>}
      evidence={<>
        <div className="fact-reasoning">
          <p>
            Superficie en buen estado: sin desniveles de más de 2 cm ni objetos que puedan hacer caer. El ancho, la rampa y los peligros son los que marcó quien
            relevó cada vereda. Que haya rampa no indica que esté bien hecha. Si falta un dato, la vereda no cuenta como que cumple.
          </p>
          <p>
            En {formatCount(data.peligroSinDetalle)} veredas el formulario dice que hay un peligro, pero no marca cuál. Acá no lo contamos como peligro.
            Si lo contáramos, cumplirían {formatCount(data.cumplenSinNingunAviso)} ({percent(data.cumplenSinNingunAviso, data.completas)}).
          </p>
        </div>
        <div className="fact-table">
          <table>
            <caption>Peligros marcados. Una vereda puede tener más de uno.</caption>
            <thead><tr><th scope="col">Peligro</th><th scope="col">Veredas</th><th scope="col">De las completas</th></tr></thead>
            <tbody>{data.peligros.map(([label, count]) => (
              <tr key={label}><th scope="row">{label[0].toLocaleUpperCase("es-UY") + label.slice(1)}</th><td>{formatCount(count)}</td><td>{percent(count, data.completas)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <Links items={[["Relevamiento de veredas", survey],
          ["Informe de la Intendencia (PDF)", "https://montevideo.gub.uy/sites/default/files/biblioteca/veredasaccesiblesinformefinalver.2023.pdf"]]}
          map={["Mapa del estado de las veredas", "/calor?mapa=veredas"]} />
      </>}>
      <Bars total={data.completas} unit="Porcentaje de las veredas completas relevadas" rows={[
        ["Superficie en buen estado", data.superficie], ["Ancho suficiente", data.ancho], ["Con rampa", data.rampa],
        ["Sin peligros marcados", data.sinPeligro], ["Las cuatro a la vez", data.cumplen]]} />
    </Card>
  );
}

function ComplaintsCard({ data: { reclamos }, question }: { data: SidewalkFacts; question: SidewalkQuestion }) {
  const [roots] = reclamos.series;
  const [, latest] = roots.periodos.at(-1)!;
  const change = (periods: [string, number][]) => {
    const [[from, first], [, last]] = [periods[0], periods.at(-1)!];
    const move = last > first ? "subieron" : last < first ? "bajaron" : "siguen igual";
    return last === first ? `${move} que en los 12 meses hasta ${month(from)}` : `${move} de ${formatCount(first)}, en los 12 meses hasta ${month(from)}, a ${formatCount(last)}`;
  };
  return (
    <Card question={question} score={[formatCount(latest), "por raíces, veredas y subterráneos"]}
      period={`Últimos 12 meses, hasta ${month(reclamos.hasta)}`}
      result={reclamos.series.map(({ id, titulo, periodos }) => <span className="sidewalk-line" key={id}>«{titulo}»: {change(periodos)}.</span>)}
      evidence={<>
        <div className="fact-reasoning">
          <p>
            Sumamos los reclamos ingresados al SUR cada 12 meses, con cualquier estado. Mostramos los períodos que tienen los 12 meses publicados.
            «Reposiciones defectuosas en vereda» son avisos de arreglos mal hechos después de obras de servicios públicos.
          </p>
        </div>
        <Links items={[["Sistema Único de Reclamos", complaints]]} map={["Reclamos por barrio", "/calor?mapa=reclamos"]} />
      </>}>
      <div className="sidewalk-series">
        {reclamos.series.map(({ id, titulo, periodos }) => (
          <Bars key={id} unit={`${titulo} · reclamos en 12 meses`} rows={periodos.map(([end, count]) => [`a ${MONTHS[Number(end.slice(5)) - 1].slice(0, 3).toLocaleLowerCase("es-UY")} ${end.slice(0, 4)}`, count])} />
        ))}
      </div>
    </Card>
  );
}
