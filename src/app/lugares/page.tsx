import type { Metadata } from "next";
import { MapPinned } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import { placePath, towns } from "@/lib/lugares";
import { nationalPath, type National } from "@/lib/pais";
import { readPublicData } from "@/lib/public-data";
import { pageMetadata } from "@/lib/site";
import Directory from "./directory";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Departamentos, localidades y barrios de Uruguay en datos",
  description: "Seguridad, servicios cerca de casa, hogares, población y ómnibus de los 19 departamentos, sus localidades y los barrios de Montevideo, a partir de datos públicos.",
  path: "/lugares",
  image: pageCard("lugares"),
});

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export default async function PlacesPage() {
  const data = await readPublicData<National>(nationalPath);
  const departments = data.areas.departamento.toSorted((a, b) => b.poblacion - a.poblacion).map((area) => ({
    nombre: area.nombre, poblacion: area.poblacion, href: placePath(data, { division: "departamento", id: area.id })!,
    lugares: towns(data, area.id).map((item) => ({ nombre: item.nombre, poblacion: item.poblacion, href: placePath(data, { division: area.id === "MO" ? "barrio" : "localidad", id: item.id })! })),
  }));
  return <div className="explorer-shell">
    <ExplorerNav active="lugares" />
    <main className="explorer-main">
      <div className="explorer-intro">
        <div className="explorer-mark"><MapPinned size={22} /></div>
        <h1>Tu lugar, en datos</h1>
        <p>Elegí un departamento, una localidad o un barrio de Montevideo para ver todos sus datos y compararlo con otros.</p>
      </div>
      <Directory departments={departments} />
    </main>
  </div>;
}
