"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  formatCount,
  type Dataset,
  type Layer,
  type Neighborhoods,
} from "@/lib/data";
import { reportHistory, type HistoryPoint } from "@/lib/history";
import Modal from "./modal";

const WIDTH = 600;
const HEIGHT = 170;
const INSET = 7;

type Props = {
  dataset: Dataset;
  geo: Neighborhoods;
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
  activeLayers,
  initialArea,
  initialYear,
  initialMonth,
  onClose,
  onView,
}: Props) {
  const [layerId, setLayerId] = useState(
    activeLayers[0]?.id ?? dataset.layers[0].id,
  );
  const [areaId, setAreaId] = useState(initialArea ?? "");
  const [step, setStep] = useState<"year" | "month">(
    initialMonth === "all" ? "year" : "month",
  );
  const [period, setPeriod] = useState({
    year: initialYear,
    month: initialMonth,
  });
  const layer = dataset.layers.find((item) => item.id === layerId)!;
  const points = useMemo(
    () => reportHistory(dataset, geo, layer, areaId || null, step),
    [dataset, geo, layer, areaId, step],
  );
  const neighborhoods = useMemo(
    () =>
      geo.features
        .map(({ properties }) => properties)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [geo],
  );
  const categories = useMemo(() => {
    const byCategory = new Map<string, Layer[]>();
    for (const item of dataset.layers) {
      if (activeLayers.some((active) => active.id === item.id)) continue;
      const category = item.category ?? "Your uploads";
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category)!.push(item);
    }
    return [...byCategory].sort(([a], [b]) => a.localeCompare(b));
  }, [dataset.layers, activeLayers]);
  const preferred = points.findIndex(
    (point) =>
      point.year === period.year &&
      (step === "year" || point.month === period.month),
  );
  const sameYear = points.findIndex((point) => point.year === period.year);
  const index =
    preferred >= 0
      ? preferred
      : sameYear >= 0
        ? sameYear
        : Math.max(0, points.length - 1);
  const chosen = points[index];
  const unit = layer.sourceId === "local" ? layer.unit : "reports";

  function select(index: number) {
    const point = points[index];
    if (point) setPeriod({ year: point.year, month: point.month });
  }

  return (
    <Modal title="Report history" onClose={onClose}>
      <div className="history-filters">
        <label>
          Report layer
          <select
            value={layerId}
            onChange={(event) => setLayerId(event.target.value)}
          >
            {activeLayers.length > 0 && (
              <optgroup label="On the map">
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
          Area
          <select
            value={areaId}
            onChange={(event) => setAreaId(event.target.value)}
          >
            <option value="">All mapped neighborhoods</option>
            {neighborhoods.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="history-summary">
        <div aria-live="polite">
          <span>{chosen?.label ?? "No observed dates"}</span>
          <strong>
            {chosen?.count == null ? (
              "No data"
            ) : (
              <>
                {formatCount(chosen.count)} <small>{unit}</small>
              </>
            )}
          </strong>
          {chosen?.partial && chosen.count !== null && (
            <span className="history-partial">
              {chosen.coveredMonths} of 12 months
            </span>
          )}
        </div>
        <div
          className="history-step"
          role="group"
          aria-label="Timeline resolution"
        >
          <button
            aria-pressed={step === "year"}
            onClick={() => setStep("year")}
          >
            Year
          </button>
          <button
            aria-pressed={step === "month"}
            onClick={() => setStep("month")}
          >
            Month
          </button>
        </div>
      </div>
      {points.length > 0 && (
        <Timeline points={points} index={index} unit={unit} onSelect={select} />
      )}
      <p className="history-note">
        Shows recorded {unit}. Population and reporting practices can change
        over time.
        {step === "year" &&
          " Hollow markers show years with fewer than 12 covered months."}
      </p>
      {chosen && (
        <div className="history-actions">
          <button
            className="panel-done"
            disabled={chosen.count === null}
            onClick={() => onView(layerId, areaId || null, chosen)}
          >
            Show on map <ArrowUpRight size={15} />
          </button>
          <span>Applies this layer, area and period.</span>
        </div>
      )}
      <details className="history-table">
        <summary>View timeline as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.ordinal}>
                <td>
                  {point.label}
                  {point.partial && ` (${point.coveredMonths}/12 months)`}
                </td>
                <td>
                  {point.count === null ? "No data" : formatCount(point.count)}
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
  onSelect,
}: {
  points: HistoryPoint[];
  index: number;
  unit: string;
  onSelect: (index: number) => void;
}) {
  const first = points[0].ordinal;
  const span = points.at(-1)!.ordinal - first;
  const high = Math.max(...points.map((point) => point.count ?? 0));
  const unitStep = Math.pow(10, Math.floor(Math.log10(Math.max(high, 1))));
  const ceiling = Math.max(2, Math.ceil(high / unitStep)) * unitStep;
  const x = (ordinal: number) =>
    span ? INSET + ((ordinal - first) / span) * (WIDTH - INSET * 2) : WIDTH / 2;
  const y = (count: number) =>
    HEIGHT - INSET - (count / ceiling) * (HEIGHT - INSET * 2);
  const active = points[index];
  const line = points
    .map((point, i) => {
      if (point.count === null || point.partial) return "";
      const previous = points[i - 1];
      const connects =
        previous &&
        previous.count !== null &&
        !previous.partial &&
        previous.ordinal + 1 === point.ordinal;
      return `${connects ? "L" : "M"}${x(point.ordinal)},${y(point.count)}`;
    })
    .join(" ");
  const compact = new Intl.NumberFormat("en", { notation: "compact" });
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
              point.count !== null &&
              (points.length <= 30 || i === index || point.partial) && (
                <circle
                  key={point.ordinal}
                  cx={x(point.ordinal)}
                  cy={y(point.count)}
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
          <span className="sr-only">Select timeline period</span>
          <input
            type="range"
            min={0}
            max={points.length - 1}
            value={index}
            aria-valuetext={`${active.label}, ${active.count === null ? "no data" : `${formatCount(active.count)} ${unit}`}`}
            onChange={(event) => onSelect(Number(event.target.value))}
          />
        </label>
      )}
    </div>
  );
}
