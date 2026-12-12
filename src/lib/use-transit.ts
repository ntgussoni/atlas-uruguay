"use client";

import { useEffect, useState } from "react";
import { livePositionStatus, maxBusAgeMs, recentBuses, type LiveBuses, type TransitRoutes } from "./transit";

export function useTransit() {
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [routesEnabled, setRoutesEnabled] = useState(false);
  const [live, setLive] = useState<LiveBuses | null>(null);
  const [routes, setRoutes] = useState<TransitRoutes | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [routesStatus, setRoutesStatus] = useState("");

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

  const positionStatus = live ? livePositionStatus(live) : liveStatus;
  return { liveEnabled, setLiveEnabled, routesEnabled, setRoutesEnabled,
    live: liveEnabled ? live : null, routes: routesEnabled ? routes : null, liveStatus: positionStatus, routesStatus };
}
