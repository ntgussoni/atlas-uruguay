import { ranked, signed, whole, type Value } from "../components/explorer/format";
import { around, currentPlace, parsePlace, topics, type Topic } from "./explorar";
import { profile } from "./lugares";
import { forestLead } from "./montes";
import { satelliteInfo } from "./satelite";
import { areaOf, countryReading, periodName, reading, type AreaRef, type National, type NationalArea, type Reading } from "./pais";

/** What a place is called on its own, in titles and previews. A town that repeats the name of its department says that it is the town. */
export function placeName(data: National, { division, id }: AreaRef) {
  const area = areaOf(data, { division, id })!;
  // The name of a precinct already says its department.
  if (division === "departamento" || division === "seccional") return area.nombre;
  const department = areaOf(data, { division: "departamento", id: area.departamento })!.nombre;
  return division === "localidad" && area.nombre === department ? `Ciudad de ${area.nombre}` : `${area.nombre}, ${department}`;
}
export const placeKind = (data: National, ref: AreaRef) => ref.division === "departamento" ? "Departamento de Uruguay"
  : ref.division === "barrio" ? "Barrio de Montevideo" : `Localidad de ${areaOf(data, { division: "departamento", id: areaOf(data, ref)!.departamento })!.nombre}`;
const censusYear = (data: National) => data.indicadores.find(({ id }) => id === "poblacion")!.periodos[0].id;
export const residents = (data: National, area: NationalArea) => `${whole.format(area.poblacion)} habitantes en ${censusYear(data)}`;

const groupNames: Record<string, string> = { Seguridad: "seguridad", "Cerca de casa": "servicios cerca de casa", "Vivienda y terrenos": "vivienda",
  Población: "población", "Calles y reclamos": "reclamos de agua", "Transporte y tránsito": "transporte", Campo: "campo" };
const listed = new Intl.ListFormat("es", { type: "conjunction" });
/** Only names the subjects that the place has data of its own for: most towns have no crime reports, for example. */
export function placeDescription(data: National, ref: AreaRef) {
  const known = profile.filter(({ ids }) => ids.some((id) => (reading(data, id, [ref])?.valor ?? null) !== null)).map(({ grupo }) => groupNames[grupo]);
  return `${placeName(data, ref)}: ${residents(data, areaOf(data, ref)!)}. ${known.length ? `Datos de ${listed.format(known)}` : "Datos públicos"}, comparados con el resto del país.`;
}

const facts: [id: string, label: string][] = [
  ["a-pie-escuelas", "a pie hasta una escuela pública (mediana)"], ["a-pie-salud-asse", "a pie hasta un centro de ASSE (mediana)"],
  ["internet", "de los hogares tiene internet"], ["a-pie-espacios-publicos", "a pie hasta un parque o plaza (mediana)"],
];
/** Two values for the share card of a place. */
export const placeFacts = (data: National, ref: AreaRef) => facts.flatMap(([id, label]) => {
  const item = reading(data, id, [ref]);
  return item && item.valor !== null ? [{ value: `${signed(item)} ${id === "internet" ? "%" : "min"}`, label }] : [];
}).slice(0, 2);

const lower = (text: string) => /^(\p{Lu}\p{Lu}|Plan Veredas)/u.test(text) ? text : text[0].toLowerCase() + text.slice(1);
const valueOf = (item: Value) => item.unidad === "año" ? signed(item) : `${signed(item)} ${item.unidad}`;

/** The filters that change what a shared map says. The rest of the address is left out of the preview. */
const shared = ["mapa", "lugar", "area", "padron", "ver", "periodo", "medida"] as const;
/** What someone sees when they open a shared map. Nothing for the plain map or for an address that names nothing known. */
export function sharedView(data: National, params: Record<string, string>) {
  const place = currentPlace(data, parsePlace(params)), topic = topics(data).find(({ id }) => id === place.mapa);
  const refs = around(data, place).filter((ref) => areaOf(data, ref));
  const ref = refs[0], where = ref ? placeName(data, ref) : place.padron ? "" : "Uruguay";
  if (!topic || !where || (!ref && (topic.mvd || !params.mapa))) return;
  // The subjects of Montevideo say nothing about the rest of the country.
  if (topic.mvd && place.lugar !== "MO") return;
  const query = new URLSearchParams(shared.flatMap((key) => params[key] ? [[key, params[key]]] : []));
  const base: { ref?: AreaRef; topic: Topic; query: URLSearchParams; item?: Value; own?: Reading } = { ref, topic, query };
  if (place.padron) return { ...base, title: `Padrón ${place.padron.padron}, ${where}`, description: `Ubicación, superficie y valor catastral del padrón en el mapa de ${where}, con datos oficiales.` };
  if (place.ver === "conexiones") return { ...base, title: `${where}: ómnibus y conexiones`, description: `A dónde llegan los ómnibus desde ${where} y qué lugares conectan, en el mapa de Uruguay.` };
  const title = `${where}: ${lower(topic.etiqueta)}`;
  if (topic.mvd) return { ...base, title, description: `${topic.etiqueta} en el mapa de Montevideo, con datos oficiales y descargas.` };
  if (topic.satelite) return { ...base, title, description: `${satelliteInfo[topic.satelite].lema}. Imágenes de la NASA por fecha, para comparar antes y después.` };
  if (topic.montes) return { ...base, title, description: `${forestLead}. Especie, edad y hectáreas, según el mapa oficial de ${data.montes!.anio}.` };
  const filters = { periodo: params.periodo, medida: params.medida === "total" ? "total" as const : params.medida === "tasa" ? "tasa" as const : undefined };
  const item = ref ? reading(data, topic.id, refs, filters) : countryReading(data, topic.id, filters);
  if (!item || item.valor === null) return { ...base, title, description: `${topic.etiqueta} en el mapa de Uruguay, por departamento, con datos oficiales y descargas.` };
  const own = "area" in item ? item as Reading : undefined;
  // A town without a value of its own shows the one of its department, and the text says so.
  const wider = own && own.area.id !== ref.id ? `En todo ${own.area.nombre}: ` : "";
  const rank = own && ranked(own) && own.division === "departamento" ? `Puesto ${own.puesto} de ${own.de} departamentos, de mayor a menor. ` : "";
  return { ...base, title, item, own, description: `${wider}${valueOf(item)}. ${periodName(item.periodo)}. ${rank}Mirá el mapa.` };
}
