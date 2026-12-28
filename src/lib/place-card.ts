import { ogCard } from "./og-card";
import { cardMapOf } from "./og-map";
import { areaOf, type AreaRef, type National } from "./pais";
import { placeFacts, placeKind, residents } from "./share";

/** The share card of a department, a town or a neighborhood. */
export function placeCard(data: National, ref: AreaRef) {
  const area = areaOf(data, ref)!;
  return ogCard({ eyebrow: placeKind(data, ref), title: area.nombre, subtitle: residents(data, area), stats: placeFacts(data, ref), map: cardMapOf(ref, area) });
}
