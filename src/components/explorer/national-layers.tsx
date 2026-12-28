"use client";

import { useEffect, useRef, useState } from "react";
import type { Feature, Geometry } from "geojson";
import type { ExpressionSpecification, GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { useMap } from "@/components/ui/map";
import { neighborhoodNoData } from "@/lib/map-colors";
import { classOf, type NationalPlaces, type NationalShapes, type NationalView, type PlaceLayer } from "@/lib/pais";

export const ramp = ["#dcecff", "#a5d0ff", "#5ba4fb", "#2563e2", "#17369c"];
/** Spread the classes over the whole ramp, so three classes still go from light to dark. */
export const rampColor = (index: number, classes: number) => ramp[classes < 2 ? 2 : Math.round(index * (ramp.length - 1) / (classes - 1))];
const empty = { type: "FeatureCollection" as const, features: [] };
/** Below this zoom the map names the departments. From here on it names towns, so no name shows twice. */
const townZoom = 8;
export type Hover = { title: string; detail: string } | null;
export type VisiblePlaces = { layer: PlaceLayer; data: NationalPlaces };

/** Everything that every topic shares: the departments, the one in focus and the places. */
export function CountryLayers({ departments, lugar, outline, places, onHover }: {
  departments: NationalShapes; lugar: string | null; outline: NationalShapes["features"][number] | null; places: VisiblePlaces[]; onHover: (value: Hover) => void;
}) {
  const { map, isLoaded } = useMap();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!map || !isLoaded) return;
    map.addSource("country", { type: "geojson", tolerance: 0.1, data: departments });
    map.addSource("country-names", { type: "geojson", data: { type: "FeatureCollection", features: departments.features.map(({ properties }) => ({
      type: "Feature", properties: { name: properties.name }, geometry: { type: "Point", coordinates: properties.center } })) } });
    map.addSource("places", { type: "geojson", data: empty });
    map.addSource("outline", { type: "geojson", tolerance: 0.1, data: empty });
    const label = map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
    map.addLayer({ id: "country-borders", source: "country", type: "line", paint: { "line-color": "#273c5c", "line-width": 1.3,
      // Finer areas have finer outlines. Up close the two would not match.
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 8.5, 0.6, 10.5, 0] } }, label);
    const color: ExpressionSpecification = ["get", "color"];
    map.addLayer({ id: "place-areas", source: "places", type: "fill", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": color, "fill-opacity": 0.55, "fill-outline-color": color } });
    map.addLayer({ id: "place-points", source: "places", type: "circle", filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-color": color, "circle-stroke-color": "#fff", "circle-opacity": 0.9,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 2, 10, 4, 15, 8],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 6, 0.3, 11, 1] } });
    map.addLayer({ id: "outline", source: "outline", type: "line", paint: { "line-color": "#10234a", "line-width": 3 } });
    if (map.getStyle().glyphs) {
      for (const layer of map.getStyle().layers) if ("source-layer" in layer && layer["source-layer"] === "place") {
        const last = layer.maxzoom ?? 24;
        // Country and state names end just after the towns appear.
        if (last <= townZoom + 1) map.setLayoutProperty(layer.id, "visibility", "none");
        else map.setLayerZoomRange(layer.id, Math.max(townZoom, layer.minzoom ?? 0), last);
      }
      map.addLayer({ id: "area-names", source: "country-names", type: "symbol", maxzoom: townZoom,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-padding": 1, "text-max-width": 8,
          // Small screens show the country small. A name may move up or down to fit, but not sideways over a neighbor.
          "text-variable-anchor": ["center", "top", "bottom"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 8.5, 6, 11, 10, 14] },
        paint: { "text-color": "#172e55", "text-halo-color": "rgba(255,255,255,0.92)", "text-halo-width": 1.6 } });
    }
    const move = (event: MapMouseEvent) => {
      const place = map.queryRenderedFeatures(event.point, { layers: ["place-points", "place-areas"] })[0];
      if (place) onHover({ title: String(place.properties.title), detail: String(place.properties.detail) });
    };
    const leave = () => onHover(null);
    map.on("mousemove", move);
    map.on("click", move);
    map.on("mouseout", leave);
    setReady(true);
    return () => {
      map.off("mousemove", move);
      map.off("click", move);
      map.off("mouseout", leave);
      setReady(false);
      if (!map.getSource("country")) return;
      for (const id of ["area-names", "outline", "place-points", "place-areas", "country-borders"]) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["country", "country-names", "places", "outline"]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, isLoaded, departments, onHover]);

  useEffect(() => {
    if (!ready || !map) return;
    map.setPaintProperty("country-borders", "line-color", ["case", ["==", ["get", "id"], lugar ?? ""], "#10234a", "#273c5c"]);
    map.setPaintProperty("country-borders", "line-width", ["case", ["==", ["get", "id"], lugar ?? ""], 2.6, 1.1]);
  }, [ready, map, lugar]);

  useEffect(() => {
    if (ready && map) (map.getSource("outline") as GeoJSONSource).setData({ type: "FeatureCollection", features: outline ? [outline] : [] });
  }, [ready, map, outline]);

  useEffect(() => {
    if (!ready || !map) return;
    (map.getSource("places") as GeoJSONSource).setData({ type: "FeatureCollection", features: places.flatMap(({ layer, data }) =>
      data.features.flatMap((feature): Feature<Geometry>[] => {
        const properties = { title: feature.properties.title, detail: feature.properties.detail, color: layer.color };
        // An area is too small to see from afar, so its center is drawn too.
        return feature.geometry.type === "Point" ? [{ type: "Feature", properties, geometry: feature.geometry }] : [
          { type: "Feature", properties, geometry: feature.geometry },
          { type: "Feature", properties, geometry: { type: "Point", coordinates: feature.properties.center } }];
      })) });
  }, [ready, map, places]);
  return null;
}

/** The colored areas of a national topic. Inside a department, the others stay pale. */
export function NationalLayers({ shapes, departments, view, lugar, faded, onHover, format }: {
  shapes: NationalShapes; departments: NationalShapes; view: NationalView; lugar: string | null;
  /** Parcels carry the color themselves when they are on screen. */
  faded: boolean;
  onHover: (value: Hover) => void; format: (value: number | null) => string;
}) {
  const { map, isLoaded } = useMap();
  const [ready, setReady] = useState(false);
  const latest = useRef({ view, format });
  useEffect(() => { latest.current = { view, format }; }, [view, format]);
  useEffect(() => {
    if (!map || !isLoaded) return;
    const label = map.getLayer("country-borders") ? "country-borders" : map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
    // Same tolerance in every layer, so shared edges stay together.
    for (const id of ["areas", "outside"]) map.addSource(id, { type: "geojson", tolerance: 0.1, data: empty });
    map.addLayer({ id: "outside-fill", source: "outside", type: "fill", paint: { "fill-color": "#eef2f8", "fill-opacity": 0.72 } }, label);
    map.addLayer({ id: "area-fill", source: "areas", type: "fill", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.74 } }, label);
    map.addLayer({ id: "area-borders", source: "areas", type: "line", paint: { "line-color": "#415884", "line-width": 0.6, "line-opacity": 0.45 } }, label);
    const move = (event: MapMouseEvent) => {
      if (map.queryRenderedFeatures(event.point, { layers: ["place-points", "place-areas"].filter((id) => map.getLayer(id)) }).length) return;
      const area = map.queryRenderedFeatures(event.point, { layers: ["area-fill"] })[0];
      const { view, format } = latest.current;
      const row = area && view.filas.find((item) => item.id === area.properties.id);
      map.getCanvas().style.cursor = row ? "pointer" : "";
      onHover(row ? { title: row.nombre, detail: row.valor === null ? "Sin dato" : `${format(row.valor)} ${view.unidad}` } : null);
    };
    map.on("mousemove", move);
    setReady(true);
    return () => {
      map.off("mousemove", move);
      setReady(false);
      if (!map.getSource("areas")) return;
      map.getCanvas().style.cursor = "";
      for (const id of ["area-borders", "area-fill", "outside-fill"]) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["areas", "outside"]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, isLoaded, onHover]);

  useEffect(() => {
    if (!ready || !map) return;
    const values = new Map(view.filas.map((row) => [row.id, row.valor]));
    (map.getSource("areas") as GeoJSONSource).setData({ ...shapes, features: shapes.features.filter((feature) => values.has(feature.properties.id)).map((feature) => {
      const value = values.get(feature.properties.id) ?? null;
      return { ...feature, properties: { ...feature.properties,
        color: value === null ? neighborhoodNoData : rampColor(classOf(view, value), view.cortes.length) } };
    }) });
  }, [ready, map, shapes, view]);
  useEffect(() => {
    if (!ready || !map) return;
    (map.getSource("outside") as GeoJSONSource).setData(view.division === "departamento" || !lugar ? empty
      : { ...departments, features: departments.features.filter(({ properties }) => properties.id !== lugar) });
  }, [ready, map, departments, lugar, view.division]);
  useEffect(() => {
    if (ready && map) map.setPaintProperty("area-fill", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13.5, 0.74, 14.5, faded ? 0 : 0.35]);
  }, [ready, map, faded]);
  return null;
}
