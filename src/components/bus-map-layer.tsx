"use client";

import { useEffect, useRef } from "react";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { useMap } from "@/components/ui/map";
import type { BusMapData } from "@/lib/use-bus-finder";

export const busStopLayer = "bus-finder-stops";
const sources = ["bus-finder-stops", "bus-finder-route", "bus-finder-buses"] as const;
const layers = ["bus-finder-route-before", "bus-finder-route-after", busStopLayer, "bus-finder-origin", "bus-finder-selected", "bus-finder-buses", "bus-finder-bus-lines"];
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Stop under the pointer, with a margin that suits a finger. */
export function busStopAt(map: MapLibreMap, { x, y }: { x: number; y: number }) {
  const near = map.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], { layers: [busStopLayer] });
  const offset = (feature: typeof near[number]) => {
    if (feature.geometry.type !== "Point") return Infinity;
    const point = map.project(feature.geometry.coordinates as [number, number]);
    return Math.hypot(point.x - x, point.y - y);
  };
  return near.sort((a, b) => offset(a) - offset(b))[0]?.properties as { id: string; name: string; lines: string } | undefined;
}

export default function BusMapLayer({ data }: { data: BusMapData }) {
  const { map, isLoaded } = useMap();
  const focused = useRef("");

  useEffect(() => {
    if (!map || !isLoaded) return;
    for (const source of sources) map.addSource(source, { type: "geojson", data: empty });
    map.addLayer({ id: "bus-finder-route-before", type: "line", source: "bus-finder-route", filter: ["==", ["get", "part"], "before"],
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#8fa6bf", "line-width": 3 } });
    map.addLayer({ id: "bus-finder-route-after", type: "line", source: "bus-finder-route", filter: ["==", ["get", "part"], "after"],
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1261ae", "line-width": 5 } });
    map.addLayer({ id: busStopLayer, type: "circle", source: "bus-finder-stops", filter: ["has", "id"], minzoom: 11, paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 1.5, 14, 3.5, 17, 7], "circle-color": "#fff",
      "circle-stroke-color": ["case", ["get", "onRoute"], "#1261ae", "#34485d"], "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 15, 2],
    } });
    map.addLayer({ id: "bus-finder-origin", type: "circle", source: "bus-finder-stops", filter: ["has", "origin"], paint: {
      "circle-radius": 7, "circle-color": "#f59e0b", "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 } });
    map.addLayer({ id: "bus-finder-selected", type: "circle", source: "bus-finder-stops", filter: ["==", ["get", "id"], ""], paint: {
      "circle-radius": 9, "circle-color": "#1b4fe0", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
    map.addLayer({ id: "bus-finder-buses", type: "circle", source: "bus-finder-buses", paint: {
      "circle-radius": 14, "circle-color": "#0b7a4b", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    map.addLayer({ id: "bus-finder-bus-lines", type: "symbol", source: "bus-finder-buses", layout: {
      "text-field": ["get", "line"], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": "#fff" } });
    return () => {
      for (const id of [...layers].reverse()) if (map.getLayer(id)) map.removeLayer(id);
      for (const source of sources) if (map.getSource(source)) map.removeSource(source);
    };
  }, [map, isLoaded]);

  useEffect(() => {
    if (!map?.getSource("bus-finder-stops")) return;
    (map.getSource("bus-finder-stops") as GeoJSONSource).setData(data.stops);
    (map.getSource("bus-finder-route") as GeoJSONSource).setData(data.route);
    map.setFilter("bus-finder-selected", ["==", ["get", "id"], data.stopId ?? ""]);
  }, [map, isLoaded, data.stops, data.route, data.stopId]);

  useEffect(() => {
    if (map?.getSource("bus-finder-buses")) (map.getSource("bus-finder-buses") as GeoJSONSource).setData(data.buses);
  }, [map, isLoaded, data.buses]);

  useEffect(() => {
    if (!map || !isLoaded || !data.focus.length || focused.current === data.focusKey) return;
    focused.current = data.focusKey;
    const lngs = data.focus.map(([lng]) => lng), lats = data.focus.map(([, lat]) => lat);
    const { clientWidth, clientHeight } = map.getContainer();
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
      maxZoom: 16, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450,
      padding: clientWidth <= 700 ? { top: 80, bottom: Math.round(clientHeight * 0.58) + 20, left: 35, right: 60 } : { top: 60, bottom: 60, left: 410, right: 80 },
    });
  }, [map, isLoaded, data.focus, data.focusKey]);
  return null;
}
