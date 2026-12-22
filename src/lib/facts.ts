export const decimal = new Intl.NumberFormat("es-UY", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

export const correlation = (rho: number | null) =>
  rho === null ? "No calculable" : decimal.format(rho);
export const signedCorrelation = (rho: number) =>
  `${rho >= 0.005 ? "+" : ""}${correlation(rho)}`;

export function describeStrength(rho: number) {
  const magnitude = Math.abs(rho);
  if (magnitude < 0.2) return "Casi sin tendencia";
  const strength =
    magnitude < 0.5 ? "Leve" : magnitude < 0.8 ? "Moderada" : "Marcada";
  return `${strength} · ${rho > 0 ? "mismo sentido" : "sentido opuesto"}`;
}
