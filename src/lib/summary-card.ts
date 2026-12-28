import { ogCard } from "./og-card";
import type { CardMap } from "./og-map";
import { nationalPath, nationalView, type National } from "./pais";
import { readPublicData } from "./public-data";

/** A share card about the whole site or one of its pages. The map shows how many public services are a short walk away. */
export async function summaryCard({ division, ...text }: { eyebrow: string; title: string; subtitle: string; division: CardMap["division"] }) {
  const data = await readPublicData<National>(nationalPath);
  return ogCard({ ...text, map: { division, view: nationalView(data, { indicador: "servicios-15", division }) }, caption: "Más oscuro: más servicios a 15 minutos a pie" });
}
