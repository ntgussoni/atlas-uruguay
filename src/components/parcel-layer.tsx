"use client";

import { useEffect, useRef, useState } from "react";
import { contextMarkerLayers } from "@/lib/dataset-icons";
import { Protocol } from "pmtiles";
import { ZoomIn } from "lucide-react";
import type { ErrorEvent as MapError } from "maplibre-gl";
import { useMap } from "@/components/ui/map";
import type {
  ParcelManifest,
  ParcelSelection,
  ParcelTarget,
} from "@/lib/parcels";

let protocol: Protocol | undefined;

export default function ParcelLayer({
  manifest,
  selected,
  target,
  onSelect,
}: {
  manifest: ParcelManifest;
  selected: ParcelSelection | null;
  target: ParcelTarget | null;
  onSelect: (parcel: ParcelSelection) => void;
}) {
  const { map, mapLib, isLoaded } = useMap();
  const selectRef = useRef(onSelect);
  const [zoom, setZoom] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!map || !mapLib || !isLoaded) return;
    if (!protocol) {
      protocol = new Protocol();
      mapLib.addProtocol("pmtiles", protocol.tile);
    }
    map.addSource("padrones", {
      type: "vector",
      url: `pmtiles://${window.location.origin}${manifest.url}`,
      attribution: manifest.attribution,
    });
    map.addLayer({
      id: "parcel-hit",
      source: "padrones",
      "source-layer": "padrones",
      type: "fill",
      minzoom: manifest.minZoom,
      paint: { "fill-color": "#355a70", "fill-opacity": 0.015 },
    });
    map.addLayer({
      id: "parcel-lines",
      source: "padrones",
      "source-layer": "padrones",
      type: "line",
      minzoom: manifest.minZoom,
      paint: {
        "line-color": "#41627b",
        "line-width": ["interpolate", ["linear"], ["zoom"], 14, 0.6, 18, 1.2],
        "line-opacity": 0.8,
      },
    });
    map.addLayer({
      id: "parcel-selected",
      source: "padrones",
      "source-layer": "padrones",
      type: "fill",
      minzoom: manifest.minZoom,
      filter: ["==", ["get", "padron"], ""],
      paint: { "fill-color": "#234f76", "fill-opacity": 0.35 },
    });
    map.addLayer({
      id: "parcel-labels",
      source: "padrones",
      "source-layer": "padrones",
      type: "symbol",
      minzoom: 16,
      layout: {
        "text-field": ["get", "padron"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 10,
        "text-padding": 5,
      },
      paint: {
        "text-color": "#28465c",
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.5,
      },
    });
    const update = () => {
      setZoom(map.getZoom());
      setLoading(
        map.getZoom() >= manifest.minZoom && !map.isSourceLoaded("padrones"),
      );
    };
    const sourceError = (event: MapError) => {
      if ("sourceId" in event && event.sourceId === "padrones") {
        setError(
          "No se pudieron cargar los límites catastrales. Desactivá y volvé a activar la capa.",
        );
        setLoading(false);
      }
    };
    const click = (
      event: Parameters<Parameters<typeof map.on<"click">>[1]>[0],
    ) => {
      if (
        map.queryRenderedFeatures(event.point, { layers: contextMarkerLayers })
          .length
      )
        return;
      const feature = map.queryRenderedFeatures(event.point, {
        layers: ["parcel-hit"],
      })[0];
      if (feature) selectRef.current(feature.properties as ParcelSelection);
    };
    map.on("click", click);
    map.on("moveend", update);
    map.on("sourcedata", update);
    map.on("error", sourceError);
    update();
    return () => {
      map.off("click", click);
      map.off("moveend", update);
      map.off("sourcedata", update);
      map.off("error", sourceError);
      for (const id of [
        "parcel-labels",
        "parcel-selected",
        "parcel-lines",
        "parcel-hit",
      ])
        if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource("padrones")) map.removeSource("padrones");
    };
  }, [map, mapLib, isLoaded, manifest]);

  useEffect(() => {
    if (map?.getLayer("parcel-selected"))
      map.setFilter("parcel-selected", [
        "==",
        ["get", "padron"],
        selected?.padron ?? "",
      ]);
  }, [map, isLoaded, selected, manifest]);

  useEffect(() => {
    if (!map || !isLoaded || !target) return;
    const [west, south, east, north] = target.bounds;
    const container = map.getContainer();
    const narrow = container.clientWidth <= 700;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      {
        padding: narrow
          ? {
              top: 56,
              bottom: Math.round(container.clientHeight * 0.53),
              left: 35,
              right: 35,
            }
          : { top: 76, bottom: 138, left: 60, right: 60 },
        maxZoom: 17.5,
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 650,
      },
    );
  }, [target, isLoaded, map]);

  return (
    <>
      {error ? (
        <div className="parcel-hint" role="alert">
          {error}
        </div>
      ) : zoom < manifest.minZoom ? (
        <button
          className="parcel-hint"
          onClick={() => map?.zoomTo(15, { duration: 500 })}
        >
          <ZoomIn size={15} /> Acercá el mapa para ver los padrones
        </button>
      ) : loading ? (
        <div className="parcel-hint" role="status">
          Cargando límites catastrales…
        </div>
      ) : null}
    </>
  );
}
