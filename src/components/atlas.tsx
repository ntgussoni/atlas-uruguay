"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  BusFront,
  ChevronDown,
  CircleHelp,
  Clock3,
  Database,
  Download,
  ExternalLink,
  FileUp,
  ChartNoAxesCombined,
  Layers3,
  MapPinned,
  Network,
  Plus,
  Radar,
  Share2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  activateLayer,
  aggregate,
  countUnit,
  defaultSettings,
  formatCount,
  importLayer,
  MONTHS,
  periodLabel,
  sharedPeriods,
  type ContextPoints,
  type Dataset,
  type Neighborhoods,
  type Settings,
} from "@/lib/data";
import { markerId, pointIcon, reportIcon } from "@/lib/dataset-icons";
import {
  neighborhoodFillOpacity,
  neighborhoodNoData,
  neighborhoodRamp,
} from "@/lib/map-colors";
import AtlasBrand, { AtlasMark } from "./atlas-brand";
import Modal from "./modal";
import DatasetIcon from "./dataset-icon";
import ParcelValuation from "./parcel-valuation";
import LayerCatalog from "./layer-catalog";
import LayerPanel from "./layer-panel";
import MapSearch from "./map-search";
import { localizeDataset, localizeContext } from "@/lib/spanish";
import { censusSources } from "@/lib/population";
import type { HistoryPoint } from "@/lib/history";
import { busStopsOverlayId, hasBusLine, isBusStop, livePositionStatus, newTransitSelection, normalizeBusLine, selectedTransitStops, transitApiDocs, transitModes, transitPlannerUrl, transitSelectionLines, type TransitMapHit, type TransitMode, type TransitSelection } from "@/lib/transit";
import { useTransit } from "@/lib/use-transit";
import TransitExplorer from "./transit-explorer";
import type {
  ParcelManifest,
  ParcelSelection,
  ParcelTarget,
} from "@/lib/parcels";

const GeoMap = dynamic(() => import("./geo-map"), {
  ssr: false,
  loading: () => (
    <div className="map-loading">
      <span className="loader" /> Preparando el mapa
    </div>
  ),
});
const ReportHistory = dynamic(() => import("./report-history"));

