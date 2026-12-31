import { ArrowDownToLine, CircleHelp } from "lucide-react";
import { classOf, minResidents, nationalPath, periodName, squaresPath, zonesPath, type National, type NationalView } from "@/lib/pais";
import { decimal, formatter, whole } from "./format";
import { rampOf } from "@/lib/map-colors";
import styles from "./explorer.module.css";

export function Legend({ view }: { view: NationalView }) {
  const format = formatter(view), missing = view.filas.some((row) => row.valor === null), { cortes } = view;
  const change = view.indicador.id === "cambio-poblacion";
  const label = (from: number, i: number) => change ? ["Bajó más de 10 %", "Bajó 2 a 10 %", "Casi igual", "Creció 2 a 10 %", "Creció más de 10 %"][i]
    : i === cortes.length - 1 ? from >= 120 && view.unidad === "minutos a pie" ? format(from) : `${format(from)} o más`
      : from === 0 && !view.filas.some((row) => row.valor && classOf(view, row.valor) === 0) ? "0" : `${format(from)} a ${format(cortes[i + 1])}`;
  return <ol className={styles.legend} aria-label={view.unidad}>
    {cortes.map((from, i) => <li key={from}><i style={{ background: rampOf(view, i) }} />{label(from, i)}</li>)}
    {missing && <li><i className={styles.noData} />{view.medida === "tasa" ? `Menos de ${minResidents} hab.` : "Sin dato"}</li>}
  </ol>;
}

/** What the topic measures and its limits. It opens from the button beside the title. */
export function About({ data, view }: { data: National; view: NationalView }) {
  const { indicador, division } = view;
  const source = data.fuentes.find((item) => item.id === indicador.fuente)!;
  const layer = indicador.tema === "lugares" ? data.lugares.find((item) => `lugares-${item.id}` === indicador.id) : undefined;
  return <>
    <p><b>{indicador.etiqueta}</b>, {view.unidad}. {periodName(view.periodo)}.</p>
    {indicador.nota && <p>{indicador.nota}</p>}
    {!!layer?.sinUbicacion && <p>Sin ubicación válida en la fuente: {whole.format(layer.sinUbicacion)}.</p>}
    {view.medida === "tasa" && <p>La tasa usa la población del Censo 2023 en todos los años. Sube en los centros y balnearios, porque ahí pasa mucha gente que no vive en la zona.</p>}
    {division === "seccional" && <p>La población de cada seccional es aproximada: sumamos las zonas del censo que caen en ella.
      {indicador.fuente === "crime-reports" && ` El ${decimal.format(data.calidad.denunciasSinSeccional)} % de las denuncias no se puede ubicar en una seccional y no aparece acá.`}</p>}
    {division === "agro" && <p>Son las zonas que usó el Ministerio de Ganadería para hacer el censo, con unas 70 explotaciones cada una. Las nombramos por la localidad más cercana.</p>}
    {division === "cuadro" && <p>Cada cuadrado mide 250 m de lado. Mostramos los que tienen al menos tres padrones con valor. El dato es el del medio: la mitad de los padrones del cuadrado tiene un valor más alto y la otra mitad, más bajo.</p>}
    <p className={styles.links}>
      <a href={source.url} target="_blank" rel="noreferrer"><CircleHelp size={15} /> {source.organismo}</a>
      <a href={division === "zona" ? zonesPath : division === "cuadro" ? squaresPath : nationalPath} download><ArrowDownToLine size={15} /> Descargar datos</a>
    </p>
  </>;
}
