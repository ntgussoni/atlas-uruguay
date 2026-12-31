/** Satellite images of the country. NASA serves them, and `satelite.json` says which dates cover Uruguay. `scripts/build-satellite.py` writes it. */
export const satellitePath = "/data/satelite.json";
export const satelliteKeys = ["sat-radar", "sat-foto", "sat-agua", "sat-humedad", "sat-vegetacion", "sat-temperatura", "sat-cambios", "sat-luces"] as const;
export type SatelliteKey = typeof satelliteKeys[number];
type Bounds = [number, number, number, number];
export type SatellitePeriod = {
  desde: string; hasta: string;
  /** Dates to draw, from the bottom to the top, and where each one has data. */
  imagenes: [fecha: string, limites: Bounds][];
  /** Percentage of the country with an image. Only for the layers that join several dates. */
  cobertura?: number;
  /** The satellites are still adding images to it. */
  abierto?: boolean;
};
export type SatelliteLayer = { id: SatelliteKey; capa: string; zoom: number; periodos: SatellitePeriod[] };
export type Satellite = { version: number; revisado: string; limites: Bounds; fuente: string; capas: SatelliteLayer[] };

type Color = [number, number, number];
type Scale = { clases: [color: string, texto: string][] } | { rampa: string[]; desde: string; hasta: string };
export type SatelliteInfo = {
  etiqueta: string; lema: string; que: string; limites: string; escala?: Scale;
  satelite: string; metros: number; organismo: string; url: string;
  /** Colors of the source that change on the map. `null` leaves the streets visible. The rest stay as they are. */
  colores?: [Color, Color | null][];
};
const gibs = "https://gibs.earthdata.nasa.gov";
/** The words of each layer. The legends follow the official color tables. */
export const satelliteInfo: Record<SatelliteKey, SatelliteInfo> = {
  "sat-radar": {
    etiqueta: "Radar", lema: "El país visto por radar, aunque esté nublado o sea de noche",
    que: "El satélite NISAR, de la NASA y la agencia espacial de India, manda ondas de radio y mide cómo vuelven. Las nubes no lo tapan. Da una vuelta completa cada 12 días, y cada fecha del mapa junta las pasadas de una vuelta.",
    limites: "Los colores no son los reales y son una guía: cosas distintas pueden verse iguales. Entre una pasada y otra puede cambiar el tono, por el ángulo del satélite o la humedad, sin que haya cambiado el lugar. Las imágenes anteriores al 21 de octubre de 2026 son provisorias.",
    escala: { clases: [["#4fd21e", "Árboles y vegetación alta"], ["#c08a2c", "Ciudades, cultivos o poca vegetación"], ["#26305f", "Agua quieta o suelo liso"]] },
    satelite: "NISAR", metros: 16, organismo: "NASA · ISRO", url: "https://nisar-docs.asf.alaska.edu/worldview/",
  },
  "sat-foto": {
    etiqueta: "Foto satelital", lema: "Cómo se ve el país desde arriba, mes a mes",
    que: "Fotos de los satélites europeos Sentinel-2, corregidas por la NASA. Para cada mes ponemos arriba los días con menos nubes.",
    limites: "Es una combinación de varios días, así que puede haber cortes entre una foto y otra. En los meses nublados quedan nubes.",
    satelite: "Sentinel-2 (HLS)", metros: 30, organismo: "NASA · ESA", url: "https://www.earthdata.nasa.gov/data/projects/hls",
  },
  "sat-agua": {
    etiqueta: "Agua e inundaciones", lema: "Dónde había agua en la superficie",
    que: "Ríos, embalses, tajamares y campos con agua, detectados con el radar de los satélites Sentinel-1, que ve a través de las nubes. Cada fecha junta 12 días y muestra la última pasada de cada lugar.",
    limites: "Una crecida corta puede pasar entre dos pasadas y no verse. El radar puede confundir con agua otras superficies muy lisas, como pistas o suelos secos. No sirve como aviso de inundación.",
    escala: { clases: [["#0b57d0", "Agua"], ["#12a594", "Plantas con agua debajo"]] },
    satelite: "Sentinel-1 (OPERA)", metros: 30, organismo: "NASA · JPL", url: "https://www.jpl.nasa.gov/go/opera/products/dswx-product-suite/",
    colores: [[[0, 0, 255], [11, 87, 208]], [[0, 255, 0], [18, 165, 148]], [[255, 255, 255], null], [[200, 200, 200], null], [[128, 128, 128], null]],
  },
  "sat-humedad": {
    etiqueta: "Humedad del suelo", lema: "Qué tan mojados están los primeros 5 cm de tierra",
    que: "Metros cúbicos de agua por metro cúbico de suelo. La NASA combina lo que mide el satélite SMAP con un modelo del clima.",
    limites: "Cada cuadro mide unos 9 km, así que sirve para comparar zonas del país y no un campo con otro.",
    escala: { rampa: ["#ffa200", "#fffe00", "#068200", "#00feff", "#0012ff", "#000072"], desde: "0 · seco", hasta: "0,6 · muy mojado" },
    satelite: "SMAP", metros: 9000, organismo: "NASA", url: "https://nsidc.org/data/spl4smgp",
  },
  "sat-vegetacion": {
    etiqueta: "Vegetación", lema: "Qué tan verde estuvo el campo cada mes",
    que: "El índice NDVI compara la luz roja y la infrarroja que reflejan las plantas. Cuanto más alto, más hojas verdes. Sirve para ver sequías y cambios de estación.",
    limites: "Es un promedio del mes en cuadros de cerca de 1 km. Un valor bajo también puede ser una cosecha, una ciudad o agua.",
    escala: { rampa: ["#f1ecec", "#b09278", "#a4c63d", "#529800", "#1d7500", "#003c00"], desde: "0 · sin plantas", hasta: "0,9 · muy verde" },
    satelite: "VIIRS NOAA-20", metros: 1000, organismo: "NASA · NOAA", url: "https://www.earthdata.nasa.gov/topics/biosphere/ndvi",
  },
  "sat-temperatura": {
    etiqueta: "Temperatura del suelo", lema: "Cuánto se calienta la superficie de día",
    que: "La temperatura de la superficie durante el día, en promedio de cada mes.",
    limites: "No es la temperatura del aire: al sol, el suelo y los techos se calientan mucho más. Solo cuenta los días sin nubes, en cuadros de cerca de 1 km.",
    escala: { rampa: ["#66ff12", "#b3ff00", "#fffd00", "#ffbe00", "#ff7c00"], desde: "2 °C", hasta: "52 °C" },
    satelite: "VIIRS NOAA-20", metros: 1000, organismo: "NASA · NOAA", url: "https://www.earthdata.nasa.gov/topics/land-surface/land-surface-temperature",
  },
  "sat-cambios": {
    etiqueta: "Cambios en la vegetación", lema: "Dónde se perdió vegetación durante el año",
    que: "Compara cada lugar con cómo era antes y marca dónde hubo una pérdida confirmada: talas, cosechas, incendios, obras o sequía.",
    limites: "No dice la causa. Una tala dentro de una plantación forestal, por ejemplo, es parte normal de su ciclo.",
    escala: { clases: [["#e01b07", "Perdió la mitad o más"], ["#e0a800", "Perdió menos de la mitad"], ["#7b4a9e", "Perdió la mitad o más, ya terminó"], ["#b9a3cc", "Perdió menos, ya terminó"]] },
    satelite: "Landsat y Sentinel-2 (OPERA)", metros: 30, organismo: "NASA · JPL · Universidad de Maryland", url: "https://www.jpl.nasa.gov/go/opera/products/dist-product-suite/",
    // NASA's legend does not explain the two dark grays (51 and 68), so the map leaves them out.
    colores: [[[18, 18, 18], null], [[51, 51, 51], null], [[68, 68, 68], null], [[222, 224, 67], [224, 168, 0]], [[221, 221, 221], [123, 74, 158]], [[119, 119, 119], [185, 163, 204]]],
  },
  "sat-luces": {
    etiqueta: "Luces de noche", lema: "La luz de las ciudades y las rutas",
    que: "La luz que sale de cada lugar de noche, sin el efecto de la Luna. Mostramos el primer día de cada mes.",
    limites: "Donde estaba nublado, la NASA repite la última noche despejada. Cada cuadro mide unos 500 m.",
    escala: { rampa: ["#070707", "#626262", "#a6a6a6", "#ffffff"], desde: "Oscuro", hasta: "Muy iluminado" },
    satelite: "VIIRS NOAA-20", metros: 500, organismo: "NASA · NOAA", url: "https://www.earthdata.nasa.gov/data/projects/black-marble",
  },
};
export const satelliteLabel = (key: SatelliteKey) => satelliteInfo[key].etiqueta;
export const satelliteCredit = "NASA EOSDIS GIBS";
export const isSatellite = (id: string): id is SatelliteKey => satelliteKeys.includes(id as SatelliteKey);

