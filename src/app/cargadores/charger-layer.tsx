"use client";

import { useEffect, useRef } from "react";
import type { GeoJSONSource, MapLibreEvent, MapMouseEvent } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { useMap } from "@/components/ui/map";
import { chargerStates, stateColors, type Charger, type ChargerState } from "@/lib/chargers";

const source = "chargers", me = "charger-me";
const layers = { pins: "charger-pins", chosen: "charger-chosen", halo: "charger-me-halo", dot: "charger-me-dot" };
/** Each state has a shape of its own, because the color alone is not enough for everyone. */
const glyphs: Record<ChargerState, string> = {
  libre: '<path d="M13 3 5.5 13.5H11L10 21l8-11h-6z" fill="white" stroke="none"/>',
  ocupado: '<path d="M7 4h10M7 20h10M8 4c0 5 8 5.5 8 8s-8 3-8 8M16 4c0 5-8 5.5-8 8s8 3 8 8"/>',
  "no-disponible": '<path d="M6 12h12"/>',
  "con-falla": '<path d="M12 5v8M12 18v.1"/>',
};

async function pin(state: ChargerState, old: boolean) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" fill="${old ? "#75829a" : stateColors[state]}" stroke="white" stroke-width="2.5"/><g transform="translate(8.4 8.4) scale(.8)" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${glyphs[state]}</g></svg>`;
  const image = new Image(72, 72);
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}

const imageName = (state: ChargerState, old: boolean) => `charger-${state}${old ? "-old" : ""}`;
const collection = (rows: Charger[], old: boolean): FeatureCollection => ({ type: "FeatureCollection", features: rows.map(({ id, estado, coordenadas }) => ({
  type: "Feature", geometry: { type: "Point", coordinates: coordenadas },
  // Free ones are drawn last, over the rest.
  properties: { id, imagen: imageName(estado, old), orden: chargerStates.length - chargerStates.indexOf(estado) } })) });

export default function ChargerLayer({ rows, old, selected, at, onSelect, onMove }: {
  rows: Charger[]; /** The states may have changed, so the pins lose their color. */ old: boolean; selected: string | null; at: [number, number] | null; onSelect: (id: string | null) => void;
  onMove: (center: [number, number], byHand: boolean) => void;
}) {
  const { map, isLoaded } = useMap();
  const latest = useRef({ rows, old, selected, at, onSelect, onMove });
  useEffect(() => { latest.current = { rows, old, selected, at, onSelect, onMove }; });

  useEffect(() => {
    if (!map || !isLoaded) return;
    let active = true;
    const click = (event: MapMouseEvent) => {
      if (!map.getLayer(layers.pins)) return;
      const { x, y } = event.point;
      const offset = (feature: { geometry: GeoJSON.Geometry }) => {
        const point = map.project((feature.geometry as GeoJSON.Point).coordinates as [number, number]);
        return Math.hypot(point.x - x, point.y - y);
      };
      const hit = map.queryRenderedFeatures([[x - 12, y - 12], [x + 12, y + 12]], { layers: [layers.pins, layers.chosen] }).sort((a, b) => offset(a) - offset(b))[0];
      latest.current.onSelect(hit ? String(hit.properties.id) : null);
    };
    const move = (event: MapLibreEvent) => { const { lng, lat } = map.getCenter(); latest.current.onMove([lng, lat], !!event.originalEvent); };
    const enter = () => { map.getCanvas().style.cursor = "pointer"; }, leave = () => { map.getCanvas().style.cursor = ""; };
    map.on("click", click); map.on("moveend", move);
    // The first call says that the map is ready to move.
    move({} as MapLibreEvent);
    map.on("mouseenter", layers.pins, enter); map.on("mouseleave", layers.pins, leave);
    void Promise.all([false, true].flatMap((old) => chargerStates.map(async (state) => [imageName(state, old), await pin(state, old)] as const))).then((images) => {
      if (!active) return;
      for (const [name, image] of images) if (!map.hasImage(name)) map.addImage(name, image, { pixelRatio: 2 });
      const { rows, old, selected, at } = latest.current;
      map.addSource(me, { type: "geojson", data: position(at) });
      map.addSource(source, { type: "geojson", data: collection(rows, old) });
      map.addLayer({ id: layers.halo, type: "circle", source: me, paint: { "circle-radius": 20, "circle-color": "#174fe4", "circle-opacity": 0.16 } });
      const image = ["get", "imagen"] as unknown as string;
      map.addLayer({ id: layers.pins, type: "symbol", source, layout: { "icon-image": image, "icon-allow-overlap": true, "icon-ignore-placement": true, "symbol-sort-key": ["get", "orden"],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.36, 8, 0.5, 11, 0.72, 14, 0.95] } });
      map.addLayer({ id: layers.chosen, type: "symbol", source, filter: ["==", ["get", "id"], selected ?? ""],
        layout: { "icon-image": image, "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-size": 1.35 } });
      map.addLayer({ id: layers.dot, type: "circle", source: me, paint: { "circle-radius": 7, "circle-color": "#174fe4", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
    }).catch(() => {});
    return () => {
      active = false;
      map.off("click", click); map.off("moveend", move); map.off("mouseenter", layers.pins, enter); map.off("mouseleave", layers.pins, leave);
      for (const id of Object.values(layers)) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of [source, me]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, isLoaded]);

  useEffect(() => { map?.getSource<GeoJSONSource>(source)?.setData(collection(rows, old)); }, [map, rows, old]);
  useEffect(() => { map?.getSource<GeoJSONSource>(me)?.setData(position(at)); }, [map, at]);
  useEffect(() => { if (map?.getLayer(layers.chosen)) map.setFilter(layers.chosen, ["==", ["get", "id"], selected ?? ""]); }, [map, selected]);
  return null;
}

const position = (at: [number, number] | null): FeatureCollection => ({ type: "FeatureCollection", features: at ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: at } }] : [] });
