"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, ChevronsLeftRight, Columns2, X } from "lucide-react";
import type { Map as MapLibreMap, RasterSourceSpecification, StyleSpecification } from "maplibre-gl";
import type { Slots } from "@/app/calor/heat-explorer";
import { useMap } from "@/components/ui/map";
import { periodAt, recolor, satelliteCredit, satelliteDate, satelliteInfo, satellitePath, tileUrls, yearBefore, type Satellite, type SatelliteKey, type SatelliteLayer, type SatellitePeriod } from "@/lib/satelite";
import Info from "./info";
import { useFile } from "./use-file";
import styles from "./explorer.module.css";
import own from "./satellite.module.css";

const protocol = "satelite";
/** The layers in use. The protocol only receives an address, and looks here for the dates that it joins. */
const layers = new Map<string, SatelliteLayer>();
let registered = false;

async function picture(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  // Outside the strip of a satellite there is no tile.
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  return createImageBitmap(await response.blob());
}
const square = () => Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
/** The tiles are black where a date has no data. */
function repaint(image: ImageBitmap | HTMLCanvasElement, changes: Parameters<typeof recolor>[1]) {
  const canvas = square(), context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, 256, 256);
  if (image instanceof ImageBitmap) image.close();
  const pixels = context.getImageData(0, 0, 256, 256);
  recolor(pixels.data, changes);
  context.putImageData(pixels, 0, 0);
  return canvas;
}
/** Joins the dates of a period in one tile, so an older one never shows through a newer one. */
async function tile({ url }: { url: string }, { signal }: AbortController) {
  const [id, end, z, x, y] = url.slice(protocol.length + 3).split("/");
  const layer = layers.get(id)!, period = layer.periodos.find(({ hasta }) => hasta === end)!;
  const pictures = await Promise.all(tileUrls(layer, period, Number(z), Number(x), Number(y)).map((address) => picture(address, signal)));
  const canvas = square(), context = canvas.getContext("2d")!;
  const { colores } = satelliteInfo[layer.id];
  for (const image of pictures) if (image) context.drawImage(repaint(image, [[[0, 0, 0], null]]), 0, 0);
  // The colors that let the streets show go last: a dry place has to cover the water of an earlier date.
  return { data: await createImageBitmap(colores ? repaint(canvas, colores) : canvas) };
}

const sourceId = "satellite";
const sourceOf = (data: Satellite, layer: SatelliteLayer, period: SatellitePeriod): RasterSourceSpecification => ({
  type: "raster", tiles: [`${protocol}://${layer.id}/${period.hasta}/{z}/{x}/{y}`], tileSize: 256, minzoom: 4, maxzoom: layer.zoom, bounds: data.limites, attribution: satelliteCredit });
function draw(map: MapLibreMap, source: RasterSourceSpecification, sharp: boolean) {
  erase(map);
  map.addSource(sourceId, source);
  const before = ["outside-fill", "forest-fill", "country-borders"].find((id) => map.getLayer(id)) ?? map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
  map.addLayer({ id: sourceId, source: sourceId, type: "raster", paint: { "raster-fade-duration": 150, "raster-resampling": sharp ? "nearest" : "linear" } }, before);
}

const erase = (map: MapLibreMap) => {
  if (map.getLayer(sourceId)) map.removeLayer(sourceId);
  if (map.getSource(sourceId)) map.removeSource(sourceId);
};

/** The latest photo of the whole country, under the colored areas of another subject. */
export function SatelliteBackground({ onDate }: { onDate: (text: string | null) => void }) {
  const { map, mapLib, isLoaded } = useMap();
  const { data, failed } = useFile<Satellite>(satellitePath);
  useEffect(() => {
    if (failed) onDate("No se pudo cargar la foto satelital.");
    if (!map || !mapLib || !isLoaded || !data) return;
    const layer = data.capas.find(({ id }) => id === "sat-foto");
    if (!layer) { onDate("Todavía no tenemos la foto satelital."); return; }
    const period = layer.periodos.findLast(({ cobertura, abierto }) => !abierto && (cobertura ?? 100) >= 97) ?? layer.periodos.at(-1)!;
    layers.set(layer.id, layer);
    if (!registered) { mapLib.addProtocol(protocol, tile); registered = true; }
    draw(map, sourceOf(data, layer, period), false);
    onDate(`Foto: ${satelliteDate(period, true)}, Sentinel-2.`);
    return () => erase(map);
  }, [map, mapLib, isLoaded, data, failed, onDate]);
  return null;
}

