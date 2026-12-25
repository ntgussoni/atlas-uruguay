import type { HeatFilters, HeatRow, HeatView } from "@/lib/heatmaps";
import { ages, modelLabels, type Reach, type FirstSite, factors, factorLabels, type Comparison, type Facility } from "@/lib/urban";
import styles from "./heat.module.css";

const format = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 1 }).format;
const change = (value: number | null) => value === null ? "sin dato para comparar" : (value > 0 ? "+" : "") + format(value) + " %";
export const serviceLabels: Record<Facility, string> = {
  paradas: "Parada de ómnibus", salud: "Centro de ASSE", educacion: "Centro educativo público",
  policia: "Comisaría", bomberos: "Destacamento de bomberos", genero: "Unidad de violencia doméstica y género",
  escuelas: "Escuela o jardín público", liceos: "Liceo público", utu: "Sede de UTU", docentes: "Centro de formación docente",
  cargadores: "Cargador público de UTE", contenedores: "Contenedor domiciliario",
  caif: "Centro CAIF", espacios: "Espacio público", reciclaje: "Punto de reciclaje",
};

export function investmentCaveat({ servicio, modelo }: HeatFilters) {
  if (servicio === "policia" || servicio === "bomberos") return "La distancia al edificio no predice cuándo llegaría la ayuda.";
  if (servicio === "salud") return modelo === "primaria" ? "Solo contamos el primer nivel de ASSE. No sabemos quién está afiliado a ASSE." : "Contamos todos los centros de ASSE, aunque no todos atienden lo mismo.";
  if (servicio === "paradas") return modelo === "general" ? "Contamos cualquier parada, pase seguido el ómnibus o no." :
    "Suponemos que en la parada nueva pasan 6 ómnibus o más por hora " + (modelo === "lunes8" ? "el lunes a las 8." : "el domingo a las 22.");
  if (["educacion", "escuelas", "liceos", "caif", "utu", "docentes"].includes(servicio!)) return "Contamos personas de todas las edades, no solo estudiantes. No sabemos si hay cupos.";
  if (servicio === "cargadores") return "Contamos a todas las personas. No sabemos cuántas tienen un auto eléctrico.";
  return "Contamos a las personas según el Censo 2023.";
}

export function resultExplanation(row: HeatRow, filters: HeatFilters) {
  const limit = filters.minutos + " min o menos " + (filters.modelo === "vehiculo" ? "en vehículo" : "a pie");
  const cap = filters.modelo === "vehiculo" ? 5 : 15;
  if (filters.orden === "tiempo") return <>Sumamos lo que ahorraría cada persona a {limit}, en un viaje de ida. Si hoy alguien tarda más de {cap} min, contamos solo {cap}.</>;
  if (filters.orden === "mejora") return <>Contamos a quienes ya tenían el servicio a {limit} y ahorrarían {filters.ahorro} min o más.</>;
  if (!row.alcance) return <>Ninguna zona con personas quedaría a {limit} de este lugar.</>;
  if (!row.nuevoAcceso) return <>Las personas que quedarían a {limit} ya tienen otro servicio a ese tiempo o menos.{!!row.mejora && <> Aun así, {format(row.mejora)} ahorrarían {filters.ahorro} min o más.</>}</>;
  if (!row.conAccesoPrevio) return <>Hoy ninguna de estas personas tiene el servicio a {limit}. Con este lugar, lo tendrían.</>;
  return <>De {format(row.alcance!)} personas a {limit}, <b>{format(row.conAccesoPrevio)} ya tenían otro servicio así de cerca</b>. Solo contamos al resto.</>;
}

