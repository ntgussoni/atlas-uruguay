import type { Metadata, Viewport } from "next";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";
import Finder from "./finder";

export const viewport: Viewport = { themeColor: "#0b8a52" };

export const metadata: Metadata = {
  // Only the chargers can be installed. The rest of Atlas is a website.
  manifest: "/cargadores.webmanifest",
  applicationName: "Cargadores",
  appleWebApp: { capable: true, title: "Cargadores", statusBarStyle: "default" },
  ...pageMetadata({
    title: "Cargadores de autos eléctricos libres ahora en Uruguay",
    description: "Encontrá el cargador más cerca, mirá si está libre u ocupado y abrí el camino en Google Maps, Waze o tu app de mapas.",
    path: "/cargadores",
    keywords: ["cargadores eléctricos", "autos eléctricos", "Ruta Eléctrica", "cargador libre", "CCS2", "Tipo 2", "Uruguay"],
    image: { url: "/og/cargadores", alt: "Mapa de Uruguay con los cargadores de autos eléctricos" },
  }),
};

export default async function ChargersPage({ searchParams }: { searchParams: SearchParams }) {
  const { cargador } = await single(searchParams);
  return <Finder initial={/^[a-z][a-z0-9-]{0,30}$/.test(cargador ?? "") ? cargador : null} />;
}