/** Moves between the dates of a layer. The map waits until the hand stops, because each date is many images. */
function Dates({ label, periods, index, onChange }: { label: string; periods: SatellitePeriod[]; index: number; onChange: (index: number) => void }) {
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? index;
  useEffect(() => {
    if (moving === null) return;
    const timer = setTimeout(() => { onChange(moving); setMoving(null); }, 350);
    return () => clearTimeout(timer);
  }, [moving, onChange]);
  const text = satelliteDate(periods[shown], true);
  return <div className={own.dates}>
    <p><span>{label}</span><output>{text}</output></p>
    <div>
      <button aria-label={`${label}: fecha anterior`} disabled={shown === 0} onClick={() => setMoving(shown - 1)}><ChevronLeft size={17} /></button>
      <input type="range" aria-label={label} aria-valuetext={text} min={0} max={periods.length - 1} value={shown} onChange={(event) => setMoving(Number(event.target.value))} />
      <button aria-label={`${label}: fecha siguiente`} disabled={shown === periods.length - 1} onClick={() => setMoving(shown + 1)}><ChevronRight size={17} /></button>
    </div>
  </div>;
}

/** A second map over the first one, cut by a line that moves. Both always show the same place. */
function Curtain({ main, source, sharp, before, after }: { main: MapLibreMap; source: RasterSourceSpecification; sharp: boolean; before: string; after: string }) {
  const { mapLib } = useMap();
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null);
  const other = useRef<MapLibreMap | null>(null);
  const latest = useRef({ source, sharp });
  const [at, setAt] = useState(50);
  useEffect(() => {
    latest.current = { source, sharp };
    if (other.current?.isStyleLoaded()) draw(other.current, source, sharp);
  }, [source, sharp]);
  useEffect(() => {
    if (!mapLib || !box.current) return;
    const style = main.getStyle();
    // Only what both sides share: the streets, the names and the limits.
    const kept = Object.fromEntries(Object.entries(style.sources).filter(([id, item]) => id !== sourceId && (item.type !== "geojson" || id.startsWith("country") || id === "outline")));
    const map = new mapLib.Map({ container: box.current, interactive: false, attributionControl: false, center: main.getCenter(), zoom: main.getZoom(), minZoom: main.getMinZoom(), maxZoom: main.getMaxZoom(),
      style: { ...style, sources: kept, layers: style.layers.filter((layer) => !("source" in layer) || layer.source in kept) } as StyleSpecification });
    other.current = map;
    const follow = () => map.jumpTo({ center: main.getCenter(), zoom: main.getZoom() });
    map.once("style.load", () => draw(map, latest.current.source, latest.current.sharp));
    main.on("move", follow);
    follow();
    return () => { main.off("move", follow); other.current = null; map.remove(); };
  }, [main, mapLib]);
  const drag = (event: PointerEvent) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { left, width } = frame.current!.getBoundingClientRect();
    setAt(Math.min(97, Math.max(3, (event.clientX - left) / width * 100)));
  };
  const key = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -4, ArrowRight: 4 }[event.key];
    if (!step) return;
    event.preventDefault();
    setAt(Math.min(97, Math.max(3, at + step)));
  };
  return <div ref={frame} className={own.curtain}>
    <div className={own.before} style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}><div ref={box} /></div>
    <div className={own.line} style={{ left: `${at}%` }}>
      <span>{before}</span><span>{after}</span>
      <button role="slider" aria-label="Mover la línea entre las dos fechas" aria-valuemin={3} aria-valuemax={97} aria-valuenow={Math.round(at)} aria-valuetext={`${Math.round(at)} % del mapa muestra ${before}`}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={drag} onKeyDown={key}><ChevronsLeftRight size={20} /></button>
    </div>
  </div>;
}

