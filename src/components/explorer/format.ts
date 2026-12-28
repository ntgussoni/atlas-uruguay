import type { NationalView, Reading } from "@/lib/pais";

export const whole = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 });
export const decimal = new Intl.NumberFormat("es-UY", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Rates, shares and minutes keep one decimal. Counts have none, a year has no thousands mark, and walks are cut at two hours. */
export function formatter({ decimales, unidad }: Pick<NationalView, "decimales" | "unidad">) {
  return (value: number | null) => value === null ? "Sin dato" : unidad === "año" ? String(value)
    : unidad === "minutos a pie" && value >= 120 ? "120 o más" : (decimales ? decimal : whole).format(value);
}

/** A value of a place, or of the whole country, which has no rank. */
export type Value = Omit<Reading, "area" | "division" | "de" | "puesto"> & Partial<Pick<Reading, "area" | "division" | "de" | "puesto">>;
/** A rank of a year of construction says nothing. */
export const ranked = (item: Value) => !!item.puesto && item.de! > 1 && item.indicador.id !== "anio-construccion";
/** The name already says what is counted, so a list only needs the base of a rate. */
export const unit = (item: Value) => item.indicador.id === "anio-construccion" ? "" : item.unidad.startsWith("%") ? "%"
  : item.unidad === "minutos a pie" ? "min a pie" : item.medida === "tasa" ? `cada ${whole.format(item.indicador.por!)} hab.` : item.unidad;
export const signed = (item: Value) => `${item.indicador.id === "cambio-poblacion" && (item.valor ?? 0) > 0 ? "+" : ""}${formatter(item)(item.valor)}`;
