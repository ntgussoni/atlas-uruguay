import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, GitCompareArrows } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import DatasetIcon from "@/components/dataset-icon";
import NeighborhoodDirectory from "@/components/neighborhood-directory";
import { compareNames } from "@/lib/explorer";
import { loadProfiles } from "@/lib/public-data";
import styles from "./profiles.module.css";
import { pageMetadata } from "@/lib/site";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Barrios de Montevideo: datos de los 62 barrios",
  description: "Fichas de los 62 barrios estadísticos de Montevideo con seguridad, servicios urbanos, transporte y población, a partir de datos públicos oficiales.",
  path: "/barrios",
  image: pageCard("barrios"),
});

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export default async function NeighborhoodsPage() {
  const data = await loadProfiles();
  const areas = data.areas.map(({ id, slug, name }) => ({ id, slug, name, residents: data.census[2023][id] }))
    .sort((a, b) => compareNames(a.name, b.name));

  return (
    <div className="explorer-shell">
      <ExplorerNav active="lugares" />
      <main className="explorer-main">
        <div className={styles.directoryHero}>
          <div className="explorer-mark"><DatasetIcon name="neighborhood" /></div>
          <h1>Tu barrio, en datos</h1>
          <p>Explorá seguridad, servicios urbanos, transporte y población en los {areas.length} barrios estadísticos de Montevideo.</p>
          <div className={styles.actions}>
            <Link href="/comparar" className={styles.primary}><GitCompareArrows size={17} /> Comparar barrios</Link>
            <Link href="/barrios/metodo" className="explorer-link">Cómo se calculan los datos <ArrowRight size={16} /></Link>
          </div>
        </div>
        <NeighborhoodDirectory areas={areas} />
      </main>
    </div>
  );
}
