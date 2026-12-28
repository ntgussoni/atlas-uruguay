import type { Metadata } from "next";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Mapas de calor de Montevideo",
  description: "Mirá en el mapa cuántos ómnibus pasan, cuánto vale el terreno, qué servicios quedan cerca, las denuncias por barrio, los homicidios por seccional, el estado de las veredas, los reclamos de alumbrado, la recolección de basura y cuánta gente vive en cada barrio.",
  path: "/calor",
});

export default async function HeatPage({ searchParams }: { searchParams: SearchParams }) {
  return <Explorer initial={fromEarlier("calor", await single(searchParams))} />;
}
