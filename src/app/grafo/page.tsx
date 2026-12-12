import type { Metadata } from "next";
import GraphExplorer from "@/components/graph-explorer";
import { loadGraph } from "@/lib/public-data";

export const metadata: Metadata = {
  title: "Grafo de Montevideo · Atlas Uruguay",
  description: "Explorá cómo se conectan barrios, líneas de ómnibus e indicadores de Montevideo.",
};

export default async function GraphPage({ searchParams }: {
  searchParams: Promise<{ barrio?: string; linea?: string }>;
}) {
  const [graph, params] = await Promise.all([loadGraph(), searchParams]);
  const line = graph.routes.find((route) => route.id === params.linea);
  const area = graph.neighborhoods.find((item) => item.id === params.barrio)
    ?? graph.neighborhoods.find((item) => item.name === "Centro") ?? graph.neighborhoods[0];
  const initial = line ? { kind: "line" as const, id: line.id } : { kind: "area" as const, id: area.id };
  return <GraphExplorer key={`${initial.kind}-${initial.id}`} graph={graph} initial={initial} />;
}
