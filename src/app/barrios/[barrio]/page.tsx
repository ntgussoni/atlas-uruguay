import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowDownToLine, ArrowRight, BusFront, GitCompareArrows, MapPinned, Network } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import { ProfileYearOptions } from "@/components/profile-data";
import { TopicDetails, TopicOverview } from "@/components/profile-topics";
import { formatCount } from "@/lib/data";
import { layerTopic } from "@/lib/explorar";
import { loadProfiles } from "@/lib/public-data";
import { profileArea, profileCsv, profileSeries, profileYear, profileYears, snapshotCsv } from "@/lib/profiles";
import { absoluteUrl, jsonLd, pageMetadata } from "@/lib/site";
import styles from "../profiles.module.css";

type Props = { params: Promise<{ barrio: string }>; searchParams: Promise<{ anio?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [data, { barrio }] = await Promise.all([loadProfiles(), params]);
  const area = profileArea(data, barrio);
  if (!area) return {};
  const residents = data.census[2023]?.[area.id];
  return pageMetadata({
    title: `${area.name}, Montevideo: datos del barrio`,
    description: `Datos de ${area.name}, Montevideo: denuncias, reclamos municipales, ómnibus, servicios y población${residents ? ` (${formatCount(residents)} residentes en el Censo 2023)` : ""}. Series mensuales con fuentes oficiales y descarga en CSV.`,
    path: `/barrios/${area.slug}`,
    image: { url: `/barrios/${area.slug}/opengraph-image`, alt: `${area.name}, Montevideo, en Atlas Uruguay` },
    keywords: [area.name, `${area.name} Montevideo`, `barrio ${area.name}`, "datos abiertos", "seguridad", "reclamos"],
  });
}

export default async function NeighborhoodPage({ params, searchParams }: Props) {
  const [data, { barrio }, { anio }] = await Promise.all([loadProfiles(), params, searchParams]);
  const area = profileArea(data, barrio);
  if (!area) notFound();
  const year = profileYear(data, anio);
  if (barrio !== area.slug) redirect(`/barrios/${area.slug}${anio ? `?anio=${year}` : ""}`);

  const series = data.reports.map((report) => profileSeries(data, report, year, [area.id]));
  const map = `/?mapa=hurtos&area=barrio.${area.id}`;

  const url = absoluteUrl(`/barrios/${area.slug}`);
  const residents = data.census[2023]?.[area.id];
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Place",
        "@id": `${url}#place`,
        name: area.name,
        url,
        containedInPlace: { "@type": "City", name: "Montevideo", addressCountry: "UY" },
        ...(residents ? { additionalProperty: { "@type": "PropertyValue", name: "Residentes (Censo 2023)", value: residents } } : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Barrios", item: absoluteUrl("/barrios") },
          { "@type": "ListItem", position: 2, name: area.name, item: url },
        ],
      },
    ],
  };

  return (
    <div className="explorer-shell">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structuredData)} />
      <ExplorerNav active="lugares" map={map} />
      <main className="explorer-main">
        <div className={styles.breadcrumb}><Link href="/barrios">Barrios</Link><span>/</span><span>{area.name}</span></div>
        <header className={styles.profileHero}>
          <div>
            <p>Montevideo</p><h1>{area.name}</h1>
          </div>
          <div className={styles.actions}>
            <Link href={`/comparar?barrio=${area.slug}&anio=${year}`} className={styles.primary}><GitCompareArrows size={16} /> Comparar</Link>
            <Link href={map} className={styles.secondary}><MapPinned size={16} /> Ver en el mapa</Link>
          </div>
        </header>

        <section className={styles.topicOverview} aria-labelledby="overview">
          <div className={styles.sectionHead}>
            <h2 id="overview">El barrio por tema</h2>
            <form method="get" className={styles.yearForm}>
              <label>Año de las series <select name="anio" defaultValue={year}><ProfileYearOptions years={profileYears(data)} /></select></label>
              <button type="submit" className={styles.secondary}>Ver año</button>
            </form>
          </div>
          <TopicOverview data={data} area={area} series={series} />
          <div className={styles.links}>
            <a className="explorer-link" href={profileCsv([{ area, series }], data.sources)} download={`${area.slug}-${year}.csv`}><ArrowDownToLine size={16} /> Series mensuales</a>
            <a className="explorer-link" href={snapshotCsv(data, [area])} download={`${area.slug}-inventarios.csv`}><ArrowDownToLine size={16} /> Inventarios por tipo</a>
          </div>
        </section>

        <TopicDetails data={data} area={area} series={series} />

        <section className={styles.profileSection} aria-labelledby="connections">
          <div className={styles.sectionHead}><div><h2 id="connections">Barrios que lindan con {area.name}</h2><p>Tramos de límite compartido en la cartografía publicada.</p></div></div>
          <ul className={styles.directory}>
            {area.neighbors.map(({ id, sharedMetres }) => {
              const next = data.areas.find((item) => item.id === id)!;
              return <li key={id}><Link href={`/barrios/${next.slug}?anio=${year}`}>
                <span><strong>{next.name}</strong><small>{formatCount(sharedMetres)} m de límite</small></span><ArrowRight size={16} />
              </Link></li>;
            })}
          </ul>
          <div className={styles.actions}>
            <Link className={styles.secondary} href={`/grafo?barrio=${area.id}`}><Network size={16} /> Ver conexiones del grafo</Link>
            <Link className={styles.secondary} href={`/?mapa=${layerTopic("bus-stops")}&area=barrio.${area.id}`}><BusFront size={16} /> Explorar paradas</Link>
          </div>
        </section>
        <footer className={styles.links}>
          <Link className="explorer-link" href="/barrios/metodo">Metodología y actualización <ArrowRight size={16} /></Link>
          <Link className="explorer-link" href={`/hechos?barrio=${area.id}`}>Ver comparaciones en Hechos <ArrowRight size={16} /></Link>
        </footer>
      </main>
    </div>
  );
}