const format = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-UY", { ...options, timeZone: "UTC" });
/** "14 al 25 de diciembre de 2026", or the month or the year when the period is one. */
export function satelliteDate({ desde, hasta }: Pick<SatellitePeriod, "desde" | "hasta">, short = false) {
  const month = short ? "short" : "long";
  if (desde === hasta) return format(hasta, { day: "numeric", month, year: "numeric" });
  if (desde.slice(0, 4) === hasta.slice(0, 4) && desde.endsWith("-01-01") && hasta.endsWith("-12-31")) return hasta.slice(0, 4);
  const next = new Date(`${hasta}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  if (desde.slice(0, 7) === hasta.slice(0, 7)) return desde.endsWith("-01") && next.getUTCDate() === 1 ? format(hasta, { month, year: "numeric" })
    : `${Number(desde.slice(8))} al ${format(hasta, { day: "numeric", month, year: "numeric" })}`;
  return `${format(desde, { day: "numeric", month, ...(desde.slice(0, 4) !== hasta.slice(0, 4) && { year: "numeric" }) })} al ${format(hasta, { day: "numeric", month, year: "numeric" })}`;
}

/** Position of the period that a link names. An open period closes later with another date, so the next one that holds it answers. */
export function periodAt(periods: SatellitePeriod[], date?: string) {
  if (!date) return periods.length - 1;
  const exact = periods.findIndex(({ hasta }) => hasta === date);
  if (exact >= 0) return exact;
  const next = periods.findIndex(({ hasta }) => hasta > date);
  return next < 0 ? periods.length - 1 : next;
}
/** The period of a year before, to compare the same season. Without one, the first. */
export function yearBefore(periods: SatellitePeriod[], index: number) {
  const { hasta } = periods[index], date = `${Number(hasta.slice(0, 4)) - 1}${hasta.slice(4)}`;
  if (periods[0].hasta >= date) return index === 0 ? Math.min(1, periods.length - 1) : 0;
  const found = periodAt(periods, date);
  return found === index ? index - 1 : found;
}

/** Template of the official tiles of one date. */
export const tileTemplate = ({ capa, zoom }: Pick<SatelliteLayer, "capa" | "zoom">, date: string) =>
  `${gibs}/wmts/epsg3857/best/${capa}/default/${date}/GoogleMapsCompatible_Level${zoom}/{z}/{y}/{x}.png`;
/** The whole country in one picture, for whoever cannot join tiles. */
export function pictureUrl({ capa }: Pick<SatelliteLayer, "capa">, date: string, [w, s, e, n]: Bounds) {
  return `${gibs}/wms/epsg4326/best/wms.cgi?${new URLSearchParams({ SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.1.1", SRS: "EPSG:4326", STYLES: "", FORMAT: "image/png", TRANSPARENT: "true",
    BBOX: [w, s, e, n].join(), WIDTH: "1100", HEIGHT: String(Math.round(1100 * (n - s) / (e - w))), LAYERS: capa, TIME: date })}`;
}

const longitude = (x: number, z: number) => x / 2 ** z * 360 - 180;
const latitude = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
/** Addresses of the images that a tile of a period joins, from the bottom to the top. */
export function tileUrls(layer: SatelliteLayer, period: SatellitePeriod, z: number, x: number, y: number) {
  const west = longitude(x, z), east = longitude(x + 1, z), north = latitude(y, z), south = latitude(y + 1, z);
  return period.imagenes.filter(([, [w, s, e, n]]) => w < east && e > west && s < north && n > south)
    .map(([date]) => tileTemplate(layer, date).replace("{z}", String(z)).replace("{y}", String(y)).replace("{x}", String(x)));
}

/** Changes the colors of a tile in place. */
export function recolor(pixels: Uint8ClampedArray, changes: NonNullable<SatelliteInfo["colores"]>) {
  const table = new Map(changes.map(([[r, g, b], to]) => [r << 16 | g << 8 | b, to]));
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const to = table.get(pixels[i] << 16 | pixels[i + 1] << 8 | pixels[i + 2]);
    if (to === null) pixels[i + 3] = 0;
    else if (to) [pixels[i], pixels[i + 1], pixels[i + 2]] = to;
  }
}
