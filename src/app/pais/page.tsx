import type { Metadata } from "next";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Mapa de Uruguay por departamento, localidad y seccional",
  description: "Compará los 19 departamentos de Uruguay y acercate a sus localidades, seccionales, zonas y padrones: denuncias, homicidios, valor del terreno, hogares y minutos a pie hasta escuelas, centros de salud y parques.",
  path: "/pais",
});

export default async function NationalPage({ searchParams }: { searchParams: SearchParams }) {
  return <Explorer initial={fromEarlier("pais", await single(searchParams))} />;
}
