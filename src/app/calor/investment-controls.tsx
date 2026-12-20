import { BookOpen, SlidersHorizontal } from "lucide-react";
import type { HeatFilters, HeatView } from "@/lib/heatmaps";
import { type FirstSite, type Urban, facilities, investmentFile, metricKeys, metricLabels, modelLabels, modelsFor, scenario, serviceInventory } from "@/lib/urban";
import { investmentCaveat, serviceLabels } from "./urban-details";
import styles from "./heat.module.css";

export function investmentUrl(raw: Record<string, string>, data?: Urban) {
  const servicio = facilities.find(id => id === raw.servicio) ?? "salud";
  const modelo = modelsFor(servicio).find(id => id === raw.modelo) ?? modelsFor(servicio)[0];
  const orden = metricKeys.find(id => id === raw.orden);
  const number = (s: string, max: number) => /^\d+$/.test(s) && +s > 0 && +s <= max ? +s : undefined;
  const base = raw.base && data?.zones.some(z => z.id === raw.base && z.site) ? raw.base : undefined;
  return scenario({ servicio, modelo, orden, base, minutos: number(raw.minutos, modelo === "vehiculo" ? 5 : 15), ahorro: number(raw.ahorro, 5) });
}

export function InvestmentControls({ base, missing, filters, change, inventory, showPoints, setShowPoints }: {
  base?: FirstSite; missing: Urban["unmatched"][string]; filters: HeatFilters; change: (patch: HeatFilters) => void; inventory: ReturnType<typeof serviceInventory>;
  showPoints: boolean; setShowPoints: (checked: boolean) => void;
}) {
  const { servicio, modelo, orden, minutos, ahorro } = scenario(filters);
  const models = modelsFor(servicio);
  const vehicle = modelo === "vehiculo", rate = vehicle ? 400 : 80;
  const max = vehicle ? 5 : 15;
  return <div className={styles.investControls}>
    <label>Servicio<select aria-label="Servicio a incorporar" value={servicio}
      onChange={e => change(scenario({ servicio: facilities[e.target.selectedIndex], orden, ahorro }))}>
      {facilities.map(id => <option key={id} value={id}>{serviceLabels[id]}</option>)}
    </select></label>
    <label>Objetivo<select aria-label="Ordenar por" value={orden}
      onChange={e => change({ orden: metricKeys[e.target.selectedIndex] })}>
      {metricKeys.map(key => <option value={key} key={key}>{metricLabels[key]}</option>)}
    </select></label>
    <details className={styles.settings}>
      <summary><SlidersHorizontal size={15}/>Ajustes <span>{minutos} min {vehicle ? "en vehículo" : "a pie"}{orden === "mejora" && " · ahorro de " + ahorro + " min o más"}</span></summary>
      <div>
    {models.length > 1 && <label>Cómo medir<select aria-label="Modelo de referencia" value={modelo}
      onChange={e => {
        const next = models[e.target.selectedIndex];
        change({ base: undefined, modelo: next, minutos: next === "vehiculo" ? Math.min(minutos, 5) : minutos });
      }}>
      {models.map(m => <option key={m} value={m}>{modelLabels[m]}</option>)}
    </select></label>}
    <label>Tiempo máximo<select aria-label="Umbral de acceso" value={minutos} onChange={e => change({ minutos: +e.target.value })}>
      {Array.from({ length: max }, (_, i) => <option value={i + 1} key={i}>
        {i + 1} min · {((i + 1) * rate).toLocaleString("es-UY")} m
      </option>)}
    </select></label>
    {orden === "mejora" && <label>Ahorro mínimo<select aria-label="Ahorro mínimo para menor recorrido" value={ahorro} onChange={e => change({ ahorro: +e.target.value })}>
      {[1, 2, 3, 4, 5].map(i => <option value={i} key={i}>{i} min · {(i * rate).toLocaleString("es-UY")} m</option>)}
    </select></label>}
    <div className={styles.assumptions}>
      <span>{vehicle ? "En vehículo suponemos 24 km/h, sin tránsito." : "A pie suponemos 80 metros por minuto."} Podés cambiar el tiempo máximo.</span>
      <button onClick={() => { setShowPoints(false); change({ ...scenario({ servicio }), base: undefined }); }}>Restablecer</button>
      <label className={styles.inventory}>
        <input type="checkbox" checked={showPoints} onChange={e => setShowPoints(e.target.checked)} />
        Ver los que ya existen: {inventory.conectados.toLocaleString("es-UY")} de {inventory.total.toLocaleString("es-UY")} · {inventory.fecha}
      </label>
      {missing.length > 0 && <details className={styles.missing}>
        <summary>{missing.length === 1 ? "1 lugar sin calcular" : missing.length + " lugares sin calcular"}</summary>
        <div>{missing.map(p => <p key={p.source + p.id}>{p.name} · {p.id} · a {p.offsetMetres} m de la calle · {p.reason === "distancia" ? "más de 200 m de la calle" : "calle sin conexión con el resto"}</p>)}</div>
      </details>}
    </div>
    <a href="/fuentes#calor-inversion">Fuentes y método</a>
    <a href={investmentFile(filters)} download>Descargar datos</a>
    </div>
    </details>
    {base && <div className={styles.first}><span><b>● Primer lugar: {base.nombre}</b> · +{base.nuevoAcceso.toLocaleString("es-UY")} personas</span>
      <button onClick={() => change({base: undefined})}>Quitar el primer lugar</button></div>}
  </div>;
}

export function InvestmentGuide({ view }: { view: HeatView }) {
  const { orden, minutos, ahorro, modelo, base } = view.filtros;
  const travel = modelo === "vehiculo" ? "en vehículo" : "a pie";
  const time = minutos + " min " + travel;
  return <section className={styles.guide} aria-label="Cómo leer el mapa">
    <h2><BookOpen size={16}/>Cómo leer el mapa</h2>
    <p>{base ? "Ahora el mapa muestra lo que sumaría un segundo lugar. " : "Tocá una zona para probar qué pasaría si abriera ahí un servicio nuevo. "}
      {orden === "acceso" ? <>Cuanto más oscuro, más personas que hoy están lejos quedarían a <b>{time} o menos</b>.</> :
        orden === "mejora" ? <>El color muestra cuántas personas que ya tienen el servicio a {time} o menos ahorrarían <b>{ahorro} min o más</b>.</> :
        <>Sumamos los minutos que ahorraría cada persona a {time} o menos, en un viaje de ida. Si 10 personas ahorran 2 minutos cada una, el mapa suma <b>20 minutos</b>.</>}</p>
    <small>{investmentCaveat(view.filtros)}</small>
  </section>;
}