export function UrbanSummary({ view }: { view: HeatView }) {
  const { ciudad, residentesIncluidos, afectados, pierdenFrecuencia, alcance, foco, residentesSinRelevar } = view.cobertura as {
    ciudad?: Comparison; residentesIncluidos?: number; afectados?: number; pierdenFrecuencia?: number;
    alcance?: Reach[]; foco?: number; residentesSinRelevar?: number;
  };
  if (ciudad) return <p className={styles.summary}>Montevideo: de {format(ciudad.anterior)} a {format(ciudad.actual)} reclamos <b>({change(ciudad.variacion)})</b></p>;
  if (!residentesIncluidos) return null;
  if (afectados === undefined) return null;
  if (alcance) {
    const { edad } = view.filtros;
    const { servicio, personas, adultos, sinVeredas } = alcance[foco!];
    const share = (n: number) => Math.round(100 * n / residentesIncluidos) + " %";
    if (residentesSinRelevar !== undefined) return <p className={styles.summary}>{servicio} a 15 minutos o menos, al paso de {ages[edad!].nombre}: <b>{share(personas)}</b> contando las veredas, {share(sinVeredas)} sin contarlas. Sin color: falta relevar más de la mitad del recorrido. No contamos a las {format(residentesSinRelevar)} personas que viven ahí.</p>;
    return <p className={styles.summary}>{servicio} a 15 minutos o menos: <b>{share(personas)}</b> de las personas{edad !== "adultos" && <>, si todas caminaran como alguien de {ages[edad!].nombre}. Como alguien de {ages.adultos.nombre}: {share(adultos)}</>}. Censo 2023.</p>;
  }
  return <p className={styles.summary}>{view.escala === "transporte"
    ? <><b>{format(afectados)}</b> de {format(residentesIncluidos)} personas tienen menos de 3 ómnibus por hora cerca.</>
    : <>A <b>{format(afectados)}</b> de {format(residentesIncluidos)} personas les falta al menos un servicio.</>} Censo 2023.
    {pierdenFrecuencia !== undefined && <><br/>De ellas, <b>{format(pierdenFrecuencia)}</b> sí tienen 6 o más ómnibus por hora el lunes a las 8.</>}
  </p>;
}

