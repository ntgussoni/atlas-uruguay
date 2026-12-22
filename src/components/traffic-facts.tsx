"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Download, ExternalLink, Map as MapIcon } from "lucide-react";
import { formatCount } from "@/lib/data";
import { correlation, decimal, describeStrength, signedCorrelation } from "@/lib/facts";
import { dayGroups, deadliestShare, periodLabel, riskByBand, trafficPath, type DayGroup, type Traffic } from "@/lib/traffic";

const percent = (n: number) => `${Math.round(n * 100)}%`;
const street = (name: string) =>
  name.toLocaleLowerCase("es-UY").replace(/(^|[\s.])(\p{L})(?=\S| )/gu, (match, before: string, letter: string, at: number) =>
    /^(y|de|del|la|las|los)( |$)/.test(name.slice(at + before.length).toLocaleLowerCase("es-UY")) ? match : before + letter.toLocaleUpperCase("es-UY"));
const sourceUrl = (id: string) => `https://catalogodatos.gub.uy/dataset/${id}`;
const links = {
  fines: ["Multas de tránsito", sourceUrl("intendencia-montevideo-multas-de-transito")],
  crashes: ["Personas lesionadas", sourceUrl("intendencia-montevideo-base-anual-de-personas-lesionadas-en-siniestros-de-transito")],
  deaths: ["Fallecidos", sourceUrl("unasev-fallecidos_siniestros_transito")],
  counts: ["Conteo de vehículos", sourceUrl("intendencia-montevideo-conteo-vehicular-en-las-principales-avenidas-de-montevideo")],
};

export default function TrafficFacts() {
  const [data, setData] = useState<Traffic | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(trafficPath, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("traffic unavailable");
        return response.json() as Promise<Traffic>;
      })
      .then(setData)
      .catch((reason) => {
        if (reason.name !== "AbortError") setError(true);
      });
    return () => controller.abort();
  }, []);

  if (error) return <p className="form-error" role="alert">No se pudieron cargar los Hechos de tránsito.</p>;
  if (!data) return <p role="status" className="facts-loading">Cargando tránsito…</p>;
  return (
    <>
      <FinesCard data={data} />
      <HoursCard data={data} />
    </>
  );
}

function Links({ items, maps, checked }: { items: string[][]; maps: string[][]; checked: string }) {
  return (
    <>
    <p className="fact-note">
      Cada semana revisamos si hay publicaciones nuevas. Última revisión: {new Date(checked).toLocaleDateString("es-UY", { timeZone: "America/Montevideo" })}.
    </p>
    <div className="facts-links">
      {maps.map(([label, url]) => <a key={url} href={url}>{label} <MapIcon size={13} /></a>)}
      {items.map(([label, url]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          {label} <ExternalLink size={13} />
        </a>
      ))}
      <a href={trafficPath} download>
        Descargar datos (JSON) <Download size={13} />
      </a>
    </div>
    </>
  );
}

