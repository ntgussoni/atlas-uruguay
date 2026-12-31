import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, BusFront, Map as MapIcon, Sprout } from "lucide-react";
import ExplorerNav from "@/components/explorer-nav";
import { ranked, signed, unit, whole } from "@/components/explorer/format";
import { groupIcons } from "@/components/explorer/topic-icons";
import { busesPath, destinations, suburbanLines, type BusNetwork } from "@/lib/buses";
import { placeFrom, placePath, profile, towns } from "@/lib/lugares";
import { areaOf, countryReading, nationalPath, periodName, reading, type AreaRef, type National } from "@/lib/pais";
import { readPublicData } from "@/lib/public-data";
import { placeDescription, placeName } from "@/lib/share";
import { absoluteUrl, jsonLd, pageMetadata } from "@/lib/site";
import styles from "../../barrios/profiles.module.css";

type Props = { params: Promise<{ lugar: string[] }>; searchParams: Promise<{ con?: string | string[] }> };
const load = () => readPublicData<National>(nationalPath);
const kindOf = (ref: AreaRef) => ref.division === "departamento" ? "Departamento" : ref.division === "barrio" ? "Barrio de Montevideo" : "Localidad";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(), place = placeFrom(data, (await params).lugar);
  if (!place) return {};
  const { ref } = place, path = placePath(data, ref)!, name = placeName(data, ref);
  return pageMetadata({ title: ref.division === "barrio" ? `${name}: comparado con otros lugares` : ref.division === "departamento" ? `${name}: datos del departamento` : `${name}: datos de la localidad`,
    description: placeDescription(data, ref), path, image: { url: `/og${path}`, alt: `${name} en Atlas Uruguay` } });
}

