/** The official map of planted forests, stand by stand. `pipelines/atlas_data/stands.py` writes both files. */
export const forestPath = "/data/pais/montes.json";
export const forestTopic = "montes-plantados";
export const forestKinds = ["eucalipto", "pino", "otras", "joven", "abrigo"] as const;
export type ForestKind = typeof forestKinds[number];
type Areas = Record<ForestKind, number>;
export type Forests = {
  anio: string; archivo: string; montes: number; hectareas: number; tipos: Areas;
  departamentos: { id: string; hectareas: number; montes: number; tipos: Areas }[];
  especies: { nombre: string; tipo: ForestKind; hectareas: number }[];
};
/** What the tiles say about one stand. From far away they only have its kind. */
export type Stand = { tipo: ForestKind; especie?: string; edad?: string; ha?: number };
export const forestInfo: Record<ForestKind, { nombre: string; color: string }> = {
  eucalipto: { nombre: "Eucaliptos", color: "#ffb000" },
  pino: { nombre: "Pinos", color: "#ff5fa2" },
  otras: { nombre: "Sauces, álamos y mezclas", color: "#7be0ff" },
  joven: { nombre: "Cosechados o recién plantados", color: "#ffffff" },
  abrigo: { nombre: "Montes de abrigo y cortinas", color: "#b69cff" },
};
export const forestLead = "El contorno de cada monte plantado, sobre la foto satelital";
const decimal = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 1 });
/** One line about a stand, for the pointer. */
export const standText = ({ tipo, especie, edad, ha }: Stand) => ({
  title: especie ?? forestInfo[tipo].nombre,
  detail: [ha !== undefined && `${decimal.format(ha)} ha`, edad].filter(Boolean).join(" · ") || "Acercate para ver cada monte",
});
/** The hectares of a department, or of the whole country. */
export const forestsOf = (data: Forests, department: string | null) => data.departamentos.find(({ id }) => id === department) ?? data;
