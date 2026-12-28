import type { Metadata } from "next";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Grafo de Montevideo: barrios y líneas de ómnibus",
  description: "Explorá cómo se conectan los barrios de Montevideo a través de las líneas de ómnibus del STM, sus paradas e indicadores de cada barrio.",
  path: "/grafo",
});

export default async function GraphPage({ searchParams }: { searchParams: SearchParams }) {
  return <Explorer initial={fromEarlier("grafo", await single(searchParams))} />;
}
