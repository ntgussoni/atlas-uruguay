"use client";

import { useEffect } from "react";

/** Starts public/sw.js, which opens Atlas without signal. Only in the built site, so that development never shows an old copy. */
export default function OfflineWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const start = async () => {
      await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      const { active } = await navigator.serviceWorker.ready;
      active?.postMessage({ type: "used", files: performance.getEntriesByType("resource").map(({ name }) => name).filter((name) => name.startsWith(location.origin)) });
    };
    // After the page, because saving the copies uses the same connection.
    const later = () => { timer = setTimeout(() => void start().catch(() => {}), 1500); };
    let timer: ReturnType<typeof setTimeout>;
    if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true });
    return () => { clearTimeout(timer); removeEventListener("load", later); };
  }, []);
  return null;
}
