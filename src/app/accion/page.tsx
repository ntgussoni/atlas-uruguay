import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ExplorerNav from "@/components/explorer-nav";
import { actionPath, type ActionData } from "@/lib/action";
import type { Neighborhoods } from "@/lib/data";
import { readPublicData } from "@/lib/public-data";
import { project } from "./project";
import ActionExplorer from "./explorer";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Atlas Acción: reclamos que se repiten en Montevideo",
  description: "Explorá reclamos municipales que se repiten cerca de paradas de Montevideo y seguí las verificaciones semanales de cada caso.",
  path: "/accion",
});

export default async function ActionPage({ searchParams }: {
  searchParams: Promise<{ caso?: string; motivo?: string }>;
}) {
  const [{ caso, motivo }, data, areas] = await Promise.all([
    searchParams, readPublicData<ActionData>(actionPath),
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
      <ActionExplorer data={data} initial={caso} motivo={motivo}>{shapes}</ActionExplorer>
    </div>
  );
}
