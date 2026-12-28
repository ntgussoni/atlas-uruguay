import type { Metadata } from "next";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Mapas de calor de Montevideo",
  description: "Ómnibus, valor del terreno, servicios a pie, denuncias, veredas, alumbrado y basura en el mapa de Montevideo, barrio por barrio.",
  path: "/calor",
});

export default async function HeatPage({ searchParams }: { searchParams: SearchParams }) {
  return <Explorer initial={fromEarlier("calor", await single(searchParams))} />;
}
