import type { HeatFilters, HeatRow, HeatView } from "@/lib/heatmaps";
import { modelLabels, type FirstSite, factors, factorLabels, type Comparison, type Facility } from "@/lib/urban";
import styles from "./heat.module.css";

const format = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 1 }).format;
const change = (value: number | null) => value === null ? "sin base porcentual" : (value > 0 ? "+" : "") + format(value) + " %";
export const serviceLabels: Record<Facility, string> = {
  paradas: "Parada de ómnibus", salud: "Centro de ASSE", educacion: "Centro educativo público",
  policia: "Comisaría", bomberos: "Destacamento de bomberos", genero: "Unidad de violencia doméstica y género",
  escuelas: "Escuela o jardín público", liceos: "Liceo público", utu: "Sede de UTU", docentes: "Centro de formación docente",
  cargadores: "Cargador público de UTE", contenedores: "Contenedor domiciliario",
  caif: "Centro CAIF", espacios: "Espacio público", reciclaje: "Punto de reciclaje",
};

export function investmentCaveat({ servicio, modelo }: HeatFilters) {
  if (servicio === "policia" || servicio === "bomberos") return "La distancia al edificio no predice cuándo llegaría la ayuda.";
  if (servicio === "salud") return modelo === "primaria" ? "Solo se compara el primer nivel de ASSE, sin verificar afiliación." : "Incluye todos los centros de ASSE, aunque ofrezcan distinta atención.";
  if (servicio === "paradas") return modelo === "general" ? "Cuenta cualquier parada, sin considerar horarios." :
    "Se suponen al menos seis salidas por hora " + (modelo === "lunes8" ? "el lunes a las 8." : "el domingo a las 22.");
  if (["educacion", "escuelas", "liceos", "caif", "utu", "docentes"].includes(servicio!)) return "Se cuentan todas las edades, sin estimar la demanda de cupos.";
  if (servicio === "cargadores") return "Se cuentan vecinos, sin datos de cuántos tienen un vehículo eléctrico.";
  return "Se estima cercanía con la población del Censo 2023.";
}

export function resultExplanation(row: HeatRow, filters: HeatFilters) {
  const limit = filters.minutos + " min o menos " + (filters.modelo === "vehiculo" ? "en vehículo" : "a pie");
  if (filters.orden === "tiempo") return <>Sumamos el ahorro de una ida por vecino a {limit}. El viaje anterior se cuenta hasta {filters.modelo === "vehiculo" ? 5 : 15} min.</>;
  if (filters.orden === "mejora") return <>Contamos a quienes ya estaban a {limit} y ahorrarían al menos {filters.ahorro} min.</>;
  if (!row.alcance) return <>Ninguna zona habitada de la red quedaría a {limit} de este sitio.</>;
  if (!row.nuevoAcceso) return <>Quienes quedarían a {limit} ya tienen otro punto dentro de ese tiempo.{!!row.mejora && <> Aun así, {format(row.mejora)} ahorrarían al menos {filters.ahorro} min.</>}</>;
  if (!row.conAccesoPrevio) return <>Hoy no tienen un punto del inventario a {limit}. Con este sitio, quedarían dentro de ese tiempo.</>;
  return <>De {format(row.alcance!)} vecinos a {limit}, <b>{format(row.conAccesoPrevio)} ya estaban así de cerca</b>. Solo sumamos al resto.</>;
}

