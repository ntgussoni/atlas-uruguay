import Link from "next/link";
import { ArrowDownToLine, ExternalLink } from "lucide-react";
import DatasetIcon from "./dataset-icon";
import { formatCount, MONTHS } from "@/lib/data";
import { cityLabel, profileCsv, seriesCoverage, type ProfileArea, type ProfileSeries } from "@/lib/profiles";
import type { SourceEntry } from "@/lib/explorer";
import styles from "@/app/barrios/profiles.module.css";

export const metricNumber = (value: number | null, digits = 1) => value === null ? "—" :
  new Intl.NumberFormat("es-UY", { maximumFractionDigits: digits }).format(value);
export const metricRate = (value: number | null) => value !== null && value > 0 && value < 0.05 ? "< 0,1" : metricNumber(value);

export function SourceAnchor({ id, sources }: { id: string; sources: SourceEntry[] }) {
  const source = sources.find((item) => item.id === id);
  return <Link className="explorer-link" href={`/fuentes#${id}`}>{source?.publisher ?? "Fuente y descarga"} <ExternalLink size={13} /></Link>;
}

export function ProfileYearOptions({ years }: { years: number[] }) {
  return years.map((year) => <option key={year} value={year}>{year}</option>);
}

export function ReportDetail({ area, series, sources }: { area: ProfileArea; series: ProfileSeries; sources: SourceEntry[] }) {
  const high = Math.max(1, ...series.rows.flatMap((row) => [row.count ?? 0, row.previous ?? 0]));
  const difference = series.differenceFromCity;
  const diffText = difference === null ? "" : Math.abs(difference) < .05 ? " · igual a la referencia" :
    ` · ${metricNumber(Math.abs(difference))}% ${difference < 0 ? "menos" : "más"}`;
  const scale = Math.max(series.rate ?? 0, series.cityRate ?? 0, 0.1);

  return (
    <details className={styles.report}>
      <summary>
        <span className={styles.reportTitle}><DatasetIcon name={series.icon} /><span><strong>{series.label}</strong><small>{seriesCoverage(series)}</small></span></span>
        <span className={styles.amount}><b>{metricNumber(series.count, 0)}</b><small>{series.rate === null ? "Sin tasa" : `${metricRate(series.rate)} por 1.000`}</small></span>
      </summary>
      <div className={styles.reportBody}>
        <p>{series.description}</p>
        {series.count === null ? <p>La fuente no tiene cobertura para este indicador en el año elegido.</p> : (
          <>
            {series.rate !== null && series.cityRate !== null && <figure className={styles.benchmark}>
              <figcaption>{series.unit[0].toUpperCase() + series.unit.slice(1)} por 1.000 residentes{diffText && `${diffText} en ${area.name}`}</figcaption>
              <div><span>{area.name}</span><i aria-hidden="true"><b style={{ width: `${series.rate / scale * 100}%` }} /></i><strong>{metricRate(series.rate)}</strong></div>
              <div><span>Montevideo · 62 barrios</span><i aria-hidden="true"><b style={{ width: `${series.cityRate / scale * 100}%` }} /></i><strong>{metricRate(series.cityRate)}</strong></div>
            </figure>}
            <p>{series.previous === null ? "Período anterior sin cobertura equivalente." : `${formatCount(series.previous)} ${series.unit} en los mismos meses de ${series.year - 1}.`}</p>
            <div className={styles.chart} aria-hidden="true">
              {series.rows.map((row, i) => <div key={row.period} title={`${row.period}: ${row.count ?? "sin datos"}, período anterior: ${row.previous ?? "sin datos"}`}>
                <span className={styles.bars}>
                  <i style={{ height: `${(row.previous ?? 0) / high * 100}%` }} />
                  <b style={{ height: `${(row.count ?? 0) / high * 100}%` }} />
                </span>
                <small>{MONTHS[i]}</small>
              </div>)}
            </div>
            <p className={styles.legend}><i /> {series.year - 1}, mismos meses <b /> {series.year} · {series.unit}</p>
          </>
        )}
        <details className={styles.evidence}>
          <summary>Ver cálculo y filas mensuales</summary>
          <p>La tasa se calcula dividiendo el conteo del período por los residentes de referencia y multiplicando por 1.000.</p>
          {series.denominator && series.cityDenominator && <p>{area.name}: {metricNumber(series.denominator.residents, 2)} residentes. Los 62 barrios: {metricNumber(series.cityDenominator.residents, 2)}. {series.denominator.basis}.</p>}
          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <thead><tr><th>Mes</th><th>{area.name}</th><th>Mismo mes, {series.year - 1}</th><th>{cityLabel}</th></tr></thead>
              <tbody>{series.rows.map((row) => <tr key={row.period}><th scope="row">{row.period}</th><td>{metricNumber(row.count, 0)}</td><td>{metricNumber(row.previous, 0)}</td><td>{metricNumber(row.city, 0)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
        <div className={styles.links}>
          <SourceAnchor id={series.source} sources={sources} />
          <a className="explorer-link" href={profileCsv([{ area, series: [series] }], sources)} download={`${area.slug}-${series.id}-${series.year}.csv`}><ArrowDownToLine size={15} /> Descargar CSV</a>
        </div>
      </div>
    </details>
  );
}
