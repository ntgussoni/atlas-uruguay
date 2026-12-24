"use client";

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeatureCollection, Geometry } from "geojson";
import type { GeoJSONSource, MapMouseEvent, StyleSpecification } from "maplibre-gl";
import { Map as BaseMap, MapControls, useMap, type MapRef } from "@/components/ui/map";
import type { Neighborhoods } from "@/lib/data";
import type { FirstSite } from "@/lib/urban";
import { lowerBound, type HeatView, type DisplayRow, type HeatRow } from "@/lib/heatmaps";
import { resultExplanation } from "./urban-details";
import styles from "./heat.module.css";

const ramp = ["#d0e6ee", "#74caca", "#1a9eaf", "#2469b9", "#5445ad", "#a33490", "#e44344"];
export const busRamp = ["transparent", "#9cddd8", "#50bcca", "#178cc3", "#2458b7", "#513295", "#361051"];
const deficit = ["#19847e", "#69b9a2", "#acd9b3", "#f7e6ac", "#f6ac61", "#e46841", "#a41d43"];
export function heatColors(view?: HeatView) {
  if (view?.escala === "brechas") return view.cortes.map((_, i) => deficit[Math.round(i * 6 / (view.cortes.length - 1))]);
  if (view?.escala === "veredas") return ["#5d2a7a", "#c2489a", "#d5281f", "#f0a02e", "#2b9c86"];
  if (view?.escala === "tendencias") return deficit;
  if (view?.escala === "transporte" || view?.escala === "caminata") return [...deficit].reverse();
  if (view?.escala === "inversion") return ["#dfe5ec", "#b9e2dd", "#70c6bc", "#229da9", "#1e70ab", "#40459e", "#421665"];
  if (view?.escala === "cambio") return ["#a13a12", "#dd712d", "#f7ba77", "#f2f1e9", "#93c9ea", "#4087d4", "#123a94"];
  if (view?.escala === "noche") return ["#d9dfea", "#bbcde7", "#89b2dd", "#5092cd", "#2565b5", "#384497", "#402479", "#220950"];
  if (view?.escala === "distancia") return ["#e6f5f0", "#a9e3d3", "#5bc6b8", "#249bb3", "#236ab2", "#474195", "#302064"];
  return view?.filtros.vista === "zonas" ? busRamp : ramp;
}
const home: [[number, number], [number, number]] = [[-56.305, -34.935], [-56.055, -34.77]];

type Props = {
  existing?: HeatRow[]; census?: FeatureCollection; view?: HeatView; geo: Neighborhoods; selected: string | null; onSelect: (id: string | null) => void; focus: DisplayRow | null;
};

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className={styles.message} role="alert">No se pudo iniciar WebGL. Podés consultar los valores en la lista.</div> : this.props.children;
  }
}

