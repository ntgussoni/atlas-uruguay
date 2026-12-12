import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowDownToLine, ArrowRight, BusFront, GitCompareArrows, MapPinned, Network } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import { metricNumber, ProfileYearOptions, ReportDetail, SourceAnchor } from "@/components/profile-data";
import { formatCount } from "@/lib/data";
import { loadProfiles } from "@/lib/public-data";
import { profileArea, profileCsv, profileSeries, profileYear, profileYears, snapshotCsv, snapshotForArea } from "@/lib/profiles";
import styles from "../profiles.module.css";

type Props = { params: Promise<{ barrio: string }>; searchParams: Promise<{ anio?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [data, { barrio }] = await Promise.all([loadProfiles(), params]);
  const area = profileArea(data, barrio);
  return area ? { title: `${area.name} · Perfil de barrio · Atlas Uruguay`, description: `Datos de seguridad, servicios y transporte de ${area.name}, Montevideo.` } : {};
}

export default async function NeighborhoodPage({ params, searchParams }: Props) {
  const [data, { barrio }, { anio }] = await Promise.all([loadProfiles(), params, searchParams]);
  const area = profileArea(data, barrio);
  if (!area) notFound();
  const year = profileYear(data, anio);
  if (barrio !== area.slug) redirect(`/barrios/${area.slug}${anio ? `?anio=${year}` : ""}`);

  const series = data.reports.map((report) => profileSeries(data, report, year, [area.id]));
  const groups = [...new Set(series.map((item) => item.group))];
  const previousCensus = data.census[2011][area.id];
  const population = data.census[2023][area.id];
  const reports = series.find((item) => item.id === "robbery")!;
  const stops = data.snapshots.find((item) => item.id === "bus-stops")!;
  const snapshots = data.snapshots.map((item) => snapshotForArea(item, area.id));
  const map = `/?area=${area.id}&year=${year}`;

  return (
    <div className="explorer-shell">
      <ExplorerNav active="barrios" neighborhood={area.id} map={map} />
      <main className="explorer-main">
        <div className={styles.breadcrumb}><Link href="/barrios">Barrios</Link><span>/</span><span>{area.name}</span></div>
        <header className={styles.profileHero}>
          <div>
            <p>Montevideo</p><h1>{area.name}</h1>
            <div className={styles.actions}>
              <Link href={`/comparar?barrio=${area.slug}&anio=${year}`} className={styles.primary}><GitCompareArrows size={16} /> Comparar</Link>
              <Link href={map} className={styles.secondary}><MapPinned size={16} /> Ver en el mapa</Link>
            </div>
          </div>
          <dl className={styles.heroFigures}>
            <div><dt>Residentes · Censo 2023</dt><dd>{formatCount(population)}</dd></div>
            <div><dt>Rapiñas denunciadas · {year}</dt><dd>{metricNumber(reports.count, 0)}</dd><small>{reports.periods.length} meses con datos</small></div>
            <div><dt>Paradas de ómnibus</dt><dd>{formatCount(stops.values[area.id])}</dd><small>{stops.date}</small></div>
          </dl>
        </header>

        <section className={styles.profileSection} aria-labelledby="activity">
          <div className={styles.sectionHead}>
            <div><h2 id="activity">Registros del barrio</h2><p>Abrí un indicador para ver sus meses, la referencia de Montevideo y el cálculo de la tasa.</p></div>
            <form method="get" className={styles.yearForm}>
              <label>Año <select name="anio" defaultValue={year}><ProfileYearOptions years={profileYears(data)} /></select></label>
              <button type="submit" className={styles.secondary}>Ver año</button>
            </form>
          </div>
          {groups.map((group) => <section key={group} className={styles.group}><h3>{group}</h3>{series.filter((item) => item.group === group).map((item) => <ReportDetail key={item.id} area={area} series={item} sources={data.sources} />)}</section>)}
          <a className="explorer-link" href={profileCsv([{ area, series }], data.sources)} download={`${area.slug}-${year}.csv`}><ArrowDownToLine size={16} /> Descargar todas las series</a>
        </section>

        <section className={styles.profileSection} aria-labelledby="inventory">
          <div className={styles.sectionHead}><div><h2 id="inventory">Servicios y espacios del barrio</h2><p>Cada inventario conserva su propia fecha de referencia.</p></div>
            <a className="explorer-link" href={snapshotCsv(data, [area])} download={`${area.slug}-inventarios.csv`}><ArrowDownToLine size={16} /> Descargar inventarios</a></div>
          <ul className={styles.inventory}>
            {snapshots.map((item) => (
              <li key={item.id}><span>{item.group}</span><h3>{item.label}</h3><strong>{formatCount(item.count)}</strong><small>{item.unit} · {item.date}</small>
                <div className={styles.links}>
                  <SourceAnchor id={item.source} sources={data.sources} />
                  <Link className="explorer-link" href={`${map}&overlays=${item.source}`}>Mapa <ArrowRight size={13} /></Link>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.profileSection} aria-labelledby="population">
          <div className={styles.sectionHead}><div><h2 id="population">Población y territorio</h2><p>Censos del INE y superficie del límite estadístico publicado.</p></div></div>
          <dl className={styles.census}>
            <div><dt>Censo 2011</dt><dd>{formatCount(previousCensus)}</dd><SourceAnchor id="census-2011" sources={data.sources} /></div>
            <div><dt>Censo 2023</dt><dd>{formatCount(population)}</dd><SourceAnchor id="census-2023" sources={data.sources} /></div>
            <div><dt>Superficie</dt><dd>{metricNumber(area.areaM2 / 1_000_000, 2)} km²</dd><SourceAnchor id="boundaries" sources={data.sources} /></div>
          </dl>
        </section>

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
            <Link className={styles.secondary} href={`${map}&overlays=bus-stops`}><BusFront size={16} /> Explorar paradas</Link>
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
