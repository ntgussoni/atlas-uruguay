"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { maxChargerAgeMs, savedChargers, saveChargers, untilRefresh, type LiveChargers } from "@/lib/chargers";

/** After this long without an answer, the page shows what this device saved. */
const slowMs = 4_000;

/** Asks Atlas for the state when a newer one can exist, while the page is in sight. */
export function useChargers() {
  const [live, setLive] = useState<LiveChargers | null>(null);
  const [error, setError] = useState("");
  /** The states come from an earlier visit. */
  const [saved, setSaved] = useState(false);
  const answered = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true, controller: AbortController | undefined, timer: ReturnType<typeof setTimeout>;
    const showSaved = () => {
      const data = answered.current ? null : savedChargers();
      if (!active || !data) return;
      setLive(data); setSaved(true); setNow(Date.now());
    };
    const slow = setTimeout(showSaved, slowMs);
    const update = async () => {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden) return;
      const request = controller = new AbortController();
      try {
        const response = await fetch("/api/cargadores", { signal: AbortSignal.any([request.signal, AbortSignal.timeout(40_000)]) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!active || request.signal.aborted) return;
        answered.current = true;
        setLive(data as LiveChargers); setSaved(false); setError(""); setNow(Date.now());
        saveChargers(data as LiveChargers);
      } catch (reason) {
        if (!active || request.signal.aborted) return;
        showSaved();
        // The browser gives a TypeError when it cannot reach Atlas at all.
        setError(!navigator.onLine || reason instanceof TypeError ? "No hay conexión. Reintentamos solos." : "UTE no está informando el estado de los cargadores. Reintentamos solos.");
      } finally {
        if (active && !request.signal.aborted) timer = setTimeout(update, untilRefresh(Date.now()) + 1000 + Math.random() * 4000);
      }
    };
    refresh.current = update;
    void update();
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    document.addEventListener("visibilitychange", update);
    addEventListener("online", update);
    return () => { active = false; clearTimeout(slow); clearTimeout(timer); removeEventListener("online", update); clearInterval(tick); controller?.abort(); document.removeEventListener("visibilitychange", update); };
  }, []);

  const age = live ? now - Date.parse(live.actualizado) : 0;
  return { live, error, age, now, /** What it shows may not be true anymore. */ old: !!live && (saved || age > maxChargerAgeMs), retry: useCallback(() => refresh.current(), []) };
}

export type Where = { status: "idle" | "asking" | "denied" | "failed" } | { status: "found"; at: [number, number] };

/** The position stays in the browser: the distances are calculated here. */
export function useLocation(onFound: (at: [number, number]) => void) {
  const [where, setWhere] = useState<Where>({ status: "idle" });
  const found = useRef(onFound);
  useEffect(() => { found.current = onFound; });
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setWhere({ status: "failed" });
    setWhere((state) => state.status === "found" ? state : { status: "asking" });
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const at: [number, number] = [coords.longitude, coords.latitude];
      setWhere({ status: "found", at });
      found.current(at);
    }, (error) => setWhere({ status: error.code === error.PERMISSION_DENIED ? "denied" : "failed" }), { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
  }, []);
  // Whoever already allowed it does not have to ask again. The rest see a button first.
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" }).then((permission) => { if (permission.state === "granted") locate(); }).catch(() => {});
  }, [locate]);
  return { where, locate };
}
