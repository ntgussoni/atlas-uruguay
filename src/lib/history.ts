import {
  aggregate,
  MONTHS,
  periodLabel,
  type Dataset,
  type Layer,
  type Neighborhoods,
} from "./data";

export type HistoryPoint = {
  year: string;
  month: string;
  ordinal: number;
  label: string;
  count: number | null;
  coveredMonths: number;
  partial: boolean;
};

export function reportHistory(
  dataset: Dataset,
  geo: Neighborhoods,
  layer: Layer,
  areaId: string | null,
  granularity: "year" | "month",
  focusYear?: string,
): HistoryPoint[] {
  const settings = { [layer.id]: { enabled: true, weight: 1 } };
  const published = new Set(layer.periods);
  const periods =
    granularity === "month" && focusYear
      ? MONTHS.map(
          (_, index) => `${focusYear}-${String(index + 1).padStart(2, "0")}`,
        )
      : [...published].sort();
  const monthly = periods.map((period) => {
    if (!published.has(period)) return { period, count: null };
    const areas = aggregate(dataset, geo, settings, [period]);
    const counts = areas
      .filter((area) => !areaId || area.id === areaId)
      .map((area) => area.counts[layer.id]);
    const count =
      counts.length && counts.every((value) => value !== null)
        ? counts.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        : null;
    return { period, count };
  });

  if (granularity === "month") {
    return monthly.map(({ period, count }) => {
      const [year, month] = period.split("-");
      return {
        year,
        month,
        ordinal: Number(year) * 12 + Number(month) - 1,
        label: periodLabel([period], year),
        count,
        coveredMonths: Number(count !== null),
        partial: false,
      };
    });
  }

  const byYear = new Map<string, typeof monthly>();
  for (const point of monthly) {
    const year = point.period.slice(0, 4);
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year)!.push(point);
  }
  return [...byYear].map(([year, points]) => {
    const covered = points.filter(({ count }) => count !== null);
    // The map's annual view uses every published month. When a neighborhood
    // is missing observations in one of those months, keep that gap here too.
    const count =
      covered.length === points.length && covered.length
        ? covered.reduce((sum, point) => sum + (point.count ?? 0), 0)
        : null;
    return {
      year,
      month: "all",
      ordinal: Number(year),
      label: periodLabel(
        covered.map(({ period }) => period),
        year,
      ),
      count,
      coveredMonths: covered.length,
      partial: covered.length < 12,
    };
  });
}