export function UrbanSummary({ view }: { view: HeatView }) {
  const { ciudad, residentesIncluidos, afectados, pierdenFrecuencia } = view.cobertura as {
    ciudad?: Comparison; residentesIncluidos?: number; afectados?: number; pierdenFrecuencia?: number;
  };
  if (ciudad) return <p className={styles.summary}>Montevideo · {format(ciudad.anterior)} → {format(ciudad.actual)} <b>{change(ciudad.variacion)}</b></p>;
  if (!residentesIncluidos) return null;
  if (afectados === undefined) return null;
  return <p className={styles.summary}><b>{format(afectados)}</b> de {format(residentesIncluidos)} residentes {view.escala === "transporte"
    ? "con menos de 3 salidas/h" : "con alguna carencia"} · INE 2023
    {pierdenFrecuencia !== undefined && <><br/>De ellos, <b>{format(pierdenFrecuencia)}</b> tienen 6 o más salidas el lunes a las 8.</>}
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
    <p>{change(comparison.variacion)} · Subieron en {comparison.mesesEnAlza} de {view.filtros.meses} meses frente al año anterior.</p>
    <a className={styles.series} href={"/calor?mapa=reclamos&indicador=" + view.filtros.indicador + "&mes=" + view.filtros.mes}>Ver serie mensual →</a>
  </>;
  if (!row.centro) return null;
  return <>
    {row.sitio ? <>
      <div className={styles.answer}>
        <strong>{format(row.valor)}</strong> {view.filtros.orden === "acceso" ? "personas más" :
          view.filtros.orden === "mejora" ? "personas ahorrarían tiempo" : "minutos en total"}
        <p>{resultExplanation(row, view.filtros)}</p>
        {base && <p>Entre ambos sitios, <b>{format(row.totalCombinado!)} vecinos</b> quedarían dentro del límite por primera vez.{!!row.solapamiento && <> Descontamos {format(row.solapamiento)} que aparecen en ambos.</>}</p>}
        {row.nuevaCoberturaAlternativa !== undefined && view.filtros.orden === "acceso" && <p>Si comparás con {view.filtros.modelo === "primaria" ? "toda ASSE" : "solo primer nivel"}, se sumarían <b>{format(row.nuevaCoberturaAlternativa)}</b>.</p>}
        {row.nuevasZonas!.length === 1 && view.filtros.orden === "acceso" && <p className={styles.emphasis}>Toda la nueva cobertura depende de una sola zona censal.</p>}
        <small>{investmentCaveat(view.filtros)}</small>
      </div>
      <details className={styles.simulation}>
      <summary>Ver cálculo y supuestos</summary>
      <p>{modelLabels[view.filtros.modelo!]} · Zona {row.id} · Censo 2023</p>
      <div className={styles.sensitivity}>
        {row.sensibilidad!.map(s => <p key={s.minutos}>A {s.minutos} min · <b>{format(s.valor)} {view.filtros.orden === "tiempo" ? "min" : "personas"}</b> · puesto {format(s.puesto)}</p>)}
      </div>
      <div className={styles.comparison}>
        <p>Nueva cobertura <b>{format(row.nuevoAcceso!)}</b></p>
        <p>Ya cubiertos con ahorro ≥{view.filtros.ahorro} min <b>{format(row.mejora!)}</b></p>
        <p>Ahorro acotado · min-persona <b>{format(row.minutosPersona!)}</b></p>
      </div>
      <p>Puesto {format(row.puesto!)} de {format(view.filas.length)}. Los empates comparten puesto. Versión {revision}.</p>
      <p>Una ida por residente dentro del umbral, con trayecto previo limitado a {view.filtros.modelo === "vehiculo" ? 5 : 15} min. El ahorro mínimo solo se aplica a «Acortar recorridos».</p>
      <p>Desde el punto censal al inventario actual · {row.minutosActuales} min. Se mide hasta la calle más cercana a cada destino. En Ciudad de 15 minutos se suma también el tramo hasta la puerta. El sitio puede cambiar al cambiar de red.</p>
      <p>Entre quienes ya estaban dentro, {format(row.ahorroMenorUnMinuto!)} ahorrarían menos de 1 min y {format(row.ahorroDesdeUnMinuto!)} al menos 1 min.</p>
      <p>Se omiten {format(zonasExcluidas)} zonas habitadas con {format(residentesEnZonas - residentesIncluidos)} residentes sin conexión. Pueden faltar servicios en el límite de Montevideo. Acercá el mapa para separar los puntos.</p>
      <small>{row.sitio[1].toFixed(5)}, {row.sitio[0].toFixed(5)} · a {format(row.distanciaAlEje!)} m del punto censal</small>
      </details>
    </> : <>
      {view.escala === "transporte" && <p>{view.filtros.dia} a las {view.filtros.hora} h · El lunes a las 8 h hay {row.lunes8} salidas en la mejor parada cercana.</p>}
      {row.minutos && <div className={styles.facts}>
        {view.filtros.factores?.includes("frecuencia") && <p><span>Ómnibus frecuente</span><b data-gap={row.salidas! < 6}>{row.salidas} sal/h</b></p>}
        {Object.entries(row.minutos).map(([name, minutes]) => <p key={name}>
          <span>{name}</span><b data-gap={minutes > 15}>{minutes} min</b>
        </p>)}
      </div>}
      <p>{format(row.poblacion!)} residentes · INE 2023</p>
    </>}
    {!row.sitio && <small>Zona censal {row.id}</small>}
  </>;
}

export function Factors({ selected, onChange }: { selected: typeof factors[number][]; onChange: (list: typeof factors[number][]) => void }) {
  return <details className={styles.factors}>
    <summary>Factores · {selected.length} de {factors.length}</summary>
    <div>{factors.map((id, i) => <label key={id}><input type="checkbox" checked={selected.includes(id)}
      disabled={selected.length === 1 && selected.includes(id)}
      onChange={e => onChange(e.target.checked ? [...selected, id] : selected.filter(k => k !== id))}/>
      {factorLabels[i]}</label>)}</div>
  </details>;
}
