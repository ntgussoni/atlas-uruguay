import type { Metadata } from "next";
import GraphExplorer from "@/components/graph-explorer";
import { loadGraph } from "@/lib/public-data";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Grafo de Montevideo: barrios y líneas de ómnibus",
  description: "Explorá cómo se conectan los barrios de Montevideo a través de las líneas de ómnibus del STM, sus paradas e indicadores de cada barrio.",
  path: "/grafo",
});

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
