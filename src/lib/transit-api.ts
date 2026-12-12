// Server-only credentials: this module is imported exclusively by the route handler.
import { z } from "zod";
import { recentBuses, type LiveBuses } from "./transit";

const baseUrl = "https://api.montevideo.gub.uy/api/transportepublico";
const tokenUrl = "https://mvdapi-auth.montevideo.gub.uy/auth/realms/pci/protocol/openid-connect/token";
const cacheMs = 30_000;
let token: { value: string; expiresAt: number } | undefined;
let pendingToken: Promise<string> | undefined;
let snapshot: LiveBuses | undefined;
let pending: Promise<LiveBuses> | undefined;
let retryAt = 0;

const busSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  busId: z.union([z.string(), z.number()]).optional(),
  vehicleType: z.string().optional(),
  line: z.string().min(1),
  destination: z.string().optional(),
  timestamp: z.string().min(1),
  location: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
});

export function transitConfigured() {
  return Boolean(process.env.MONTEVIDEO_CLIENT_ID && process.env.MONTEVIDEO_CLIENT_SECRET);
}

async function accessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now()) return token.value;
  if (pendingToken) return pendingToken;
  pendingToken = (async () => {
    const response = await fetch(tokenUrl, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: process.env.MONTEVIDEO_CLIENT_ID!,
        client_secret: process.env.MONTEVIDEO_CLIENT_SECRET!,
      }),
    });
    if (!response.ok) throw new Error("No se pudo autenticar el servicio de transporte.");
    const data = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() }).parse(await response.json());
    token = { value: data.access_token, expiresAt: Date.now() + Math.max(0, data.expires_in - 30) * 1000 };
    return token.value;
  })().finally(() => { pendingToken = undefined; });
  return pendingToken;
}

export function parseBuses(payload: unknown, fetchedAt = new Date().toISOString()): LiveBuses {
  if (!Array.isArray(payload)) throw new Error("Respuesta de transporte inesperada.");
  const features: LiveBuses["features"] = [];
  let rejected = 0;
  const seen = new Set<string>();
  for (const row of payload) {
    const result = busSchema.safeParse(row);
    if (!result.success) { rejected++; continue; }
    const bus = result.data;
    const id = bus.id ?? bus.busId;
    const [lng, lat] = bus.location.coordinates;
    // The API documents UTC; older responses omit the timezone suffix.
    const timestamp = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(bus.timestamp) ? bus.timestamp : `${bus.timestamp}Z`;
    if (id === undefined || !String(id).trim() || (bus.vehicleType && bus.vehicleType !== "bus") ||
      !Number.isFinite(Date.parse(timestamp)) || lng < -57 || lng > -55 || lat < -36 || lat > -34 || seen.has(String(id))) {
      rejected++; continue;
    }
    seen.add(String(id));
    const time = new Date(timestamp).toLocaleString("es-UY", { timeZone: "America/Montevideo" });
    features.push({ type: "Feature", id: String(id), geometry: bus.location, properties: {
      title: `Línea ${bus.line}${bus.destination ? ` → ${bus.destination}` : ""}`,
      detail: `Última posición: ${time} (Uruguay) · Bus ${id}`,
      line: bus.line, destination: bus.destination ?? "", timestamp: new Date(timestamp).toISOString(),
      color: "#087f8c", icon: "bus", marker: "atlas-bus-087f8c",
    } });
  }
  if (payload.length && rejected === payload.length) throw new Error("No se reconocieron las posiciones de transporte.");
  return { type: "FeatureCollection", features, fetchedAt, rejected };
}

export async function loadLiveBuses(): Promise<LiveBuses> {
  if (!transitConfigured()) throw new Error("Transporte en vivo pendiente de configuración.");
  if (snapshot && Date.now() - Date.parse(snapshot.fetchedAt) < cacheMs) return recentBuses(snapshot);
  if (pending) return pending.then((data) => recentBuses(data));
  if (Date.now() < retryAt) throw new Error("El servicio de transporte no está disponible. Reintentá en unos segundos.");
  retryAt = Date.now() + cacheMs;
  pending = (async () => {
    const bearer = await accessToken();
    // Fetch the fleet once; filters stay local so every line shares this cache.
    const response = await fetch(`${baseUrl}/buses`, {
      headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" },
      cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401) token = undefined;
    if (response.status === 429) {
      const delay = Number(response.headers.get("retry-after"));
      retryAt = Date.now() + Math.max(cacheMs, Number.isFinite(delay) ? delay * 1000 : 60_000);
    }
    if (!response.ok) throw new Error("El servicio de transporte no está disponible.");
    snapshot = parseBuses(await response.json());
    return snapshot;
  })().finally(() => { pending = undefined; });
  return pending.then((data) => recentBuses(data));
}
