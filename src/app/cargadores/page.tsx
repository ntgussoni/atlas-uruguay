import type { Metadata } from "next";
import { pageCard } from "@/lib/og-pages";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";
import Finder from "./finder";

export const metadata: Metadata = pageMetadata({
  title: "Cargadores de autos eléctricos libres ahora en Uruguay",
  description: "Encontrá el cargador más cerca, mirá si está libre u ocupado según UTE y abrí el camino en Google Maps, Waze o tu app de mapas.",
  path: "/cargadores",
  keywords: ["cargadores eléctricos", "autos eléctricos", "UTE Mueve", "Ruta Eléctrica", "cargador libre", "CCS2", "Tipo 2", "Uruguay"],
  image: pageCard("cargadores"),
});

export default async function ChargersPage({ searchParams }: { searchParams: SearchParams }) {
  const { cargador } = await single(searchParams);
  return <Finder initial={/^[a-z][a-z0-9-]{0,30}$/.test(cargador ?? "") ? cargador : null} />;
}
