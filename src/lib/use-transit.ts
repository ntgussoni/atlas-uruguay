"use client";

import { useEffect, useState } from "react";
import { maxBusAgeMs, recentBuses, type LiveBuses } from "./transit";

export function useLiveBuses(enabled: boolean) {
  const [live, setLive] = useState<LiveBuses | null>(null);
  const [liveError, setLiveError] = useState("");

  // Expire positions even between polls, including while a network request stalls.
  useEffect(() => {
    if (!enabled || !live?.features.length) return;
    const expiresAt = Math.min(...live.features.map((bus) => Date.parse(bus.properties.timestamp) + maxBusAgeMs));
    const timer = setTimeout(() => setLive((current) => current ? recentBuses(current) : null),
      Math.max(1, expiresAt - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [live, enabled]);

  useEffect(() => {
    setLiveError("");
    if (!enabled) { setLive(null); return; }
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
        setLive(recentBuses(data as LiveBuses));
        setLiveError("");
      } catch (error) {
        if (!active || requestController.signal.aborted) return;
        setLive(null);
        setLiveError(error instanceof Error ? error.message : "No se pudo consultar el transporte.");
      } finally {
        if (active && !requestController.signal.aborted && !document.hidden) timer = setTimeout(update, 30_000);
      }
    };
    void update();
    document.addEventListener("visibilitychange", update);
    return () => { active = false; clearTimeout(timer); controller?.abort(); document.removeEventListener("visibilitychange", update); };
  }, [enabled]);

  return { live: enabled ? live : null, liveError };
}
