import type { Metadata } from "next";
import ExplorerNav from "@/components/explorer-nav";
import HeatExplorer from "./heat-explorer";
import styles from "./heat.module.css";

export const metadata: Metadata = {
  title: "Mapas de calor de Montevideo · Atlas Uruguay",
  description: "Compará frecuencias de ómnibus, avalúos del suelo, servicios, denuncias, recolección y densidad de población.",
};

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