function saveJSON(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Atlas() {
  const [transitMode, setTransitMode] = useState<TransitMode>("recorridos");
  const transit = useTransit(transitMode);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [geo, setGeo] = useState<Neighborhoods | null>(null);
  const [settings, setSettings] = useState<Settings>({});
  const [year, setYear] = useState("2025");
  const [month, setMonth] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [outlines, setOutlines] = useState(true);
  const [dialog, setDialog] = useState<
    "sources" | "method" | "import" | "catalog" | "history" | null
  >(null);
  const [sidebar, setSidebar] = useState(false);
  const [toast, setToast] = useState("");
  const [loadError, setLoadError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [layerName, setLayerName] = useState("");
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const [overlayIds, setOverlayIds] = useState<string[]>([]);
  const [overlayData, setOverlayData] = useState<ContextPoints>({
    type: "FeatureCollection",
    features: [],
  });
  const [overlayError, setOverlayError] = useState("");
  const [stopId, setStopId] = useState<string | null>(null);
  const [busLine, setBusLine] = useState("");
  const [transitSelections, setTransitSelections] = useState<TransitSelection[]>([]);
  const [transitHit, setTransitHit] = useState<TransitMapHit | null>(null);
  const [focusedLine, setFocusedLine] = useState<string | null>(null);
  const [transitExpanded, setTransitExpanded] = useState(true);
  const [transitBackground, setTransitBackground] = useState(true);
  const [transitStops, setTransitStops] = useState(true);
  const [transitDay, setTransitDay] = useState(0);
  const [transitHour, setTransitHour] = useState(8);
  const [transitFitRequest, setTransitFitRequest] = useState(0);
  const [status, setStatus] = useState<"all" | "open">("all");
  const [parcels, setParcels] = useState<ParcelManifest | null>(null);
  const [parcelEnabled, setParcelEnabled] = useState(false);
  const [parcelTarget, setParcelTarget] = useState<ParcelTarget | null>(null);
  const [selectedParcel, setSelectedParcel] = useState<ParcelSelection | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    fetch("/data/padrones/manifest.json", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Unavailable");
        return response.json();
      })
      .then(setParcels)
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      ["/data/atlas.json", "/data/neighborhoods.geojson"].map(async (url) => {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("No se pudieron cargar los datos.");
        return response.json();
      }),
    )
      .then(([rawData, rawGeometry]) => {
        const data = localizeDataset(rawData as Dataset);
        const geometry = rawGeometry as Neighborhoods;
        const params = new URLSearchParams(window.location.search);
        let initial = defaultSettings(data.layers);
        if (params.has("layers")) {
          for (const id of Object.keys(initial)) initial[id].enabled = false;
          for (const entry of (params.get("layers") ?? "").split(",")) {
            const [id, rawWeight] = entry.split(":");
            const weight = Number(rawWeight ?? 1);
            if (Object.hasOwn(initial, id)) {
              initial = activateLayer(data.layers, initial, id, true);
              initial[id].weight = Number.isFinite(weight)
                ? Math.min(3, Math.max(0.25, weight))
                : 1;
            }
          }
        }
        const years = [
          ...new Set(
            data.layers.flatMap((layer) =>
              layer.periods.map((p) => p.slice(0, 4)),
            ),
          ),
        ].sort();
        const requestedYear = params.get("year") ?? "2025";
        setYear(
          years.includes(requestedYear)
            ? requestedYear
            : (years.at(-1) ?? "2025"),
        );
        const requestedMonth = params.get("month") ?? "all";
        setMonth(
          /^(all|0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : "all",
        );
        const area = params.get("area");
        const stop = params.get("parada");
        const overlays = (params.get("overlays") ?? "")
          .split(",")
          .filter((id) => data.overlays?.some((overlay) => overlay.id === id));
        // Old "all chargers" links can show the inventory. Availability links cannot.
        if (params.get("cargadores") === "todos" && !overlays.includes("ev-chargers") &&
            data.overlays?.some((item) => item.id === "ev-chargers")) {
          overlays.push("ev-chargers");
        }
        if (
          stop &&
          /^\d{1,8}$/.test(stop) &&
          data.overlays?.some((item) => item.id === busStopsOverlayId)
        ) {
          setStopId(stop);
          if (!overlays.includes(busStopsOverlayId))
            overlays.push(busStopsOverlayId);
        } else if (
          geometry.features.some((feature) => feature.properties.id === area)
        ) {
          setSelected(area);
        }
        setOverlayIds(overlays);
        transit.setLiveEnabled(params.get("buses") === "1");
        transit.setRoutesEnabled(params.get("gtfs") === "1");
        const line = params.get("linea");
        if (line && line.length <= 16)
          setBusLine(normalizeBusLine(line));
        const mode = params.get("stm_modo") as TransitMode | null;
        if (mode && transitModes.includes(mode)) {
          setTransitMode(mode);
          if (mode === "envivo" && params.get("gtfs") === "1") transit.setLiveEnabled(true);
        }
        const chosen: TransitSelection[] = [];
        const hidden = (params.get("stm_ocultas") ?? "").split(",");
        const variants = new Map((params.get("stm_variantes") ?? "").split(",").map(item => item.split(":") as [string, string]));
        for (const candidate of (params.get("lineas") ?? line ?? "").split(",").filter(value => value.length <= 16)) {
          const choice = newTransitSelection(candidate, chosen);
          if (!choice) continue;
          choice.visible = !hidden.includes(choice.line);
          const variant = variants.get(choice.line);
          if (variant && /^\d{1,3}$/.test(variant)) choice.variant = Number(variant);
          chosen.push(choice);
        }
        setTransitSelections(chosen);
        setFocusedLine(chosen[0]?.line ?? null);
        if (chosen.some(choice => choice.visible) && (mode === "recorridos" || mode === "envivo" || !mode)) setTransitFitRequest(1);
        const day = Number(params.get("stm_dia") ?? 0), hour = Number(params.get("stm_hora") ?? 8);
        if (Number.isInteger(day) && day >= 0 && day < 7) setTransitDay(day);
        if (Number.isInteger(hour) && hour >= 0 && hour < 24) setTransitHour(hour);
        setTransitBackground(params.get("stm_fondo") !== "0");
        setTransitStops(params.get("stm_paradas") !== "0");
        setParcelEnabled(params.get("padrones") === "1");
        setStatus(params.get("status") === "open" ? "open" : "all");
        setSettings(initial);
        setDataset(data);
        setGeo(geometry);
      })
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!dataset) return;
    const params = new URLSearchParams();
    params.set("year", year);
    if (month !== "all") params.set("month", month);
    if (status !== "all") params.set("status", status);
    params.set(
      "layers",
      dataset.layers
        .filter((l) => settings[l.id]?.enabled && l.sourceId !== "local")
        .map((l) => `${l.id}:${settings[l.id].weight}`)
        .join(","),
    );
    if (selected) params.set("area", selected);
    if (overlayIds.length) params.set("overlays", overlayIds.join(","));
    if (stopId) params.set("parada", stopId);
    if (transit.liveEnabled) params.set("buses", "1");
    if (transit.routesEnabled) {
      params.set("gtfs", "1");
      if (transitSelections.length) {
        params.set("linea", transitSelections[0].line);
        if (transitSelections.length > 1) params.set("lineas", transitSelections.map(selection => selection.line).join(","));
        const hidden = transitSelections.filter(selection => !selection.visible).map(selection => selection.line);
        if (hidden.length) params.set("stm_ocultas", hidden.join(","));
        const variants = transitSelections.filter(selection => selection.variant !== null).map(selection => `${selection.line}:${selection.variant}`);
        if (variants.length) params.set("stm_variantes", variants.join(","));
      }
      if (transitMode !== "recorridos") params.set("stm_modo", transitMode);
      if (transitDay !== 0) params.set("stm_dia", String(transitDay));
      if (transitHour !== 8) params.set("stm_hora", String(transitHour));
      if (!transitBackground) params.set("stm_fondo", "0");
      if (!transitStops) params.set("stm_paradas", "0");
    } else if (busLine && (overlayIds.includes(busStopsOverlayId) || transit.liveEnabled))
      params.set("linea", busLine);
    if (parcelEnabled) params.set("padrones", "1");
    window.history.replaceState(null, "", `?${params}`);
  }, [
    dataset,
    settings,
    year,
    month,
    selected,
    status,
    overlayIds,
    stopId,
    busLine,
    parcelEnabled,
    transit.liveEnabled,
    transit.routesEnabled,
    transitSelections, transitMode, transitDay, transitHour, transitBackground, transitStops,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const overlays =
      dataset?.overlays?.filter((overlay) => overlayIds.includes(overlay.id)) ??
      [];
    setOverlayError("");
    if (!overlays.length) {
      setOverlayData({ type: "FeatureCollection", features: [] });
      return () => controller.abort();
    }
    Promise.all(
      overlays.map(async (overlay) => {
        const response = await fetch(overlay.url, {
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error("No se pudo cargar una capa de contexto.");
        return localizeContext(
          (await response.json()) as ContextPoints,
          overlay.id,
        );
      }),
    )
      .then((collections) =>
        setOverlayData({
          type: "FeatureCollection",
          features: collections.flatMap((collection) => collection.features),
        }),
      )
      .catch((error) => {
        if (error.name !== "AbortError") {
          setOverlayError(error.message);
          setOverlayData({ type: "FeatureCollection", features: [] });
        }
      });
    return () => controller.abort();
  }, [dataset, overlayIds]);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const activeLayers = useMemo(
    () => dataset?.layers.filter((layer) => settings[layer.id]?.enabled) ?? [],
    [dataset, settings],
  );
  const periods = useMemo(
    () => sharedPeriods(dataset?.layers ?? [], settings, year, month),
    [dataset, settings, year, month],
  );
  const areas = useMemo(
    () =>
      dataset && geo ? aggregate(dataset, geo, settings, periods, status) : [],
    [dataset, geo, settings, periods, status],
  );
  const current = areas.find((area) => area.id === selected);
  const busStopsEnabled = overlayIds.includes(busStopsOverlayId);
  const busStopsSource = dataset?.overlays?.find(
    (overlay) => overlay.id === busStopsOverlayId,
  );
  const busStops = useMemo(
    () => overlayData.features.filter(isBusStop),
    [overlayData],
  );
  const busLines = useMemo(
    () =>
      [...new Set([
        ...busStops.flatMap((stop) => stop.properties.lines),
        ...(transit.live?.features.map((bus) => bus.properties.line) ?? []),
        ...(transit.routes?.features.flatMap((route) => route.properties.lines) ?? []),
        ...(transit.details?.lines.map(record => record.line) ?? []),
        ...transitSelections.map(selection => selection.line),
        ...(busLine ? [busLine] : []),
      ].map(normalizeBusLine))].sort(
        (a, b) => a.localeCompare(b, "es-UY", { numeric: true }),
      ),
    [busStops, busLine, transit.live, transit.routes, transit.details, transitSelections],
  );
  const explorerLines = useMemo(() => [...new Set([
    ...(transit.details?.lines.map(record => record.line) ?? transit.routes?.features.flatMap(route => route.properties.lines) ?? []),
    ...(transitMode === "envivo" ? transit.live?.features.map(bus => bus.properties.line) ?? [] : []),
    ...transitSelections.map(selection => selection.line),
  ].map(normalizeBusLine))].sort((a, b) => a.localeCompare(b, "es-UY", { numeric: true })), [transit.details, transit.routes, transit.live, transitMode, transitSelections]);
  const activeBusLine = transit.routesEnabled ? transitSelections[0]?.line ?? "" : normalizeBusLine(busLine);
  const visibleLineIds = useMemo(() => transitSelectionLines(transitSelections), [transitSelections]);
  const routeView = transitMode === "recorridos" || transitMode === "envivo";
  const gtfsStops = useMemo(() => transit.routesEnabled && routeView && transitStops
    ? selectedTransitStops(transit.manifest, transit.details, transitSelections) : [],
    [transit.routesEnabled, routeView, transitStops, transit.manifest, transit.details, transitSelections]);
  const visibleLive = useMemo(() => {
    if (!transit.live || (transit.routesEnabled && !routeView)) return [];
    return transit.live.features.filter(bus => transit.routesEnabled
      ? !transitSelections.length || hasBusLine(visibleLineIds, bus.properties.line)
      : !activeBusLine || hasBusLine([bus.properties.line], activeBusLine)).map(bus => {
        const color = transit.routesEnabled && transitSelections.find(selection => hasBusLine([selection.line], bus.properties.line))?.color;
        return color ? { ...bus, properties: { ...bus.properties, color, marker: markerId("bus", color) } } : bus;
      });
  }, [transit.live, transit.routesEnabled, transitSelections, activeBusLine, visibleLineIds, routeView]);
  const livePoints = useMemo(() => transitSelections.length ? visibleLive.map(bus => bus.geometry.coordinates) : [], [transitSelections.length, visibleLive]);
  const liveStatusLine = transit.routesEnabled && transitSelections.length !== 1 ? "" : activeBusLine;
  let liveStatus = transit.liveStatus;
  if (transit.live) {
    liveStatus = transit.routesEnabled && transitSelections.length && !visibleLineIds.length
      ? "Todas las líneas elegidas están ocultas."
      : livePositionStatus({ ...transit.live, features: visibleLive }, liveStatusLine);
  }
  const visibleOverlays = useMemo(
    () => {
      const selectedStopIds = new Set(gtfsStops.map(stop => stop.properties.stopId));
      const points = overlayData.features.filter(point => {
        if (!isBusStop(point)) return true;
        if (!busStopsEnabled || selectedStopIds.has(point.properties.stopId)) return false;
        if (!transit.routesEnabled) return !activeBusLine || hasBusLine(point.properties.lines, activeBusLine);
        return routeView && transitStops && (!transitSelections.length || visibleLineIds.some(line => hasBusLine(point.properties.lines, line)));
      });
      return { ...overlayData, features: [...points, ...gtfsStops, ...visibleLive] };
    },
    [activeBusLine, busStopsEnabled, overlayData, transit.routesEnabled, transitSelections.length, visibleLineIds, routeView, transitStops, gtfsStops, visibleLive],
  );
  const visibleStops = useMemo(
    () => visibleOverlays.features.filter(isBusStop),
    [visibleOverlays],
  );
  const selectedStop = visibleStops.find(
    (stop) => stop.properties.stopId === stopId,
  );
  const singleLayer = activeLayers.length === 1 ? activeLayers[0] : undefined;
  const singleCount = singleLayer
    ? (current?.counts[singleLayer.id] ?? null)
    : null;
  const singleValues = singleLayer
    ? areas
        .map((area) => area.counts[singleLayer.id])
        .filter((value) => value != null)
    : [];
  const singleMax = Math.max(0, ...singleValues);
  const singleTotal = singleValues.reduce((sum, value) => sum + value, 0);
  const hasMapValues = areas.some((area) => area.score !== null);
  const hasColorRange = areas.some((area) => (area.score ?? 0) > 0);
  const hasMissingAreas = areas.some((area) => area.score === null);
  const legendEnd = singleLayer
    ? `${formatCount(singleMax)} ${countUnit(singleLayer.unit, singleMax)} por barrio`
    : hasColorRange
      ? "100"
      : "Índice combinado 0";
  const years = [
    ...new Set(
      dataset?.layers.flatMap((layer) =>
        layer.periods.map((p) => p.slice(0, 4)),
      ),
    ),
  ]
    .sort()
    .reverse();
  const allYearPeriods = sharedPeriods(dataset?.layers ?? [], settings, year);
  const period = periodLabel(periods, year);

  function chooseArea(id: string) {
    setStopId(null);
    setSelectedParcel(null);
    setSelected(id);
    setSidebar(false);
  }
  function chooseParcel(parcel: ParcelSelection) {
    setStopId(null);
    setSelected(null);
    setSelectedParcel(parcel);
  }
  function chooseStop(id: string) {
    setSelected(null);
    setSelectedParcel(null);
    setParcelTarget(null);
    setStopId(id);
    setSidebar(false);
  }
  function toggleOverlay(id: string) {
    if (id === busStopsOverlayId && busStopsEnabled) {
      setStopId(null);
      setBusLine("");
    }
    setOverlayIds((ids) =>
      ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
    );
  }
  function filterBusLine(line: string) {
    setBusLine(normalizeBusLine(line));
    const choice = newTransitSelection(line, []);
    setTransitSelections(choice ? [choice] : []);
    setFocusedLine(choice?.line ?? null);
    if (line && selectedStop && !hasBusLine(selectedStop.properties.lines, line))
      setStopId(null);
  }
  function toggleTransitExplorer() {
    if (transit.routesEnabled) {
      transit.setRoutesEnabled(false);
      setTransitHit(null);
      setBusLine(visibleLineIds[0] ?? "");
      if (selectedStop?.properties.stopSource === "gtfs") setStopId(null);
    } else {
      transit.setRoutesEnabled(true);
      setTransitExpanded(true);
      setTransitMode("recorridos");
      setSelected(null);
      setSelectedParcel(null);
      setSidebar(false);
    }
  }
  function chooseTransitMode(mode: TransitMode) {
    setTransitMode(mode);
    setTransitHit(null);
    setStopId(null);
    setSelected(null);
    setSelectedParcel(null);
    if (mode === "envivo") transit.setLiveEnabled(true);
  }
  function addTransitLine(rawLine: string) {
    const line = normalizeBusLine(rawLine);
    const existing = transitSelections.find(selection => selection.line === line);
    const choice = existing ? undefined : newTransitSelection(line, transitSelections);
    if (!existing && !choice) {
      setToast("Podés comparar hasta cinco líneas. Quitá una para agregar otra.");
      return;
    }
    if (!transit.routesEnabled) transit.setRoutesEnabled(true);
    if (!transit.routesEnabled || !routeView) setTransitMode("recorridos");
    setTransitSelections(selections => choice ? [...selections, choice] : selections.map(selection => selection.line === line ? { ...selection, visible: true } : selection));
    setFocusedLine(line);
    setTransitExpanded(true);
    setSelected(null);
    setSelectedParcel(null);
    setStopId(null);
    setSidebar(false);
    if (choice || !existing?.visible) setTransitFitRequest(value => value + 1);
  }
  function updateTransitLine(line: string, value: Partial<Pick<TransitSelection, "visible" | "variant">>) {
    setTransitSelections(selections => selections.map(selection => selection.line === line ? { ...selection, ...value } : selection));
    if ("variant" in value) {
      setStopId(null);
      setTransitFitRequest(request => request + 1);
    }
  }
  function removeTransitLine(line: string) {
    setTransitSelections(selections => selections.filter(selection => selection.line !== line));
    if (focusedLine === line) setFocusedLine(transitSelections.find(selection => selection.line !== line)?.line ?? null);
  }
  function clearTransitLines() {
    setTransitSelections([]);
    setFocusedLine(null);
    setBusLine("");
  }
  function chooseTransitHit(hit: TransitMapHit) {
    if (!hit.bus && hit.count === undefined && hit.departures === undefined && hit.lines.length === 1) {
      addTransitLine(hit.lines[0]);
      return;
    }
    setTransitHit(hit);
    setTransitExpanded(true);
    setSelected(null);
    setSelectedParcel(null);
    setStopId(null);
  }
  function toggleLive(enabled: boolean) {
    transit.setLiveEnabled(enabled);
    if (!enabled && transitMode === "envivo") setTransitMode("recorridos");
  }
  function changeTransitTime(day: number, hour: number) {
    setTransitDay(day);
    setTransitHour(hour);
    setTransitHit(hit => {
      const stop = hit?.stopId && transit.frequency?.stops.find(stop => stop.id === hit.stopId);
      return hit && stop ? { ...hit, departures: stop.departures[day * 24 + hour] } : hit;
    });
  }
  function findParcel(target: ParcelTarget) {
    setParcelEnabled(true);
    setParcelTarget(target);
    chooseParcel(target.selection);
    setSidebar(false);
  }
  function openDialog(value: typeof dialog) {
    setSidebar(false);
    setDialog(value);
  }
  function showHistoricalView(
    layerId: string,
    areaId: string | null,
    point: HistoryPoint,
  ) {
    setSettings((state) =>
      Object.fromEntries(
        Object.entries(state).map(([id, value]) => [
          id,
          { ...value, enabled: id === layerId },
        ]),
      ),
    );
    setYear(point.year);
    setMonth(point.month);
    setStatus("all");
    setSelected(areaId);
    setStopId(null);
    setSelectedParcel(null);
    setParcelTarget(null);
    setDialog(null);
  }
  function updateSetting(id: string, value: Partial<Settings[string]>) {
    setSettings((state) => {
      const next =
        value.enabled === undefined
          ? state
          : activateLayer(dataset?.layers ?? [], state, id, value.enabled);
      return { ...next, [id]: { ...next[id], ...value } };
    });
  }
  async function share() {
    if (activeLayers.some((layer) => layer.sourceId === "local")) {
      setToast(
        "Las capas importadas quedan en este navegador. Exportá la vista para incluir tus datos.",
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      setToast("Enlace copiado con las capas, los pesos y el período.");
    } catch {
      setToast("Copiá la dirección del navegador para compartir esta vista.");
    }
  }
  function exportView() {
    saveJSON(
      {
        title: "Atlas Uruguay · vista por barrio",
        exportedAt: new Date().toISOString(),
        snapshotAt: dataset?.generatedAt,
        geography: dataset?.geography,
        overlays: dataset?.overlays?.filter((overlay) =>
          overlayIds.includes(overlay.id),
        ),
        cadastralContext: parcelEnabled ? parcels : undefined,
        transitContext: {
          sourceUrl: transitApiDocs,
          line: activeBusLine || null,
          selections: transit.routesEnabled ? transitSelections : undefined,
          mode: transit.routesEnabled ? transitMode : undefined,
          day: transitDay, hour: transitHour,
          liveEnabled: transit.liveEnabled,
          liveSnapshot: transit.live,
          gtfsEnabled: transit.routesEnabled,
          gtfsRoutes: transit.routes,
          lineDetails: transit.routesEnabled ? transit.details : undefined,
          corridors: transit.routesEnabled && transitMode === "corredores" ? transit.corridors : undefined,
          frequency: transit.routesEnabled && transitMode === "frecuencia" ? transit.frequency : undefined,
        },
        periods,
        settings,
        status,
        layers: activeLayers,
        methodology:
          "Cada capa se divide por su mayor total barrial en el período común. El índice es el promedio ponderado de esos valores relativos, en una escala de 0 a 100. Las observaciones faltantes no se puntúan.",
        sources: dataset?.sources,
        neighborhoods: areas,
      },
      `atlas-montevideo-${year}.json`,
    );
    setToast("Vista exportada con filtros, valores y fuentes.");
  }
  async function addLayer() {
    if (!file || !geo || !dataset) {
      setImportError("Elegí primero un archivo CSV.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImportError("Usá un CSV de hasta 10 MB.");
      return;
    }
    setImporting(true);
    setImportError("");
    try {
      const id = `custom-${Date.now()}`;
      const imported = importLayer(await file.text(), layerName, geo, id);
      setDataset({
        ...dataset,
        layers: [...dataset.layers, imported.layer],
        values: { ...dataset.values, [id]: imported.values },
      });
      setSettings((state) => ({
        ...state,
        [id]: { enabled: true, weight: 1 },
      }));
      setMonth("all");
      setDialog(null);
      setFile(null);
      setLayerName("");
      setToast(
        "Capa agregada para esta sesión. Las filas faltantes quedan sin datos.",
      );
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : "No se pudo importar el archivo.",
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="app-shell calm-map">
      <header className="map-header">
        <a className="map-brand" href="/" aria-label="Inicio de Atlas Uruguay">
          <AtlasBrand />
          <span>Montevideo</span>
        </a>
        {dataset && (
          <MapSearch
            areas={areas}
            parcels={parcels}
            stops={busStopsEnabled ? visibleStops : undefined}
            onArea={chooseArea}
            onParcel={findParcel}
            onStop={chooseStop}
          />
        )}
        <nav className="map-header-actions" aria-label="Acciones del mapa">
          <Link href="/calor" aria-label="Mapas de calor" title="Mapas de calor">
            <ChartNoAxesCombined size={17} /> <span>Mapas de calor</span>
          </Link>
          <Link href="/accion" aria-label="Atlas Acción">
            <Radar size={17} /> <span>Acción</span>
          </Link>
          <Link href="/barrios" aria-label="Barrios">
            <MapPinned size={17} /> <span>Barrios</span>
          </Link>
          <Link
            href={selected ? `/hechos?barrio=${selected}` : "/hechos"}
              aria-label="Hechos"
          >
              <TrendingUp size={17} /> <span>Hechos</span>
          </Link>
            <Link href={selected ? `/grafo?barrio=${selected}` : "/grafo"} aria-label="Grafo">
              <Network size={17} /> <span>Grafo</span>
            </Link>
            <Link href="/fuentes" aria-label="Fuentes de datos">
              <Database size={17} /> <span>Fuentes</span>
            </Link>
          <button onClick={share} aria-label="Compartir este mapa">
            <Share2 size={17} />
            <span>Compartir</span>
          </button>
        </nav>
      </header>
      {!dataset || !geo ? (
        <main className="initial-loading">
          <AtlasMark size={56} />
          <h1>
            {loadError
              ? "No se pudieron cargar los datos"
              : "Explorá Montevideo"}
          </h1>
          <p>{loadError || "Cargando datos oficiales…"}</p>
          {loadError ? (
            <button
              className="primary-button"
              onClick={() => window.location.reload()}
            >
              Reintentar
            </button>
          ) : (
            <span className="loader" />
          )}
        </main>
      ) : (
        <main className="map-workspace" data-transit={transit.routesEnabled}>
          <h1 className="sr-only">Explorá los datos abiertos de Montevideo</h1>
          <GeoMap
            transitRoutes={transit.routes}
            transitOptions={{ mode: transitMode, selections: transitSelections, details: transit.details,
              corridors: transit.corridors, frequency: transit.frequency, background: transitBackground,
              day: transitDay, hour: transitHour, fitRequest: transitFitRequest, hit: transitHit, livePoints }}
            onTransitHit={chooseTransitHit}
            overlays={visibleOverlays}
            geo={geo}
            areas={areas}
            colorReports={activeLayers.length > 0 && !transit.routesEnabled}
            singleLayer={singleLayer}
            selected={selected}
            onSelect={chooseArea}
            selectedStop={selectedStop}
            onStop={chooseStop}
            outlines={outlines}
            parcels={parcels}
            parcelEnabled={parcelEnabled}
            selectedParcel={selectedParcel}
            parcelTarget={parcelTarget}
            onParcel={chooseParcel}
          />
          <div className="map-layer-control">
            <button
              className="layer-launcher"
              onClick={() => setSidebar(true)}
              aria-expanded={sidebar}
            >
              <Layers3 size={18} /> Capas{" "}
              <span>
                {activeLayers.length +
                  overlayIds.length +
                  Number(transit.liveEnabled) + Number(transit.routesEnabled) +
                  Number(parcelEnabled)}
              </span>
            </button>
            <button className="stm-launcher" aria-pressed={transit.routesEnabled} onClick={toggleTransitExplorer}><BusFront size={17} /> STM</button>
            {!transit.routesEnabled && <span className="view-caption">
              <DatasetIcon
                name={
                  busStopsEnabled || transit.liveEnabled || transit.routesEnabled
                    ? "bus"
                    : singleLayer
                      ? reportIcon(singleLayer)
                      : "records"
                }
              />
              <span>
                {busStopsEnabled
                  ? activeBusLine
                    ? `Paradas · línea ${activeBusLine}`
                    : "Paradas de ómnibus"
                  : transit.liveEnabled || transit.routesEnabled
                    ? activeBusLine ? `Transporte · línea ${activeBusLine}` : "Transporte STM"
                  : activeLayers.length === 1
                    ? activeLayers[0].label
                    : activeLayers.length
                      ? `${activeLayers.length} capas combinadas`
                      : "Explorá el mapa"}
              </span>
            </span>}
          </div>
          {transit.routesEnabled && <TransitExplorer lines={explorerLines} selections={transitSelections}
            details={transit.details} manifest={transit.manifest} mode={transitMode} day={transitDay} hour={transitHour}
            hit={transitHit} focused={focusedLine} expanded={transitExpanded} showStops={transitStops} background={transitBackground}
            liveEnabled={transit.liveEnabled} live={transit.live} liveStatus={liveStatus} routesStatus={transit.routesStatus}
            detailsError={transit.detailsError} modeLoading={transitMode === "corredores" ? !transit.corridors : transitMode === "frecuencia" && !transit.frequency}
            modeError={transit.modeError || transit.detailsError} onMode={chooseTransitMode} onAdd={addTransitLine} onUpdate={updateTransitLine}
            onRemove={removeTransitLine} onClear={clearTransitLines} onDay={day => changeTransitTime(day, transitHour)}
            onHour={hour => changeTransitTime(transitDay, hour)} onDismissHit={() => setTransitHit(null)} onFocus={setFocusedLine}
            onExpand={setTransitExpanded} onStops={setTransitStops} onBackground={setTransitBackground} onLive={toggleLive}
            onFit={() => setTransitFitRequest(request => request + 1)} onStop={chooseStop} onClose={toggleTransitExplorer} />}
          {transit.liveEnabled && !transit.routesEnabled && <div className="transit-live-status" role="status">{liveStatus}</div>}
          {selectedStop && (
            <section
              className="selection-card transit-card"
              aria-label="Parada seleccionada"
              aria-live="polite"
            >
              <div className="selection-heading">
                <span className="transit-heading">
                  <DatasetIcon name="bus" /> PARADA STM ·{" "}
                  {selectedStop.properties.stopId}
                </span>
                <button
                  aria-label="Cerrar detalle de la parada"
                  onClick={() => setStopId(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <h2>{selectedStop.properties.title}</h2>
              {selectedStop.properties.stopSource === "gtfs" && <p className="selection-period">Parada GTFS · {transit.manifest?.feed?.validFrom} a {transit.manifest?.feed?.validThrough}</p>}
              {selectedStop.properties.stopSource !== "gtfs" && busStopsSource && (
                <p className="selection-period">
                  Inventario consultado el{" "}
                  {new Date(
                    `${busStopsSource.observedAt}T12:00:00Z`,
                  ).toLocaleDateString("es-UY", {
                    dateStyle: "medium",
                    timeZone: "America/Montevideo",
                  })}
                </p>
              )}
              {selectedStop.properties.lines.length ? (
                <div className="transit-lines">
                  <h3>Líneas en esta parada</h3>
                  <ul>
                    {selectedStop.properties.lines.map((line) => (
                      <li key={line}><button type="button" title={`Ver recorrido de la línea ${line}`} onClick={() => addTransitLine(line)}>{line}</button></li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="selection-note">
                  Sin líneas vinculadas en la fuente.
                </p>
              )}
              <a
                className="selection-source"
                href={transitPlannerUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={14} /> Horarios y llegadas en Cómo Ir
              </a>
            </section>
          )}
          {overlayError && (
            <div className="map-notice" role="alert">
              {overlayError}
              <button onClick={() => setSidebar(true)}>Revisar capas</button>
            </div>
          )}
          {!periods.length && activeLayers.length > 0 && (
            <div className="map-notice" role="status">
              Estas capas no tienen fechas en común. Elegí otro período o capa.
            </div>
          )}
          {activeLayers.length === 0 &&
            !parcelEnabled &&
            !transit.liveEnabled &&
            !transit.routesEnabled &&
            !overlayIds.length && (
              <div className="map-welcome">
                <Layers3 size={24} />
                <h2>¿Qué querés explorar?</h2>
                <p>Elegí reclamos, lugares o límites catastrales.</p>
                <button onClick={() => setSidebar(true)}>
                  Elegir una capa
                </button>
              </div>
            )}
          {current && (
            <section
              className="selection-card"
              aria-label="Barrio seleccionado"
              aria-live="polite"
            >
              <div className="selection-heading">
                <span>BARRIO</span>
                <button
                  aria-label="Cerrar detalle del barrio"
                  onClick={() => setSelected(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <h2>{current.name}</h2>
              <p className="selection-period">{period}</p>
              {singleLayer ? (
                <>
                  <div className="selection-score">
                    <strong>
                      {singleCount === null ? "—" : formatCount(singleCount)}
                    </strong>
                    <span>
                      {singleCount === null
                        ? "Sin datos"
                        : countUnit(singleLayer.unit, singleCount)}
                    </span>
                  </div>
                  <p className="selection-metric">{singleLayer.label}</p>
                  {singleLayer.description && (
                    <p className="selection-metric-detail">
                      {singleLayer.description}
                    </p>
                  )}
                  {singleValues.length > 0 &&
                    singleLayer.sourceId !== "local" && (
                      <p className="selection-note">
                        {formatCount(singleTotal)}{" "}
                        {countUnit(singleLayer.unit, singleTotal)} en los{" "}
                        {singleValues.length} barrios con datos. El máximo por
                        barrio fue de {formatCount(singleMax)}.
                      </p>
                    )}
                </>
              ) : (
                activeLayers.length > 0 && (
                  <>
                    <div className="selection-score">
                      <strong>
                        {current.score === null
                          ? "—"
                          : Math.round(current.score)}
                      </strong>
                      <span>
                        índice combinado
                        <br />
                        de 100
                      </span>
                    </div>
                    <div className="selection-counts">
                      {activeLayers.map((layer) => {
                        const count = current.counts[layer.id];
                        return (
                          <div key={layer.id}>
                            <span>{layer.label}</span>
                            <b>
                              {count == null
                                ? "Sin datos"
                                : `${formatCount(count)} ${countUnit(layer.unit, count)}`}
                            </b>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )
              )}
              {activeLayers.length > 0 && (
                <button
                  className="selection-export"
                  onClick={() => openDialog("history")}
                >
                  <Clock3 size={15} /> Ver histórico
                </button>
              )}
              <Link className="selection-export" href={`/barrios/${current.id}?anio=${year}`}><MapPinned size={15} /> Ver ficha del barrio</Link>
            </section>
          )}
          {selectedParcel && parcels && (
            <section
              className="selection-card parcel-card"
              aria-label="Padrón seleccionado"
              aria-live="polite"
            >
              <div className="selection-heading">
                <span>PARCELA CATASTRAL · MONTEVIDEO</span>
                <button
                  aria-label="Cerrar detalle del padrón"
                  onClick={() => setSelectedParcel(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <h2>Padrón {selectedParcel.padron}</h2>
              <ParcelValuation
                key={`${selectedParcel.padron}-${selectedParcel.ph}-${selectedParcel.multiple ?? false}`}
                parcel={selectedParcel}
              />
              <div className="selection-counts">
                {selectedParcel.areatot !== undefined && (
                  <div>
                    <span>Área total</span>
                    <b>{formatCount(selectedParcel.areatot)} m²</b>
                  </div>
                )}
                {selectedParcel.areacat !== undefined && (
                  <div>
                    <span>Área catastral (DNC)</span>
                    <b>{formatCount(selectedParcel.areacat)} m²</b>
                  </div>
                )}
                {selectedParcel.ph !== undefined && (
                  <div>
                    <span>Régimen de propiedad</span>
                    <b>
                      {selectedParcel.ph === 1 ? "Horizontal (PH)" : "Común"}
                    </b>
                  </div>
                )}
                {!!selectedParcel.carpeta_ph && (
                  <div>
                    <span>Carpeta PH</span>
                    <b>{selectedParcel.carpeta_ph}</b>
                  </div>
                )}
              </div>
              <a
                className="selection-source"
                href={parcels.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Cartografía de la Intendencia <ExternalLink size={13} />
              </a>
            </section>
          )}
          <div className="map-bottom-controls">
            {activeLayers.length > 0 && (
              <button
                className="compact-legend"
                onClick={() => openDialog("method")}
              >
                <span className="legend-content">
                  {hasColorRange && (
                    <span
                      className="legend-ramp"
                      style={{
                        backgroundImage: `linear-gradient(90deg, ${neighborhoodRamp.join(", ")})`,
                        opacity: neighborhoodFillOpacity,
                      }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="legend-labels">
                    {hasColorRange && <span>0</span>}
                    {hasColorRange && !singleLayer && <b>Índice combinado</b>}
                    <span>
                      {hasMapValues ? legendEnd : "Sin datos en el período"}
                    </span>
                  </span>
                  {hasMapValues && hasMissingAreas && (
                    <span className="legend-missing">
                      <i
                        style={{
                          backgroundColor: neighborhoodNoData,
                          opacity: neighborhoodFillOpacity,
                        }}
                      />{" "}
                      Sin datos
                    </span>
                  )}
                </span>
                <CircleHelp size={14} aria-hidden="true" />
                <span className="sr-only">Cómo se calculan los colores</span>
              </button>
            )}
            <div className="compact-period">
              {(!busStopsEnabled || activeLayers.length > 0) && (
                <>
                  <label>
                    <span className="sr-only">Año</span>
                    <select
                      value={year}
                      onChange={(event) => {
                        setYear(event.target.value);
                        setMonth("all");
                      }}
                    >
                      {years.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                    <ChevronDown size={12} />
                  </label>
                  <label>
                    <span className="sr-only">Mes</span>
                    <select
                      value={month}
                      onChange={(event) => setMonth(event.target.value)}
                    >
                      <option value="all">Meses disponibles</option>
                      {MONTHS.map((label, index) => {
                        const value = String(index + 1).padStart(2, "0");
                        return (
                          <option
                            key={value}
                            value={value}
                            disabled={
                              !allYearPeriods.includes(`${year}-${value}`)
                            }
                          >
                            {label}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown size={12} />
                  </label>
                </>
              )}
              <button
                className="history-launcher"
                onClick={() => openDialog("history")}
                aria-label="Abrir histórico"
                title="Histórico"
              >
                <Clock3 size={16} />
                <span>Histórico</span>
              </button>
            </div>
          </div>
          {sidebar && (
            <LayerPanel
              dataset={dataset}
              settings={settings}
              areas={areas}
              overlayIds={overlayIds}
              overlayError={overlayError}
              busLines={busLines}
              busLine={activeBusLine}
              liveEnabled={transit.liveEnabled}
              liveStatus={liveStatus}
              routesEnabled={transit.routesEnabled}
              routesStatus={transit.routesStatus}
              onLive={() => toggleLive(!transit.liveEnabled)}
              onRoutes={toggleTransitExplorer}
              status={status}
              outlines={outlines}
              parcels={parcels}
              parcelEnabled={parcelEnabled}
              onSetting={updateSetting}
              onOverlay={toggleOverlay}
              onBusLine={filterBusLine}
              onStatus={setStatus}
              onOutlines={() => setOutlines(!outlines)}
              onParcels={() => {
                setParcelEnabled(!parcelEnabled);
                setSelectedParcel(null);
                setParcelTarget(null);
              }}
              onCatalog={() => openDialog("catalog")}
              onImport={() => openDialog("import")}
              onExport={exportView}
              onSources={() => openDialog("sources")}
              onClose={() => setSidebar(false)}
            />
          )}
        </main>
      )}

      {dialog === "catalog" && dataset && (
        <LayerCatalog
          layers={dataset.layers}
          settings={settings}
          onToggle={(id, enabled) => updateSetting(id, { enabled })}
          onClose={() => {
            setDialog(null);
            setSidebar(true);
          }}
        />
      )}
      {dialog === "history" && dataset && geo && (
        <ReportHistory
          dataset={dataset}
          geo={geo}
          activeLayers={activeLayers}
          initialArea={selected}
          initialYear={year}
          initialMonth={month}
          onClose={() => setDialog(null)}
          onView={showHistoricalView}
        />
      )}
      {dialog === "sources" && dataset && (
        <Modal title="Fuentes de datos" onClose={() => setDialog(null)}>
          <Link className="explorer-link" href="/fuentes">Ver todas las fuentes y descargas <ExternalLink size={14} /></Link>
          <p className="modal-lead">
            Registros oficiales agrupados por barrio. El catálogo conserva los
            códigos originales. Los cambios de clasificación pueden afectar las
            comparaciones.
          </p>
          <div className="snapshot-date">
            Datos compilados el{" "}
            {new Date(dataset.generatedAt).toLocaleDateString("es-UY", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            . Las fuentes se revisan semanalmente según su calendario de
            publicación.
          </div>
          {dataset.sources.map((source) => (
            <article className="source-card" key={source.id}>
              <span className="source-frequency">{source.frequency}</span>
              <h3>
                <DatasetIcon
                  name={source.id === "crime" ? "shield" : "records"}
                />{" "}
                {source.name}
              </h3>
              <p>{source.description}</p>
              <dl>
                <div>
                  <dt>Registros observados</dt>
                  <dd>
                    {source.observedFrom} a {source.observedThrough}
                  </dd>
                </div>
                <div>
                  <dt>Meses completos incluidos</dt>
                  <dd>
                    {source.periods[0]} a {source.periods.at(-1)}
                  </dd>
                </div>
                <div>
                  <dt>Reutilización</dt>
                  <dd>{source.license}</dd>
                </div>
              </dl>
              <a href={source.url} target="_blank" rel="noreferrer">
                Abrir fuente oficial <ExternalLink size={14} />
              </a>
              {!!source.diagnostics?.unmatchedNeighborhood && (
                <p className="source-warning">
                  {formatCount(source.diagnostics.unmatchedNeighborhood)}{" "}
                  denuncias quedaron fuera del mapa porque el barrio no se pudo
                  identificar.
                </p>
              )}
              {!!source.diagnostics?.outsideBoundary && (
                <p className="source-warning">
                  {formatCount(source.diagnostics.outsideBoundary)} reclamos
                  quedaron fuera de los límites del mapa.
                </p>
              )}
            </article>
          ))}
          {dataset.overlays?.map((overlay) => (
            <article className="source-card" key={overlay.id}>
              <h3>
                <DatasetIcon
                  name={pointIcon(overlay.id) ?? "records"}
                  color={overlay.color}
                />{" "}
                {overlay.label}
              </h3>
              <p>{overlay.description}</p>
              {overlay.reuseTerms && <p>{overlay.reuseTerms}</p>}
              <dl>
                <div>
                  <dt>
                    {overlay.id === busStopsOverlayId || overlay.id === "ev-chargers"
                      ? "Fecha de consulta"
                      : "Fecha de los datos"}
                  </dt>
                  <dd>{overlay.observedAt}</dd>
                </div>
                <div>
                  <dt>Fecha de descarga</dt>
                  <dd>{overlay.fetchedAt.slice(0, 10)}</dd>
                </div>
                <div>
                  <dt>Elementos en el mapa</dt>
                  <dd>{formatCount(overlay.count)}</dd>
                </div>
              </dl>
              <a href={overlay.sourceUrl} target="_blank" rel="noreferrer">
                Fuente oficial <ExternalLink size={14} />
              </a>
            </article>
          ))}
          <article className="source-card">
            <h3><DatasetIcon name="bus" /> Transporte público · API oficial</h3>
            <p>Posiciones GPS con línea, destino y hora de observación. Atlas consulta cada 30 segundos y muestra posiciones de los últimos 5 minutos. Los recorridos GTFS corresponden a la oferta programada.</p>
            <p>El acceso es gratuito con registro en el portal de Montevideo. La conexión en vivo requiere habilitación del servicio en Atlas.</p>
            <a href={transitApiDocs} target="_blank" rel="noreferrer">Documentación oficial <ExternalLink size={14} /></a>
          </article>
          {parcels && (
            <article className="source-card">
              <h3>
                <DatasetIcon name="parcel" /> Padrones · Montevideo
              </h3>
              <p>
                Parcelas e identificadores públicos del Servicio de Catastro y
                Avalúo de la Intendencia de Montevideo. Los límites son de
                referencia.
              </p>
              <dl>
                <div>
                  <dt>Parcelas</dt>
                  <dd>{formatCount(parcels.count)}</dd>
                </div>
                {parcels.sourceRevision && (
                  <div>
                    <dt>Revisión de los metadatos</dt>
                    <dd>{parcels.sourceRevision}</dd>
                  </div>
                )}
                <div>
                  <dt>Datos descargados el</dt>
                  <dd>{parcels.fetchedAt.slice(0, 10)}</dd>
                </div>
                <div>
                  <dt>Reutilización</dt>
                  <dd>{parcels.license}</dd>
                </div>
              </dl>
              <a href={parcels.sourceUrl} target="_blank" rel="noreferrer">
                Metadatos catastrales oficiales <ExternalLink size={14} />
              </a>
            </article>
          )}
          <article className="source-card">
            <h3>Población por barrio · INE</h3>
            <p>
              Tabulados de los censos 2011 y 2023 para los 62 barrios del mapa.
              El histórico usa estos datos para estimar denuncias por cada 1.000
              habitantes.
            </p>
            <div className="census-links">
              {censusSources.map((source) => (
                <a
                  key={source.year}
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Censo {source.year} <ExternalLink size={14} />
                </a>
              ))}
            </div>
          </article>
          <article className="source-card">
            <h3>Límites barriales</h3>
            <p>
              {dataset.boundaries.name}. Límites simplificados para el mapa. Los
              delitos usan el barrio informado en la fuente. Los reclamos
              municipales se asignan por ubicación.
            </p>
            <a href={dataset.boundaries.url} target="_blank" rel="noreferrer">
              Metadatos de los límites <ExternalLink size={14} />
            </a>
          </article>
          <p className="fine-print">
            Proyecto independiente. Mapa: OpenFreeMap · © OpenMapTiles · ©
            colaboradores de OpenStreetMap. Las capas importadas quedan en este
            navegador.
          </p>
        </Modal>
      )}

      {dialog === "method" && (
        <Modal
          title="Cómo se calculan los colores"
          onClose={() => setDialog(null)}
        >
          <p className="modal-lead">
            El azul más oscuro indica un valor mayor para las capas y el período
            elegidos. El gris indica datos faltantes.
          </p>
          <div className="method-step">
            <b>01</b>
            <div>
              <h3>Período común</h3>
              <p>
                El cálculo usa los meses completos disponibles en todas las
                capas activas. La cobertura puede variar según la fuente.
              </p>
            </div>
          </div>
          <div className="method-step">
            <b>02</b>
            <div>
              <h3>Una capa · valor por barrio</h3>
              <p>
                La leyenda va de cero al mayor total de un barrio. El detalle
                muestra el conteo en la unidad de la capa.
              </p>
            </div>
          </div>
          <div className="method-step">
            <b>03</b>
            <div>
              <h3>Varias capas · índice combinado de 0 a 100</h3>
              <p>
                Dividimos el total de cada barrio por el máximo de su capa y
                combinamos esos valores según sus pesos. Un peso de 2 aporta el
                doble que uno de 1.
              </p>
            </div>
          </div>
          <div className="method-callout">
            Los totales dependen de la población, la afluencia de visitantes y
            las prácticas de denuncia. Usá el índice para explorar patrones.
          </div>
          <p className="fine-print">
            Los delitos incluyen tentativas y la capa de limpieza incluye
            solicitudes y reclamos. Si activás un problema específico, se
            desactiva su total para evitar contar los mismos registros dos
            veces. El filtro municipal usa el último estado publicado. Cambiar
            las capas o el período cambia la escala.
          </p>
        </Modal>
      )}

      {dialog === "import" && (
        <Modal
          title="Importar una capa CSV"
          onClose={() => {
            setDialog(null);
            setSidebar(true);
          }}
        >
          <p className="modal-lead">
            Agregá datos por barrio desde un CSV. El archivo queda en esta
            sesión del navegador.
          </p>
          <label className="form-label">
            Nombre de la capa
            <input
              maxLength={40}
              value={layerName}
              onChange={(event) => setLayerName(event.target.value)}
              placeholder="Ej. Reclamos por ruido"
            />
          </label>
          <label className="file-input">
            <FileUp size={25} />
            <strong>{file?.name ?? "Elegir un archivo CSV"}</strong>
            <span>barrio, fecha, valor · hasta 10 MB</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <pre className="csv-example">
            {"barrio,fecha,valor\nCentro,2025-01,12\nCordón,2025-01,8"}
          </pre>
          <p className="fine-print">
            Usá nombres o códigos de barrio del INE, fechas AAAA-MM y valores no
            negativos. Las filas duplicadas se suman. Para registrar cero en un
            barrio y mes, incluí una fila con valor 0.
          </p>
          <button
            className="text-button template-link"
            onClick={() => {
              const csv = `barrio,fecha,valor\n${geo?.features.map((f) => `"${f.properties.name}",${year}-01,0`).join("\n")}`;
              const url = URL.createObjectURL(
                new Blob([csv], { type: "text/csv" }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "atlas-layer-template.csv";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Descargar plantilla de los 62 barrios <Download size={14} />
          </button>
          {importError && (
            <p role="alert" className="form-error">
              {importError}
            </p>
          )}
          <button
            className="primary-button"
            onClick={addLayer}
            disabled={importing}
          >
            {importing ? "Leyendo archivo…" : "Agregar capa al mapa"}
            <Plus size={16} />
          </button>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