function Layers({ view, existing, census, geo, onSelect, selected, focus, onPreview }: Props & {
  onPreview: (row: HeatRow | null) => void;
}) {
  const { map, isLoaded } = useMap();
  useEffect(() => {
    if (!map || !isLoaded) return;
    const label = map.getStyle().layers.find(layer => layer.type === "symbol")?.id;
    const micro = "minimoM2" in geo;
    // Keep shared zone edges identical in the outline and filled layers.
    const options = micro ? { tolerance: 0 } : {};
    map.addSource("areas", { type: "geojson", ...options, data: geo });
    map.addSource("values", { type: "geojson", ...options, promoteId: "key", data: { type: "FeatureCollection", features: [] } });
    map.addSource("first", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("site", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("existing", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "landmass", source: "areas", type: "fill", paint: {
      "fill-color": "#f8fafc", "fill-opacity": label ? 0.1 : 1,
    } }, label);
    map.addLayer({ id: "surface", source: "values", type: "fill", filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": ["case", ["boolean", ["feature-state", "gain"], false], "#00967a", ["get", "color"]],
        "fill-opacity": ["case", ["boolean", ["feature-state", "gain"], false], 0.98, 0.78] } }, label);
    map.addLayer({ id: "borders", source: "areas", type: "line", paint: {
      "line-color": "#273c5c", "line-width": 0.7, "line-opacity": 0.42,
    } }, label);
    map.addLayer({ id: "paths", source: "values", type: "line", filter: ["all", ["==", ["geometry-type"], "LineString"], ["has", "key"]],
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 13, 2, 15, 4, 18, 9] } }, label);
    map.addLayer({ id: "points", source: "values", type: "circle", filter: ["==", ["geometry-type"], "Point"],
      layout: { "circle-sort-key": ["get", "value"] }, paint: {
        "circle-color": ["get", "color"], "circle-opacity": ["case", ["==", ["get", "value"], 0], 0.65, 0.93],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2.2, 12, 4.5, 15, 8],
        "circle-blur": ["interpolate", ["linear"], ["zoom"], 9, 0.45, 14, 0.04],
      } }, label);
    map.addLayer({ id: "distance", source: "values", type: "line", filter: ["all", ["==", ["geometry-type"], "LineString"], ["!", ["has", "key"]]],
      paint: { "line-color": "#10234a", "line-dasharray": [2, 1], "line-width": 2 } });
    if (map.getStyle().glyphs) {
      // A microzone may have many disconnected fragments. Label its largest part once.
      if (micro) map.addSource("zone-labels", { type: "geojson", data: {
        type: "FeatureCollection", features: geo.features.map(({ properties }) => ({
          type: "Feature", properties: { name: properties.name }, geometry: { type: "Point", coordinates: properties.center },
        })),
      } });
      map.addLayer({ id: "district-labels", source: micro ? "zone-labels" : "areas", type: "symbol", minzoom: micro ? 11 : 10,
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 13, 13],
          "text-padding": 12, "text-max-width": 10 },
        paint: { "text-color": "#172e55", "text-halo-color": "rgba(255,255,255,0.9)", "text-halo-width": 1.6 } });
    }
    map.addLayer({ id: "selected-area", source: "values", type: "line",
      filter: ["==", ["get", "key"], ""], paint: { "line-color": "#10234a", "line-width": 3 } });
    map.addLayer({ id: "selected-path", source: "values", type: "line", layout: { "line-cap": "round" },
      filter: ["==", ["get", "key"], ""], paint: { "line-color": "#10234a", "line-width": 3,
        "line-gap-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 13, 3, 15, 5, 18, 10] } });
    map.addLayer({ id: "selected-point", source: "values", type: "circle",
      filter: ["==", ["get", "key"], ""], paint: { "circle-radius": 10, "circle-color": "transparent",
        "circle-stroke-width": 3, "circle-stroke-color": "#10234a" } });
    // Collision placement avoids stacking nearby facilities at city zoom.
    const icon = document.createElement("canvas");
    icon.width = icon.height = 24;
    const context = icon.getContext("2d")!;
    context.beginPath();
    context.arc(12, 12, 9, 0, Math.PI * 2);
    context.fillStyle = "#132b52";
    context.fill();
    context.strokeStyle = "#fff";
    context.lineWidth = 3;
    context.stroke();
    map.addImage("existing-icon", context.getImageData(0, 0, 24, 24), { pixelRatio: 2 });
    map.addLayer({ id: "existing-points", source: "existing", type: "symbol",
      layout: { "icon-image": "existing-icon", "icon-padding": 2, "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 15, 1.15] } });
    map.addLayer({ id: "first-site", source: "first", type: "circle",
      paint: { "circle-color": "#af2876", "circle-radius": 8, "circle-stroke-width": 2, "circle-stroke-color": "#fff" } });
    map.addLayer({ id: "candidate", source: "site", type: "circle",
      paint: { "circle-color": "#ffb322", "circle-radius": 6, "circle-stroke-width": 2, "circle-stroke-color": "#10234a" } });
    const click = (event: MapMouseEvent) => {
      const { x, y } = event.point;
      // A line is too thin for a finger, so accept a tap close to it.
      const hit = map.queryRenderedFeatures(event.point, { layers: ["points", "surface"] })[0]
        ?? map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: ["paths"] })[0];
      onSelect(hit?.properties.key ?? null);
    };
    map.on("click", click);
    return () => {
      map.off("click", click);
      // The parent can dispose the style first when switching boundary files.
      if (!map.getLayer("existing-points")) return;
      for (const id of ["candidate", "first-site", "existing-points", "district-labels", "distance", "selected-area", "selected-path", "selected-point", "points", "paths", "borders", "surface", "landmass"]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.hasImage("existing-icon")) map.removeImage("existing-icon");
      for (const id of ["first", "site", "existing", "values", "areas", "zone-labels"]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [geo, map, isLoaded, onSelect]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    const polygons = new Map<string, Geometry>();
    for (const f of (census ?? geo).features) polygons.set(f.properties!.id, f.geometry);
    const proposal = view?.escala === "inversion" && selected ? view.filas.find(r => r.id === selected) : undefined;

    const data: FeatureCollection<Geometry> = { type: "FeatureCollection", features: [] };
    const first = (view?.cobertura as {base?: FirstSite} | undefined)?.base;
    (map.getSource("first") as GeoJSONSource).setData({ type: "FeatureCollection", features: first ? [{
      type: "Feature", properties: {}, geometry: { type: "Point", coordinates: first.sitio },
    }] : [] });
    if (first && polygons.has(first.id)) data.features.push({ type: "Feature", geometry: polygons.get(first.id)!,
      properties: { key: first.id, color: "#cdd6df", value: 0 } });
    const zones = view?.filtros.vista === "zonas";
    const colors = heatColors(view);
    if (view) for (const row of view.filas) {
      if (zones && !row.valor && row.id !== selected) continue;
      const geometry: Geometry | undefined = row.coordenadas ? { type: "Point", coordinates: row.coordenadas }
        : row.esquinas ? { type: "Polygon", coordinates: [[...row.esquinas, row.esquinas[0]]] } : row.trazo ?? polygons.get(row.id);
      if (!geometry) continue;
      const color = proposal ? "#cdd6df" : colors[view.cortes.filter(c => lowerBound(row) >= c).length - 1];
      data.features.push({ type: "Feature", geometry, properties: { key: row.id, color, value: lowerBound(row) } });
    }
    if (view?.escala === "distancia" && selected) {
      const row = view.filas.find(r => r.id === selected);
      if (row?.cercano && row.esquinas) {
        const center = [0, 1].map(i => (row.esquinas![0][i] + row.esquinas![2][i]) / 2);
        data.features.push({ type: "Feature", geometry: { type: "LineString", coordinates: [center, row.cercano.coordinates] }, properties: {} },
          { type: "Feature", geometry: { type: "Point", coordinates: row.cercano.coordinates },
            properties: { key: selected, color: "#ffb322", value: 1 } });
      }
    }
    if (zones && selected && !selected.startsWith("zona-")) {
      const stop = view.filas.flatMap(row => row.paradas ?? []).find(r => r.id === selected);
      if (stop?.coordenadas) data.features.push({ type: "Feature",
        geometry: { type: "Point", coordinates: stop.coordenadas },
        properties: { key: selected, color: "#10234a", value: stop.valor } });
    }
    (map.getSource("values") as GeoJSONSource).setData(data);
  }, [view, census, geo, map, isLoaded, selected]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    (map.getSource("existing") as GeoJSONSource).setData({ type: "FeatureCollection",
      features: (existing ?? []).map(point => ({ type: "Feature", properties: { name: point.nombre },
        geometry: { type: "Point", coordinates: point.coordenadas! } })) });
  }, [map, isLoaded, existing]);

  const sites = useMemo(() => view?.escala === "inversion" ? new Map(view.filas.filter((row): row is HeatRow => row.valor !== null).map(row => [row.id, row])) : null, [view]);
  useEffect(() => {
    if (!map || !isLoaded || !sites) return;
    const source = map.getSource("site") as GeoJSONSource;
    let active: HeatRow | undefined;
    // Touch only the changed feature states. Rebuilding the full census layer
    // on every mouse move would re-tile all 13,000 polygons.
    function show(row?: HeatRow) {
      if (active === row) return;
      for (const id of active?.zonasDestacadas ?? []) map!.removeFeatureState({ source: "values", id }, "gain");
      for (const id of row?.zonasDestacadas ?? []) map!.setFeatureState({ source: "values", id }, { gain: true });
      source.setData({ type: "FeatureCollection", features: row?.sitio ? [{
        type: "Feature", properties: {}, geometry: { type: "Point", coordinates: row.sitio },
      }] : [] });
      active = row;
      onPreview(!selected && row ? row : null);
    }
    const leave = () => show();
    const move = (event: MapMouseEvent) => {
      if (map.isMoving() || event.originalEvent.buttons) return leave();
      const feature = map.queryRenderedFeatures(event.point, { layers: ["surface"] })[0];
      show(sites.get(feature?.properties.key));
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onSelect(null); leave(); }
    };
    window.addEventListener("keydown", escape);
    const recenter = () => {
      const row = selected && sites.get(selected);
      if (!row) return;
      if (row?.sitio && window.matchMedia("(max-width: 820px)").matches) {
        map.easeTo({ center: [row.sitio[0], row.sitio[1]], offset: [0, -map.getContainer().clientHeight * 0.25], duration: 0 });
      }
    };
    if (selected) {
      show(sites.get(selected));
      recenter();
      map.on("resize", recenter);
    } else {
      map.on("mousemove", move);
      map.on("movestart", leave);
      map.getCanvas().addEventListener("mouseleave", leave);
    }
    return () => {
      window.removeEventListener("keydown", escape);
      map.off("resize", recenter);
      map.off("mousemove", move);
      map.off("movestart", leave);
      map.getCanvas().removeEventListener("mouseleave", leave);
      if (map.getSource("site")) leave();
      else onPreview(null);
    };
  }, [map, isLoaded, sites, selected, onSelect, onPreview]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    for (const [layer, type] of [["selected-area", "Polygon"], ["selected-point", "Point"], ["selected-path", "LineString"]]) {
      map.setFilter(layer, ["all", ["==", ["geometry-type"], type], ["==", ["get", "key"], selected ?? ""]]);
    }
  }, [map, isLoaded, selected]);

  useEffect(() => {
    if (!map || !isLoaded || !focus) return;
    const center = focus.sitio ?? focus.centro ?? focus.coordenadas ?? (focus.esquinas
      ? [0, 1].map(i => (focus.esquinas![0][i] + focus.esquinas![2][i]) / 2)
      : geo.features.find(f => f.properties.id === focus.id)?.properties.center);
    if (center) {
      const mobile = focus.sitio && window.matchMedia("(max-width: 820px)").matches;
      map.resize();
      map.easeTo({ offset: mobile ? [0, -map.getContainer().clientHeight * 0.25] : [0, 0],
        center: [center[0], center[1]], duration: mobile ? 0 : 350,
        zoom: focus.sitio ? 13.5 : focus.trazo ? 16.5 : focus.centro || focus.coordenadas || focus.esquinas ? 15 : 12.5 });
    }
  }, [map, isLoaded, focus, geo]);
  return null;
}

