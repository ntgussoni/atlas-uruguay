/** Residents of each neighborhood in the last two censuses, from `/data/population.json`. */
export type Census = {
  sources: { year: number; url: string }[];
  methodologyUrl: string;
  byYear: Record<string, Record<string, number>>;
};

export function residentPopulation(
  year: number,
  neighborhoodIds: string[],
  byYear: Census["byYear"],
) {
  if (!Number.isInteger(year) || year < 2011 || !neighborhoodIds.length)
    return null;

  const first = byYear[2011];
  const last = byYear[2023];
  const share = Math.min(1, (year - 2011) / (2023 - 2011));
  let residents = 0;
  for (const id of neighborhoodIds) {
    if (!Object.hasOwn(first, id) || !Object.hasOwn(last, id)) return null;
    residents += first[id] + (last[id] - first[id]) * share;
  }
  if (residents <= 0) return null;
  const basis =
    year === 2011
      ? "Censo 2011"
      : year === 2023
        ? "Censo 2023 · ponderado"
        : year > 2023
          ? "Base fija del Censo 2023"
          : "Estimación entre los censos 2011 y 2023";
  return { residents, basis };
}
