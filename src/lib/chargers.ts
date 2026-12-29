/** The live state of the public chargers, as UTE reports it. Shared by the page, the route and the MCP. */
export const chargerSourceId = "ute-live";
/** The official app publishes the same state, and it is where a charge starts and is paid. */
export const chargerSourceUrl = "https://apps.apple.com/uy/app/ute-mueve/id1463591379";
export const uteAppAndroid = "https://play.google.com/store/search?q=UTE%20Mueve&c=apps";

export const chargerStates = ["libre", "ocupado", "no-disponible", "con-falla"] as const;
export type ChargerState = typeof chargerStates[number];
export const stateNames: Record<ChargerState, string> = { libre: "Libre", ocupado: "Ocupado", "no-disponible": "No disponible", "con-falla": "Con falla" };
/** For a state that was saved a while ago, which nobody knows if it is still true. */
export const pastStateNames: Record<ChargerState, string> = { libre: "Estaba libre", ocupado: "Estaba ocupado", "no-disponible": "No estaba disponible", "con-falla": "Tenía una falla" };
/** Free is green and busy is blue, like in the app of UTE. */
export const stateColors: Record<ChargerState, string> = { libre: "#0b8a52", ocupado: "#174fe4", "no-disponible": "#75829a", "con-falla": "#b45309" };

export const connectorTypes = ["Tipo 2", "CCS2", "CHAdeMO", "GB/T"] as const;
export type ConnectorType = typeof connectorTypes[number];
/** Whether a connector of this kind is available at a station. "parcial": at least one is free and another is in use. */
export type ConnectorState = "libre" | "parcial" | "ocupado" | "no-disponible";
export const connectorStateNames: Record<ConnectorState, string> = { libre: "Libre", parcial: "Alguno libre", ocupado: "Ocupado", "no-disponible": "No disponible" };
/** "propio": the driver brings the cable. "algunos": only some of its connectors have one. */
export const cableKinds = ["incluido", "propio", "algunos"] as const;
export type Cable = typeof cableKinds[number];
export const cableNames: Record<Cable, string> = { incluido: "Tiene cable", propio: "Llevá tu cable", algunos: "Solo algunos conectores tienen" };

/** In kW, the usual sizes of a charger. UTE only answers which stations reach a power, so Atlas asks for each of these. */
export const powerSteps = [7, 11, 22, 30, 43, 50, 60, 80, 90, 100, 120, 150, 180, 240, 300, 350] as const;
/** The minimums that the MCP lets people ask for. */
export const powerFilters = [22, 50, 100, 150] as const;
export const fastFrom = 50;
export const chargerNetworks = { PUBLIC: "UTE", ONE: "eOne", DMC: "DMC", TAXI: "Solo taxis" } as const;
export type ChargerNetwork = keyof typeof chargerNetworks;

/** `cable`: it has one, so the driver does not need to bring it. */
export type ConnectorGroup = { tipo: ConnectorType; cantidad: number; potencia: number; cable: boolean };

export type Charger = {
  /** UTE repeats numbers between its own stations and the ones of other operators, so the origin is part of it. */
  id: string; nombre: string; coordenadas: [number, number]; red: ChargerNetwork; estado: ChargerState;
  /** From the map of the Ruta Eléctrica, when one of its sites is at the same spot. */
  direccion: string | null;
  /** The neighborhood of Montevideo, the town or the department around it. */
  lugar: string | null;
  /** Null when UTE did not answer which connectors it has. */
  conectores: ConnectorType[] | null;
  /** Its connectors, together when they are alike. Null when unknown, as with every operator other than UTE. */
  grupos: ConnectorGroup[] | null;
  /** Null when unknown, or when the answers about connectors contradict the state of the station. */
  porConector: Partial<Record<ConnectorType, ConnectorState>> | null;
  /** The highest of `powerSteps` that its best connector reaches, in kW. Null when unknown. */
  potencia: number | null;
  cable: Cable | null;
};
export type LiveChargers = { actualizado: string; cargadores: Charger[]; descartados: number };

