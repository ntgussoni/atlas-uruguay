"use client";

import Image from "next/image";
import { Share, X } from "lucide-react";
import { hideInstall, install, useInstall } from "@/lib/install";
import styles from "./finder.module.css";

/** Invites to add the chargers to the device, as an app of their own. It leaves for good when the person closes it, and never shows inside the app. */
export default function InstallCard() {
  const way = useInstall();
  if (!way) return null;
  return <aside className={styles.install} aria-label="Agregar la app de cargadores">
    <Image src="/icons/cargadores-192.png" width={48} height={48} alt="" unoptimized />
    <div><strong>Llevá los cargadores en tu teléfono</strong>
      {way === "button" ? <><p>Se abre directo acá y, sin señal, te muestra los últimos que viste.</p><button className={styles.add} onClick={() => void install()}>Agregar Cargadores</button></>
        : <p>Tocá Compartir <Share size={14} aria-hidden="true" /> y elegí “Agregar a inicio”. Se abre directo acá, también sin señal.</p>}</div>
    <button className={styles.no} aria-label="No mostrar más" onClick={hideInstall}><X size={17} /></button>
  </aside>;
}
