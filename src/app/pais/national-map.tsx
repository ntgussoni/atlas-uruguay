"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import type { Feature, Geometry } from "geojson";
import type { ExpressionSpecification, GeoJSONSource, MapMouseEvent, StyleSpecification } from "maplibre-gl";
import { Map as BaseMap, MapControls, useMap, type MapRef } from "@/components/ui/map";
import { neighborhoodNoData } from "@/lib/map-colors";
import { classOf, type NationalPlaces, type NationalShapes, type NationalView, type PlaceLayer } from "@/lib/pais";
import styles from "./pais.module.css";

export const ramp = ["#dcecff", "#a5d0ff", "#5ba4fb", "#2563e2", "#17369c"];
/** Spread the classes over the whole ramp, so three classes still go from light to dark. */
export const rampColor = (index: number, classes: number) => ramp[classes < 2 ? 2 : Math.round(index * (ramp.length - 1) / (classes - 1))];

const country: [[number, number], [number, number]] = [[-58.5, -35.05], [-53.05, -30.05]];
/** On a phone the map credits cover the bottom edge, where Montevideo is. */
const around = () => window.innerWidth <= 820 ? { top: 12, bottom: 38, left: 12, right: 12 } : 18;
const empty = { type: "FeatureCollection" as const, features: [] };
/** Below this zoom the map names the departments. From here on it names towns, so no name shows twice. */
const townZoom = 8;
const names = ["area-names"], hits = ["place-points", "place-areas"];

export type VisiblePlaces = { layer: PlaceLayer; data: NationalPlaces };
type Props = {
  shapes: NationalShapes; departments: NationalShapes; view: NationalView; places: VisiblePlaces[];
  selected: string | null; onSelect: (id: string | null) => void; format: (value: number | null) => string;
};

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className={styles.message} role="alert">No se pudo abrir el mapa. Podés ver los valores en la lista.</div> : this.props.children;
  }
}

type Hover = { title: string; detail: string } | null;

