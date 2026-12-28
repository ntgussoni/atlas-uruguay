import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownToLine, ArrowRight } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import { profileDataPath } from "@/lib/profiles";
import { loadProfiles } from "@/lib/public-data";
import styles from "../profiles.module.css";
import { pageMetadata } from "@/lib/site";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Método de las fichas de barrio",
  description: "Cómo Atlas Uruguay calcula conteos, tasas por 1.000 residentes, cambios interanuales e inventarios de cada barrio de Montevideo, con archivos y hashes para reproducirlo.",
  path: "/barrios/metodo",
  image: pageCard("barrios"),
});

/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

export default async function ProfileMethodPage() {
  const data = await loadProfiles();
  return (
    <div className="explorer-shell">
      <ExplorerNav active="lugares" />
      <main className="explorer-main">
        <div className={styles.breadcrumb}><Link href="/barrios">Barrios</Link><span>/</span><span>Método</span></div>
        <div className="explorer-intro"><h1>Cómo se calculan las fichas</h1><p>La ficha, el comparador y el MCP usan el mismo archivo público.</p></div>
        <section className={styles.method}>
          <h2>Qué cuenta cada indicador</h2>
          <p>Las denuncias se agrupan por barrio y mes de ocurrencia. Los reclamos se agrupan por barrio y mes de ingreso. Las cifras reflejan los registros que recibe cada organismo. Cada indicador toma los meses completos que declara su fuente. Un mes sin cobertura aparece vacío. Si hay cobertura y cero registros, aparece 0.</p>
          <h2>Tasas, cambios y referencia de Montevideo</h2>
          <p>La tasa es el conteo dividido por la población de referencia, multiplicado por 1.000. Usamos el Censo 2011 y el Censo 2023. Entre ambos interpolamos en línea recta. Para los años posteriores se mantiene la población ponderada de 2023 como base fija. La tasa refiere a residentes censados y el conteo incluye registros donde pueden intervenir visitantes.</p>
          <p>La tasa de los 62 barrios divide la suma de registros por la suma de residentes. El cambio frente al año anterior usa exactamente los mismos meses. Cuando falta un mes comparable se omite la comparación. Los porcentajes relativos se calculan dividiendo la diferencia por el valor de referencia. Se omiten cuando la referencia es cero.</p>
          <h2>Inventarios y límites</h2>
          <p>Los locales educativos corresponden a ANEP: inicial y primaria, secundaria, sedes y anexos de UTU y formación docente. CAIF usa el inventario SIG MIDES publicado por el MVOT. Los destacamentos de bomberos, comisarías y unidades de violencia doméstica y género conservan las fechas de publicación del Ministerio del Interior. Las ubicaciones no indican matrícula, cupos ni tiempos de respuesta. Los inventarios incluyen los registros clasificados como Montevideo por cada fuente.</p>
          <p>Cada inventario conserva la fecha de consulta o de publicación indicada en su fuente. Atlas ubica cada punto en el polígono publicado del barrio. Los puntos fuera del área o asociados a más de un polígono quedan sin asignar. Los espacios públicos representan plazas, plazoletas, espacios libres y playas por un punto interior de cada polígono municipal. Las unidades de salud corresponden a ASSE. Cada registro puede compartir ubicación con otro.</p>
          <p>Los tipos de espacios y unidades asistenciales se agrupan por la categoría del registro oficial. El CSV conserva el código original. Las series de rapiñas y hurtos muestran el total y algunos subtipos de interés. Los subtipos forman parte de ese total.</p>
          <p>Una línea STM cuenta una vez por barrio si tiene allí al menos una parada oficial. El total de Montevideo cuenta líneas distintas. La superficie y los tramos de borde se miden en metros con la proyección UTM 21 sur. En las fichas aparecen los barrios cuyos polígonos publicados comparten al menos {data.boundaryMinimumMetres} metros de límite.</p>
          <h2>Archivos y versión</h2>
          <p>GitHub Actions vuelve a generar las fichas cuando Atlas actualiza las fuentes. El JSON contiene las filas mensuales por barrio, los inventarios, los censos y el SHA-256 de cada insumo. Para repetir la compilación, usá <code>python3 scripts/build-profiles.py</code> sobre los archivos de la misma versión. En MCP, <code>consultar_fichas</code> devuelve los resultados y las filas usadas en el cálculo.</p>
          <div className={styles.actions}>
            <a className={styles.primary} href={profileDataPath} download><ArrowDownToLine size={16} /> Descargar datos y hashes</a>
            <Link href="/fuentes" className={styles.secondary}>Catálogo de fuentes <ArrowRight size={16} /></Link>
          </div>
          <dl className={styles.hashes}>
            {data.inputs.map((input) => <div key={input.file}><dt><a href={`/data/${input.file}`}>{input.file}</a></dt><dd><code>{input.sha256}</code></dd></div>)}
          </dl>
        </section>
      </main>
    </div>
  );
}
