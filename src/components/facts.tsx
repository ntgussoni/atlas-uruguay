"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronDown,
  Download,
  ExternalLink,
  TrendingUp,
} from "lucide-react";
import { formatCount, MONTHS } from "@/lib/data";

type Source = {
  name: string;
  url: string;
  observedFrom: string;
  observedThrough: string;
  diagnostics: Record<string, number>;
};
type Metric = {
  id: string;
  label: string;
  source: string;
  filters: Record<string, string>;
};
type Comparison = {
  id: string;
  category: string;
  question: string;
  note: string;
  layers: [Metric, Metric];
  cross: {
    rho: number | null;
    rawRho: number | null;
    periods: string[];
    counts: [string, number, number, number][];
  };
  monthly: {
    periods: string[];
    series: Record<
      string,
      { rho: number | null; counts: [number, number, number, number][] }
    >;
  };
};
type Release = {
  methodVersion: number;
  dataUpdatedAt: string;
  sources: Record<string, Source>;
  neighborhoods: Record<string, string>;
  boundaries: string;
  census: string;
  inputs: { file: string; sha256: string }[];
  comparisons: Comparison[];
};
type Observation = {
  label: string;
  x: number;
  y: number;
  raw: (string | number)[];
};

const decimal = new Intl.NumberFormat("es-UY", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});
const dates = new Intl.DateTimeFormat("es-UY", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Montevideo",
});
const period = (month: string) =>
  `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const correlation = (rho: number | null) =>
  rho === null ? "No calculable" : decimal.format(rho);

export default function Facts() {
  const [data, setData] = useState<Release | null>(null);
  const [error, setError] = useState(false);
  const [scope, setScope] = useState("general");
  useEffect(() => {
    const controller = new AbortController();
    const requested = new URLSearchParams(location.search).get("barrio");
    fetch("/data/facts.json", { signal: controller.signal })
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
        setData(release);
      })
      .catch((reason) => {
        if (reason.name !== "AbortError") setError(true);
      });
    return () => controller.abort();
  }, []);

  function changeScope(value: string) {
    setScope(value);
    const url = new URL(location.href);
    if (value === "general") url.searchParams.delete("barrio");
    else url.searchParams.set("barrio", value);
    window.history.replaceState(null, "", url);
  }

  const scopeName =
    scope === "general"
      ? "Montevideo · 62 barrios"
      : scope === "comparar"
        ? "Comparación entre barrios"
        : data?.neighborhoods[scope];
  return (
    <div className="facts-shell">
      <header className="facts-header">
        <Link
          className="facts-map-link"
          href={
            scopeName && scope !== "general" && scope !== "comparar"
              ? `/?area=${scope}`
              : "/"
          }
        >
          <ArrowLeft size={17} /> Mapa
        </Link>
        <span>Atlas Uruguay</span>
        <strong aria-current="page">Hechos</strong>
      </header>
      <main className="facts-main">
        <div className="facts-intro">
          <span className="facts-symbol">
            <TrendingUp size={21} />
          </span>
          <h1>Hechos</h1>
          <p>
            Explorá qué registros tienden a moverse juntos en Montevideo. Cada
            comparación incluye el período, las fuentes y los datos para repetir
            el cálculo.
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
            <section
              className="facts-scope"
              aria-label="Alcance de las comparaciones"
            >
              <label>
                <span>Área de análisis</span>
                <select
                  value={scope}
                  onChange={(event) => changeScope(event.target.value)}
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
                <strong>{scopeName}</strong>
                <p>
                  {scope === "comparar"
                    ? "Cada punto es un barrio. Comparamos los mismos doce meses y mostramos tasas y totales."
                    : "Cada punto es un mes. Comparamos cuánto cambió cada registro frente al mismo mes del año anterior."}
                </p>
              </div>
            </section>
            <div className="facts-list">
              {data.comparisons.map((item) => (
                <FactCard
                  key={`${scope}-${item.id}`}
                  item={item}
                  release={data}
                  scope={scope}
                />
              ))}
            </div>
            <details className="facts-method" id="metodologia">
              <summary>Metodología, actualización y archivos</summary>
              <p>
                Comparamos pares definidos de antemano y publicamos todos los
                resultados. El coeficiente de Spearman va de −1 a 1 y mide si el
                orden de los valores tiende a coincidir. Las asociaciones son
                descriptivas y pueden deberse a factores comunes. Los reclamos
                miden uso del canal de reporte, además de problemas observados.
              </p>
              <p>
                En el tiempo usamos hasta 36 meses con cobertura en ambas
                fuentes y en el mismo mes del año anterior. Entre barrios usamos
                los últimos 12 meses comunes y la población de referencia del
                Censo 2023. Las tasas de ambos ejes comparten denominador, por
                lo que también mostramos la asociación con los totales. No
                calculamos el coeficiente con menos de 12 meses, menos de 20
                barrios o si alguno de los indicadores es constante.
              </p>
              <p>
                Datos procesados el {dates.format(new Date(data.dataUpdatedAt))}
                . Cada nueva publicación puede cambiar los períodos y
                resultados. Los cálculos usan los reclamos registrados con
                cualquier estado y los delitos asignados a un barrio.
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
                <a href="/data/facts.json" download>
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
            </details>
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
  const [first, second] = item.layers;
  const geographic = scope === "comparar";
  const series = item.monthly.series[scope];
  const { rho, periods } = geographic
    ? item.cross
    : { rho: series.rho, periods: item.monthly.periods };
  const observations: Observation[] = geographic
    ? item.cross.counts.map(([id, pop, a, b]) => ({
        label: release.neighborhoods[id],
        x: (a * 1000) / pop,
        y: (b * 1000) / pop,
        raw: [id, pop, a, b],
      }))
    : series.counts.map(([a, a0, b, b0], i) => ({
        label: period(periods[i]),
        x: a - a0,
        y: b - b0,
        raw: [periods[i], a, a0, b, b0],
      }));
  const formatValue = geographic
    ? (n: number) => decimal.format(n)
    : (n: number) => (n > 0 ? `+${formatCount(n)}` : formatCount(n));
  const unit = geographic
    ? "registros por 1.000 hab."
    : "cambio interanual de registros";
  const outcome =
    rho === null
      ? "Datos insuficientes o sin variación"
      : Math.abs(rho) < 0.2
        ? "Asociación cercana a cero"
        : rho > 0
          ? "Asociación positiva"
          : "Asociación negativa";
  const sourceIds = [...new Set(item.layers.map((item) => item.source))];

  function downloadCsv() {
    const columns = geographic
      ? [
          "barrio",
          "barrio_id",
          "poblacion_censo_2023",
          `${first.id}_total`,
          `${second.id}_total`,
          `${first.id}_por_1000`,
          `${second.id}_por_1000`,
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
      columns,
      ...observations.map((observation) => [
        observation.label,
        ...observation.raw,
        observation.x,
        observation.y,
      ]),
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
    link.download = `atlas-hechos-${item.id}-${scope}.csv`;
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
            {period(periods[0])} a {period(periods.at(-1)!)} ·{" "}
            {observations.length} {geographic ? "barrios" : "meses"}
          </p>
        </div>
        <div className="fact-result">
          <span>{outcome}</span>
          <strong>{correlation(rho)}</strong>
          <small>
            Spearman {geographic ? "· tasas" : "· cambios mensuales"}
          </small>
        </div>
      </div>
      {geographic && (
        <p className="fact-sensitivity">
          Con los totales por barrio:{" "}
          <strong>{correlation(item.cross.rawRho)}</strong>
          {rho !== null &&
          item.cross.rawRho !== null &&
          Math.abs(rho - item.cross.rawRho) >= 0.25
            ? " · La lectura cambia al ajustar por población."
            : ""}
        </p>
      )}
      <details className="fact-evidence">
        <summary>
          Ver gráfico y datos <ChevronDown size={15} />
        </summary>
        <div className="fact-evidence-body">
          <Scatter
            observations={observations}
            first={first.label}
            second={second.label}
            unit={unit}
          />
          <p className="fact-note">{item.note}</p>
          <div className="facts-links">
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