function Layers({ shapes, departments, view, places, selected, onSelect, format, onHover }: Props & { onHover: (value: Hover) => void }) {
  const { map, mapLib, isLoaded } = useMap();
  const [ready, setReady] = useState(false);
  const latest = useRef({ view, onSelect, format });
  useEffect(() => { latest.current = { view, onSelect, format }; }, [view, onSelect, format]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    const label = map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
    // Same tolerance in every layer, so shared edges stay together.
    for (const id of ["areas", "departments"]) map.addSource(id, { type: "geojson", tolerance: 0.1, data: empty });
    for (const id of ["area-centers", "places"]) map.addSource(id, { type: "geojson", data: empty });
    map.addLayer({ id: "area-fill", source: "areas", type: "fill", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.74 } }, label);
    map.addLayer({ id: "area-borders", source: "areas", type: "line", paint: { "line-color": "#415884", "line-width": 0.6, "line-opacity": 0.45 } }, label);
    map.addLayer({ id: "department-borders", source: "departments", type: "line", paint: { "line-color": "#273c5c", "line-width": 1.3,
      // Precincts have finer outlines. Up close the two would not match.
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 8.5, 0.6, 10, 0] } }, label);
    map.addLayer({ id: "area-selected", source: "areas", type: "line", filter: ["==", ["get", "id"], ""], paint: { "line-color": "#10234a", "line-width": 3 } });
    const color: ExpressionSpecification = ["get", "color"];
    map.addLayer({ id: "place-areas", source: "places", type: "fill", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": color, "fill-opacity": 0.55, "fill-outline-color": color } });
    map.addLayer({ id: "place-points", source: "places", type: "circle", filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-color": color, "circle-stroke-color": "#fff", "circle-opacity": 0.9,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 2, 10, 4, 15, 8],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 6, 0.3, 11, 1] } });
    if (map.getStyle().glyphs) {
      for (const layer of map.getStyle().layers) if ("source-layer" in layer && layer["source-layer"] === "place") {
        const last = layer.maxzoom ?? 24;
        // Country and state names end just after the towns appear.
        if (last <= townZoom + 1) map.setLayoutProperty(layer.id, "visibility", "none");
        else map.setLayerZoomRange(layer.id, Math.max(townZoom, layer.minzoom ?? 0), last);
      }
      map.addLayer({ id: names[0], source: "area-centers", type: "symbol", maxzoom: townZoom,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-padding": 1, "text-max-width": 8,
          // Small screens show the country small. A name may move up or down to fit, but not sideways over a neighbor.
          "text-variable-anchor": ["center", "top", "bottom"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 8.5, 6, 11, 10, 14] },
        paint: { "text-color": "#172e55", "text-halo-color": "rgba(255,255,255,0.92)", "text-halo-width": 1.6 } });
    }
    const about = (event: MapMouseEvent): Hover => {
      const place = map.queryRenderedFeatures(event.point, { layers: hits })[0];
      if (place) return { title: String(place.properties.title), detail: String(place.properties.detail) };
      const area = map.queryRenderedFeatures(event.point, { layers: ["area-fill"] })[0];
      const { view, format } = latest.current;
      const row = area && view.filas.find((item) => item.id === area.properties.id);
      return row ? { title: row.nombre, detail: row.valor === null ? "Sin dato" : `${format(row.valor)} ${view.unidad}` } : null;
    };
    const move = (event: MapMouseEvent) => {
      const value = about(event);
      map.getCanvas().style.cursor = value ? "pointer" : "";
      onHover(value);
    };
    const leave = () => onHover(null);
    const click = (event: MapMouseEvent) => {
      onHover(about(event));
      if (map.queryRenderedFeatures(event.point, { layers: hits }).length) return;
      const area = map.queryRenderedFeatures(event.point, { layers: ["area-fill"] })[0];
      latest.current.onSelect(area ? String(area.properties.id) : null);
    };
    map.on("mousemove", move);
    map.on("click", click);
    map.on("mouseout", leave);
    setReady(true);
    return () => {
      map.off("mousemove", move);
      map.off("click", click);
      map.off("mouseout", leave);
      setReady(false);
      if (!map.getLayer("area-fill")) return;
      for (const id of [...names, ...hits, "area-selected", "department-borders", "area-borders", "area-fill"]) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["areas", "departments", "area-centers", "places"]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, isLoaded, onHover]);

  useEffect(() => {
    if (!ready || !map) return;
    const values = new Map(view.filas.map((row) => [row.id, row.valor]));
    (map.getSource("areas") as GeoJSONSource).setData({ ...shapes, features: shapes.features.map((feature) => {
      const value = values.get(feature.properties.id) ?? null;
      return { ...feature, properties: { ...feature.properties,
        color: value === null ? neighborhoodNoData : rampColor(classOf(view, value), view.cortes.length) } };
    }) });
  }, [ready, map, shapes, view]);

  useEffect(() => {
    if (!ready || !map) return;
    (map.getSource("departments") as GeoJSONSource).setData(departments);
    (map.getSource("area-centers") as GeoJSONSource).setData({ type: "FeatureCollection", features: departments.features.map(({ properties }) => ({
      type: "Feature", properties: { name: properties.name }, geometry: { type: "Point", coordinates: properties.center } })) });
  }, [ready, map, departments]);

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

  useEffect(() => {
    if (!ready || !map || !mapLib) return;
    map.setFilter("area-selected", ["==", ["get", "id"], selected ?? ""]);
    const feature = shapes.features.find((item) => item.properties.id === selected);
    if (!feature) return;
    const bounds = new mapLib.LngLatBounds();
    const rings = feature.geometry.type === "Polygon" ? feature.geometry.coordinates : feature.geometry.coordinates.flat();
    for (const ring of rings) for (const [lng, lat] of ring) bounds.extend([lng, lat]);
    const narrow = map.getContainer().clientWidth <= 700;
    map.fitBounds(bounds, { maxZoom: 12.5, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600,
      padding: narrow ? { top: 60, left: 24, right: 24, bottom: Math.round(map.getContainer().clientHeight * 0.45) } : { top: 60, bottom: 60, left: 330, right: 70 } });
  }, [ready, map, mapLib, selected, shapes]);
  return null;
}

export default function NationalMap(props: Props) {
  const ref = useRef<MapRef>(null);
  const [hover, setHover] = useState<Hover>(null);
  const [base, setBase] = useState<StyleSpecification | null>();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 4500);
    fetch("https://tiles.openfreemap.org/styles/positron", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null).catch(() => null)
      .then((style) => { if (active) setBase(style); }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, []);
  return <Boundary>
    {base === undefined ? <div className={styles.message}>Cargando mapa…</div> :
      <BaseMap ref={ref} theme="light" blank={!base} styles={base ? { light: base } : undefined}
        bounds={country} fitBoundsOptions={{ padding: around() }} minZoom={4.5} maxZoom={18}
        dragRotate={false} pitchWithRotate={false} touchPitch={false}>
        <Layers {...props} onHover={setHover} />
        <MapControls position="top-right" showZoom />
      </BaseMap>}
    <button className={styles.reset} onClick={() => { props.onSelect(null); ref.current?.fitBounds(country, { padding: around() }); }}>Todo el país</button>
    {hover && <div className={styles.hover}><strong>{hover.title}</strong><span>{hover.detail}</span></div>}
    {base === null && <small className={styles.offline}>Sin mapa de fondo</small>}
  </Boundary>;
}
