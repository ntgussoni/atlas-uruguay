import type { Metadata } from "next";
import ExplorerNav from "@/components/explorer-nav";
import HeatExplorer from "./heat-explorer";
import styles from "./heat.module.css";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Mapas de calor de Montevideo",
  description: "Mirá en el mapa cuántos ómnibus pasan, cuánto vale el terreno, qué servicios quedan cerca, las denuncias por barrio, los homicidios por seccional, el estado de las veredas, los reclamos de alumbrado, la recolección de basura y cuánta gente vive en cada barrio.",
  path: "/calor",
});

export default async function HeatPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initial = Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  return <div className={styles.shell}>
    <ExplorerNav active="calor" />
    <HeatExplorer initial={initial} />
  </div>;
}
