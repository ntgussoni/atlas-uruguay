"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import { Map, MapControls, MapMarker, MarkerContent, useMap } from "@/components/ui/map";
import { MapPin } from "lucide-react";
import type { ActionCase } from "@/lib/action";
import styles from "./action.module.css";

class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p className={styles.notice}>No se pudo cargar el plano. Volvé a la vista de barrios.</p> : this.props.children;
  }
}

function Pin({ coordinates }: Pick<ActionCase, "coordinates">) {
  const { isLoaded } = useMap();
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (isLoaded) return;
    const timeout = setTimeout(() => setDelayed(true), 8000);
    return () => clearTimeout(timeout);
  }, [isLoaded]);
  if (!isLoaded && delayed) return <p className={styles.notice}>El plano tarda en cargar. Podés volver a la vista de barrios.</p>;
  return <MapMarker longitude={coordinates[0]} latitude={coordinates[1]} anchor="bottom">
    <MarkerContent><MapPin size={42} fill="var(--brand)" color="white" /></MarkerContent>
  </MapMarker>;
}

export default function Street({ item }: { item: ActionCase }) {
  return <MapBoundary>
    <Map key={item.id} theme="light" center={item.coordinates} zoom={16} minZoom={10} maxZoom={19}
      scrollZoom={false} dragRotate={false} locale={{ "Map.Title": "Ubicación de la parada" }}>
      <Pin coordinates={item.coordinates} />
      <MapControls position="top-left" showZoom />
    </Map>
  </MapBoundary>;
}