function FinesCard({ data }: { data: Traffic }) {
  const { velocidadRoja, estacionar, camaras } = data.resultados;
  const { cobertura } = data;
  const share = deadliestShare(data.barrios, 10);
  const rho = velocidadRoja.zonas;
  const [fines, crashes, deaths] = [data.periodos.multas, data.periodos.siniestros, data.periodos.fallecidos].map(periodLabel);
  return (
    <article className="fact-card" aria-labelledby="pregunta-multas-siniestros">
      <div className="fact-overview">
        <div>
          <p className="fact-topic">Tránsito</p>
          <h2 id="pregunta-multas-siniestros">¿Hay más siniestros donde se ponen más multas?</h2>
          <p className="fact-period">
            Multas de {fines}, las últimas publicadas · siniestros con lesionados de {crashes}, el último año publicado con ubicación
          </p>
        </div>
        <div className="fact-result">
          <div className="fact-score">
            <strong>{signedCorrelation(rho)}</strong>
            <span>{describeStrength(rho)}</span>
          </div>
          <div className="fact-scale" aria-hidden="true">
            <div className="fact-scale-track"><i style={{ left: `${((rho + 1) / 2) * 100}%` }} /></div>
            <div className="fact-scale-values"><span>−1</span><span>0</span><span>+1</span></div>
          </div>
        </div>
      </div>
      <p className="fact-reading">
        Donde los inspectores pusieron más multas por velocidad y luz roja también hubo más siniestros. Pero las
        multas por estacionar coinciden casi igual ({correlation(estacionar.zonas)}): buena parte de la relación es que en
        esas zonas hay más movimiento.
      </p>
      <p className="fact-sensitivity">
        Los 10 barrios con más muertes en el tránsito suman {percent(share.fallecidos)} de los fallecidos de {deaths} y{" "}
        {percent(share.multasVelocidad)} de las multas por velocidad.
      </p>
      <details className="fact-evidence">
        <summary>Cómo se calculó · tablas y datos <ChevronDown size={15} /></summary>
        <div className="fact-evidence-body">
          <div className="fact-reasoning">
            <p>
              Las multas publicadas son de {fines} y los siniestros, de {crashes}. Comparamos lugares, no los
              mismos años. No se puede saber si multar más cambió la cantidad de siniestros.
            </p>
            <p>
              Ubicamos cada multa en su esquina y contamos multas y siniestros en {formatCount(cobertura.zonas)} cuadrados de {data.lado} m. Si se descuenta el
              movimiento, medido con las multas por estacionar, el coeficiente de velocidad y luz roja baja de{" "}
              {correlation(rho)} a {correlation(velocidadRoja.zonasSinActividad)}.
            </p>
          </div>
          <div className="fact-table">
            <table>
              <caption className="sr-only">Coeficiente entre tipo de multa y siniestros</caption>
              <thead><tr><th scope="col">Tipo de multa</th><th scope="col">Por zona</th><th scope="col">Por esquina</th></tr></thead>
              <tbody>
                {([["Velocidad y luz roja, inspectores", velocidadRoja], ["Estacionamiento", estacionar], ["Cámaras fijas", camaras]] as const).map(([label, row]) => (
                  <tr key={label}><th scope="row">{label}</th><td>{correlation(row.zonas)}</td><td>{correlation(row.esquinas)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fact-note">
            {percent(cobertura.multasSinEsquina / cobertura.multas)} de las multas no se pudo ubicar. Las cámaras empezaron a multar en
            diciembre de 2016 y están en pocos lugares. Una parte de las muertes ocurre en rutas nacionales, que no controla la Intendencia.
          </p>
          <Links checked={data.checkedAt} items={[links.fines, links.crashes, links.deaths]} maps={[["Mapa de multas", "/calor?mapa=multas"], ["Mapa de siniestros", "/calor?mapa=siniestros"], ["Mapa de muertes", "/calor?mapa=fallecidos"]]} />
          <details className="fact-table">
            <summary>Ver los {data.barrios.length} barrios</summary>
            <div className="fact-table-scroll">
              <table>
                <thead><tr><th scope="col">Barrio</th><th scope="col">Fallecidos {deaths}</th><th scope="col">Multas por velocidad {fines}</th></tr></thead>
                <tbody>
                  {data.barrios.map((row) => (
                    <tr key={row.id}><th scope="row">{row.barrio}</th><td>{formatCount(row.fallecidos)}</td><td>{formatCount(row.multasVelocidad)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </details>
    </article>
  );
}

function HoursCard({ data }: { data: Traffic }) {
  const [group, setGroup] = useState<DayGroup>("todos");
  const crashes = periodLabel(data.periodos.siniestros);
  const week = riskByBand(data.horas, "todos");
  const bands = riskByBand(data.horas, group);
  const worst = week.reduce((a, b) => (b.indice > a.indice ? b : a));
  const top = bands.reduce((a, b) => (b.indice > a.indice ? b : a));
  const most = week.reduce((a, b) => (b.siniestros > a.siniestros ? b : a));
  const scale = Math.max(...(Object.keys(dayGroups) as DayGroup[]).flatMap((key) => riskByBand(data.horas, key).map((band) => band.indice)));
  return (
    <article className="fact-card" aria-labelledby="pregunta-horas-siniestros">
      <div className="fact-overview">
        <div>
          <p className="fact-topic">Tránsito</p>
          <h2 id="pregunta-horas-siniestros">¿A qué hora es más peligroso circular?</h2>
          <p className="fact-period">{formatCount(data.cobertura.siniestros)} siniestros con lesionados de {crashes}, el último año publicado con ubicación</p>
        </div>
        <div className="fact-result">
          <div className="fact-score">
            <strong>{worst.label} h</strong>
            <span>{percent(worst.indice - 1)} más riesgo grave que el promedio</span>
          </div>
        </div>
      </div>
      <p className="fact-reading">
        De {most.label} hay más siniestros ({formatCount(most.siniestros)}) porque circulan más vehículos. Por cada vehículo que
        circula, los siniestros con heridos graves o fallecidos son más frecuentes de noche.
      </p>
      <div className="traffic-hours">
        <div className="facts-topics" role="group" aria-label="Días">
          {(Object.keys(dayGroups) as DayGroup[]).map((key) => (
            <button key={key} onClick={() => setGroup(key)} aria-pressed={group === key}>{dayGroups[key].label}</button>
          ))}
        </div>
        <p className="traffic-unit">Siniestros graves por vehículo, según la hora. El promedio de la semana es 1.</p>
        <ol>
          {bands.map((band) => (
            <li key={band.label} data-top={band === top || undefined}>
              <span>{band.label}</span>
              <div><i style={{ width: `${(band.indice / scale) * 100}%` }} /><b style={{ left: `${(1 / scale) * 100}%` }} /></div>
              <strong>{decimal.format(band.indice)}</strong>
              <small>{formatCount(band.graves)} graves</small>
            </li>
          ))}
        </ol>
      </div>
      <details className="fact-evidence">
        <summary>Cómo se calculó · esquinas y datos <ChevronDown size={15} /></summary>
        <div className="fact-evidence-body">
          <div className="fact-reasoning">
            <p>
              Dividimos los siniestros graves o fatales de cada franja por los vehículos que contaron los sensores de la
              Intendencia en marzo, junio y octubre de {crashes}. Los sensores están en avenidas y representan peor a la periferia.
            </p>
            <p>
              Usamos {crashes}, el último año de lesionados publicado con ubicación. Con un año, las franjas con pocos casos pueden variar por azar.
            </p>
          </div>
          <Links checked={data.checkedAt} items={[links.crashes, links.counts]} maps={[["Mapa de siniestros graves", "/calor?mapa=siniestros&indicador=graves"]]} />
          <details className="fact-table">
            <summary>Ver las esquinas con {data.minimoEsquina} siniestros o más ({data.esquinas.length})</summary>
            <div className="fact-table-scroll">
              <table>
                <thead><tr><th scope="col">Esquina</th><th scope="col">Siniestros {crashes}</th><th scope="col">Graves o fatales</th></tr></thead>
                <tbody>
                  {data.esquinas.map((row) => (
                    <tr key={row.centro.join()}>
                      <th scope="row"><a href={`https://www.openstreetmap.org/?mlat=${row.centro[1]}&mlon=${row.centro[0]}#map=18/${row.centro[1]}/${row.centro[0]}`} target="_blank" rel="noreferrer">{street(row.esquina)}</a></th>
                      <td>{row.siniestros}</td><td>{row.graves}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </details>
    </article>
  );
}