/** One satellite layer over the map, with its dates and a comparison between two of them. */
export default function SatelliteTopic({ id, initial, slots, onUrl }: { id: SatelliteKey; initial: Record<string, string>; slots: Slots; onUrl: (params: Record<string, string>) => void }) {
  const { map, mapLib, isLoaded } = useMap();
  const { data, failed } = useFile<Satellite>(satellitePath);
  const info = satelliteInfo[id], layer = data?.capas.find((item) => item.id === id);
  const [date, setDate] = useState<string | undefined>(initial.fecha);
  const [against, setAgainst] = useState<string | undefined>(initial.antes);
  const [broken, setBroken] = useState(false);
  const periods = layer?.periodos;
  const index = periods ? periodAt(periods, date) : 0, period = periods?.[index];
  const other = periods && against ? periods[periodAt(periods, against)] : undefined;
  useEffect(() => { onUrl({ ...(date && { fecha: date }), ...(against && { antes: against }) }); }, [date, against, onUrl]);

  // Pixels of several kilometers look like fog when they are smoothed, and classes would mix their colors.
  const sharp = info.metros > 5000 || !!info.colores;
  const [current, previous] = useMemo(() => {
    if (!data || !layer) return [];
    layers.set(layer.id, layer);
    return [period && sourceOf(data, layer, period), other && sourceOf(data, layer, other)];
  }, [data, layer, period, other]);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!map || !mapLib || !isLoaded || !current) return;
    if (!registered) { mapLib.addProtocol(protocol, tile); registered = true; }
    setBroken(false);
    draw(map, current, sharp);
    setDrawn(true);
    const error = (event: object) => { if ("sourceId" in event && event.sourceId === sourceId) setBroken(true); };
    map.on("error", error);
    return () => {
      map.off("error", error);
      erase(map);
    };
  }, [map, mapLib, isLoaded, current, sharp]);

  const scale = info.escala;
  return <>
    {createPortal(<div className={own.panel}>
      <div className={own.lead}>{info.lema}. <Info label={`Qué muestra ${info.etiqueta}`}>
        <p>{info.que}</p><p>{info.limites}</p>
        <p>Satélite: {info.satelite}. Detalle: {info.metros >= 1000 ? `${info.metros / 1000} km` : `${info.metros} m`} por píxel. {info.organismo}.</p>
        <p className={styles.links}><a href={info.url} target="_blank" rel="noreferrer">Sobre estos datos</a><a href={satellitePath} download>Descargar la lista de fechas</a></p>
      </Info></div>
      {scale && ("clases" in scale ? <ol className={styles.legend}>{scale.clases.map(([color, text]) => <li key={text}><i style={{ background: color }} />{text}</li>)}</ol>
        : <div className={own.ramp}><i style={{ background: `linear-gradient(90deg, ${scale.rampa.join(", ")})` }} /><span>{scale.desde}</span><span>{scale.hasta}</span></div>)}
      {id === "sat-humedad" && <Link className={own.compare} href="/humedad">Comparar los departamentos con otros años <ArrowRight size={16} /></Link>}
      {(failed || data && !layer) && <p role="alert">Todavía no tenemos la lista de imágenes. Probá de nuevo más tarde.</p>}
      {periods && period && <>
        {other && <Dates label="Antes" periods={periods} index={periods.indexOf(other)} onChange={(next) => setAgainst(periods[next].hasta)} />}
        {periods.length > 1 && <Dates label={other ? "Después" : "Fecha"} periods={periods} index={index} onChange={(next) => setDate(next === periods.length - 1 ? undefined : periods[next].hasta)} />}
        {[other, period].some((item) => item?.cobertura !== undefined && item.cobertura < 97) && <p className={own.note}>{[other, period].flatMap((item) => item?.cobertura !== undefined && item.cobertura < 97
          ? [`Del ${satelliteDate(item, true)} hay imágenes de ${Math.round(item.cobertura)} % del país.`] : []).join(" ")}</p>}
        {broken && <p className={own.note} role="status">Algunas imágenes no cargaron. Las sirve la NASA y puede estar lenta.</p>}
        {periods.length > 1 && <button className={own.compare} aria-pressed={!!other} onClick={() => setAgainst(other ? undefined : periods[yearBefore(periods, index)].hasta)}>
          {other ? <><X size={16} /> Dejar de comparar</> : <><Columns2 size={16} /> Comparar antes y después</>}</button>}
      </>}
    </div>, slots.panel)}
    {map && drawn && previous && other && period && createPortal(<Curtain main={map} source={previous} sharp={sharp} before={satelliteDate(other, true)} after={satelliteDate(period, true)} />, slots.stage)}
  </>;
}
