import Link from "next/link";
import { Droplets, Footprints, Map as MapIcon, Repeat2 } from "lucide-react";
import AutoSelect from "./auto-select";
import Info from "@/components/explorer/info";
import { whole } from "@/components/explorer/format";
import { TopicIcon } from "@/components/explorer/topic-icons";
import { MONTHS } from "@/lib/data";
import { placePath } from "@/lib/lugares";
import { breaks, farFrom, type Needs } from "@/lib/needs";
import { areaOf, type National } from "@/lib/pais";
import styles from "./needs.module.css";

export const themes = { lejos: "Servicios lejos", agua: "Roturas de agua", reclamos: "Reclamos repetidos" } as const;
export type Theme = keyof typeof themes;
const themeIcons = { lejos: Footprints, agua: Droplets, reclamos: Repeat2 };
const share = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 1 });
const month = (value: string) => `${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;

export function ThemeTabs({ active, lugar }: { active: Theme; lugar?: string }) {
  return <nav className={styles.themes} aria-label="Qué mirar">{(Object.keys(themes) as Theme[]).map((theme) => {
    const Icon = themeIcons[theme], params = new URLSearchParams({ tema: theme, ...(lugar && theme !== "reclamos" && { lugar }) });
    return <Link key={theme} href={`/accion?${params}`} aria-current={active === theme ? "page" : undefined}><Icon size={17} aria-hidden="true" /> {themes[theme]}{theme === "reclamos" && <small>Montevideo</small>}</Link>;
  })}</nav>;
}

export default function NeedsView({ data, needs, theme, lugar, servicio }: { data: National; needs: Needs; theme: "lejos" | "agua"; lugar?: string; servicio: string }) {
  const department = lugar ? areaOf(data, { division: "departamento", id: lugar }) : undefined;
  const service = needs.lejos.find(({ id }) => id === servicio)!, far = theme === "lejos" ? farFrom(data, needs, service.id, department?.id) : [];
  const broken = theme === "agua" ? breaks(data, needs, department?.id) : [], most = far[0]?.personas ?? 1;
  const total = far.reduce((sum, row) => sum + row.personas, 0), all = department ? needs.lejos.find(({ id }) => id === servicio)!.personas.departamento[department.id] ?? 0 : total;
  const kind = !department ? "Departamento" : department.id === "MO" ? "Barrio" : "Localidad", division = !department ? "departamento" as const : department.id === "MO" ? "barrio" as const : "localidad" as const;
  const place = department?.nombre ?? "Uruguay";
  return <main className={`explorer-main ${styles.page}`}>
    <h1>Dónde falta algo</h1>
    <ThemeTabs active={theme} lugar={department?.id} />
    <form className={styles.filters} action="/accion" key={`${theme}-${lugar}-${servicio}`}>
      <input type="hidden" name="tema" value={theme} />
      <label>Dónde<AutoSelect name="lugar" defaultValue={department?.id ?? ""}><option value="">Todo Uruguay</option>{data.areas.departamento.map((area) => <option key={area.id} value={area.id}>{area.nombre}</option>)}</AutoSelect></label>
      {theme === "lejos" && <label>Servicio<AutoSelect name="servicio" defaultValue={service.id}>{needs.lejos.map((item) => <option key={item.id} value={item.id}>{item.etiqueta}</option>)}</AutoSelect></label>}
      <noscript><button type="submit">Ver</button></noscript>
    </form>

    {theme === "lejos" ? <>
      <div className={styles.lead}><span className={styles.icon}><TopicIcon id={`a-pie-${service.id}`} grupo="Cerca de casa" size={24} /></span>
        <div><strong>{whole.format(all)}</strong> personas viven a más de {needs.minutos} minutos a pie en {place} <Info label="Cómo se calcula"><p>Tiempo por las calles desde cada zona del Censo 2023 hasta el lugar más cercano, a 80 metros por minuto. Incluye a quienes viven en el campo.</p><p>Las localidades no suman el total del departamento, porque no cubren la zona rural.</p></Info>
          <small>{service.etiqueta}</small></div></div>
      {far.length ? <ol className={styles.rows}>{far.map(({ area, personas, parte }) => <li key={area.id}>
        <span className={styles.name}>{department ? <Link href={placePath(data, { division, id: area.id })!}>{area.nombre}</Link> : <Link href={`/accion?tema=lejos&servicio=${service.id}&lugar=${area.id}`}>{area.nombre}</Link>}<small>{share.format(parte)}% de su población</small></span>
        <span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.max(1, personas / most * 100)}%` }} /></span>
        <b>{whole.format(personas)}</b>
        <Link className={styles.map} href={`/?mapa=a-pie-${service.id}&${department ? `area=${division}.${area.id}` : `lugar=${area.id}`}`} aria-label={`Ver ${area.nombre} en el mapa`} title="Ver en el mapa"><MapIcon size={17} /></Link></li>)}</ol>
        : <p>Ninguna {kind.toLowerCase()} tiene población a más de {needs.minutos} minutos.</p>}
    </> : <>
      <div className={styles.lead}><span className={styles.icon}><Droplets size={24} /></span>
        <div><strong>{broken.filter((row) => row.meses === 12).length}</strong> localidades con roturas de agua todos los meses en {place} <Info label="Cómo se calcula"><p>Reclamos por roturas de cañerías que recibió OSE entre {month(needs.roturas.desde)} y {month(needs.roturas.hasta)}. Varios reclamos pueden ser por la misma rotura.</p></Info>
          <small>{month(needs.roturas.desde)} a {month(needs.roturas.hasta)}</small></div></div>
      {broken.length ? <div className={styles.table}><table><thead><tr><th scope="col">Localidad</th><th scope="col">Meses con roturas</th><th scope="col">Reclamos</th><th scope="col">Cada 1.000 hab.</th><th scope="col"><span className="sr-only">Mapa</span></th></tr></thead>
        <tbody>{broken.slice(0, 100).map(({ area, reclamos, meses, cada }) => <tr key={area.id}>
          <th scope="row"><Link href={placePath(data, { division: "localidad", id: area.id })!}>{area.nombre}</Link>{!department && <small>{areaOf(data, { division: "departamento", id: area.departamento })!.nombre}</small>}</th>
          <td><span className={styles.months} aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} data-on={i < meses || undefined} />)}</span> {meses} de 12</td><td>{whole.format(reclamos)}</td><td>{cada === null || area.poblacion < 500 ? "Sin tasa" : share.format(cada)}</td>
          <td><Link className={styles.map} href={`/?mapa=roturas-agua&area=localidad.${area.id}`} aria-label={`Ver ${area.nombre} en el mapa`} title="Ver en el mapa"><MapIcon size={17} /></Link></td></tr>)}</tbody></table></div>
        : <p>No hay roturas registradas en localidades de {place}.</p>}
      {broken.length > 100 && <p className={styles.note}>Se muestran 100 de {broken.length} localidades. Elegí un departamento para ver las demás.</p>}
    </>}
  </main>;
}