export default function HeatMap(props: Props) {
  const ref = useRef<MapRef>(null);
  const [preview, setPreview] = useState<HeatRow | null>(null);
  const [base, setBase] = useState<StyleSpecification | null>();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 4500);
    fetch("https://tiles.openfreemap.org/styles/positron", { signal: controller.signal })
      .then(r => r.ok ? r.json() : null).catch(() => null)
      .then(style => { if (active) setBase(style); }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, []);
  return <Boundary>
    {base === undefined ? <div className={styles.message}>Cargando mapa…</div> :
      <BaseMap ref={ref} theme="light" blank={!base} styles={base ? { light: base } : undefined}
        bounds={home} fitBoundsOptions={{ padding: 18 }} minZoom={9} maxZoom={18}
        dragRotate={false} pitchWithRotate={false} touchPitch={false}>
        <Layers {...props} onPreview={setPreview} />
        <MapControls position="top-right" showZoom />
      </BaseMap>}
    {preview && !props.selected && props.view?.escala === "inversion" &&
      <div className={styles.preview} aria-label="Vista previa de inversión">
        <b>#{preview.puesto} · {preview.nombre}</b> · {props.view.filtros.minutos} min
        <p><strong>{preview.valor.toLocaleString("es-UY")}</strong> {props.view.filtros.orden === "tiempo" ? "minutos ahorrados en total" :
          props.view.filtros.orden === "mejora" ? "personas ahorrarían " + props.view.filtros.ahorro + " min o más" : "personas se sumarían"}</p>
        <p>{resultExplanation(preview, props.view.filtros)}</p>
        <span>En verde, las zonas que se cuentan. Tocá para ver el detalle.</span>
      </div>}
    <button className={styles.reset} onClick={() => ref.current?.fitBounds(home, { padding: 18 })}>Montevideo</button>
    {base === null && <small className={styles.offline}>Sin mapa de fondo</small>}
  </Boundary>;
}
