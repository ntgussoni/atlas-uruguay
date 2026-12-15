import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ExplorerNav from "@/components/explorer-nav";
import { actionPath, type ActionData } from "@/lib/action";
import type { Neighborhoods } from "@/lib/data";
import { readPublicData } from "@/lib/public-data";
import { project } from "./project";
import ActionExplorer from "./explorer";

export const metadata: Metadata = {
  title: "Atlas Acción · Montevideo",
  description: "Explorá reclamos que se repiten cerca de paradas de Montevideo y seguí las verificaciones de cada caso.",
};

export default async function ActionPage({ searchParams }: {
  searchParams: Promise<{ caso?: string }>;
}) {
  const [{ caso }, data, areas] = await Promise.all([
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
      <ActionExplorer data={data} initial={caso}>{shapes}</ActionExplorer>
    </div>
  );
}
