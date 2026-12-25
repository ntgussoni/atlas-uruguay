"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Download,
  ExternalLink,
  TrendingUp,
} from "lucide-react";
import { formatCount, MONTHS } from "@/lib/data";
import {
  correlation, decimal, describeStrength, signedCorrelation,
  factPath, factTopics, factView, filterFacts, type Comparison,
  type Observation, type Release,
} from "@/lib/facts";
import ExplorerNav from "./explorer-nav";
import SidewalkFactCards from "./sidewalk-facts";
import TrafficFacts from "./traffic-facts";

const topics = { ...factTopics, transito: "Tránsito", veredas: "Veredas" };
type Topic = keyof typeof topics;

const dates = new Intl.DateTimeFormat("es-UY", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Montevideo",
});
const period = (month: string) =>
  `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const periodRange = (months: string[]) =>
  `${period(months[0])} a ${period(months.at(-1)!)}`;

export default function Facts() {
  const [data, setData] = useState<Release | null>(null);
  const [error, setError] = useState(false);
  const [scope, setScope] = useState("general");
  const [topic, setTopic] = useState<Topic>("todos");
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(location.search);
    const requested = params.get("barrio");
    fetch(factPath, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("facts unavailable");
        return response.json() as Promise<Release>;
      })
      .then((release) => {
        if (
          requested === "comparar" ||
          (requested && Object.hasOwn(release.neighborhoods, requested))
        )
          setScope(requested);
        const theme = params.get("tema") === "alumbrado" ? "noche" : params.get("tema");
        if (theme && Object.hasOwn(topics, theme)) setTopic(theme as Topic);
        if (theme === "noche") setScope("comparar");
        setData(release);
      })
      .catch((reason) => {
        if (reason.name !== "AbortError") setError(true);
      });
    return () => controller.abort();
  }, []);

  function changeView(value: string, theme: Topic) {
    setScope(value);
    setTopic(theme);
    const url = new URL(location.href);
    if (value === "general") url.searchParams.delete("barrio");
    else url.searchParams.set("barrio", value);
    if (theme === "todos") url.searchParams.delete("tema");
    else url.searchParams.set("tema", theme);
    window.history.replaceState(null, "", url);
  }

  // These two topics have their own cards and no neighborhood filter.
  const comparisons = data && topic !== "transito" && topic !== "veredas" ? filterFacts(data, topic, scope) : [];
  const everything = topic === "todos" && scope === "general";
  const showTraffic = topic === "transito" || everything;
  const showSidewalks = topic === "veredas" || everything;
  const scopeName =
    scope === "general"
      ? "Montevideo · 62 barrios"
      : scope === "comparar"
        ? "Comparación entre barrios"
        : data?.neighborhoods[scope];
  return (
    <div className="facts-shell">
      <ExplorerNav active="hechos" map={scopeName && scope !== "general" && scope !== "comparar" ? `/?area=${scope}` : "/"}
        neighborhood={scopeName && scope !== "general" && scope !== "comparar" ? scope : undefined} />
      <main className="facts-main">
        <div className="facts-intro">
          <span className="facts-symbol">
            <TrendingUp size={21} />
          </span>
          <h1>Hechos</h1>
          <p>
            Explorá qué muestran los reclamos, las denuncias y los datos de tránsito y veredas en Montevideo.
            Cada comparación explica qué esperamos encontrar, para qué sirve
            saberlo y hasta dónde llegan los datos.
          </p>
        </div>
        {error && (
          <p className="form-error" role="alert">
            No se pudieron cargar las comparaciones.{" "}
            <button onClick={() => location.reload()}>Reintentar</button>
          </p>
        )}
        {!data && !error && (
          <p role="status" className="facts-loading">
            Cargando comparaciones…
          </p>
        )}
        {data && (
          <>
            <div className="facts-topics" role="group" aria-label="Tema">
              {(Object.keys(topics) as Topic[]).map((id) => (
                <button key={id} onClick={() => changeView(id === "noche" ? "comparar" : scope, id)}
                  aria-pressed={topic === id}>
                  {topics[id]}
                </button>
              ))}
            </div>
            {topic !== "transito" && topic !== "veredas" && <section
              className="facts-scope"
              aria-label="Alcance de las comparaciones"
            >
              <label>
                <span>Área de análisis</span>
                <select
                  value={scope}
                  onChange={(event) => changeView(event.target.value, topic === "noche" ? "todos" : topic)}
                >
                  <option value="general">
                    Montevideo · total de los 62 barrios
                  </option>
                  <option value="comparar">Comparar entre barrios</option>
                  <optgroup label="Ver un barrio">
                    {Object.entries(data.neighborhoods)
                      .sort((a, b) => a[1].localeCompare(b[1], "es-UY"))
                      .map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                  </optgroup>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </label>
              <div>
                <strong aria-live="polite">{scopeName} · {comparisons.length} comparaciones{showTraffic && " más las de tránsito y veredas"}</strong>
                <p>
                  {topic === "noche"
                    ? "Solo entre barrios. Cruzamos todos los reclamos de alumbrado con denuncias de hechos ocurridos entre las 22:00 y las 04:59."
                    : scope === "comparar"
                    ? "Cada punto es un barrio. Comparamos los mismos doce meses y mostramos tasas y totales."
                    : "Cada punto es un mes. Comparamos cuánto cambió cada registro frente al mismo mes del año anterior."}
                </p>
                {topic === "noche" && (
                  <a href="/accion?motivo=821">Ver casos de alumbrado cerca de paradas en Acción <ArrowUpRight size={14} /></a>
                )}
              </div>
            </section>}
            {topic !== "veredas" && <p className="facts-scale-key">
              El coeficiente va de <strong>−1 a +1</strong>. Cerca de +1, los
              valores tienden a ordenarse en el mismo sentido. Cerca de −1, en
              sentido opuesto. Cerca de 0, hay poca tendencia en ambos sentidos.
            </p>}
            <div className="facts-list">
              {comparisons.map((item) => (
                <FactCard
                  key={`${scope}-${item.id}`}
                  item={item}
                  release={data}
                  scope={scope}
                />
              ))}
              {showSidewalks && <SidewalkFactCards />}
              {showTraffic && <TrafficFacts />}
            </div>
            {topic !== "transito" && topic !== "veredas" && <details className="facts-method" id="metodologia">
              <summary>Metodología, actualización y archivos</summary>
              <p>
                Cada cruce plantea una hipótesis descriptiva. Publicamos también
                los resultados débiles o contrarios a lo esperado. El coeficiente
                de Spearman va de −1 a 1 y mide si el
                orden de los valores tiende a coincidir. Las asociaciones son
                descriptivas y pueden deberse a factores comunes. Los reclamos
                miden uso del canal de reporte, además de problemas observados.
              </p>
              <p>
                Para orientar la lectura, Atlas describe la tendencia por el
                valor absoluto del coeficiente. Por debajo de 0,20 se muestra
                «casi sin tendencia», de 0,20 a menos de 0,50 «leve», de 0,50 a
                menos de 0,80 «moderada» y desde 0,80 «marcada».
              </p>
              <p>
                En el tiempo usamos hasta 36 meses con cobertura en ambas
                fuentes y en el mismo mes del año anterior. Entre barrios usamos
                los últimos 12 meses comunes y, cuando hay cobertura, mostramos
                también los 12 meses anteriores. Usamos el Censo 2023 como
                población de referencia en las dos ventanas. Las tasas de ambos
                ejes comparten denominador, por lo que también mostramos la
                asociación con los totales. No calculamos el coeficiente con
                menos de 12 meses, menos de 20 barrios o si alguno de los
                indicadores es constante.
              </p>
              <p>
                Para la noche, Seguridad publica un total por barrio de los últimos
                12 meses completos. Usamos ese mismo período para los reclamos de
                alumbrado, aunque haya meses más recientes en el SUR. La hora se
                aplica solo a las denuncias. Este cruce no tiene serie mensual.
              </p>
              <p>
                Datos procesados el {dates.format(new Date(data.dataUpdatedAt))}
                . Cada nueva publicación puede cambiar los períodos y
                resultados. Los cálculos usan los reclamos registrados con
                cualquier estado y los delitos asignados a un barrio. Los
                reclamos se agrupan por fecha de ingreso y las denuncias por
                fecha del hecho. Las comparaciones miden asociaciones a escala
                barrial o mensual entre registros de esos sistemas.
              </p>
              <ul className="facts-provenance">
                {Object.values(data.sources).map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noreferrer">
                      {source.name}
                      <ExternalLink size={13} />
                    </a>
                    <span>
                      Registro publicado hasta {source.observedThrough}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="facts-links">
                <a href={data.census} target="_blank" rel="noreferrer">
                  Población · Censo 2023 <ExternalLink size={13} />
                </a>
                <a href={data.boundaries} target="_blank" rel="noreferrer">
                  Límites barriales <ExternalLink size={13} />
                </a>
                <a href={factPath} download>
                  Resultados e insumos (JSON) <Download size={13} />
                </a>
                <a
                  href="https://github.com/ntgussoni/atlas-uruguay/blob/main/scripts/build-facts.py"
                  target="_blank"
                  rel="noreferrer"
                >
                  Código del cálculo <ExternalLink size={13} />
                </a>
                <a
                  href="https://github.com/ntgussoni/atlas-uruguay/commits/main/public/data/facts.json"
                  target="_blank"
                  rel="noreferrer"
                >
                  Versiones previas <ExternalLink size={13} />
                </a>
              </div>
            </details>}
          </>
        )}
      </main>
    </div>
  );
}

function FactCard({
  item,
  release,
  scope,
}: {
  item: Comparison;
  release: Release;
  scope: string;
}) {
  const [showPrevious, setShowPrevious] = useState(false);
  const [first, second] = item.layers;
  const geographic = scope === "comparar";
  const { hypothesis, rho, periods, observations, unit } = factView(item, release, scope, showPrevious);
  const spatial = showPrevious && item.cross.previous ? item.cross.previous : item.cross;
  const otherWindow = showPrevious ? item.cross : item.cross.previous;
  const formatValue = geographic
    ? (n: number) => decimal.format(n)
    : (n: number) => (n > 0 ? `+${formatCount(n)}` : formatCount(n));
  const firstLabel = first.label.toLocaleLowerCase("es-UY");
  const secondLabel = second.label.toLocaleLowerCase("es-UY");
  const subject = geographic ? "Las tasas por barrio" : "Los cambios interanuales";
  const reading =
    rho === null
      ? "El cálculo requiere suficientes observaciones y que ambos indicadores varíen."
      : Math.abs(rho) < 0.2
        ? `${subject} mostraron poca relación entre sí en este período.`
        : `${subject} tendieron a ordenarse en ${rho > 0 ? "el mismo sentido" : "sentidos opuestos"}.`;
  const examplePoint = geographic ? observations[0] : observations.at(-1)!;
  const [, ...example] = examplePoint.raw;
  const sourceIds = [...new Set(item.layers.map((item) => item.source))];

  function downloadCsv() {
    const secondId = item.securityMap ? second.id + "_noche" : second.id;
    const columns = geographic
      ? [
          "barrio",
          "barrio_id",
          "poblacion_censo_2023",
          `${first.id}_total`,
          `${secondId}_total`,
          `${first.id}_por_1000`,
          `${secondId}_por_1000`,
        ]
      : [
          "mes",
          "mes_aaaa_mm",
          `${first.id}_actual`,
          `${first.id}_anio_anterior`,
          `${second.id}_actual`,
          `${second.id}_anio_anterior`,
          `${first.id}_cambio`,
          `${second.id}_cambio`,
        ];
    const rows = [
      item.allHours ? [...columns, `${second.id}_todas_las_horas_total`, `${second.id}_todas_las_horas_por_1000`] : columns,
      ...observations.map((observation, index) => {
        const reference = item.allHours?.counts[index];
        return [
          observation.label,
          ...observation.raw,
          observation.x,
          observation.y,
          ...(reference ? [reference[3], reference[3] * 1000 / reference[1]] : []),
        ];
      }),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((cell) =>
            typeof cell === "number" ? cell : `"${cell.replaceAll('"', '""')}"`,
          )
          .join(","),
      )
      .join("\n");
    const file = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = file;
    link.download = `atlas-hechos-${item.id}-${scope}-${periods[0]}-${periods.at(-1)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(file), 1000);
  }

  return (
    <article className="fact-card" aria-labelledby={`pregunta-${item.id}`}>
      <div className="fact-overview">
        <div>
          <p className="fact-topic">{item.category}</p>
          <h2 id={`pregunta-${item.id}`}>{item.question}</h2>
          <p className="fact-period">
            {periodRange(periods)} · {observations.length}{" "}
            {geographic ? "barrios" : "meses"}
            {item.securityMap && " · Hechos de 22:00 a 04:59"}
          </p>
        </div>
        <div className="fact-result">
          {rho === null ? (
            <span>Sin coeficiente</span>
          ) : (
            <>
              <div className="fact-score">
                <strong>{signedCorrelation(rho)}</strong>
                <span>{describeStrength(rho)}</span>
              </div>
              <div className="fact-scale" aria-hidden="true">
                <div className="fact-scale-track">
                  <i style={{ left: `${((rho + 1) / 2) * 100}%` }} />
                </div>
                <div className="fact-scale-values">
                  <span>−1</span>
                  <span>0</span>
                  <span>+1</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <dl className="fact-reading">
        <div><dt>Hipótesis</dt><dd>{hypothesis}</dd></div>
        <div><dt>Para qué sirve</dt><dd>{item.purpose}</dd></div>
        <div><dt>Resultado</dt><dd>{reading}</dd></div>
        <div><dt>Límite</dt><dd>{item.note}</dd></div>
      </dl>
      {item.allHours && (
        <p className="fact-sensitivity">
          Con denuncias de todas las horas, el coeficiente en tasas es{" "}
          <strong>{correlation(item.allHours.rho)}</strong>. Esa referencia incluye los hechos nocturnos.
        </p>
      )}
      {geographic && (
        <p className="fact-sensitivity">
          Si comparamos los totales de registros por barrio, el coeficiente es{" "}
          <strong>{correlation(spatial.rawRho)}</strong>
          {spatial.rawRho !== null && (
            <>
              {" "}
              ({describeStrength(spatial.rawRho).toLocaleLowerCase("es-UY")})
            </>
          )}
          {rho !== null &&
          spatial.rawRho !== null &&
          Math.abs(rho - spatial.rawRho) >= 0.25
            ? ". La lectura cambia al tener en cuenta la población."
            : "."}
        </p>
      )}
      {geographic && otherWindow && (
        <p className="fact-window">
          <button onClick={() => setShowPrevious(!showPrevious)}>
            Ver {periodRange(otherWindow.periods)}
          </button>{" "}
          · <strong>{correlation(otherWindow.rho)}</strong> en tasas
        </p>
      )}
      <details className="fact-evidence">
        <summary>
          Cómo se calculó · gráfico y datos <ChevronDown size={15} />
        </summary>
        <div className="fact-evidence-body">
          <div className="fact-reasoning">
            <p>
              {geographic
                ? "Sumamos los registros de los 12 meses de cada barrio, los dividimos por su población del Censo 2023 y multiplicamos por 1.000."
                : "A los registros de cada mes les restamos los del mismo mes del año anterior. Un cambio positivo es una suba y uno negativo es una caída."}{" "}
              Después ordenamos los {geographic ? "barrios" : "meses"} por cada
              indicador y medimos cuánto coinciden ambos órdenes.
            </p>
            {geographic ? (
              <p>
                Por ejemplo, en <strong>{examplePoint.label}</strong> hubo{" "}
                {formatCount(example[1])} registros de {firstLabel} y{" "}
                {formatCount(example[2])} de {secondLabel}. Con{" "}
                {formatCount(example[0])} residentes, las tasas son{" "}
                {formatValue(examplePoint.x)} y {formatValue(examplePoint.y)}{" "}
                por cada 1.000 habitantes, respectivamente.
              </p>
            ) : (
              <p>
                Por ejemplo, en <strong>{examplePoint.label}</strong>, los
                registros de {firstLabel} pasaron de {formatCount(example[1])} a{" "}
                {formatCount(example[0])} frente al mismo mes del año
                anterior ({formatValue(examplePoint.x)}). Los de {secondLabel}{" "}
                pasaron de {formatCount(example[3])} a {formatCount(example[2])}{" "}
                ({formatValue(examplePoint.y)}).
              </p>
            )}
          </div>
          <Scatter
            observations={observations}
            first={first.label}
            second={second.label}
            unit={unit}
          />
          <div className="facts-links">
            {item.securityMap && (
              <a href={`/calor?mapa=${item.securityMap}&franja=noche`}>
                Ver denuncias en el mapa nocturno <ExternalLink size={13} />
              </a>
            )}
            {sourceIds.map((id) => (
              <a
                key={id}
                href={release.sources[id].url}
                target="_blank"
                rel="noreferrer"
              >
                {release.sources[id].name} <ExternalLink size={13} />
              </a>
            ))}
            <button onClick={downloadCsv}>
              <Download size={14} /> Descargar datos del gráfico
            </button>
          </div>
          <details className="fact-table">
            <summary>Ver los {observations.length} valores</summary>
            <div className="fact-table-scroll">
              <table>
                <caption className="sr-only">{unit}</caption>
                <thead>
                  <tr>
                    <th scope="col">{geographic ? "Barrio" : "Mes"}</th>
                    <th scope="col">{first.label}</th>
                    <th scope="col">{second.label}</th>
                  </tr>
                </thead>
                <tbody>
                  {observations.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>{formatValue(row.x)}</td>
                      <td>{formatValue(row.y)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </details>
    </article>
  );
}

function Scatter({
  observations,
  first,
  second,
  unit,
}: {
  observations: Observation[];
  first: string;
  second: string;
  unit: string;
}) {
  const width = 560,
    height = 220;
  const minX = Math.floor(Math.min(0, ...observations.map(({ x }) => x))),
    maxX = Math.ceil(Math.max(0, ...observations.map(({ x }) => x)));
  const minY = Math.floor(Math.min(0, ...observations.map(({ y }) => y))),
    maxY = Math.ceil(Math.max(0, ...observations.map(({ y }) => y)));
  const x = (n: number) =>
    12 + ((n - minX) / (maxX - minX || 1)) * (width - 24);
  const y = (n: number) =>
    height - 12 - ((n - minY) / (maxY - minY || 1)) * (height - 24);
  return (
    <figure className="fact-chart">
      <figcaption>
        {second} · {unit}
      </figcaption>
      <div className="fact-plot">
        <div className="fact-ticks" aria-hidden="true">
          <span>{formatCount(Math.ceil(maxY))}</span>
          <span>{formatCount(Math.floor(minY))}</span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${second} frente a ${first}. La tabla debajo contiene los valores.`}
        >
          <line x1={x(0)} x2={x(0)} y1={0} y2={height} />
          <line x1={0} x2={width} y1={y(0)} y2={y(0)} />
          {observations.map((point) => (
            <circle key={point.label} cx={x(point.x)} cy={y(point.y)} r={4.5}>
              <title>
                {point.label} · {decimal.format(point.x)} /{" "}
                {decimal.format(point.y)}
              </title>
            </circle>
          ))}
        </svg>
      </div>
      <div className="fact-x-range" aria-hidden="true">
        <span>{formatCount(Math.floor(minX))}</span>
        <span>{formatCount(Math.ceil(maxX))}</span>
      </div>
      <p className="fact-x-label">
        {first} · {unit}
      </p>
    </figure>
  );
}
