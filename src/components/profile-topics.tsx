import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import DatasetIcon from "./dataset-icon";
import { metricNumber, metricRate, ReportDetail, SourceAnchor } from "./profile-data";
import { formatCount } from "@/lib/data";
import { pointIcon } from "@/lib/dataset-icons";
import { layerTopic } from "@/lib/explorar";
import { availableProfileTopics, profilePopulation, seriesCoverage, snapshotForArea, topicIncludes, type ProfileArea, type ProfileData, type ProfileSeries } from "@/lib/profiles";
import styles from "@/app/barrios/profiles.module.css";

type Props = { data: ProfileData; area: ProfileArea; series: ProfileSeries[] };

export function TopicOverview({ data, area, series }: Props) {
  return (
    <ul className={styles.topicGrid} aria-label="Temas del perfil">
      {availableProfileTopics(data).map((topic) => {
        const report = series.find((item) => item.id === topic.highlight);
        const snapshot = data.snapshots.find((item) => item.id === topic.highlight)
          ?? data.snapshots.find((item) => topicIncludes(topic, item.group));
        const population = topic.id === "poblacion";
        const count = population ? data.census[2023][area.id] : report ? report.count : snapshot?.values[area.id] ?? null;
        const caption = population ? "Residentes · Censo 2023" : report?.label ?? (snapshot?.id === "bus-stops" ? "Paradas de ómnibus" : snapshot?.label);
        const reference = population ? `${metricNumber(profilePopulation(data, area).densidad2023, 0)} residentes por km²` :
          report ? (report.rate === null || report.cityRate === null ? seriesCoverage(report) : `${metricRate(report.rate)} por 1.000, frente a ${metricRate(report.cityRate)} en Montevideo · ${report.periods.length} meses de ${report.year}`)
            : snapshot ? `Inventario del ${snapshot.date.slice(0, 10)}` : "";
        return (
          <li key={topic.id} className={`${styles.topic} ${styles.topicCard}`} data-topic={topic.id}>
            <h2><span className={styles.topicBadge}><DatasetIcon name={topic.icon} /></span>{topic.label}</h2>
            <div className={styles.topicMetric}><strong>{metricNumber(count, 0)}</strong><span>{caption}</span></div>
            <small>{reference}</small>
            <p>{topic.description}</p>
            <a href={`#tema-${topic.id}`} className={styles.topicLink} aria-label={`Ver desglose de ${topic.label.toLowerCase()}`}>Ver desglose <ArrowDown size={16} /></a>
          </li>
        );
      })}
    </ul>
  );
}

export function TopicDetails({ data, area, series }: Props) {
  const snapshots = data.snapshots.map((item) => snapshotForArea(item, area.id));
  const population = profilePopulation(data, area);

  return availableProfileTopics(data).map((topic) => {
    const reports = series.filter((item) => topicIncludes(topic, item.group));
    const inventory = snapshots.filter((item) => topicIncludes(topic, item.group));
    const subgroups = Array.from(new Set(reports.map((item) => item.subgroup)));
    return (
      <section key={topic.id} className={`${styles.topic} ${styles.topicSection}`} id={`tema-${topic.id}`} data-topic={topic.id} aria-labelledby={`titulo-${topic.id}`}>
        <header className={styles.topicSectionHeader}>
          <span className={styles.topicBadge}><DatasetIcon name={topic.icon} /></span>
          <div><h2 id={`titulo-${topic.id}`}>{topic.label}</h2><p>{topic.note}</p></div>
        </header>

        {subgroups.map((subgroup) => (
          <section key={subgroup} className={styles.group}>
            <h3>{subgroup}</h3>
            {reports.filter((item) => item.subgroup === subgroup).map((item) => <ReportDetail key={item.id} area={area} series={item} sources={data.sources} />)}
          </section>
        ))}

        {!!inventory.length && <ul className={styles.inventory}>
          {inventory.map((item) => (
            <li key={item.id}>
              <div className={styles.inventoryTitle}><DatasetIcon name={item.id === "stm-lines" ? "route" : pointIcon(item.source) ?? "records"} /><h3>{item.label}</h3></div>
              <strong>{formatCount(item.count)}</strong><small>{item.unit} · {item.date}</small>
              {!!item.breakdown.length && (
                <details className={styles.evidence}>
                  <summary>Ver tipos registrados</summary>
                  <div className={styles.tableScroll}>
                    <table className={`${styles.dataTable} ${styles.inventoryTable}`}>
                      <thead><tr><th>Tipo</th><th>{area.name}</th><th>62 barrios</th></tr></thead>
                      <tbody>{item.breakdown.map((part) => <tr key={part.key}><th scope="row">{part.label}</th><td>{formatCount(part.count)}</td><td>{formatCount(part.total)}</td></tr>)}</tbody>
                    </table>
                  </div>
                </details>
              )}
              <div className={styles.links}>
                <SourceAnchor id={item.source} sources={data.sources} />
                {layerTopic(item.source) && <Link className="explorer-link" href={`/?mapa=${layerTopic(item.source)}&area=barrio.${area.id}`}>Mapa <ArrowRight size={13} /></Link>}
              </div>
            </li>
          ))}
        </ul>}

        {topic.id === "poblacion" && <><dl className={styles.census}>
          <div><dt>Censo 2011</dt><dd>{formatCount(population.censo2011)}</dd><SourceAnchor id="census-2011" sources={data.sources} /></div>
          <div><dt>Censo 2023</dt><dd>{formatCount(population.censo2023)}</dd><SourceAnchor id="census-2023" sources={data.sources} /></div>
          <div><dt>Superficie</dt><dd>{metricNumber(population.superficieKm2, 2)} km²</dd><SourceAnchor id="boundaries" sources={data.sources} /></div>
          <div><dt><DatasetIcon name="density" /> Densidad en 2023</dt><dd>{metricNumber(population.densidad2023, 0)}</dd><small>residentes por km²</small></div>
        </dl>
          {population.cambioPorcentual !== null && <p className={styles.footnote}>Variación en la población censada entre 2011 y 2023: {population.cambioPorcentual > 0 ? "+" : ""}{metricNumber(population.cambioPorcentual)}%.</p>}
        </>}
      </section>
    );
  });
}
