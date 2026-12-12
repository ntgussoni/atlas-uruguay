import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownToLine, ArrowRight, GitCompareArrows } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import { metricNumber, ProfileYearOptions, SourceAnchor } from "@/components/profile-data";
import { compareNames } from "@/lib/explorer";
import { cityLabel, profileArea, profileCsv, profileSeries, profileYear, profileYears, seriesCoverage, snapshotCsv } from "@/lib/profiles";
import { loadProfiles } from "@/lib/public-data";
import styles from "../barrios/profiles.module.css";

export const metadata: Metadata = {
  title: "Comparar barrios · Atlas Uruguay",
  description: "Compará barrios de Montevideo con el mismo período, los datos de origen y la referencia de la ciudad.",
};

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ barrio?: string | string[]; anio?: string }> }) {
  const [data, params] = await Promise.all([loadProfiles(), searchParams]);
  const year = profileYear(data, params.anio);
  const directory = [...data.areas].sort((a, b) => compareNames(a.name, b.name));
  const ids = [...new Set(([params.barrio ?? []].flat()).slice(0, 3).map((query) => profileArea(data, query)?.id).filter(Boolean))];
  const areas = ids.length ? ids.map((id) => directory.find((area) => area.id === id)!) :
    [profileArea(data, "cordon") ?? directory[0], profileArea(data, "pocitos") ?? directory[1]];
  const selected = areas.map((area) => ({ area, series: data.reports.map((report) => profileSeries(data, report, year, [area.id])) }));
  const cityCensus = Object.values(data.census[2023]).reduce((sum, total) => sum + total, 0);

  return (
    <div className="explorer-shell">
      <ExplorerNav active="barrios" />
      <main className="explorer-main">
        <div className={styles.breadcrumb}><Link href="/barrios">Barrios</Link><span>/</span><span>Comparar</span></div>
        <div className="explorer-intro">
          <div className="explorer-mark"><GitCompareArrows size={22} /></div>
          <h1>Comparar barrios</h1>
          <p>Elegí hasta tres barrios. La última columna muestra la referencia de los 62 barrios estadísticos de Montevideo.</p>
        </div>
        <form method="get" className={styles.compareForm}>
          {[0, 1, 2].map((index) => <label key={index}>Barrio {index + 1}<select name="barrio" defaultValue={areas[index]?.slug ?? ""} required={index === 0}>
            <option value="">{index ? "Elegí otro barrio" : "Elegí un barrio"}</option>
            {directory.map((area) => <option value={area.slug} key={area.id}>{area.name}</option>)}
          </select></label>)}
          <label>Año <select name="anio" defaultValue={year}><ProfileYearOptions years={profileYears(data)} /></select></label>
          <button type="submit" className={styles.primary}>Comparar <ArrowRight size={16} /></button>
        </form>

        <section className={styles.profileSection} aria-labelledby="compare-series">
          <div className={styles.sectionHead}><div><h2 id="compare-series">Registros en {year}</h2><p>Cada fila usa los mismos meses y muestra el conteo y la tasa por 1.000 residentes.</p></div>
            <a className="explorer-link" href={profileCsv(selected, data.sources)} download={`atlas-comparar-${year}.csv`}><ArrowDownToLine size={16} /> Descargar CSV</a></div>
          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <thead><tr><th scope="col">Indicador</th>{areas.map((area) => <th scope="col" key={area.id}><Link href={`/barrios/${area.slug}?anio=${year}`}>{area.name} ↗</Link></th>)}<th scope="col">{cityLabel}</th></tr></thead>
              <tbody>
                {data.reports.map((report, index) => {
                  const ref = selected[0].series[index];
                  return <tr key={report.id}>
                    <th scope="row">{report.label}<small>{seriesCoverage(ref)}</small><SourceAnchor id={report.source} sources={data.sources} /></th>
                    {selected.map(({ area, series }) => <td key={area.id}><strong>{metricNumber(series[index].count, 0)}</strong><small>{series[index].rate === null ? "Sin tasa" : `${metricNumber(series[index].rate)} por 1.000`}</small></td>)}
                    <td><strong>{metricNumber(ref.city, 0)}</strong><small>{ref.cityRate === null ? "Sin tasa" : `${metricNumber(ref.cityRate)} por 1.000`}</small></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.profileSection} aria-labelledby="compare-inventory">
          <div className={styles.sectionHead}><div><h2 id="compare-inventory">Inventarios y población</h2><p>Cada inventario conserva su fecha de referencia.</p></div>
            <a className="explorer-link" href={snapshotCsv(data, areas)} download="atlas-comparar-inventarios.csv"><ArrowDownToLine size={16} /> Descargar inventarios</a></div>
          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <thead><tr><th scope="col">Indicador</th>{areas.map((area) => <th scope="col" key={area.id}>{area.name}</th>)}<th scope="col">{cityLabel}</th></tr></thead>
              <tbody>
                <tr><th scope="row">Residentes<small>Censo 2023</small><SourceAnchor id="census-2023" sources={data.sources} /></th>
                  {areas.map((area) => <td key={area.id}>{metricNumber(data.census[2023][area.id], 0)}</td>)}<td>{metricNumber(cityCensus, 0)}</td></tr>
                {data.snapshots.map((item) => <tr key={item.id}><th scope="row">{item.label}<small>{item.unit} · {item.date}</small><SourceAnchor id={item.source} sources={data.sources} /></th>
                  {areas.map((area) => <td key={area.id}>{metricNumber(item.values[area.id], 0)}</td>)}<td>{metricNumber(item.total, 0)}</td></tr>)}
              </tbody>
            </table>
          </div>
          <p className={styles.footnote}>En el total de Montevideo, cada línea STM se cuenta una vez. Los inventarios suman los puntos asignados a un barrio.</p>
        </section>
        <Link className="explorer-link" href="/barrios/metodo">Ver método, cobertura y archivos <ArrowRight size={15} /></Link>
      </main>
    </div>
  );
}
