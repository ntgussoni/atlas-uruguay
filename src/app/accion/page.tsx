import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ExplorerNav from "@/components/explorer-nav";
import { actionPath, type ActionData } from "@/lib/action";
import type { Neighborhoods } from "@/lib/data";
import { readPublicData } from "@/lib/public-data";
import { project } from "./project";
import ActionExplorer from "./explorer";
import NeedsView, { ThemeTabs } from "./needs";
import { needsPath, type Needs } from "@/lib/needs";
import { nationalPath, type National } from "@/lib/pais";
import { pageMetadata } from "@/lib/site";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Atlas Acción: dónde falta algo en Uruguay",
  description: "Cuántas personas viven lejos de una escuela, un liceo o un centro de salud, qué localidades tienen roturas de agua todos los meses y qué reclamos se repiten en Montevideo.",
  path: "/accion",
  image: pageCard("accion"),
});

export default async function ActionPage({ searchParams }: {
  searchParams: Promise<{ caso?: string; motivo?: string; tema?: string; lugar?: string; servicio?: string }>;
}) {
  const { caso, motivo, tema, lugar, servicio } = await searchParams;
  // The follow-up of repeated complaints only exists in Montevideo. Earlier links to a case keep opening it.
  if (!caso && !motivo && tema !== "reclamos") {
    const [national, needs] = await Promise.all([readPublicData<National>(nationalPath), readPublicData<Needs>(needsPath)]);
    const known = (id?: string) => !!id && needs.lejos.some((item) => item.id === id);
    return <div className="explorer-shell">
      <ExplorerNav active="accion" />
      <NeedsView data={national} needs={needs} theme={tema === "agua" ? "agua" : "lejos"} servicio={known(servicio) ? servicio! : "liceos"}
        lugar={national.areas.departamento.some(({ id }) => id === lugar) ? lugar : undefined} />
    </div>;
  }
  const [data, areas] = await Promise.all([
    readPublicData<ActionData>(actionPath),
    readPublicData<Neighborhoods>("/data/neighborhoods.geojson"),
  ]);
  if (caso && !data.cases.some(c => c.id === caso)) notFound();
  const shapes = areas.features.map(({ geometry, properties }) => {
    const rings = geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
    const d = rings.map(ring => "M" + ring.map(point => project(point).join(",")).join("L") + "Z").join("");
    return <path key={properties.id} d={d} fillRule="evenodd" />;
  });
  return (
    <div className="explorer-shell">
      <ExplorerNav active="accion" />
      <div style={{ width: "min(100%, 1060px)", margin: "auto", padding: "20px 14px 0" }}><ThemeTabs active="reclamos" /></div>
      <ActionExplorer data={data} initial={caso} motivo={motivo}>{shapes}</ActionExplorer>
    </div>
  );
}
