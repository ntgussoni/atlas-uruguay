"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import type { GeoJSONSource } from "maplibre-gl";
import { Compass } from "lucide-react";
import { Map as ShadcnMap, MapControls, useMap } from "@/components/ui/map";
import {
  countUnit,
  formatCount,
  type Area,
  type ContextPoints,
  type Layer,
  type Neighborhoods,
} from "@/lib/data";
import {
  neighborhoodFillOpacity,
  neighborhoodNoData,
  neighborhoodRamp,
} from "@/lib/map-colors";
import ParcelLayer from "./parcel-layer";
import type {
  ParcelManifest,
  ParcelSelection,
  ParcelTarget,
} from "@/lib/parcels";
import { type BusStop, type TransitMapHit, type TransitRoutes } from "@/lib/transit";
import TransitMapLayer, { hitTransitMap, type TransitMapOptions } from "./transit-map-layer";
import {
  contextMarkerLayers,
  datasetSpriteUrl,
  type DatasetIconName,
} from "@/lib/dataset-icons";

const HOME: [[number, number], [number, number]] = [
  [-56.38, -34.94],
  [-56.055, -34.755],
];
const PADDING = { top: 70, bottom: 100, left: 45, right: 45 };
const STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

async function rasterizeMarker(
  sprite: Document,
  icon: DatasetIconName,
  color: string,
) {
  const symbol = sprite.getElementById(icon);
  if (!symbol) throw new Error(`Missing dataset icon ${icon}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="${color}" stroke="white"/><g transform="translate(4 4) scale(.667)" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${symbol.innerHTML}</g></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}
type Props = {
  transitRoutes: TransitRoutes | null;
  transitOptions: TransitMapOptions;
  onTransitHit: (hit: TransitMapHit) => void;
  overlays: ContextPoints;
  geo: Neighborhoods;
  areas: Area[];
  colorReports: boolean;
  singleLayer?: Layer;
  selected: string | null;
  onSelect: (id: string) => void;
  selectedStop?: BusStop;
  onStop: (id: string) => void;
  outlines: boolean;
  parcels: ParcelManifest | null;
  parcelEnabled: boolean;
  selectedParcel: ParcelSelection | null;
  parcelTarget: ParcelTarget | null;
  onParcel: (parcel: ParcelSelection) => void;
};

class MapErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="map-error" role="alert">
        El navegador no pudo abrir el mapa. Usá el buscador para explorar
        barrios y padrones.
      </div>
    ) : (
      this.props.children
    );
  }
}

export default function GeoMap(props: Props) {
  return (
    <MapErrorBoundary>
      <div
        className="map-canvas"
        role="region"
        aria-label="Mapa interactivo de Montevideo. Usá el buscador para explorar barrios y padrones con el teclado."
      >
        <ShadcnMap
          theme="light"
          styles={STYLES}
          bounds={HOME}
          fitBoundsOptions={{ padding: PADDING, duration: 0 }}
          minZoom={8}
          maxZoom={19}
          dragRotate={false}
          pitchWithRotate={false}
          touchPitch={false}
          locale={{
            "Map.Title": "Mapa",
            "AttributionControl.ToggleAttribution":
              "Mostrar u ocultar créditos del mapa",
            "Popup.Close": "Cerrar detalle",
          }}
        >
          <NeighborhoodLayers {...props} />
          <TransitMapLayer routes={props.transitRoutes} options={props.transitOptions} />
          {props.parcelEnabled && props.parcels && (
            <ParcelLayer
              manifest={props.parcels}
              selected={props.selectedParcel}
              target={props.parcelTarget}
              onSelect={props.onParcel}
            />
          )}
          <MapControls
            position="top-right"
            showZoom
            className="atlas-mapcn-controls"
          />
        </ShadcnMap>
      </div>
    </MapErrorBoundary>
  );
}

function NeighborhoodLayers({
  overlays,
  geo,
  areas,
  colorReports,
  singleLayer,
  selected,
  onSelect,
  selectedStop,
  onStop,
  onTransitHit,
  outlines,
}: Props) {
  const { map, mapLib, isLoaded } = useMap();
  const onSelectRef = useRef(onSelect);
  const onStopRef = useRef(onStop);
  const onTransitHitRef = useRef(onTransitHit);
  const [hover, setHover] = useState<string | null>(null);
  const [contextHover, setContextHover] = useState<{
    title: string;
    detail: string;
  } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onStopRef.current = onStop;
    onTransitHitRef.current = onTransitHit;
  }, [onSelect, onStop, onTransitHit]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    map.addSource("districts", { type: "geojson", data: geo, promoteId: "id" });
    const firstLabel = map
      .getStyle()
      .layers?.find((layer) => layer.type === "symbol")?.id;
    map.addLayer(
      {
        id: "intensity",
        type: "fill",
        source: "districts",
        paint: {
          "fill-color": [
            "case",
            ["==", ["get", "score"], null],
            neighborhoodNoData,
            [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "score"], 0],
              ...neighborhoodRamp.flatMap((color, index) => [
                index * 20,
                color,
              ]),
            ],
          ],
          "fill-opacity": neighborhoodFillOpacity,
        },
      },
      firstLabel,
    );
    map.addLayer(
      {
        id: "borders",
        type: "line",
        source: "districts",
        paint: {
          "line-color": "#415884",
          "line-width": 0.7,
          "line-opacity": 0.48,
        },
      },
      firstLabel,
    );
    map.addLayer({
      id: "selection",
      type: "line",
      source: "districts",
      filter: ["==", ["get", "id"], ""],
      paint: { "line-color": "#10234a", "line-width": 2.8 },
    });
    map.addLayer({
      id: "neighborhood-names",
      type: "symbol",
      source: "districts",
      minzoom: 10,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 13, 13],
        "text-max-width": 10,
        "text-padding": 12,
      },
      paint: {
        "text-color": "#172e55",
        "text-halo-color": "rgba(255,255,255,0.9)",
        "text-halo-width": 1.6,
      },
    });
    map.addSource("context-points", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "context-markers",
      type: "circle",
      source: "context-points",
      filter: ["!=", ["get", "stopSource"], "gtfs"],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"],
          10, ["case", ["==", ["get", "icon"], "charger"], 4.5, 2.5],
          14, ["case", ["==", ["get", "icon"], "charger"], 7, 5]],
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 0.7,
        "circle-opacity": 0.85,
      },
    });
    map.addLayer({
      id: "stm-stop-markers", type: "circle", source: "context-points", minzoom: 13,
      filter: ["==", ["get", "stopSource"], "gtfs"],
      paint: { "circle-radius": 3.5, "circle-color": ["get", "color"], "circle-stroke-color": "#fff",
        "circle-stroke-width": 1.2, "circle-opacity": 1 },
    });
    map.addLayer({
      id: "bus-stop-selection",
      type: "circle",
      source: "context-points",
      filter: ["==", ["get", "stopId"], ""],
      paint: {
        "circle-radius": 12,
        "circle-color": ["get", "color"],
        "circle-opacity": 0.3,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
      },
    });
    map.addLayer({
      id: "context-symbols",
      type: "symbol",
      source: "context-points",
      minzoom: 14,
      filter: ["==", ["get", "marker"], ""],
      layout: {
        "icon-image": ["get", "marker"],
        "icon-padding": 1,
        "icon-ignore-placement": true,
      },
    });
    const click = (
      event: Parameters<Parameters<typeof map.on<"click">>[1]>[0],
    ) => {
      const context = map.queryRenderedFeatures(event.point, {
        layers: contextMarkerLayers,
      })[0];
      if (context) {
        if (typeof context.properties.stopId === "string") {
          setContextHover(null);
          setHover(null);
          onStopRef.current(context.properties.stopId);
          return;
        }
        if (typeof context.properties.line === "string" && map.getLayer("stm-network")) {
          onTransitHitRef.current({ lines: [context.properties.line], bus: {
            title: String(context.properties.title), detail: String(context.properties.detail),
          } });
          return;
        }
        setContextHover({
          title: String(context.properties.title),
          detail: String(context.properties.detail),
        });
        return;
      }
      const transit = hitTransitMap(map, event.point);
      if (transit) {
        setContextHover(null);
        setHover(null);
        onTransitHitRef.current(transit);
        return;
      }
      if (
        map.getLayer("parcel-hit") &&
        map.queryRenderedFeatures(event.point, { layers: ["parcel-hit"] })
          .length
      )
        return;
      if (map.getLayer("stm-network")) return;
      const feature = map.queryRenderedFeatures(event.point, {
        layers: ["intensity"],
      })[0];
      if (feature?.properties?.id !== undefined)
        onSelectRef.current(String(feature.properties.id));
    };
    const move = (
      event: Parameters<Parameters<typeof map.on<"mousemove">>[1]>[0],
    ) => {
      const context = map.queryRenderedFeatures(event.point, {
        layers: contextMarkerLayers,
      })[0];
      if (context) {
        setContextHover({
          title: String(context.properties.title),
          detail: String(context.properties.detail),
        });
        setHover(null);
        map.getCanvas().style.cursor = "pointer";
        return;
      }
      const transit = hitTransitMap(map, event.point);
      if (transit) {
        setContextHover(transit.stop ? { title: transit.stop, detail: `${transit.departures} salidas programadas en esta hora` } : {
          title: transit.count !== undefined ? `${transit.count} líneas en esta celda` : transit.lines.length === 1 ? `Línea ${transit.lines[0]}` : `${transit.lines.length} líneas cerca del punto`,
          detail: transit.lines.length === 1 ? "Elegí para ver el recorrido" : "Elegí para ver las líneas",
        });
        setHover(null);
        map.getCanvas().style.cursor = "pointer";
        return;
      }
      setContextHover(null);
      const parcel =
        map.getLayer("parcel-hit") &&
        map.queryRenderedFeatures(event.point, { layers: ["parcel-hit"] })[0];
      if (parcel) {
        setHover(null);
        map.getCanvas().style.cursor = "pointer";
        return;
      }
      if (map.getLayer("stm-network")) {
        map.getCanvas().style.cursor = "";
        setHover(null);
        return;
      }
      const feature = map.queryRenderedFeatures(event.point, {
        layers: ["intensity"],
      })[0];
      map.getCanvas().style.cursor = feature ? "pointer" : "";
      setHover(feature ? String(feature.properties.id) : null);
    };
    map.on("click", click);
    map.on("mousemove", move);
    setReady(true);
    return () => {
      map.off("click", click);
      map.off("mousemove", move);
      for (const id of [
        "context-symbols",
        "bus-stop-selection",
        "stm-stop-markers",
        "context-markers",
        "neighborhood-names",
        "selection",
        "borders",
        "intensity",
      ])
        if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource("context-points")) map.removeSource("context-points");
      if (map.getSource("districts")) map.removeSource("districts");
      setReady(false);
    };
  }, [map, isLoaded, geo]);

  useEffect(() => {
    if (!ready || !map?.getSource("districts")) return;
    const byId = new Map(areas.map((area) => [area.id, area]));
    (map.getSource("districts") as GeoJSONSource).setData({
      ...geo,
      features: geo.features.map((feature) => ({
        ...feature,
        properties: {
          ...feature.properties,
          score: byId.get(feature.properties.id)?.score ?? null,
        },
      })),
    });
    map.setPaintProperty(
      "intensity",
      "fill-opacity",
      colorReports ? neighborhoodFillOpacity : 0,
    );
    map.setPaintProperty("borders", "line-opacity", outlines ? 0.65 : 0.08);
    map.setPaintProperty("borders", "line-width", outlines ? 0.8 : 0.4);
    map.setFilter("selection", ["==", ["get", "id"], selected ?? ""]);
  }, [areas, geo, colorReports, selected, ready, outlines, map]);

  useEffect(() => {
    if (!ready || !map || !mapLib || !selected) return;
    const feature = geo.features.find((f) => f.properties.id === selected);
    if (!feature) return;
    const positions = feature.geometry.coordinates.flat(
      feature.geometry.type === "MultiPolygon" ? 2 : 1,
    ) as number[][];
    const bounds = new mapLib.LngLatBounds();
    positions.forEach((point) => bounds.extend([point[0], point[1]]));
    const container = map.getContainer();
    map.fitBounds(bounds, {
      padding:
        container.clientWidth <= 700
          ? {
              top: 58,
              bottom: Math.round(container.clientHeight * 0.47),
              left: 35,
              right: 35,
            }
          : { top: 76, bottom: 138, left: 55, right: 170 },
      maxZoom: 13,
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 650,
    });
  }, [selected, ready, geo, map, mapLib]);

  useEffect(() => {
    setContextHover(null);
    if (ready && map?.getSource("context-points"))
      (map.getSource("context-points") as GeoJSONSource).setData(overlays);
  }, [map, ready, overlays]);

  useEffect(() => {
    if (!ready || !map?.getLayer("context-symbols")) return;
    const markers = new Map<string, { icon: DatasetIconName; color: string }>();
    for (const { properties } of overlays.features) {
      const { icon, marker, color } = properties;
      if (icon && marker) markers.set(marker, { icon, color });
    }
    const filterRegistered = () => {
      const ids = [...markers.keys()].filter((id) => map.hasImage(id));
      map.setFilter("context-symbols", [
        "in",
        ["get", "marker"],
        ["literal", ids],
      ]);
    };
    filterRegistered();
    const pending = [...markers].filter(([id]) => !map.hasImage(id));
    if (!pending.length) return;
    const controller = new AbortController();
    fetch(datasetSpriteUrl, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Dataset sprite unavailable");
        return response.text();
      })
      .then((text) => new DOMParser().parseFromString(text, "image/svg+xml"))
      .then((sprite) =>
        Promise.all(
          pending.map(async ([id, { icon, color }]) => ({
            id,
            image: await rasterizeMarker(sprite, icon, color),
          })),
        ),
      )
      .then((images) => {
        if (controller.signal.aborted || !map.getLayer("context-symbols"))
          return;
        for (const { id, image } of images)
          if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
        filterRegistered();
      })
      .catch(() => {
        // The circle layer stays available when the sprite cannot be loaded.
      });
    return () => controller.abort();
  }, [map, overlays, ready]);

  useEffect(() => {
    if (!ready || !map?.getLayer("bus-stop-selection")) return;
    map.setFilter("bus-stop-selection", [
      "==",
      ["get", "stopId"],
      selectedStop?.properties.stopId ?? "",
    ]);
    if (!selectedStop) return;
    const [lng, lat] = selectedStop.geometry.coordinates;
    const mapHeight = map.getContainer().clientHeight;
    const offsetY = window.matchMedia("(max-width: 700px)").matches
      ? -Math.min(170, Math.round(mapHeight * 0.26))
      : 0;
    map.easeTo({
      center: [lng, lat],
      offset: [0, offsetY],
      zoom: Math.max(map.getZoom(), 15),
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 500,
    });
  }, [map, ready, selectedStop]);

  const hovered = areas.find((area) => area.id === hover);
  const hoveredCount = singleLayer ? hovered?.counts[singleLayer.id] : null;
  return (
    <>
      <button
        className="map-home-control"
        aria-label="Volver a la vista de Montevideo"
        title="Restablecer vista"
        onClick={() =>
          map?.fitBounds(HOME, { padding: PADDING, duration: 500 })
        }
      >
        <Compass size={18} />
      </button>
      {contextHover && (
        <div className="map-hover context-hover">
          <strong>{contextHover.title}</strong>
          <span>{contextHover.detail}</span>
        </div>
      )}
      {!contextHover && hovered && (
        <div className="map-hover" aria-live="off">
          <span>{hovered.name}</span>
          {colorReports && (
            <b>
              {singleLayer && hoveredCount != null
                ? `${formatCount(hoveredCount)} ${countUnit(singleLayer.unit, hoveredCount)}`
                : hovered.score === null
                  ? "Sin datos"
                  : `${Math.round(hovered.score)} / 100`}
            </b>
          )}
        </div>
      )}
    </>
  );
}
