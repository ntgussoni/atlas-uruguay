"use client";

import { useSyncExternalStore } from "react";
import { installChanged as changed } from "./install-script";

/** Chrome, Edge and Samsung Internet send it when the site can be added to the device. */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
declare global { interface Window { atlasInstall?: InstallEvent | null } }

const hiddenKey = "atlas-instalar";
/** Android installs with a button. iPhone and iPad only have the steps. A computer sends to the phone, and can also install when its browser allows it. */
export type InstallWay = "android" | "iphone" | "ipad" | "computer" | "computer-install" | null;

const isHidden = () => { try { return localStorage.getItem(hiddenKey) !== null; } catch { return false; } };
const isApp = () => matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isAndroid = () => /android/i.test(navigator.userAgent);
const isPhone = () => /iphone|ipod/i.test(navigator.userAgent);
/** An iPad says that it is a Mac, but no Mac has a touch screen. */
const isPad = () => /ipad/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/** The browsers inside other apps cannot add anything to the home screen. */
const isInsideApp = () => !/safari/i.test(navigator.userAgent) || /fban|fbav|instagram|line\/|tiktok|musical_ly|gsa\//i.test(navigator.userAgent);

/** How this device can add Atlas, or null when it already did, cannot, or the person said no. */
function way(): InstallWay {
  if (isApp() || isHidden()) return null;
  if (isAndroid()) return window.atlasInstall ? "android" : null;
  if (isPhone() || isPad()) return isInsideApp() ? null : isPhone() ? "iphone" : "ipad";
  return window.atlasInstall ? "computer-install" : "computer";
}
function subscribe(change: () => void) {
  addEventListener(changed, change);
  return () => removeEventListener(changed, change);
}
export const useInstall = () => useSyncExternalStore(subscribe, way, () => null);

export function hideInstall() {
  try { localStorage.setItem(hiddenKey, "no"); } catch { /* It comes back on the next visit. */ }
  dispatchEvent(new Event(changed));
}
export async function install() {
  const event = window.atlasInstall;
  if (!event) return;
  await event.prompt();
  const { outcome } = await event.userChoice;
  // The browser allows one question per event.
  window.atlasInstall = null;
  if (outcome === "dismissed" && isAndroid()) hideInstall(); else dispatchEvent(new Event(changed));
}