/** Atlas asks UTE at most once per period, for all visitors together. docs/transport.md says how it was chosen. */
export const refreshMs = 60_000;
export const periodOf = (time: number) => Math.floor(time / refreshMs);
/** Time left until Atlas can have a newer answer. */
export const untilRefresh = (now: number) => refreshMs - now % refreshMs;
const clock = new Intl.DateTimeFormat("es-UY", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "America/Montevideo" });
export const clockText = (time: string) => clock.format(new Date(time));
const day = new Intl.DateTimeFormat("es-UY", { day: "numeric", month: "long", timeZone: "America/Montevideo" });
/** The time, with the day when it is not today. */
export function momentText(time: string, now: number) {
  const date = day.format(new Date(time));
  return date === day.format(now) ? clockText(time) : `${date}, ${clockText(time)}`;
}
/** Past this age the server stops repeating an answer, and the page warns that it may have changed. */
export const maxChargerAgeMs = 10 * 60_000;

const savedKey = "atlas-cargadores";
/** Leaves the last answer in this device, for when there is no signal. */
export function saveChargers({ actualizado, cargadores, descartados }: LiveChargers) {
  try { localStorage.setItem(savedKey, JSON.stringify({ actualizado, cargadores, descartados })); } catch { /* Without space there is no copy. */ }
}
export function savedChargers(): LiveChargers | null {
  try {
    const data = JSON.parse(localStorage.getItem(savedKey) ?? "null") as LiveChargers | null;
    return data && Array.isArray(data.cargadores) && data.cargadores.length > 0 && !Number.isNaN(Date.parse(data.actualizado)) ? data : null;
  } catch { return null; }
}

/** Meters in a straight line. */
export function distance([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(a));
}

const decimal = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 });
export function distanceText(meters: number) {
  if (meters < 975) return `${Math.max(50, Math.round(meters / 50) * 50)} m`;
  return `${(meters < 9950 ? decimal : whole).format(meters / 1000)} km`;
}

