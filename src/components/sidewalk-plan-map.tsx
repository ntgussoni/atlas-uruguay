"use client";

import { useEffect, useMemo, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { StyleSpecification } from "maplibre-gl";
import { Map as BaseMap, MapControls, useMap } from "@/components/ui/map";
import type { SidewalkPlan } from "@/lib/sidewalk-facts";

type Bounds = [[number, number], [number, number]];

function boundsOf(features: SidewalkPlan["features"]): Bounds {
  const points = features.flatMap(({ geometry }) =>
    !geometry ? [] : geometry.type === "Polygon" ? geometry.coordinates.flat() : geometry.coordinates.flat(2));
  const [x, y] = [0, 1].map((axis) => points.map((point) => point[axis]));
  return [[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]];
}

function Parcels({ plan, selected, bounds }: { plan: SidewalkPlan; selected: string | null; bounds: Bounds }) {
  const { map, isLoaded } = useMap();
  useEffect(() => {
    if (!map || !isLoaded) return;
    map.addSource("plan", { type: "geojson", data: { type: "FeatureCollection", features: plan.features.filter((row) => row.geometry) } as FeatureCollection });
    map.addLayer({ id: "plan-fill", source: "plan", type: "fill", paint: { "fill-color": "#2469b9", "fill-opacity": 0.55 } });
    // From far away the parcels are smaller than a pixel. The outline keeps them visible.
    map.addLayer({ id: "plan-line", source: "plan", type: "line", paint: {
      "line-color": "#174a87", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 15, 1] } });
    map.addLayer({ id: "plan-selected", source: "plan", type: "line", filter: ["==", ["get", "padron"], ""],
      paint: { "line-color": "#d5281f", "line-width": 4 } });
    return () => {
      if (!map.getLayer("plan-fill")) return;
      for (const id of ["plan-selected", "plan-line", "plan-fill"]) map.removeLayer(id);
      map.removeSource("plan");
    };
  }, [map, isLoaded, plan]);
  useEffect(() => {
    if (!map || !isLoaded) return;
    map.setFilter("plan-selected", ["==", ["get", "padron"], selected ?? ""]);
    map.fitBounds(bounds, { padding: 28, maxZoom: 17, duration: 0 });
  }, [map, isLoaded, selected, bounds]);
  return null;
}

export default function SidewalkPlanMap({ plan, selected, barrio }: { plan: SidewalkPlan; selected: string | null; barrio: string | null }) {
  const [base, setBase] = useState<StyleSpecification | null>();
  const bounds = useMemo(() => {
    const chosen = plan.features.filter(({ geometry, properties }) => geometry && (selected ? properties.padron === selected : !barrio || properties.barrio === barrio));
    return boundsOf(chosen.length ? chosen : plan.features);
  }, [plan, selected, barrio]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 4500);
    fetch("https://tiles.openfreemap.org/styles/positron", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null)).catch(() => null)
      .then((style) => { if (active) setBase(style); }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, []);
  if (base === undefined) return <p className="fact-note">Cargando mapa…</p>;
  return (
    <BaseMap theme="light" blank={!base} styles={base ? { light: base } : undefined} bounds={bounds} fitBoundsOptions={{ padding: 28 }}
      minZoom={9} maxZoom={18} dragRotate={false} pitchWithRotate={false} touchPitch={false} cooperativeGestures>
      <Parcels plan={plan} selected={selected} bounds={bounds} />
      <MapControls position="top-right" showZoom />
    </BaseMap>
  );
}
