"use client";

import { useEffect, useMemo, useRef } from "react";
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { useMap } from "@/components/ui/map";
import { normalizeBusLine, selectedRoutes, transitDensityColors, transitDensityThresholds, type TransitCorridors, type TransitFrequency, type TransitLineDetails, type TransitMapHit, type TransitMode, type TransitRoutes, type TransitSelection } from "@/lib/transit";

export type TransitMapOptions = {
  mode: TransitMode;
  selections: TransitSelection[];
  details: TransitLineDetails | null;
  corridors: TransitCorridors | null;
  frequency: TransitFrequency | null;
  background: boolean;
  day: number;
  hour: number;
  fitRequest: number;
  hit: TransitMapHit | null;
  livePoints: number[][];
};

const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const densityColor = ["step", ["get", "count"], transitDensityColors[0],
  ...transitDensityThresholds.flatMap((threshold, index) => [threshold, transitDensityColors[index + 1]])] as ExpressionSpecification;
const comparisonOffset: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 10, ["*", ["get", "offset"], 0.65], 14, ["get", "offset"]];
const routeLayers = ["stm-network", "stm-route-hit", "stm-selection-casing", "stm-selection"];

function parseLines(value: unknown): string[] {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return []; }
  }
  return Array.isArray(value) ? value.filter((line): line is string => typeof line === "string").map(normalizeBusLine).sort((a, b) => a.localeCompare(b, "es-UY", { numeric: true })) : [];
}

export function hitTransitMap(map: MapLibreMap, point: { x: number; y: number }): TransitMapHit | null {
  const layers = ["stm-frequency", "stm-corridors", "stm-selection", "stm-route-hit"].filter(id =>
    map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none");
  if (!layers.length) return null;
  const features = map.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers });
  const frequency = features.find(feature => feature.layer.id === "stm-frequency");
  if (frequency) return { lines: [], stopId: String(frequency.properties.stopId), stop: String(frequency.properties.name), departures: Number(frequency.properties.count) };
  const corridor = layers.includes("stm-corridors") ? map.queryRenderedFeatures([point.x, point.y], { layers: ["stm-corridors"] })[0] ?? features.find(feature => feature.layer.id === "stm-corridors") : undefined;
  if (corridor) return { lines: parseLines(corridor.properties.lines), cellId: String(corridor.properties.cellId), count: Number(corridor.properties.count) };
  const lines = [...new Set(features.flatMap(feature => parseLines(feature.properties.lines)))].sort((a, b) => a.localeCompare(b, "es-UY", { numeric: true }));
  return lines.length ? { lines } : null;
}

