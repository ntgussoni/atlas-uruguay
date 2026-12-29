// Server only: the route handler and the MCP are the only callers, so visitors never contact UTE.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { normalizeName } from "./data";
import { chargerNetworks, chargerStates, connectorTypes, distance, maxChargerAgeMs, periodOf, powerSteps, type Charger, type ChargerNetwork, type ConnectorType, type LiveChargers } from "./chargers";
import { dailyTraits, sharedStates } from "./charger-cache";
import { loadSites } from "./charger-sites";

const base = "https://movilidadelectrica.ute.com.uy/api/v2";
const retryMs = 30_000;
/** UTE asks for an identifier per installation. It names no person. */
const installation = randomBytes(7).toString("hex");

let token: { value: string; expiresAt: number } | undefined;
let pendingToken: Promise<string> | undefined;
let snapshot: { period: number; data: LiveChargers } | undefined;
let pending: Promise<LiveChargers> | undefined;
let retryAt = 0;

const headers = { "content-type": "application/json; charset=utf-8", accept: "application/json", uniquekeyuser: installation };

/** Every option of a filter goes in the request. An empty filter returns no stations. */
type Question = { conector?: ConnectorType; potencia?: number };
export function stationFilter({ conector, potencia = 0 }: Question = {}) {
  const options = (values: readonly (string | [string, string])[], on: (text: string) => boolean = () => true) => values.map((value, index) => {
    const [internalCode, text] = typeof value === "string" ? ["", value] : value;
    return { id: index + 1, internalCode, text, selected: on(text), icon: "" };
  });
  return {
    connectorTypes: options(connectorTypes, (text) => !conector || text === conector),
    connectorStatuses: options(["Disponible", "Cargando", "Sin Comunicación", "No Disponible"]),
    connectorPaymentTypes: options(["Tarjeta RFID", "App"]),
    connectorPowers: options([String(potencia)]),
    connectorCables: options(["Con cable", "Sin cable"]),
    connectorNetworks: options([["PUBLIC", "Pública"], ["TAXI", "Taxi"], ["DMC", "DMC"], ["ONE", "eOne"]]),
  };
}

async function accessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now()) return token.value;
  pendingToken ??= (async () => {
    const response = await fetch(`${base}/token`, { method: "POST", headers, cache: "no-store", signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ clientIdIDP: "cargaME", identifier: "Anonymous" }) });
    if (!response.ok) throw new Error(`UTE token ${response.status}`);
    const data = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() }).parse(await response.json());
    token = { value: data.access_token, expiresAt: Date.now() + Math.max(0, data.expires_in - 60) * 1000 };
    return token.value;
  })().finally(() => { pendingToken = undefined; });
  return pendingToken;
}

const envelope = z.object({ success: z.literal(true), data: z.array(z.unknown()) });
async function stations(only: Question = {}, again = true): Promise<unknown[]> {
  const response = await fetch(`${base}/station/statusFiltered`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(15_000),
    headers: { ...headers, authorization: `Bearer ${await accessToken()}` }, body: JSON.stringify(stationFilter(only)) });
  if (response.status === 401) {
    token = undefined;
    if (again) return stations(only, false);
  }
  if (!response.ok) throw new Error(`UTE stations ${response.status}`);
  return envelope.parse(await response.json()).data;
}

/** Station 8 of UTE and station 8 of another operator are different places. */
function stationId(row: unknown) {
  const parsed = z.object({ id: z.number().int(), source: z.string() }).safeParse(row);
  return parsed.success ? `${parsed.data.source === "CargaME" ? "ute" : normalizeName(parsed.data.source).toLowerCase().replaceAll(" ", "-")}-${parsed.data.id}` : null;
}

const stationSchema = z.object({
  // UTE publishes a trial station of another operator.
  name: z.string().trim().min(1).refine((name) => !/\btest\b/i.test(name)), lat: z.number().min(-35.2).max(-30), lng: z.number().min(-58.6).max(-53),
  status: z.number().int().min(0).max(chargerStates.length - 1),
  chargeNetworkName: z.enum(Object.keys(chargerNetworks) as [ChargerNetwork, ...ChargerNetwork[]]),
});

