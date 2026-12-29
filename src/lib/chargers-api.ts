// Server only: the route handler and the MCP are the only callers, so visitors never contact UTE.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { normalizeName } from "./data";
import { chargerNetworks, chargerStates, connectorTypes, distance, maxChargerAgeMs, periodOf, powerSteps, type Cable, type Charger, type ChargerNetwork, type ConnectorGroup, type ConnectorState, type ConnectorType, type LiveChargers } from "./chargers";
import { dailyCounts, dailyTraits, finishLater, sharedStates } from "./charger-cache";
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
const connectorStatuses = ["Disponible", "Cargando", "Sin Comunicación", "No Disponible"] as const;
const cables = ["Con cable", "Sin cable"] as const;
type Question = { conector?: ConnectorType; potencia?: number; situacion?: typeof connectorStatuses[number]; cable?: typeof cables[number] };
export function stationFilter({ conector, potencia = 0, situacion, cable }: Question = {}) {
  const options = (values: readonly (string | [string, string])[], on: (text: string) => boolean = () => true) => values.map((value, index) => {
    const [internalCode, text] = typeof value === "string" ? ["", value] : value;
    return { id: index + 1, internalCode, text, selected: on(text), icon: "" };
  });
  return {
    connectorTypes: options(connectorTypes, (text) => !conector || text === conector),
    connectorStatuses: options(connectorStatuses, (text) => !situacion || text === situacion),
    connectorPaymentTypes: options(["Tarjeta RFID", "App"]),
    connectorPowers: options([String(potencia)]),
    connectorCables: options(cables, (text) => !cable || text === cable),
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
async function ask(path: string, init: RequestInit, timeout = 15_000, again = true): Promise<unknown> {
  const response = await fetch(`${base}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeout),
    headers: { ...headers, authorization: `Bearer ${await accessToken()}` } });
  if (response.status === 401) {
    token = undefined;
    if (again) return ask(path, init, timeout, false);
  }
  if (!response.ok) throw new Error(`UTE stations ${response.status}`);
  return response.json();
}
const stations = async (only: Question = {}) => envelope.parse(await ask("/station/statusFiltered", { method: "POST", body: JSON.stringify(stationFilter(only)) })).data;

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
    found.set(id, { id, nombre: name.replace(/\s+/g, " "), coordenadas: [lng, lat], red: chargeNetworkName, estado: chargerStates[status], direccion: null, lugar: null, conectores: null, grupos: null, porConector: null, potencia: null, cable: null });
  }
  // An empty answer means a change at UTE, never a country without chargers.
  if (!found.size) throw new Error("UTE returned no known stations");
  return { actualizado: fetchedAt, cargadores: [...found.values()], descartados };
}

export type Traits = Record<string, { conectores: ConnectorType[]; potencia: number | null; cable: Cable | null }>;
/** The connectors, the power and the cable of each station, which UTE only tells by filtering. They rarely change, so a round a day is enough. */
export async function askTraits(): Promise<Traits> {
  const traits: Traits = {};
  const questions: Question[] = [...connectorTypes.map((conector) => ({ conector })), ...powerSteps.map((potencia) => ({ potencia })), ...cables.map((cable) => ({ cable }))];
  const answers: string[][] = [];
  // A few at a time, to go easy on the service.
  const pending = questions.entries();
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (const [index, question] of pending) answers[index] = (await stations(question)).flatMap((row) => stationId(row) ?? []);
  }));
  // The powers go from low to high, so the last one that names a station is its own.
  questions.forEach(({ conector, potencia, cable }, index) => {
    for (const id of new Set(answers[index])) {
      const trait = traits[id] ??= { conectores: [], potencia: null, cable: null };
      if (conector) trait.conectores.push(conector);
      if (potencia) trait.potencia = potencia;
      if (cable) trait.cable = trait.cable ? "algunos" : cable === "Con cable" ? "incluido" : "propio";
    }
  });
  if (!Object.keys(traits).length) throw new Error("UTE returned no station details");
  return traits;
}

const countSchema = z.object({
  name: z.string().trim().min(1), lat: z.number(), lng: z.number(),
  connectorStatusAcc: z.array(z.object({ type: z.enum(connectorTypes), count: z.number().int().positive(), power: z.number().positive(), hose: z.boolean() })).min(1),
});
export type Counts = { nombre: string; coordenadas: [number, number]; grupos: ConnectorGroup[] }[];
/** The connectors that the stations of UTE have. Its states are useless: every connector says "Busy", always. */
export function parseCounts(rows: unknown[]): Counts {
  const counts = rows.flatMap((row) => {
    const parsed = countSchema.safeParse(row);
    if (!parsed.success) return [];
    const { name, lat, lng, connectorStatusAcc } = parsed.data;
    const grupos = connectorStatusAcc.map(({ type, count, power, hose }) => ({ tipo: type, cantidad: count, potencia: power, cable: hose }));
    return [{ nombre: name.replace(/\s+/g, " "), coordenadas: [lng, lat] as [number, number], grupos }];
  });
  if (!counts.length) throw new Error("UTE returned no connector counts");
  return counts;
}
const askCounts = async () => parseCounts(z.object({ data: z.array(z.unknown()) }).parse(await ask("/station/status/map", { method: "GET" }, 45_000)).data);

/** That list has no ids, so the name and the place have to agree. So do the types of connector, or one of the two answers is outdated. */
export function countsOf({ nombre, coordenadas }: Pick<Charger, "nombre" | "coordenadas">, conectores: ConnectorType[] | null, counts: Counts | undefined): Charger["grupos"] {
  const found = counts?.find((row) => row.nombre === nombre && distance(row.coordenadas, coordenadas) < 50)?.grupos, types = new Set(found?.map(({ tipo }) => tipo));
  return found && conectores && conectores.length === types.size && conectores.every((type) => types.has(type)) ? found : null;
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

let counts: Counts | undefined;
let countsRetryAt = 0;
let pendingCounts: Promise<void> | undefined;
/** UTE takes some 16 seconds to list them. Nobody waits for that: the places get their counts in one of the next minutes. */
async function withCounts(data: LiveChargers): Promise<LiveChargers> {
  if (!pendingCounts && Date.now() >= countsRetryAt) {
    pendingCounts = dailyCounts(askCounts).then((found) => { counts = found; countsRetryAt = Date.now() + 60 * 60_000; }, () => { countsRetryAt = Date.now() + 10 * 60_000; })
      .finally(() => { pendingCounts = undefined; });
    finishLater(pendingCounts);
  }
  // Enough when the shared cache already has them.
  if (!counts && pendingCounts) await Promise.race([pendingCounts, new Promise((done) => setTimeout(done, 1000))]);
  return { ...data, cargadores: data.cargadores.map((row) => ({ ...row, grupos: countsOf(row, row.conectores, counts) })) };
}

type ByConnector = Partial<Record<ConnectorType, { libres: Set<string>; enUso: Set<string> }>>;
/** Which stations have a free connector of each type, and which have one in use. They are asked together with the states, once per period. */
async function askConnectors(): Promise<ByConnector> {
  const known = traits && Object.values(traits);
  const types = connectorTypes.filter((type) => !known || known.some(({ conectores }) => conectores.includes(type)));
  const ids = async (question: Question) => new Set((await stations(question)).flatMap((row) => stationId(row) ?? []));
  return Object.fromEntries(await Promise.all(types.map(async (conector) => {
    const [libres, enUso] = await Promise.all([ids({ conector, situacion: "Disponible" }), ids({ conector, situacion: "Cargando" })]);
    return [conector, { libres, enUso }] as const;
  })));
}

/** The answers arrive moments apart. When they contradict the state of the station, only that one counts. */
export function connectorStates({ id, estado }: Pick<Charger, "id" | "estado">, conectores: ConnectorType[] | undefined, asked: ByConnector | null): Charger["porConector"] {
  if (!asked || !conectores?.length || conectores.some((type) => !asked[type])) return null;
  const states = conectores.map((type): [ConnectorType, ConnectorState] => {
    const { libres, enUso } = asked[type]!;
    return [type, libres.has(id) ? enUso.has(id) ? "parcial" : "libre" : enUso.has(id) ? "ocupado" : "no-disponible"];
  });
  const free = states.some(([, state]) => state === "libre" || state === "parcial");
  return free === (estado === "libre") ? Object.fromEntries(states) : null;
}

async function askStates(): Promise<LiveChargers> {
  const [rows, byConnector, sites] = await Promise.all([stations(), askConnectors().catch(() => null), loadSites().catch(() => null), loadTraits()]);
  const parsed = parseChargers(rows);
  return { ...parsed, cargadores: parsed.cargadores.map((row) => ({ ...row, ...traits?.[row.id], porConector: connectorStates(row, traits?.[row.id]?.conectores, byConnector), ...sites && { direccion: nearestAddress(row, sites.addresses), lugar: sites.placeOf(row.coordenadas) } })) };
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
  pending ??= sharedStates(period, askStates).then(withCounts).then((data) => { snapshot = { period, data }; return data; }, (error) => { retryAt = Date.now() + retryMs; throw error; })
    .finally(() => { pending = undefined; });
  try { return await pending; }
  catch (error) {
    if (last) return last;
    throw error;
  }
}
