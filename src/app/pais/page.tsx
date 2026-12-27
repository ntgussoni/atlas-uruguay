import type { Metadata } from "next";
import ExplorerNav from "@/components/explorer-nav";
import { pageMetadata } from "@/lib/site";
import NationalExplorer from "./national-explorer";
import styles from "./pais.module.css";

export const metadata: Metadata = pageMetadata({
  title: "Mapa de Uruguay por departamento y seccional",
  description: "Compará los 19 departamentos y las seccionales policiales de Uruguay: denuncias, homicidios, población, hogares, parques, escuelas, centros de salud y otros servicios públicos.",
  path: "/pais",
});

export default async function NationalPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initial = Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  return <div className={styles.shell}>
    <ExplorerNav active="pais" />
    <NationalExplorer initial={initial} />
  </div>;
}