export function parseChargers(rows: unknown[], fetchedAt = new Date().toISOString()): LiveChargers {
  const found = new Map<string, Charger>();
  let descartados = 0;
  for (const row of rows) {
    const parsed = stationSchema.safeParse(row), id = stationId(row);
    if (!parsed.success || !id || found.has(id)) { descartados++; continue; }
    const { name, lat, lng, status, chargeNetworkName } = parsed.data;
    found.set(id, { id, nombre: name.replace(/\s+/g, " "), coordenadas: [lng, lat], red: chargeNetworkName, estado: chargerStates[status], direccion: null, lugar: null, conectores: null, potenciaDesde: null });
  }
  // An empty answer means a change at UTE, never a country without chargers.
  if (!found.size) throw new Error("UTE returned no known stations");
  return { actualizado: fetchedAt, cargadores: [...found.values()], descartados };
}

export type Traits = Record<string, { conectores: ConnectorType[]; potenciaDesde: number | null }>;
/** The connectors and the power of each station, which UTE only tells by filtering. They rarely change, so a round a day is enough. */
export async function askTraits(): Promise<Traits> {
  const traits: Traits = {};
  const of = (row: unknown) => { const id = stationId(row); return id ? traits[id] ??= { conectores: [], potenciaDesde: null } : undefined; };
  const [types, powers] = await Promise.all([Promise.all(connectorTypes.map((conector) => stations({ conector }))), Promise.all(powerSteps.map((potencia) => stations({ potencia })))]);
  types.forEach((rows, index) => { for (const row of rows) { const trait = of(row); if (trait && !trait.conectores.includes(connectorTypes[index])) trait.conectores.push(connectorTypes[index]); } });
  powers.forEach((rows, index) => { for (const row of rows) { const trait = of(row); if (trait) trait.potenciaDesde = powerSteps[index]; } });
  if (!Object.keys(traits).length) throw new Error("UTE returned no station details");
  return traits;
}

/** The address of the published inventory, when one of its sites is within 120 m. */
export function nearestAddress({ coordenadas }: Pick<Charger, "coordenadas">, sites: { coordenadas: [number, number]; direccion: string }[]) {
  let best: string | null = null, meters = 120;
  for (const site of sites) {
    const away = distance(coordenadas, site.coordenadas);
    if (away < meters) { best = site.direccion; meters = away; }
  }
  return best;
}

let traits: Traits | undefined;
let traitsRetryAt = 0;
async function loadTraits() {
  if (Date.now() < traitsRetryAt) return;
  try { traits = await dailyTraits(askTraits); traitsRetryAt = Date.now() + 60 * 60_000; }
  catch { traitsRetryAt = Date.now() + 10 * 60_000; }
}

async function askStates(): Promise<LiveChargers> {
  const [rows, sites] = await Promise.all([stations(), loadSites().catch(() => null), loadTraits()]);
  const parsed = parseChargers(rows);
  return { ...parsed, cargadores: parsed.cargadores.map((row) => ({ ...row, ...traits?.[row.id], ...sites && { direccion: nearestAddress(row, sites.addresses), lugar: sites.placeOf(row.coordenadas) } })) };
}

export async function loadLiveChargers(): Promise<LiveChargers> {
  const now = Date.now(), period = periodOf(now);
  // The last answer keeps its own time, so the page says how old it is.
  const last = snapshot && now - Date.parse(snapshot.data.actualizado) < maxChargerAgeMs ? snapshot.data : null;
  if (snapshot?.period === period) return snapshot.data;
  if (!pending && now < retryAt) {
    if (last) return last;
    throw new Error("El servicio de cargadores no está disponible.");
  }
  pending ??= sharedStates(period, askStates).then((data) => { snapshot = { period, data }; return data; }, (error) => { retryAt = Date.now() + retryMs; throw error; })
    .finally(() => { pending = undefined; });
  try { return await pending; }
  catch (error) {
    if (last) return last;
    throw error;
  }
}
