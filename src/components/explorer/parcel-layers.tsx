"use client";

import { useEffect, useRef, useState } from "react";
import { Protocol } from "pmtiles";
import type { ExpressionSpecification, FilterSpecification, MapLibreEvent } from "maplibre-gl";
import { useMap } from "@/components/ui/map";
import { parcelsBase, type Parcel, type ParcelKind, type ParcelsManifest } from "@/lib/catastro";
import type { ParcelRef } from "@/lib/explorar";
import { rampColor } from "@/lib/map-colors";

let protocol: Protocol | undefined;
/** Lets the map read archives of tiles. One reader for the whole site, because a map keeps only the last one. */
export function readTiles(mapLib: { addProtocol: (name: string, load: Protocol["tile"]) => void }) {
  if (protocol) return;
  protocol = new Protocol();
  mapLib.addProtocol("pmtiles", protocol.tile);
}
const kinds: ParcelKind[] = ["rural", "urbano"];
export const parcelHits = ["padron-urbano-hit", "padron-rural-hit"];

/** Parcel outlines of one department. With `scale`, each one takes the color of its own value. */
export default function ParcelLayers({ manifest, lugar, scale, selected, pending, onFound }: {
  manifest: ParcelsManifest; lugar: string; scale: { por: "valor" | "anio"; cortes: number[] } | null;
  selected: ParcelRef | null;
  /** A parcel from a search or a link: its number and place are known, the rest is in the tiles. */
  pending: { ref: ParcelRef; punto: [number, number] } | null;
  onFound: (parcel: Parcel) => void;
}) {
  const { map, mapLib, isLoaded } = useMap();
  const [ready, setReady] = useState(false);
  const found = useRef(onFound);
  useEffect(() => { found.current = onFound; }, [onFound]);
  const files = manifest.departamentos[lugar];

  useEffect(() => {
    if (!map || !mapLib || !isLoaded || !files) return;
    readTiles(mapLib);
    const base = parcelsBase.startsWith("/") ? window.location.origin + parcelsBase : parcelsBase;
    const before = map.getLayer("place-areas") ? "place-areas" : undefined;
    for (const kind of kinds) {
      const source = `padron-${kind}`, zoom = manifest.zoom[kind];
      map.addSource(source, { type: "vector", url: `pmtiles://${base}/${manifest.edicion}/${files[kind].archivo}`, attribution: manifest.organismo });
      const layer = { source, "source-layer": kind, minzoom: kind === "rural" ? 12 : zoom };
      map.addLayer({ ...layer, id: `${source}-hit`, type: "fill", paint: { "fill-color": "#355a70", "fill-opacity": 0.02 } }, before);
      map.addLayer({ ...layer, id: `${source}-lines`, type: "line", paint: { "line-color": "#41627b", "line-opacity": 0.75,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 14, 0.6, 18, 1.3] } }, before);
      map.addLayer({ ...layer, id: `${source}-selected`, type: "line", filter: ["==", ["get", "padron"], -1], paint: { "line-color": "#ffb322", "line-width": 4 } });
      if (map.getStyle().glyphs) map.addLayer({ ...layer, id: `${source}-labels`, type: "symbol", minzoom: kind === "rural" ? 13.5 : 16.3,
        layout: { "text-field": ["to-string", ["get", "padron"]], "text-font": ["Noto Sans Regular"], "text-size": 10, "text-padding": 5 },
        paint: { "text-color": "#28465c", "text-halo-color": "#ffffff", "text-halo-width": 1.5 } });
    }
    setReady(true);
    return () => {
      setReady(false);
      for (const kind of kinds) {
        const source = `padron-${kind}`;
        if (!map.getSource(source)) continue;
        for (const id of ["labels", "selected", "lines", "hit"]) if (map.getLayer(`${source}-${id}`)) map.removeLayer(`${source}-${id}`);
        map.removeSource(source);
      }
    };
  }, [map, mapLib, isLoaded, manifest, files]);

  useEffect(() => {
    if (!ready || !map) return;
    if (!scale) {
      map.setPaintProperty("padron-urbano-hit", "fill-color", "#355a70");
      map.setPaintProperty("padron-urbano-hit", "fill-opacity", 0.02);
      return;
    }
    // Units of a shared building are valued apart from the land, so those parcels stay gray.
    const single: ExpressionSpecification = ["all", ["==", ["get", "unidades"], 1], ...(scale.por === "valor"
      ? [[">", ["coalesce", ["get", "terreno"], 0], 0], [">", ["coalesce", ["get", "vterreno"], 0], 0]] : [["has", "anio"]])] as unknown as ExpressionSpecification;
    const value: ExpressionSpecification = scale.por === "valor" ? ["/", ["get", "vterreno"], ["get", "terreno"]] : ["get", "anio"];
    const [, ...cuts] = scale.cortes;
    map.setPaintProperty("padron-urbano-hit", "fill-color", ["case", single,
      cuts.length ? ["step", value, rampColor(0, scale.cortes.length), ...cuts.flatMap((cut, i) => [cut, rampColor(i + 1, scale.cortes.length)])] : rampColor(0, 1), "#c9ced3"] as unknown as ExpressionSpecification);
    map.setPaintProperty("padron-urbano-hit", "fill-opacity", 0.8);
  }, [ready, map, scale]);

  useEffect(() => {
    if (!ready || !map) return;
    for (const kind of kinds) {
      const here = selected && (selected.loc ? "urbano" : "rural") === kind;
      const filter: FilterSpecification = !here ? ["==", ["get", "padron"], -1]
        : kind === "rural" ? ["==", ["get", "padron"], selected.padron] : ["all", ["==", ["get", "padron"], selected.padron], ["==", ["get", "loc"], selected.loc]];
      map.setFilter(`padron-${kind}-selected`, filter);
    }
  }, [ready, map, selected]);

  useEffect(() => {
    if (!ready || !map || !pending) return;
    const { ref, punto } = pending;
    const look = (_: MapLibreEvent) => {
      const layer = ref.loc ? "padron-urbano-hit" : "padron-rural-hit";
      const hit = map.queryRenderedFeatures(map.project(punto), { layers: [layer] }).find(({ properties }) => properties.padron === ref.padron);
      if (!hit) return;
      map.off("idle", look);
      found.current(hit.properties as Parcel);
    };
    map.on("idle", look);
    map.triggerRepaint();
    return () => { map.off("idle", look); };
  }, [ready, map, pending]);
  return null;
}