export function ageText(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 20) return "recién";
  if (seconds < 60) return `hace ${Math.floor(seconds / 10) * 10} s`;
  if (seconds < 3600) return `hace ${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `hace ${Math.floor(seconds / 3600)} h`;
  const days = Math.floor(seconds / 86_400);
  return `hace ${days} ${days === 1 ? "día" : "días"}`;
}

const filterKey = "atlas-cargadores-filtros";
/** Leaves in this device what describes the car. "Libres" is about right now, so every visit starts without it. */
export function saveFilter({ conector, rapidos, cable, taxis }: ChargerFilter) {
  try { localStorage.setItem(filterKey, JSON.stringify({ conector, rapidos, cable, taxis })); } catch { /* Without space it is not remembered. */ }
}
export function savedFilter(): ChargerFilter {
  try {
    const data = JSON.parse(localStorage.getItem(filterKey) ?? "null") as Partial<ChargerFilter> | null;
    return { ...noFilter, conector: connectorTypes.find((type) => type === data?.conector) ?? null, rapidos: data?.rapidos === true, cable: data?.cable === true, taxis: data?.taxis === true };
  } catch { return noFilter; }
}

/** What someone needs from a connector: its type, a minimum power in kW, a cable of its own. */
export type Need = { conector?: ConnectorType | null; desde?: number; cable?: boolean };
export const needOf = ({ conector, rapidos, cable }: Pick<ChargerFilter, "conector" | "rapidos" | "cable">): Need => ({ conector, desde: rapidos ? fastFrom : 0, cable });
/** The connectors of the place that serve that need. Null when nobody knows which ones it has. */
export const matching = ({ grupos }: Pick<Charger, "grupos">, { conector, desde = 0, cable }: Need = {}) =>
  grupos?.filter((grupo) => (!conector || grupo.tipo === conector) && grupo.potencia >= desde && (!cable || grupo.cable)) ?? null;
/** Whether the place has one connector with all of that. Without the detail of each one, the whole place has to do. */
export function serves(row: Charger, need: Need) {
  const groups = matching(row, need);
  if (groups) return groups.length > 0;
  return (!need.desde || (row.potencia ?? 0) >= need.desde) && (!need.cable || row.cable === "incluido" || row.cable === "algunos") && (!need.conector || !!row.conectores?.includes(need.conector));
}
const amount = (groups: ConnectorGroup[]) => groups.reduce((sum, { cantidad }) => sum + cantidad, 0);
/** How many connectors of that type serve the need, or null when unknown. */
export const howMany = (row: Pick<Charger, "grupos">, type: ConnectorType, need: Need = {}) => {
  const groups = matching(row, { ...need, conector: type });
  return groups && amount(groups);
};
/** The power of the best connector that serves the need, in kW. */
export const powerFor = (row: Charger, need: Need = {}) => { const groups = matching(row, need); return groups?.length ? Math.max(...groups.map(({ potencia }) => potencia)) : row.potencia; };
/** The types of connector that serve the need. */
export const typesFor = (row: Charger, need: Need = {}) => (row.conectores ?? []).filter((type) => (!need.conector || type === need.conector) && howMany(row, type, need) !== 0);
/** "4 × CCS2", or only the type when nobody knows how many there are. */
export const connectorText = (row: Pick<Charger, "grupos">, type: ConnectorType, need?: Need) => { const count = howMany(row, type, need); return count ? `${count} × ${type}` : type; };
/** UTE gives one state for all the connectors of a type, so with several of them a free one says nothing about the rest. */
export const connectorStateText = (row: Pick<Charger, "grupos">, type: ConnectorType, state: ConnectorState) =>
  state === "libre" && (howMany(row, type) ?? 1) > 1 ? "Al menos 1 libre" : connectorStateNames[state];

const isOpen = (state: ConnectorState | undefined) => state === "libre" || state === "parcial";
/** The states of the types that serve the need. No Tipo 2 of the country reaches `fastFrom`, which matters where the power of each connector is unknown. */
const usable = (row: Charger, need: Need) => typesFor(row, need).filter((type) => need.conector || row.grupos || !need.desde || need.desde < fastFrom || type !== "Tipo 2")
  .flatMap((type) => row.porConector?.[type] ?? []);
/** Free for someone with that need. Without the state of its connectors, the one of the station counts. */
export function isFree(row: Charger, need: Need = {}) {
  const states = usable(row, need);
  return row.estado === "libre" && (!states.length || states.some(isOpen));
}
/** Some places have connectors of the same type that serve and that do not. The free one can then be any of them: this says which. */
export function doubt(row: Charger, need: Need): string | null {
  if (row.estado !== "libre" || !row.grupos || !row.porConector) return null;
  const open = typesFor(row, need).filter((type) => isOpen(row.porConector![type]));
  const others = open.map((type) => row.grupos!.filter((grupo) => grupo.tipo === type && !matching(row, need)!.includes(grupo)));
  if (!others.length || others.some((groups) => !groups.length)) return null;
  const [grupo] = others[0];
  return grupo.potencia < (need.desde ?? 0) ? `puede ser el de ${grupo.potencia} kW` : "puede ser uno sin cable";
}
/** The station as someone with that filter finds it: taken when the connectors they can use are taken, even if another one is free. */
export function seenWith(row: Charger, need: Need): Charger {
  if (row.estado !== "libre" || isFree(row, need)) return row;
  const busy = usable(row, need).includes("ocupado");
  return { ...row, estado: busy ? "ocupado" : "no-disponible" };
}
/** The connectors that are not like the station: the taken ones where it is free, and the free ones where it is not. */
export const otherConnectors = (row: Charger) => connectorTypes.flatMap((tipo) => {
  const estado = row.porConector?.[tipo];
  return estado && isOpen(estado) !== (row.estado === "libre") ? [{ tipo, estado }] : [];
});

export type ChargerFilter = { libres: boolean; conector: ConnectorType | null; taxis: boolean; rapidos: boolean; cable: boolean };
export const noFilter: ChargerFilter = { libres: false, conector: null, taxis: false, rapidos: false, cable: false };
export function filterChargers(rows: Charger[], filter: ChargerFilter) {
  const need = needOf(filter);
  return rows.filter((row) => (filter.taxis || row.red !== "TAXI") && serves(row, need) && (!filter.libres || isFree(row, need)));
}

export type NearCharger = Charger & { metros: number };
export const nearest = (rows: Charger[], from: [number, number]): NearCharger[] =>
  rows.map((row) => ({ ...row, metros: distance(from, row.coordenadas) })).sort((a, b) => a.metros - b.metros || a.id.localeCompare(b.id));

/** Links that open the way there in the app of the phone, or in the browser when the app is missing. */
export function directions({ nombre, coordenadas: [lon, lat] }: Pick<Charger, "nombre" | "coordenadas">) {
  const at = `${lat},${lon}`;
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(at)}&travelmode=driving`,
    waze: `https://waze.com/ul?ll=${encodeURIComponent(at)}&navigate=yes`,
    apple: `https://maps.apple.com/?daddr=${encodeURIComponent(at)}&dirflg=d`,
    /** Android asks which app to use. */
    geo: `geo:${at}?q=${at}(${encodeURIComponent(nombre)})`,
  };
}