export default async function PlacePage({ params, searchParams }: Props) {
  const [data, buses, { lugar }, { con }] = await Promise.all([load(), readPublicData<BusNetwork>(busesPath), params, searchParams]);
  const place = placeFrom(data, lugar);
  if (!place) notFound();
  const { ref, area } = place, own = placePath(data, ref)!;
  const department = areaOf(data, { division: "departamento", id: area.departamento })!;
  const paths = [...new Set([con ?? []].flat())].filter((path) => path && `/lugares/${path}` !== own).slice(0, 2);
  const others = paths.flatMap((path) => placeFrom(data, path.split("/")) ?? []);
  const isDepartment = ref.division === "departamento";
  const columns = [place, ...others], inside = towns(data, area.departamento);
  const parents = [...new Set(columns.filter((item) => item.ref.division !== "departamento").map((item) => item.area.departamento))]
    .map((id) => areaOf(data, { division: "departamento", id })!).filter((item) => !others.some((other) => other.ref.division === "departamento" && other.area.id === item.id));
  const sections = profile.flatMap(({ grupo, ids }) => {
    const rows = ids.flatMap((id) => {
      const cells = columns.map((item) => reading(data, id, [item.ref])), wide = parents.map((item) => reading(data, id, [{ division: "departamento", id: item.id }])), country = countryReading(data, id);
      const known = [...cells, ...wide].find((item) => item && item.valor !== null);
      return known && cells.some((item) => item && item.valor !== null) ? [{ id, known, cells, wide, country }] : [];
    });
    // Most rows of a group share their period, so the title says it once.
    const periods = rows.map(({ known }) => periodName(known.periodo)), period = periods.find((name) => periods.filter((other) => other === name).length > periods.length / 2);
    return rows.length ? [{ grupo, rows, period }] : [];
  });
  const missing = profile.filter(({ grupo }) => !sections.some((item) => item.grupo === grupo)).map(({ grupo }) => grupo.toLowerCase());
  const mapHref = `/?${ref.division === "departamento" ? `lugar=${ref.id}` : `area=${ref.division}.${ref.id}`}`;
  const ways = ref.division === "barrio" ? [] : destinations(buses, ref).slice(0, 8), lines = suburbanLines(buses, ref);
  const option = (path: string, name: string) => <option key={path} value={path.replace("/lugares/", "")}>{name}</option>;
  const cities = data.areas.localidad.filter((item) => item.departamento !== "MO" && item.departamento !== department.id).toSorted((a, b) => b.poblacion - a.poblacion).slice(0, 40).toSorted((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const listed = new Set([...data.areas.departamento.map(({ id }) => id), ...inside.map(({ id }) => id), ...cities.map(({ id }) => id)]);
  const cell = (item: ReturnType<typeof reading>) => item && item.valor !== null ? <><strong>{signed(item)}</strong>{ranked(item) && <small>Puesto {item.puesto} de {item.de}</small>}</> : <small>Sin dato propio</small>;
  const departmentUrl = absoluteUrl(placePath(data, { division: "departamento", id: department.id })!), url = absoluteUrl(own);
  const trail = [{ name: "Lugares", item: absoluteUrl("/lugares") }, ...(isDepartment ? [] : [{ name: department.nombre, item: departmentUrl }]), { name: area.nombre, item: url }];
  const structuredData = { "@context": "https://schema.org", "@graph": [
    { "@type": isDepartment ? "AdministrativeArea" : "Place", "@id": `${url}#place`, name: area.nombre, url, description: placeDescription(data, ref),
      containedInPlace: isDepartment ? { "@type": "Country", name: "Uruguay" } : { "@type": "AdministrativeArea", "@id": `${departmentUrl}#place`, name: department.nombre },
      ...(area.centro ? { geo: { "@type": "GeoCoordinates", latitude: area.centro[1], longitude: area.centro[0] } } : {}),
      additionalProperty: { "@type": "PropertyValue", name: "Habitantes", value: area.poblacion } },
    { "@type": "BreadcrumbList", itemListElement: trail.map((item, i) => ({ "@type": "ListItem", position: i + 1, ...item })) },
  ] };
  return <div className="explorer-shell">
    <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structuredData)} />
    <ExplorerNav active="lugares" />
    <main className="explorer-main">
      <div className={styles.breadcrumb}><Link href="/lugares">Lugares</Link>{!isDepartment && <><span>/</span><Link href={placePath(data, { division: "departamento", id: department.id })!}>{department.nombre}</Link></>}<span>/</span><span>{area.nombre}</span></div>
      <header className={styles.profileHero}>
        <div><small>{kindOf(ref)}</small><h1>{area.nombre}</h1><p>{whole.format(area.poblacion)} habitantes · {area.km2.toLocaleString("es-UY", { maximumFractionDigits: 1 })} km²</p></div>
        <div className={styles.actions}>
          <Link className={styles.primary} href={mapHref}><MapIcon size={17} /> Ver en el mapa</Link>
          <Link className={styles.secondary} href={`${mapHref}&ver=conexiones`}><BusFront size={17} /> Ver los ómnibus</Link>
          {isDepartment && <Link className={styles.secondary} href={`/humedad?lugar=${ref.id}#${ref.id}`}><Sprout size={17} /> Humedad del suelo</Link>}
          {ref.division === "barrio" && <Link className={styles.secondary} href={`/barrios/${ref.id}`}>Series mes a mes <ArrowRight size={16} /></Link>}
        </div>
      </header>

      <section className={styles.profileSection} aria-labelledby="datos">
        <div className={styles.sectionHead}><h2 id="datos">Datos y comparación</h2></div>
        <form method="get" className={`${styles.compareForm} ${styles.placeForm}`}>
          {[0, 1].map((index) => <label key={index}>{index ? "Y con" : "Comparar con"}<select name="con" defaultValue={paths[index] ?? ""}>
            <option value="">{index ? "Nada más" : "Elegí un lugar"}</option>
            {others[index] && !listed.has(others[index].ref.id) && option(placePath(data, others[index].ref)!, others[index].area.nombre)}
            <optgroup label="Departamentos">{data.areas.departamento.map((item) => option(placePath(data, { division: "departamento", id: item.id })!, item.nombre))}</optgroup>
            <optgroup label={department.id === "MO" ? "Barrios de Montevideo" : `Localidades de ${department.nombre}`}>{inside.toSorted((a, b) => a.nombre.localeCompare(b.nombre, "es")).map((item) => option(placePath(data, { division: department.id === "MO" ? "barrio" : "localidad", id: item.id })!, item.nombre))}</optgroup>
            <optgroup label="Otras ciudades">{cities.map((item) => option(placePath(data, { division: "localidad", id: item.id })!, item.nombre))}</optgroup>
          </select></label>)}
          <button type="submit" className={styles.primary}>Comparar <ArrowRight size={16} /></button>
        </form>
        {sections.map(({ grupo, rows, period }) => {
          const Icon = groupIcons[grupo];
          return <div className={styles.placeGroup} key={grupo}><h3><Icon size={18} aria-hidden="true" /> {grupo}{period && <small>{period}</small>}</h3>
            <div className={styles.tableScroll}><table className={styles.dataTable}>
              <thead><tr><th scope="col">Dato</th>{columns.map((item) => <th scope="col" key={item.ref.id}>{item.area.nombre}</th>)}{parents.map((item) => <th scope="col" key={item.id}>Todo {item.nombre}</th>)}<th scope="col">Uruguay</th></tr></thead>
              <tbody>{rows.map(({ id, known, cells, wide, country }) => <tr key={id}>
                <th scope="row">{known.indicador.etiqueta}<small>{[unit(known), periodName(known.periodo) !== period && periodName(known.periodo)].filter(Boolean).join(" · ")}</small></th>
                {[...cells, ...wide].map((item, i) => <td key={i}>{cell(item)}</td>)}
                <td>{country ? <strong>{signed(country)}</strong> : <small>Sin total</small>}</td></tr>)}</tbody>
            </table></div></div>;
        })}
        {missing.length > 0 && !isDepartment && <p className={styles.footnote}>Los datos de {missing.join(" y ")} se publican por departamento o seccional policial: <Link href={placePath(data, { division: "departamento", id: department.id })!}>ver los de todo {department.nombre}</Link>.</p>}
        <p className={styles.footnote}>El puesto va de mayor a menor, entre los departamentos, las localidades del mismo departamento o los barrios. Qué mide cada dato y sus límites están en <Link href="/fuentes">Fuentes</Link> y en el mapa.</p>
      </section>

      {(ways.length > 0 || lines.length > 0) && <section className={styles.profileSection} aria-labelledby="omnibus">
        <div className={styles.sectionHead}><h2 id="omnibus">Ómnibus sin trasbordo</h2><Link className="explorer-link" href={`${mapHref}&ver=conexiones`}>Ver horarios y empresas <ArrowRight size={15} /></Link></div>
        {ways.length > 0 && <ul className={styles.inventory}>{ways.map((item) => <li key={item.id}><h3>{item.nombre || areaOf(data, { division: "departamento", id: item.id })!.nombre}</h3><strong>{whole.format(item.semana)}</strong><small>ómnibus por semana</small></li>)}</ul>}
        {lines.length > 0 && <p className={styles.footnote}>Líneas suburbanas que paran acá: {lines.map(({ linea }) => linea.codigo).join(", ")}.</p>}
      </section>}

      {isDepartment && <section className={styles.profileSection} aria-labelledby="dentro">
        <div className={styles.sectionHead}><h2 id="dentro">{ref.id === "MO" ? "Barrios" : "Localidades"} de {area.nombre}</h2>{ref.id === "MO" && <Link className="explorer-link" href="/comparar">Comparar barrios mes a mes <ArrowRight size={15} /></Link>}</div>
        <ul className={styles.directory}>{inside.map((item) => <li key={item.id}><Link href={placePath(data, { division: ref.id === "MO" ? "barrio" : "localidad", id: item.id })!}><span><strong>{item.nombre}</strong><small>{whole.format(item.poblacion)} habitantes</small></span></Link></li>)}</ul>
      </section>}
    </main>
  </div>;
}
