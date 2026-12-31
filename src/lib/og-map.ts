import { neighborhoodNoData, ramp, rampOf } from "./map-colors";
import { classOf, shapesPath, type AreaRef, type NationalShapes, type NationalView } from "./pais";
import { readPublicData } from "./public-data";

/** The two maps that a share card can draw: the departments of the country, or the neighborhoods of Montevideo. */
export type CardMap = {
  division: "departamento" | "barrio";
  /** Colors by value. Without it, every area is pale and the selected one stands out. */
  view?: NationalView;
  /** Color of each area, for the maps with classes of their own. */
  colors?: Record<string, string>;
  selected?: string;
  /** A town, too small to have a visible outline. */
  point?: [number, number];
};
const box = { width: 500, height: 520 }, margin = 8;
export const mapSize = box;

type Drawing = { areas: { id: string; d: string }[]; project: (point: number[]) => [number, number] };
/** Kept for as long as the outlines come from the same edition. */
const drawings = new WeakMap<NationalShapes, Drawing>();
export async function drawing(division: CardMap["division"]): Promise<Drawing> {
  const outlines = await readPublicData<NationalShapes>(shapesPath(division));
  const known = drawings.get(outlines);
  if (known) return known;
  const shapes = outlines.features.map(({ properties, geometry }) => ({ id: properties.id, rings: geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat() }));
  // A cylindrical projection true at the latitude of the map is enough for a drawing this size.
  const lat = shapes[0].rings[0][0][1], flat = ([x, y]: number[]) => [x * Math.cos(lat * Math.PI / 180), -y];
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { rings } of shapes) for (const ring of rings) for (const point of ring) {
    const [x, y] = flat(point);
    west = Math.min(west, x); east = Math.max(east, x); north = Math.min(north, y); south = Math.max(south, y);
  }
  const scale = Math.min((box.width - 2 * margin) / (east - west), (box.height - 2 * margin) / (south - north));
  const left = (box.width - (east - west) * scale) / 2, top = (box.height - (south - north) * scale) / 2;
  const project = (point: number[]): [number, number] => { const [x, y] = flat(point); return [left + (x - west) * scale, top + (y - north) * scale]; };
  const line = (ring: number[][]) => {
    const kept: [number, number][] = [];
    for (const point of ring.map(project)) {
      const last = kept.at(-1);
      // Steps shorter than a pixel only make the image slower to draw.
      if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= 0.8) kept.push(point);
    }
    return kept.length < 3 ? "" : `M${kept.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;
  };
  const result: Drawing = { areas: shapes.map(({ id, rings }) => ({ id, d: rings.map(line).join("") })), project };
  drawings.set(outlines, result);
  return result;
}

/** The map as an SVG image, for a share card. */
export async function mapImage({ division, view, colors, selected, point }: CardMap) {
  const { areas, project } = await drawing(division);
  const values = view && new Map(view.filas.map(({ id, valor }) => [id, valor]));
  const fill = (id: string) => {
    if (colors) return colors[id] ?? neighborhoodNoData;
    if (!view) return id === selected ? point ? ramp[2] : ramp[3] : "#d3e2f8";
    const value = values!.get(id) ?? null;
    return value === null ? neighborhoodNoData : rampOf(view, classOf(view, value));
  };
  const outline = selected && areas.find(({ id }) => id === selected);
  const dot = point && project(point);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}" stroke-linejoin="round">`
    + areas.map(({ id, d }) => `<path d="${d}" fill="${fill(id)}" stroke="#fff" stroke-width="1.5"/>`).join("")
    + (outline && view ? `<path d="${outline.d}" fill="none" stroke="#ffb322" stroke-width="5"/>` : "")
    + (dot ? `<circle cx="${dot[0].toFixed(1)}" cy="${dot[1].toFixed(1)}" r="13" fill="#ffb322" stroke="#fff" stroke-width="4"/>` : "")
    + "</svg>";
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** The outline of the country in one pale color, with a dot at each point. */
export async function dotsImage(points: [number, number][], color: string) {
  const { areas, project } = await drawing("departamento");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}">`
    + `<path d="${areas.map(({ d }) => d).join("")}" fill="#fff" fill-opacity=".16"/>`
    + points.map((point) => { const [x, y] = project(point); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="#fff" stroke="${color}" stroke-width="1.5"/>`; }).join("")
    + "</svg>";
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Where a place goes in a card. A town is a dot in its department. */
export const cardMapOf = ({ division, id }: AreaRef, area: { departamento: string; centro?: [number, number] }): CardMap =>
  division === "barrio" ? { division: "barrio", selected: id } : { division: "departamento", selected: area.departamento, point: division === "departamento" ? undefined : area.centro };
