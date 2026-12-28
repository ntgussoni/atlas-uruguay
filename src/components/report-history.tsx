"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import {
  formatCount,
  type Dataset,
  type Layer,
  type Neighborhoods,
} from "@/lib/data";
import { reportHistory, type HistoryPoint } from "@/lib/history";
import { residentPopulation, type Census } from "@/lib/population";
import Modal from "./modal";

const WIDTH = 600;
const HEIGHT = 170;
const INSET = 7;
const rateFormat = new Intl.NumberFormat("es-UY", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});
const formatRate = (value: number) =>
  value > 0 && value < 0.01 ? "<0,01" : rateFormat.format(value);
type PlotPoint = HistoryPoint & { value: number | null };

type Props = {
  dataset: Dataset;
  geo: Neighborhoods;
  census: Census;
  activeLayers: Layer[];
  initialArea: string | null;
  initialYear: string;
  initialMonth: string;
  onClose: () => void;
  onView: (layerId: string, areaId: string | null, point: HistoryPoint) => void;
};

export default function ReportHistory({
  dataset,
  geo,
  census,
  activeLayers,
  initialArea,
  initialYear,
  initialMonth,
  onClose,
  onView,
}: Props) {
  const currentYear = new Intl.DateTimeFormat("es-UY", {
    year: "numeric",
    timeZone: "America/Montevideo",
  }).format(new Date());
  const [layerId, setLayerId] = useState(
    activeLayers[0]?.id ?? dataset.layers[0].id,
  );
  const [areaId, setAreaId] = useState(initialArea ?? "");
  const [step, setStep] = useState<"year" | "month">("month");
  const [focusYear, setFocusYear] = useState(
    initialMonth === "all" ? currentYear : initialYear,
  );
  const [selection, setSelection] = useState(
    initialMonth === "all" ? null : `${initialYear}-${initialMonth}`,
  );
  const [rate, setRate] = useState(false);
  const layer = dataset.layers.find((item) => item.id === layerId)!;
  const canShowRate = layer.sourceId === "crime";
  const useRate = canShowRate && rate;
  const points = useMemo(
    () => reportHistory(dataset, geo, layer, areaId || null, step, focusYear),
    [dataset, geo, layer, areaId, step, focusYear],
  );
  const years = [
    ...new Set([
      currentYear,
      ...layer.periods.map((period) => period.slice(0, 4)),
    ]),
  ]
    .sort()
    .reverse();
  const neighborhoods = useMemo(
    () =>
      geo.features
        .map(({ properties }) => properties)
        .sort((a, b) => a.name.localeCompare(b.name, "es-UY")),
    [geo],
  );
  const areasInView = areaId ? [areaId] : neighborhoods.map((area) => area.id);
  const categories = useMemo(() => {
    const byCategory = new Map<string, Layer[]>();
    const active = new Set(activeLayers.map((item) => item.id));
    for (const item of dataset.layers) {
      if (active.has(item.id)) continue;
      const category = item.category ?? "Capas importadas";
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category)!.push(item);
    }
    return [...byCategory].sort(([a], [b]) => a.localeCompare(b, "es-UY"));
  }, [dataset.layers, activeLayers]);
  const plotted = points.map((point) => {
    const population = useRate
      ? residentPopulation(Number(point.year), areasInView, census.byYear)
      : null;
    const value = useRate
      ? population && point.count !== null
        ? (point.count * 1000) / population.residents
        : null
      : point.count;
    return { ...point, value, population };
  });
  const keyOf = (point: HistoryPoint) => `${point.year}-${point.month}`;
  const selectedIndex = plotted.findIndex(
    (point) => keyOf(point) === selection,
  );
  const latest = plotted.findLastIndex((point) => point.value !== null);
  const index = selectedIndex >= 0 ? selectedIndex : Math.max(0, latest);
  const chosen = plotted[index];
  const unit = useRate ? "por 1.000 hab." : layer.unit;
  const formatValue = useRate ? formatRate : formatCount;
  const covered = plotted.filter((point) => point.value !== null).length;

  function select(index: number) {
    const point = plotted[index];
    if (point) setSelection(keyOf(point));
  }

  return (
    <Modal title="Histórico" onClose={onClose}>
      <div className="history-filters">
        <label>
          Capa
          <select
            value={layerId}
            onChange={(event) => {
              const next = dataset.layers.find(
                (item) => item.id === event.target.value,
              )!;
              setLayerId(next.id);
              setSelection(null);
              if (
                focusYear !== currentYear &&
                !next.periods.some((period) =>
                  period.startsWith(`${focusYear}-`),
                )
              )
                setFocusYear(currentYear);
            }}
          >
            {activeLayers.length > 0 && (
              <optgroup label="En el mapa">
                {activeLayers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            )}
            {categories.map(([category, items]) => (
              <optgroup key={category} label={category}>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Barrio
          <select
            value={areaId}
            onChange={(event) => setAreaId(event.target.value)}
          >
            <option value="">Todos los barrios del mapa</option>
            {neighborhoods.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="history-options">
        <div
          className="history-step"
          role="group"
          aria-label="Agrupación del histórico"
        >
          <button
            aria-pressed={step === "month"}
            onClick={() => {
              setStep("month");
              setSelection(null);
            }}
          >
            Por mes
          </button>
          <button
            aria-pressed={step === "year"}
            onClick={() => {
              setStep("year");
              setSelection(`${focusYear}-all`);
            }}
          >
            Por año
          </button>
        </div>
        {step === "month" && (
          <label className="history-year">
            <span className="sr-only">Año del histórico</span>
            <select
              value={focusYear}
              onChange={(event) => {
                setFocusYear(event.target.value);
                setSelection(null);
              }}
            >
              {years.map((year) => (
                <option value={year} key={year}>
                  {year === currentYear ? `${year} · actual` : year}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="history-summary">
        <div aria-live="polite">
          <span>{chosen?.label ?? "Sin fechas disponibles"}</span>
          <strong>
            {chosen?.value == null ? (
              "Sin datos"
            ) : (
              <>
                {formatValue(chosen.value)} <small>{unit}</small>
              </>
            )}
          </strong>
          {chosen?.partial && chosen.count !== null && (
            <span className="history-partial">
              {chosen.coveredMonths} de 12 meses
            </span>
          )}
          {useRate && chosen?.population && chosen.count !== null && (
            <span>
              {formatCount(chosen.count)} denuncias ·{" "}
              {formatCount(Math.round(chosen.population.residents))} habitantes
              <br />
              {chosen.population.basis}
            </span>
          )}
        </div>
        {canShowRate && (
          <div
            className="history-step history-metric"
            role="group"
            aria-label="Unidad del histórico"
          >
            <button aria-pressed={!useRate} onClick={() => setRate(false)}>
              Total
            </button>
            <button aria-pressed={useRate} onClick={() => setRate(true)}>
              Por 1.000 hab.
            </button>
          </div>
        )}
      </div>
      {plotted.length > 0 && (
        <Timeline
          points={plotted}
          index={index}
          unit={unit}
          formatValue={formatValue}
          onSelect={select}
        />
      )}
      <p className="history-note">
        {step === "month"
          ? `${covered} de 12 meses con datos. Los meses sin publicar aparecen vacíos.`
          : "Los círculos vacíos identifican años con menos de 12 meses de datos."}
      </p>
      {useRate && (
        <details className="history-table">
          <summary>Cómo se calcula la tasa estimada</summary>
          <p className="history-note">
            Dividimos las denuncias del período por la población del barrio y
            multiplicamos por 1.000. Usamos una población por año, interpolada
            entre los censos 2011 y 2023. Para años posteriores usamos la
            población del Censo 2023 como referencia fija. El Censo 2023 usa
            ponderaciones que el Censo 2011 no aplicó. La tasa refleja denuncias
            registradas en el barrio, incluidas las de personas que no residen
            allí.
          </p>
          <div className="census-links">
            {census.sources.map((source) => (
              <a
                key={source.year}
                href={source.url}
                target="_blank"
                rel="noreferrer"
              >
                Censo {source.year} <ExternalLink size={12} />
              </a>
            ))}
            <a href={census.methodologyUrl} target="_blank" rel="noreferrer">
              Metodología del INE <ExternalLink size={12} />
            </a>
          </div>
        </details>
      )}
      {chosen && (
        <div className="history-actions">
          <button
            className="panel-done"
            disabled={chosen.value === null}
            onClick={() => onView(layerId, areaId || null, chosen)}
          >
            Ver en el mapa <ArrowUpRight size={15} />
          </button>
          <span>
            {useRate
              ? "El mapa muestra el volumen de denuncias."
              : "Aplica esta capa, barrio y período."}
          </span>
        </div>
      )}
      <details className="history-table">
        <summary>Ver datos en tabla</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Período</th>
              <th scope="col">{useRate ? "Tasa por 1.000 hab." : unit}</th>
            </tr>
          </thead>
          <tbody>
            {plotted.map((point) => (
              <tr key={point.ordinal}>
                <td>
                  {point.label}
                  {point.partial && ` (${point.coveredMonths}/12 meses)`}
                </td>
                <td>
                  {point.value === null
                    ? "Sin datos"
                    : formatValue(point.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Modal>
  );
}

function Timeline({
  points,
  index,
  unit,
  formatValue,
  onSelect,
}: {
  points: PlotPoint[];
  index: number;
  unit: string;
  formatValue: (value: number) => string;
  onSelect: (index: number) => void;
}) {
  const first = points[0].ordinal;
  const span = points.at(-1)!.ordinal - first;
  const high = Math.max(...points.map((point) => point.value ?? 0));
  const unitStep = 10 ** Math.floor(Math.log10(high || 1));
  const ceiling = Math.max(2, Math.ceil(high / unitStep)) * unitStep;
  const x = (ordinal: number) =>
    span ? INSET + ((ordinal - first) / span) * (WIDTH - INSET * 2) : WIDTH / 2;
  const y = (count: number) =>
    HEIGHT - INSET - (count / ceiling) * (HEIGHT - INSET * 2);
  const active = points[index];
  const line = points
    .map((point, i) => {
      if (point.value === null || point.partial) return "";
      const previous = points[i - 1];
      const connects =
        previous &&
        previous.value !== null &&
        !previous.partial &&
        previous.ordinal + 1 === point.ordinal;
      return `${connects ? "L" : "M"}${x(point.ordinal)},${y(point.value)}`;
    })
    .join(" ");
  const compact = new Intl.NumberFormat("es-UY", {
    notation: "compact",
    maximumFractionDigits: 3,
  });
  return (
    <div className="history-chart">
      <div className="history-plot">
        <div className="history-scale" aria-hidden="true">
          <span>{compact.format(ceiling)}</span>
          <span>{compact.format(ceiling / 2)}</span>
          <span>0</span>
        </div>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const click = ((event.clientX - box.left) / box.width) * WIDTH;
            let nearest = 0;
            for (let i = 1; i < points.length; i++) {
              if (
                Math.abs(x(points[i].ordinal) - click) <
                Math.abs(x(points[nearest].ordinal) - click)
              )
                nearest = i;
            }
            onSelect(nearest);
          }}
        >
          {[0, ceiling / 2, ceiling].map((tick) => (
            <line
              key={tick}
              x1={0}
              x2={WIDTH}
              y1={y(tick)}
              y2={y(tick)}
              className="history-grid"
            />
          ))}
          <line
            x1={x(active.ordinal)}
            x2={x(active.ordinal)}
            y1={0}
            y2={HEIGHT}
            className="history-cursor"
          />
          <path
            d={line}
            className="history-line"
            vectorEffect="non-scaling-stroke"
          />
          {points.map(
            (point, i) =>
              point.value !== null &&
              (points.length <= 30 || i === index || point.partial) && (
                <circle
                  key={point.ordinal}
                  cx={x(point.ordinal)}
                  cy={y(point.value)}
                  r={i === index ? 5 : 3.5}
                  className={
                    point.partial ? "history-dot partial" : "history-dot"
                  }
                />
              ),
          )}
        </svg>
      </div>
      <div className="history-axis" aria-hidden="true">
        <span>
          {points[0].month === "all" ? points[0].year : points[0].label}
        </span>
        {points.length > 1 && (
          <span>
            {points.at(-1)!.month === "all"
              ? points.at(-1)!.year
              : points.at(-1)!.label}
          </span>
        )}
      </div>
      {points.length > 1 && (
        <label className="history-scrubber">
          <span className="sr-only">Elegir período del histórico</span>
          <input
            type="range"
            min={0}
            max={points.length - 1}
            value={index}
            aria-valuetext={`${active.label}, ${active.value === null ? "sin datos" : `${formatValue(active.value)} ${unit}`}`}
            onChange={(event) => onSelect(Number(event.target.value))}
          />
        </label>
      )}
    </div>
  );
}
