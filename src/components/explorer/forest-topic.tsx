"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight } from "lucide-react";
import type { ExpressionSpecification, MapMouseEvent } from "maplibre-gl";
import type { Slots } from "@/app/calor/heat-explorer";
import { useMap } from "@/components/ui/map";
import { forestInfo, forestKinds, forestLead, forestPath, forestsOf, standText, type Forests, type Stand } from "@/lib/montes";
import type { National } from "@/lib/pais";
import { whole } from "./format";
import Info from "./info";
import type { Hover } from "./national-layers";
import { readTiles } from "./parcel-layers";
import { SatelliteBackground } from "./satellite-topic";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";
import own from "./satellite.module.css";

const colors = ["match", ["get", "tipo"], ...forestKinds.flatMap((kind) => [kind, forestInfo[kind].color]), "#ffffff"] as unknown as ExpressionSpecification;

/** The outline of every planted stand. It is what the satellite saw, not what the farms declared to the census. */
export default function ForestTopic({ national, lugar, slots, initial, onUrl, onHover, onCensus }: {
  national: National; lugar: string | null; slots: Slots; initial: Record<string, string>;
  onUrl: (params: Record<string, string>) => void; onHover: (hover: Hover) => void; onCensus?: () => void;
}) {
  const { map, mapLib, isLoaded } = useMap();
  const { data, failed } = useFile<Forests>(forestPath);
  const [photo, setPhoto] = useState(initial.fondo !== "mapa");
  const [strength, setStrength] = useState(65);
  const [date, setDate] = useState<string | null>(null);
  const source = national.fuentes.find(({ id }) => id === "planted-forests");
  const latest = useRef(strength);
  useEffect(() => { onUrl(photo ? {} : { fondo: "mapa" }); }, [photo, onUrl]);

  useEffect(() => {
    if (!map || !mapLib || !isLoaded || !data) return;
    readTiles(mapLib);
    // The browser keeps parts of the file, so its address changes with each edition.
    map.addSource("forests", { type: "vector", url: `pmtiles://${window.location.origin}${data.archivo}?v=${encodeURIComponent(national.release)}`, attribution: source?.organismo });
    const before = ["country-borders"].find((id) => map.getLayer(id));
    const layer = { source: "forests", "source-layer": "montes" };
    map.addLayer({ ...layer, id: "forest-fill", type: "fill", paint: { "fill-color": colors, "fill-opacity": latest.current / 100 } }, before);
    map.addLayer({ ...layer, id: "forest-lines", type: "line", minzoom: 10, paint: { "line-color": colors, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 14, 1.6] } }, before);
    const show = (event: MapMouseEvent) => {
      const stand = map.queryRenderedFeatures(event.point, { layers: ["forest-fill"] })[0];
      onHover(stand ? standText(stand.properties as Stand) : null);
    };
    const leave = () => onHover(null);
    map.on("mousemove", show); map.on("click", show); map.on("mouseout", leave);
    return () => {
      map.off("mousemove", show); map.off("click", show); map.off("mouseout", leave);
      onHover(null);
      for (const id of ["forest-lines", "forest-fill"]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource("forests")) map.removeSource("forests");
    };
  }, [map, mapLib, isLoaded, data, national.release, source?.organismo, onHover]);
  useEffect(() => {
    latest.current = strength;
    if (map?.getLayer("forest-fill")) map.setPaintProperty("forest-fill", "fill-opacity", strength / 100);
  }, [map, strength]);

  const here = data && forestsOf(data, lugar);
  const name = national.areas.departamento.find(({ id }) => id === lugar)?.nombre ?? "todo el país";
  return <>
    {photo && <SatelliteBackground onDate={setDate} />}
    {createPortal(<div className={own.panel}>
      {failed && <p role="alert">No se pudieron cargar los montes. Probá de nuevo más tarde.</p>}
      {data && here && <>
        <div className={own.lead}>{whole.format(here.hectareas)} hectáreas en {name}, según el mapa forestal de {data.anio}. <Info label="Qué muestra este mapa">
          <p>Es la Cartografía Forestal Nacional {data.anio}. El Ministerio de Ganadería dibujó cada monte plantado a partir de imágenes del satélite Sentinel-2.</p>
          <p>Muestra dónde están los árboles. El censo agropecuario cuenta otra cosa: lo que declaró cada explotación, sumado donde tiene su casco. Por eso los totales no son iguales.</p>
          <p>La foto de fondo es más nueva que el mapa, así que puede haber montes ya cosechados o plantados después. Los montes de abrigo se tomaron del mapa de 2018.</p>
          <p className={styles.links}>{source && <a href={source.url} target="_blank" rel="noreferrer">Página del ministerio</a>}<a href={forestPath} download>Descargar hectáreas</a><a href={data.archivo} download>Descargar contornos</a></p>
        </Info></div>
        <ul className={own.kinds}>{forestKinds.map((kind) => <li key={kind}><i style={{ background: forestInfo[kind].color }} />{forestInfo[kind].nombre}<b>{whole.format(here.tipos[kind])} ha</b></li>)}</ul>
        <label className={own.option}><input type="checkbox" checked={photo} onChange={(event) => setPhoto(event.target.checked)} />Foto satelital de fondo</label>
        <label className={own.option}>Color<input type="range" min={0} max={100} step={5} value={strength} aria-valuetext={`${strength} % de color`} onChange={(event) => setStrength(Number(event.target.value))} /></label>
        {photo && date && <p className={own.note}>{date}</p>}
        {onCensus && <button className={own.compare} onClick={onCensus}>Ver lo que dice el censo <ArrowRight size={16} /></button>}
      </>}
    </div>, slots.panel)}
  </>;
}
