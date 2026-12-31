import type { Metadata } from "next";
import { ArrowDownToLine, ArrowUpRight, Database, Network, PlugZap } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import McpGuide from "@/components/mcp-guide";
import { loadCatalog } from "@/lib/public-data";
import styles from "./sources.module.css";
import { absoluteUrl, jsonLd, pageMetadata, siteName } from "@/lib/site";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Fuentes de datos abiertos de Uruguay",
  description: "De dónde sale cada dato de Atlas Uruguay: organismos, períodos, licencias y descargas. Conectá Claude o ChatGPT por MCP para consultarlos.",
  path: "/fuentes",
  image: pageCard("fuentes"),
});

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export default async function SourcesPage() {
  const catalog = await loadCatalog();
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "DataCatalog",
    "@id": absoluteUrl("/fuentes#catalog"),
    name: `${siteName}: fuentes de datos abiertos de Uruguay`,
    url: absoluteUrl("/fuentes"),
    inLanguage: "es-UY",
    publisher: { "@id": absoluteUrl("/#organization") },
    dateModified: catalog.generatedAt,
    dataset: catalog.sources.map((source) => ({
      "@type": "Dataset",
      name: source.title,
      description: `${source.description} Publicado por ${source.publisher}.`,
      url: absoluteUrl(`/fuentes#${source.id}`),
      sameAs: absoluteUrl(source.url),
      isBasedOn: absoluteUrl(source.url),
      creator: { "@type": "Organization", name: source.publisher },
      keywords: [source.group, ...(/^(pais|sat|humedad)-/.test(source.id) ? [] : ["Montevideo"]), "Uruguay", "datos abiertos"],
      spatialCoverage: { "@type": "Place", name: /^(pais|sat|humedad)-/.test(source.id) ? "Uruguay" : "Montevideo, Uruguay" },
      ...(source.from || source.date ? { temporalCoverage: source.from ? `${source.from}/${source.date ?? ".."}` : source.date } : {}),
      ...(source.reuseTerms ?? source.license ? { license: source.reuseTerms ?? source.license } : {}),
      ...(source.file ? { distribution: { "@type": "DataDownload", contentUrl: absoluteUrl(source.file), encodingFormat: source.file.endsWith(".geojson") ? "application/geo+json" : "application/json" } } : {}),
    })),
  };

  return (
    <div className="explorer-shell">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structuredData)} />
      <ExplorerNav active="fuentes" />
      <main className="explorer-main">
        <div className="explorer-intro">
          <div className="explorer-mark"><Database size={22} /></div>
          <h1>Fuentes de datos</h1>
          <p>De dónde sale cada dato de Atlas, qué período cubre y cómo podés volver a usarlo.</p>
          <a className="explorer-link" href="#mcp"><PlugZap size={16} /> Conectar el MCP</a>
        </div>

        <div className={styles.directoryHeader}>
          <h2>{catalog.sources.length} fuentes</h2>
          <a className="explorer-link" href="/data/catalog.json" download><ArrowDownToLine size={16} /> Catálogo JSON</a>
        </div>
        <ul className={styles.directory}>
          {catalog.sources.map((source) => (
            <li className={styles.source} id={source.id} key={source.id}>
              <span className={styles.group}>{source.group}</span>
              <h3>{source.title}</h3>
              <span className={styles.publisher}>{source.publisher}</span>
              <p>{source.description}</p>
              <dl className={styles.metadata}>
                {source.date && <div><dt>{source.id === "stm-gtfs" ? "Horario válido" : source.from ? "Período" : "Fecha del dato"}</dt><dd>{source.from ? `${source.from} a ${source.date}` : source.date}</dd></div>}
                {source.fetchedAt && <div><dt>Descargado el</dt><dd>{source.fetchedAt.slice(0, 10)}</dd></div>}
                <div><dt>Condiciones de uso</dt><dd>{source.reuseTerms ?? source.license ?? "Consultar en la fuente"}</dd></div>
                {source.mcp && <div><dt>En el MCP</dt><dd><code>{source.mcp}</code></dd></div>}
              </dl>
              <div className={styles.links}>
                <a className="explorer-link" href={source.url} target="_blank" rel="noreferrer">Abrir fuente <ArrowUpRight size={15} /></a>
                {source.id === "calor-inversion" && <a className="explorer-link" href={source.resourceUrl} download><ArrowDownToLine size={15} /> Calles para vehículos</a>}
                {source.file && <a className="explorer-link" href={source.file} download><ArrowDownToLine size={15} /> {source.file.endsWith("manifest.json") ? "Descargar índice" : "Descargar datos"}</a>}
              </div>
            </li>
          ))}
        </ul>

        <section className={styles.exports} aria-labelledby="atlas-exports">
          <h2 id="atlas-exports">Datos calculados por Atlas</h2>
          <a className="explorer-link" href="/data/action.json" download><ArrowDownToLine size={15} /> Casos de Atlas Acción</a>
          <a className="explorer-link" href="/data/facts.json" download><ArrowDownToLine size={16} /> Comparaciones de Hechos</a>
          <a className="explorer-link" href="/data/traffic.json" download><ArrowDownToLine size={16} /> Hechos de tránsito</a>
          <a className="explorer-link" href="/data/hechos-veredas.json" download><ArrowDownToLine size={16} /> Hechos de veredas</a>
          <a className="explorer-link" href="/data/graph.json" download><Network size={16} /> Relaciones del grafo</a>
        </section>

        <section className={styles.mcp} id="mcp" aria-labelledby="mcp-title">
          <div className="explorer-mark"><PlugZap size={21} /></div>
          <div>
            <h2 id="mcp-title">Conectar el MCP de Atlas</h2>
            <McpGuide />
            <details className={styles.tools}>
              <summary>Qué podés consultar</summary>
              <ul>
                <li><code>listar_fuentes</code> Organismos, licencias, cobertura y descargas.</li>
                <li><code>listar_indicadores</code> Nombres y códigos de las series por mes.</li>
                <li><code>consultar_serie</code> Conteos por barrio o para los 62 barrios de Montevideo.</li>
                <li><code>consultar_pais</code> Denuncias, homicidios, población, hogares, minutos a pie, valor del terreno y lugares de todo el país, por departamento, seccional, localidad, barrio o zona censal. También el uso del suelo rural, el ganado y el tamaño de las explotaciones por área del censo agropecuario. El valor del terreno y el año de construcción, también en cuadrados de 250 m.</li>
                <li><code>consultar_padron</code> Superficie, valor catastral y ubicación de un padrón en cualquier departamento.</li>
                <li><code>consultar_omnibus</code> Qué ómnibus salen directo de un departamento, una localidad o un barrio, a dónde llegan, con qué empresa y a qué hora.</li>
                <li><code>consultar_accion_pais</code> Cuántas personas viven lejos de cada servicio y qué localidades tienen roturas de agua que se repiten.</li>
                <li><code>consultar_satelite</code> Imágenes satelitales por fecha: radar, fotos, agua, humedad del suelo, vegetación, temperatura, cambios y luces de noche.</li>
                <li><code>consultar_humedad</code> Qué tan seco está el suelo de cada departamento frente a las mismas fechas de otros años, y la serie por día.</li>
                <li><code>consultar_fichas</code> Las series, tasas, inventarios y límites usados por las fichas y el comparador.</li>
                <li><code>extraer_dataset</code> Capas, censos, comparaciones y búsquedas por padrón.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: hechos-transito</code> y <code>tabla</code>, multas y siniestros por zona, barrio, esquina u hora.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: plan-veredas</code>, los padrones del Plan Veredas. Con <code>padron</code>, si uno está en la lista y cuántos metros de vereda hay que reparar. Con <code>fuente: hechos-veredas</code>, los datos de esa sección.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: stm-live</code>, buses recientes por línea; con <code>fuente: stm-gtfs</code>, recorridos, paradas o líneas programadas.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: ute-live</code>, qué cargadores de autos eléctricos están libres ahora, por <code>estado</code>, <code>conector</code>, <code>red</code>, <code>potencia_minima</code> y <code>cable</code>.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: stm-horarios</code>, <code>parada</code> y <code>dia</code>, la hora prevista de cada ómnibus en esa parada.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: stm-line-details</code>, variantes, paradas y salidas por hora semanal; con <code>fuente: stm-corridors</code>, celdas atravesadas por las líneas. Ambos admiten el filtro <code>linea</code>.</li>
                <li><code>consultar_calor</code> Los mapas de calor: servicios que faltan, ómnibus por hora y de noche, líneas y distancias a servicios, valor del terreno, reclamos y denuncias por mes, recolección de basura, población y la simulación de dónde sumar un servicio.</li>
                <li><code>consultar_calor</code> En Seguridad, consultá <code>arrebatos</code>, <code>rapinas-peatones</code> y <code>rapinas-motociclistas</code> con <code>franja</code> todo o noche. En <code>microzonas</code>, elegí una de esas categorías o <code>todos</code>. Para <code>homicidios</code>, elegí la seccional con <code>zona</code>.</li>
                <li><code>consultar_calor</code> En Alumbrado, consultá <code>alumbrado</code> por barrio o <code>alumbrado-100m</code> por cuadro con el indicador <code>reclamos</code> o <code>meses</code>. Usá <code>zona</code> con el identificador de la fila.</li>
                <li><code>consultar_calor</code> Con <code>mapa: veredas</code>, el estado de cada vereda relevada por la Intendencia. Filtrá por estado con <code>indicador</code>.</li>
                <li><code>consultar_grafo</code> Relaciones entre barrios y líneas, con las paradas que las respaldan.</li>
                <li><code>consultar_hechos</code> Hipótesis, propósito, límites y datos del gráfico por tema y barrio. Usá el tema <code>noche</code> para cruzar denuncias nocturnas y alumbrado.</li>
                <li><code>consultar_accion</code> Casos por motivo, estado, ubicación o código, con evidencia y seguimiento. El motivo <code>821</code> corresponde a alumbrado público.</li>
              </ul>
            </details>
          </div>
        </section>
      </main>
    </div>
  );
}
