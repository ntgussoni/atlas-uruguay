import type { NationalView } from "@/lib/pais";

export const whole = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 });
export const decimal = new Intl.NumberFormat("es-UY", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Rates, shares and minutes keep one decimal. Counts have none, a year has no thousands mark, and walks are cut at two hours. */
export function formatter({ decimales, unidad }: Pick<NationalView, "decimales" | "unidad">) {
  return (value: number | null) => value === null ? "Sin dato" : unidad === "año" ? String(value)
    : unidad === "minutos a pie" && value >= 120 ? "120 o más" : (decimales ? decimal : whole).format(value);
}
