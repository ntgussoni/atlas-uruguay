import type { CardMap } from "./og-map";

/** Pages with a share card of their own. The rest use the one of the site. */
export const ogPages = {
  lugares: { eyebrow: "Lugares", title: "Tu lugar, en datos", subtitle: "Los 19 departamentos, sus localidades y los barrios de Montevideo.", division: "departamento" },
  accion: { eyebrow: "Atlas Acción", title: "Dónde falta algo en Uruguay", subtitle: "Escuelas, liceos y salud que quedan lejos, y cañerías que se rompen todos los meses.", division: "departamento" },
  cargadores: { eyebrow: "Autos eléctricos", title: "¿Qué cargador está libre?", subtitle: "Los cargadores de todo el país, con su estado según UTE y cómo llegar.", division: "departamento" },
  fuentes: { eyebrow: "Fuentes y MCP", title: "De dónde sale cada dato", subtitle: "Fuentes oficiales, descargas y una conexión para consultarlas con IA.", division: "departamento" },
  barrios: { eyebrow: "Montevideo", title: "Tu barrio, en datos", subtitle: "Seguridad, servicios, transporte y población de los 62 barrios, mes a mes.", division: "barrio" },
} satisfies Record<string, { eyebrow: string; title: string; subtitle: string; division: CardMap["division"] }>;
export type OgPage = keyof typeof ogPages;
export const pageCard = (page: OgPage) => ({ url: `/og/paginas/${page}`, alt: `${ogPages[page].title}, en Atlas Uruguay` });