export function UrbanDetails({ row, view }: { row: HeatRow; view: HeatView }) {
  const { base, revision, zonasExcluidas, residentesIncluidos, residentesEnZonas } = view.cobertura as {
    base?: FirstSite; revision: string; zonasExcluidas: number; residentesIncluidos: number; residentesEnZonas: number;
  };
  const comparison = row.comparacion;
  if (comparison) return <>
    <p>{(view.cobertura as { anterior: string }).anterior} · <b>{format(comparison.anterior)}</b></p>
    <p>{view.fecha} · <b>{format(comparison.actual)}</b></p>
    <p>{change(comparison.variacion)}. Subieron en {comparison.mesesEnAlza} de {view.filtros.meses} meses, comparando con el año anterior.</p>
    <a className={styles.series} href={"/calor?mapa=reclamos&indicador=" + view.filtros.indicador + "&mes=" + view.filtros.mes}>Ver mes a mes →</a>
  </>;
  if (!row.centro) return null;
  return <>
    {row.sitio ? <>
      <div className={styles.answer}>
        <strong>{format(row.valor)}</strong> {view.filtros.orden === "acceso" ? "personas se sumarían" :
          view.filtros.orden === "mejora" ? "personas ahorrarían " + view.filtros.ahorro + " min o más" : "minutos ahorrados en total"}
        <p>{resultExplanation(row, view.filtros)}</p>
        {base && <p>Con los dos lugares, <b>{format(row.totalCombinado!)} personas</b> tendrían el servicio cerca por primera vez.{!!row.solapamiento && <> A las {format(row.solapamiento)} que quedan cerca de los dos las contamos una sola vez.</>}</p>}
        {row.nuevaCoberturaAlternativa !== undefined && view.filtros.orden === "acceso" && <p>Si comparás con {view.filtros.modelo === "primaria" ? "toda ASSE" : "solo primer nivel"}, se sumarían <b>{format(row.nuevaCoberturaAlternativa)}</b>.</p>}
        {row.nuevasZonas!.length === 1 && view.filtros.orden === "acceso" && <p className={styles.emphasis}>Todas las personas que se sumarían viven en una sola zona.</p>}
        <small>{investmentCaveat(view.filtros)}</small>
      </div>
      <details className={styles.simulation}>
      <summary>Ver cálculo y supuestos</summary>
      <p>{modelLabels[view.filtros.modelo!]} · Zona {row.id} · Censo 2023</p>
      <div className={styles.sensitivity}>
        {row.sensibilidad!.map(s => <p key={s.minutos}>Con {s.minutos} min: <b>{format(s.valor)} {view.filtros.orden === "tiempo" ? "min" : "personas"}</b>, puesto {format(s.puesto)}</p>)}
      </div>
      <div className={styles.comparison}>
        <p>Personas que se sumarían <b>{format(row.nuevoAcceso!)}</b></p>
        <p>Personas que ahorrarían {view.filtros.ahorro} min o más <b>{format(row.mejora!)}</b></p>
        <p>Minutos ahorrados en total <b>{format(row.minutosPersona!)}</b></p>
      </div>
      <p>Puesto {format(row.puesto!)} de {format(view.filas.length)}. Si dos lugares empatan, comparten el puesto. Versión de los datos: {revision}.</p>
      <p>Contamos un viaje de ida por persona. Si hoy alguien tarda más de {view.filtros.modelo === "vehiculo" ? 5 : 15} min, contamos solo {view.filtros.modelo === "vehiculo" ? 5 : 15}. El ahorro mínimo solo se usa en «Acortar recorridos».</p>
      <p>Hoy, desde esta zona hasta el servicio más cercano: {row.minutosActuales} min. Medimos hasta la calle más cercana a cada servicio. En «Servicios a 15 minutos a pie» también sumamos el tramo hasta la puerta. Si cambiás entre a pie y en vehículo, el lugar propuesto puede cambiar.</p>
      <p>De quienes ya tenían el servicio cerca, {format(row.ahorroMenorUnMinuto!)} ahorrarían menos de 1 min y {format(row.ahorroDesdeUnMinuto!)}, 1 min o más.</p>
      <p>No pudimos calcular {format(zonasExcluidas)} zonas con {format(residentesEnZonas - residentesIncluidos)} personas, porque no se conectan con las calles del cálculo. Cerca del límite de Montevideo pueden faltar servicios. Acercá el mapa para separar los puntos.</p>
      <small>{row.sitio[1].toFixed(5)}, {row.sitio[0].toFixed(5)} · a {format(row.distanciaAlEje!)} m del punto de la zona</small>
      </details>
    </> : <>
      {view.escala === "transporte" && <p>{view.filtros.dia![0].toUpperCase() + view.filtros.dia!.slice(1)} a las {view.filtros.hora}. El lunes a las 8 pasan {row.lunes8} ómnibus por hora en la mejor parada cercana.</p>}
      {row.minutos && <div className={styles.facts}>
        {view.filtros.factores?.includes("frecuencia") && <p><span>Ómnibus frecuente</span><b data-gap={row.salidas! < 6}>{row.salidas} por hora</b></p>}
        {Object.entries(row.minutos).map(([name, minutes]) => <p key={name}>
          <span>{name}</span><b data-gap={minutes > 15}>{minutes} min{!!row.minutosExtra?.[name] && <small> (+{row.minutosExtra[name]} por veredas)</small>}</b>
        </p>)}
      </div>}
      {row.relevado !== undefined && <p>Veredas relevadas en {Math.round(100 * row.relevado)} % de los recorridos cercanos</p>}
      <p>{format(row.poblacion!)} personas · Censo 2023</p>
    </>}
    {!row.sitio && <small>Zona del censo {row.id}</small>}
  </>;
}

export function Factors({ selected, onChange }: { selected: typeof factors[number][]; onChange: (list: typeof factors[number][]) => void }) {
  return <details className={styles.factors}>
    <summary>Servicios elegidos: {selected.length} de {factors.length}</summary>
    <div>{factors.map((id, i) => <label key={id}><input type="checkbox" checked={selected.includes(id)}
      disabled={selected.length === 1 && selected.includes(id)}
      onChange={e => onChange(e.target.checked ? [...selected, id] : selected.filter(k => k !== id))}/>
      {factorLabels[i]}</label>)}</div>
  </details>;
}
