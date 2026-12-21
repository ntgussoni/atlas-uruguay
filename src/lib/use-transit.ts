"use client";

import { useEffect, useState } from "react";
import { livePositionStatus, maxBusAgeMs, recentBuses, type GtfsManifest, type LiveBuses, type TransitCorridors, type TransitFrequency, type TransitLineDetails, type TransitMode, type TransitRoutes } from "./transit";

async function publicData<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("Los datos programados del STM no están disponibles.");
  return response.json();
}

export function useTransit(mode: TransitMode = "recorridos") {
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [routesEnabled, setRoutesEnabled] = useState(false);
  const [live, setLive] = useState<LiveBuses | null>(null);
  const [routes, setRoutes] = useState<TransitRoutes | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [routesStatus, setRoutesStatus] = useState("");
  const [manifest, setManifest] = useState<GtfsManifest | null>(null);
  const [details, setDetails] = useState<TransitLineDetails | null>(null);
  const [corridors, setCorridors] = useState<TransitCorridors | null>(null);
  const [frequency, setFrequency] = useState<TransitFrequency | null>(null);
  const [detailsError, setDetailsError] = useState("");
  const [modeError, setModeError] = useState("");

  // Expire positions even between polls, including while a network request stalls.
  useEffect(() => {
    if (!liveEnabled || !live?.features.length) return;
    const expiresAt = Math.min(...live.features.map((bus) => Date.parse(bus.properties.timestamp) + maxBusAgeMs));
    const timer = setTimeout(() => setLive((current) => current ? recentBuses(current) : null),
      Math.max(1, expiresAt - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [live, liveEnabled]);

  useEffect(() => {
    if (!liveEnabled) { setLive(null); return; }
    let active = true;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const update = async () => {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden) { setLive(null); return; }
      const requestController = new AbortController();
      controller = requestController;
      try {
        const response = await fetch("/api/transit/buses", {
          signal: AbortSignal.any([requestController.signal, AbortSignal.timeout(30_000)]),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "No se pudo consultar el transporte.");
        if (!active || requestController.signal.aborted) return;
        const positions = recentBuses(data as LiveBuses);
        setLive(positions);
        setLiveStatus("");
      } catch (error) {
        if (!active || requestController.signal.aborted) return;
        setLive(null);
        setLiveStatus(error instanceof Error ? error.message : "No se pudo consultar el transporte.");
      } finally {
        if (active && !requestController.signal.aborted && !document.hidden) timer = setTimeout(update, 30_000);
      }
    };
    setLiveStatus("Consultando posiciones…");
    void update();
    document.addEventListener("visibilitychange", update);
    return () => { active = false; clearTimeout(timer); controller?.abort(); document.removeEventListener("visibilitychange", update); };
  }, [liveEnabled]);

  useEffect(() => {
    if (!routesEnabled) return;
    const controller = new AbortController();
    setRoutesStatus("Cargando recorridos GTFS…");
    fetch("/data/gtfs-routes.geojson", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Aún no se importó el GTFS oficial en Atlas.");
        return await response.json() as TransitRoutes;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setRoutes(data);
        const compiled = data.compiledAt ? ` · compilado ${new Date(data.compiledAt).toLocaleDateString("es-UY", { timeZone: "America/Montevideo" })}` : "";
        const validity = data.feed?.validFrom && data.feed.validThrough
          ? ` · vigencia ${data.feed.validFrom} a ${data.feed.validThrough}` : compiled;
        setRoutesStatus(`${data.features.length} trazados programados · GTFS estático${validity}`);
      })
      .catch((error) => { if (!controller.signal.aborted) { setRoutes(null); setRoutesStatus(error.message); } });
    return () => controller.abort();
  }, [routesEnabled]);

  useEffect(() => {
    if (!routesEnabled) return;
    const controller = new AbortController();
    setDetailsError("");
    Promise.all([
      publicData<GtfsManifest>("/data/gtfs.json", controller.signal),
      publicData<TransitLineDetails>("/data/stm-line-details.json", controller.signal),
    ]).then(([inventory, lines]) => {
      if (controller.signal.aborted) return;
      if (inventory.sha256 !== lines.sha256) throw new Error("Los datos de las líneas corresponden a otra edición del GTFS.");
      setManifest(inventory);
      setDetails(lines);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setManifest(null);
      setDetails(null);
      setDetailsError(error.message);
    });
    return () => controller.abort();
  }, [routesEnabled]);

  useEffect(() => {
    if (!routesEnabled || !manifest || (mode !== "corredores" && mode !== "frecuencia")) return;
    const controller = new AbortController();
    setModeError("");
    if (mode === "corredores" && corridors?.sha256 === manifest.sha256) return;
    if (mode === "frecuencia" && frequency?.sha256 === manifest.sha256) return;
    const request = mode === "corredores"
      ? publicData<TransitCorridors>("/data/stm-corridors.geojson", controller.signal).then(data => {
          if (controller.signal.aborted) return;
          if (data.sha256 !== manifest.sha256) throw new Error("Los corredores corresponden a otra edición del GTFS.");
          setCorridors(data);
        })
      : publicData<TransitFrequency>("/data/frequency.json", controller.signal).then(data => {
          if (controller.signal.aborted) return;
          if (data.sha256 !== manifest.sha256) throw new Error("Las frecuencias corresponden a otra edición del GTFS.");
          setFrequency(data);
        });
    request.catch(error => { if (!controller.signal.aborted) setModeError(error.message); });
    return () => controller.abort();
  }, [mode, routesEnabled, manifest, corridors, frequency]);

  const positionStatus = live ? livePositionStatus(live) : liveStatus;
  return { liveEnabled, setLiveEnabled, routesEnabled, setRoutesEnabled,
    live: liveEnabled ? live : null, routes: routesEnabled ? routes : null, liveStatus: positionStatus, routesStatus,
    manifest: manifest && routes?.compiledAt === manifest.compiledAt ? manifest : null,
    details: details && routes?.compiledAt === details.compiledAt ? details : null,
    corridors: corridors?.sha256 === manifest?.sha256 ? corridors : null,
    frequency: frequency?.sha256 === manifest?.sha256 ? frequency : null,
    detailsError, modeError };
}
