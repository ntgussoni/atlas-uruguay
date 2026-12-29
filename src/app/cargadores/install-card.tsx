"use client";

import Image from "next/image";
import { Share, X } from "lucide-react";
import { hideInstall, install, useInstall } from "@/lib/install";
import styles from "./finder.module.css";

/** Invites to add Atlas to the device. It leaves for good when the person closes it, and never shows inside the app. */
export default function InstallCard() {
  const way = useInstall();
  if (!way) return null;
  return <aside className={styles.install} aria-label="Agregar Atlas a tu dispositivo">
    <Image src="/icons/app-192.png" width={48} height={48} alt="" unoptimized />
    <div><strong>Tené los cargadores a mano</strong>
      {way === "button" ? <><p>Agregá Atlas como app. Sin señal, te muestra los últimos que viste.</p><button className={styles.add} onClick={() => void install()}>Agregar Atlas</button></>
        : <p>Tocá Compartir <Share size={14} aria-hidden="true" /> y elegí “Agregar a inicio”. Sin señal, Atlas te muestra los últimos que viste.</p>}</div>
    <button className={styles.no} aria-label="No mostrar más" onClick={hideInstall}><X size={17} /></button>
  </aside>;
}
