import type { Metadata } from "next";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Hechos: comparaciones de denuncias y reclamos",
  description: "Comparaciones verificables de denuncias y reclamos en Montevideo, por barrio y para toda la ciudad, con cobertura, correlaciones y datos de entrada descargables.",
  path: "/hechos",
});

export default async function FactsPage({ searchParams }: { searchParams: SearchParams }) {
  return <Explorer initial={fromEarlier("hechos", await single(searchParams))} />;
}
