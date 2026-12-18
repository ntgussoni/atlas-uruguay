import type { Metadata } from "next";
import { ArrowDownToLine, ArrowUpRight, Database, Network, PlugZap } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import McpConnection from "@/components/mcp-connection";
import { loadCatalog } from "@/lib/public-data";
import styles from "./sources.module.css";
import { absoluteUrl, jsonLd, pageMetadata, siteName } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Fuentes de datos abiertos de Montevideo",
  description: "Fuentes oficiales, cobertura, licencias y descargas de Atlas Uruguay. Conectá el MCP para consultar los datos abiertos de Montevideo.",
  path: "/fuentes",
});

export default async function SourcesPage() {
  const catalog = await loadCatalog();
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "DataCatalog",
    "@id": absoluteUrl("/fuentes#catalog"),
    name: `${siteName}: fuentes de datos abiertos de Montevideo`,
    url: absoluteUrl("/fuentes"),
    inLanguage: "es-UY",
    publisher: { "@id": absoluteUrl("/#organization") },
    dateModified: catalog.generatedAt,
    dataset: catalog.sources.map((source) => ({
      "@type": "Dataset",
      name: source.title,
      description: `${source.description} Publicado por ${source.publisher}.`,
      url: absoluteUrl(`/fuentes#${source.id}`),
      sameAs: source.url,
      isBasedOn: source.url,
      creator: { "@type": "Organization", name: source.publisher },
      keywords: [source.group, "Montevideo", "Uruguay", "datos abiertos"],
      spatialCoverage: { "@type": "Place", name: "Montevideo, Uruguay" },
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
          <p>Consultá el origen, la cobertura y las condiciones de reutilización de cada conjunto que usa Atlas.</p>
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
                {source.date && <div><dt>{source.id === "stm-gtfs" ? "Vigencia publicada" : source.from ? "Período observado" : "Fecha de referencia"}</dt><dd>{source.from ? `${source.from} a ${source.date}` : source.date}</dd></div>}
                {source.fetchedAt && <div><dt>Fecha de descarga</dt><dd>{source.fetchedAt.slice(0, 10)}</dd></div>}
                <div><dt>Reutilización</dt><dd>{source.reuseTerms ?? source.license ?? "Consultar en la fuente"}</dd></div>
              </dl>
              <div className={styles.links}>
                <a className="explorer-link" href={source.url} target="_blank" rel="noreferrer">Abrir fuente <ArrowUpRight size={15} /></a>
                {source.file && <a className="explorer-link" href={source.file} download><ArrowDownToLine size={15} /> {source.file.endsWith("manifest.json") ? "Descargar índice" : "Descargar datos"}</a>}
              </div>
            </li>
          ))}
        </ul>

        <section className={styles.exports} aria-labelledby="atlas-exports">
          <h2 id="atlas-exports">Datos generados por Atlas</h2>
          <a className="explorer-link" href="/data/action.json" download><ArrowDownToLine size={15} /> Casos de Atlas Acción</a>
          <a className="explorer-link" href="/data/facts.json" download><ArrowDownToLine size={16} /> Comparaciones de Hechos</a>
          <a className="explorer-link" href="/data/graph.json" download><Network size={16} /> Relaciones del grafo</a>
        </section>

        <section className={styles.mcp} id="mcp" aria-labelledby="mcp-title">
          <div className="explorer-mark"><PlugZap size={21} /></div>
          <div>
            <h2 id="mcp-title">Conectar el MCP de Atlas</h2>
            <p>Agregá esta URL a un cliente MCP que admita Streamable HTTP. El acceso es público y de solo lectura.</p>
            <McpConnection endpoint="https://atlas-uruguay.vercel.app/mcp" />
            <details className={styles.tools}>
              <summary>Qué podés consultar</summary>
              <ul>
                <li><code>listar_fuentes</code> Organismos, licencias, cobertura y descargas.</li>
                <li><code>listar_indicadores</code> Nombres y códigos de las series por mes.</li>
                <li><code>consultar_serie</code> Conteos por barrio o para los 62 barrios de Montevideo.</li>
                <li><code>consultar_fichas</code> Las series, tasas, inventarios y límites usados por las fichas y el comparador.</li>
                <li><code>extraer_dataset</code> Capas, censos, comparaciones y búsquedas por padrón.</li>
                <li><code>extraer_dataset</code> Con <code>fuente: stm-live</code>, buses recientes por línea; con <code>fuente: stm-gtfs</code>, recorridos, paradas o líneas programadas.</li>
                <li><code>consultar_grafo</code> Relaciones entre barrios y líneas, con las paradas que las respaldan.</li>
                <li><code>consultar_accion</code> Casos por motivo, estado, ubicación o código, con evidencia y seguimiento.</li>
              </ul>
            </details>
          </div>
        </section>
      </main>
    </div>
  );
}