export default function TransitMapLayer({ routes, options }: { routes: TransitRoutes | null; options: TransitMapOptions }) {
  const { map, isLoaded } = useMap();
  const { mode, selections, details, corridors, frequency, background, day, hour, fitRequest, hit, livePoints } = options;
  const appliedFit = useRef(0);
  const network = useMemo(() => routes && ({ ...routes, features: routes.features.map(feature => ({ ...feature,
    properties: { ...feature.properties, lines: feature.properties.lines.map(normalizeBusLine) },
  })) }), [routes]);
  const highlighted = useMemo(() => routes ? selectedRoutes(routes, selections, details) : [], [routes, selections, details]);
  const corridorData = useMemo(() => corridors && ({ ...corridors, features: corridors.features.map(feature => ({ ...feature,
    properties: { ...feature.properties, cellId: String(feature.id) },
  })) }), [corridors]);
  const frequencyPoints = useMemo<FeatureCollection<Point>>(() => ({ type: "FeatureCollection", features: frequency?.stops.map(stop => ({
    type: "Feature", id: stop.id, geometry: { type: "Point", coordinates: stop.coordinates },
    properties: { name: stop.name, stopId: stop.id, count: stop.departures[day * 24 + hour] },
  })) ?? [] }), [frequency, day, hour]);

  useEffect(() => {
    if (!map || !isLoaded || !network) return;
    const before = map.getLayer("context-markers") ? "context-markers" : undefined;
    map.addSource("stm-network", { type: "geojson", data: network });
    map.addSource("stm-selection", { type: "geojson", data: empty });
    map.addSource("stm-corridors", { type: "geojson", data: empty });
    map.addSource("stm-frequency", { type: "geojson", data: empty });
    map.addLayer({ id: "stm-corridors", type: "fill", source: "stm-corridors", paint: {
      "fill-color": densityColor, "fill-opacity": 0.78,
    } }, map.getLayer("neighborhood-names") ? "neighborhood-names" : before);
    map.addLayer({ id: "stm-corridor-selection", type: "line", source: "stm-corridors", filter: ["==", ["get", "cellId"], ""], paint: {
      "line-color": "#182f49", "line-width": 2.7,
    } }, before);
    map.addLayer({ id: "stm-network", type: "line", source: "stm-network", layout: { "line-cap": "round", "line-join": "round" }, paint: {
      "line-color": "#526b79", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 2.2], "line-opacity": 0.35,
    } }, before);
    map.addLayer({ id: "stm-route-hit", type: "line", source: "stm-network", paint: {
      "line-width": 11, "line-opacity": 0,
    } }, before);
    map.addLayer({ id: "stm-selection-casing", type: "line", source: "stm-selection", layout: { "line-cap": "round", "line-join": "round" }, paint: {
      "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5.3, 14, 7], "line-offset": comparisonOffset, "line-opacity": 0.94,
    } }, before);
    map.addLayer({ id: "stm-selection", type: "line", source: "stm-selection", layout: { "line-cap": "round", "line-join": "round" }, paint: {
      "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3.1, 14, 4.5], "line-offset": comparisonOffset, "line-opacity": 1,
    } }, before);
    map.addLayer({ id: "stm-frequency", type: "circle", source: "stm-frequency", paint: {
      "circle-color": densityColor,
      "circle-radius": ["interpolate", ["linear"], ["zoom"],
        10, ["interpolate", ["linear"], ["get", "count"], 0, 1, 6, 2, 24, 3.5, 60, 5],
        15, ["interpolate", ["linear"], ["get", "count"], 0, 2, 6, 4, 24, 7, 60, 10]],
      "circle-stroke-width": 0.8, "circle-stroke-color": "#fff", "circle-opacity": 0.9,
    } }, before);
    map.addLayer({ id: "stm-frequency-selection", type: "circle", source: "stm-frequency", filter: ["==", ["get", "stopId"], ""], paint: {
      "circle-radius": 10, "circle-color": "#fff", "circle-opacity": 0, "circle-stroke-width": 2, "circle-stroke-color": "#182f49",
    } }, before);
    return () => {
      for (const id of [...routeLayers, "stm-corridors", "stm-corridor-selection", "stm-frequency", "stm-frequency-selection"].reverse()) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["stm-network", "stm-selection", "stm-corridors", "stm-frequency"]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, isLoaded, network]);

  useEffect(() => {
    if (!map?.getSource("stm-selection")) return;
    (map.getSource("stm-selection") as GeoJSONSource).setData({ type: "FeatureCollection", features: highlighted });
    const filter: FilterSpecification | null = selections.length ? ["!", ["any", ...selections.map<ExpressionSpecification>(selection => ["in", selection.line, ["get", "lines"]])]] : null;
    map.setFilter("stm-network", filter);
    map.setFilter("stm-route-hit", filter);
    map.setPaintProperty("stm-network", "line-color", selections.length ? "#9aaab4" : "#526b79");
    map.setPaintProperty("stm-network", "line-opacity", selections.length ? 0.22 : 0.35);
  }, [map, isLoaded, network, highlighted, selections]);

  useEffect(() => {
    if (!map?.getSource("stm-corridors")) return;
    (map.getSource("stm-corridors") as GeoJSONSource).setData(corridorData ?? empty);
  }, [map, isLoaded, network, corridorData]);

  useEffect(() => {
    if (!map?.getSource("stm-frequency")) return;
    (map.getSource("stm-frequency") as GeoJSONSource).setData(frequencyPoints);
  }, [map, isLoaded, network, frequencyPoints]);

  useEffect(() => {
    if (!map?.getLayer("stm-network")) return;
    const showRoutes = mode === "recorridos" || mode === "envivo";
    for (const layer of routeLayers) {
      const visible = showRoutes && (layer === "stm-network" || layer === "stm-route-hit" ? background || !selections.length : true);
      map.setLayoutProperty(layer, "visibility", visible ? "visible" : "none");
    }
    map.setLayoutProperty("stm-corridors", "visibility", mode === "corredores" ? "visible" : "none");
    map.setLayoutProperty("stm-frequency", "visibility", mode === "frecuencia" ? "visible" : "none");
    map.setLayoutProperty("stm-corridor-selection", "visibility", mode === "corredores" ? "visible" : "none");
    map.setLayoutProperty("stm-frequency-selection", "visibility", mode === "frecuencia" ? "visible" : "none");
  }, [map, isLoaded, network, mode, background, selections.length]);

  useEffect(() => {
    if (!map?.getLayer("stm-corridor-selection")) return;
    map.setFilter("stm-corridor-selection", ["==", ["get", "cellId"], hit?.cellId ?? ""]);
    map.setFilter("stm-frequency-selection", ["==", ["get", "stopId"], hit?.stopId ?? ""]);
  }, [map, isLoaded, network, hit]);

  useEffect(() => {
    const points = mode === "envivo" || !highlighted.length ? livePoints : [];
    if (!map || !isLoaded || !fitRequest || fitRequest === appliedFit.current || (!highlighted.length && !points.length)) return;
    appliedFit.current = fitRequest;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const feature of highlighted) for (const [lng, lat] of feature.geometry.coordinates) {
      west = Math.min(west, lng); east = Math.max(east, lng);
      south = Math.min(south, lat); north = Math.max(north, lat);
    }
    for (const [lng, lat] of points) {
      west = Math.min(west, lng); east = Math.max(east, lng);
      south = Math.min(south, lat); north = Math.max(north, lat);
    }
    const mobile = map.getContainer().clientWidth < 701;
    map.fitBounds([[west, south], [east, north]], { maxZoom: 14, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450,
      padding: mobile ? { top: 200, bottom: 80, left: 30, right: 40 } : { top: 70, bottom: 70, left: 380, right: 80 } });
  }, [map, isLoaded, highlighted, fitRequest, livePoints, mode]);
  return null;
}
