"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Download,
  ExternalLink,
  FileUp,
  Layers3,
  Plus,
  Share2,
  X,
} from "lucide-react";
import {
  activateLayer,
  aggregate,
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
import Modal from "./modal";
import LayerCatalog from "./layer-catalog";
import LayerPanel from "./layer-panel";
import MapSearch from "./map-search";
import type { HistoryPoint } from "@/lib/history";
import type {
  ParcelManifest,
  ParcelSelection,
  ParcelTarget,
} from "@/lib/parcels";

const GeoMap = dynamic(() => import("./geo-map"), {
  ssr: false,
  loading: () => (
    <div className="map-loading">
      <span className="loader" /> Preparing the map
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
        if (!response.ok)
          throw new Error("The data snapshot could not be loaded.");
        return response.json();
      }),
    )
      .then(([rawData, rawGeometry]) => {
        const data = rawData as Dataset;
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
        if (geometry.features.some((feature) => feature.properties.id === area))
          setSelected(area);
        setOverlayIds(
          (params.get("overlays") ?? "")
            .split(",")
            .filter((id) =>
              data.overlays?.some((overlay) => overlay.id === id),
            ),
        );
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
    parcelEnabled,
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
          throw new Error("A context overlay could not be loaded.");
        return response.json() as Promise<ContextPoints>;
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
    setSelectedParcel(null);
    setSelected(id);
    setSidebar(false);
  }
  function chooseParcel(parcel: ParcelSelection) {
    setSelected(null);
    setSelectedParcel(parcel);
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
        "Uploaded layers are local. Export this view to include your data.",
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      setToast("Link copied. Your layers, weights and period are included.");
    } catch {
      setToast("Copy the address from your browser to share this view.");
    }
  }
  function exportView() {
    saveJSON(
      {
        title: "Atlas Uruguay · neighborhood view",
        exportedAt: new Date().toISOString(),
        snapshotAt: dataset?.generatedAt,
        geography: dataset?.geography,
        overlays: dataset?.overlays?.filter((overlay) =>
          overlayIds.includes(overlay.id),
        ),
        cadastralContext: parcelEnabled ? parcels : undefined,
        periods,
        settings,
        status,
        layers: activeLayers,
        methodology:
          "Each layer is normalized to its highest neighborhood count in the selected shared period. The index is the weighted mean of these relative values, scaled to 0–100. Missing observations produce no composite score. This measures relative report volume, not safety or population-adjusted risk.",
        sources: dataset?.sources,
        neighborhoods: areas,
      },
      `atlas-montevideo-${year}.json`,
    );
    setToast("View exported with filters, values and source information.");
  }
  async function addLayer() {
    if (!file || !geo || !dataset) {
      setImportError("Choose a CSV file first.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImportError("Please use a CSV smaller than 10 MB.");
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
        "Layer added for this session. Missing CSV rows remain no data.",
      );
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Could not import that file.",
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="app-shell calm-map">
      <header className="map-header">
        <a className="map-brand" href="/" aria-label="Atlas Uruguay home">
          <svg width="32" height="32" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="17" fill="currentColor" />
            <path d="M16 43 29 16h7l13 27h-9l-7-17-8 17Z" fill="#c4e5a0" />
            <path
              d="M23 47h20"
              stroke="#c4e5a0"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </svg>
          <strong>atlas</strong>
          <span>Montevideo</span>
        </a>
        {dataset && (
          <MapSearch
            areas={areas}
            parcels={parcels}
            onArea={chooseArea}
            onParcel={findParcel}
          />
        )}
        <nav className="map-header-actions" aria-label="Map actions">
          <button
            onClick={() => openDialog("sources")}
            aria-label="Sources and methodology"
          >
            <CircleHelp size={18} />
            <span>About the data</span>
          </button>
          <button onClick={share} aria-label="Share this map">
            <Share2 size={17} />
            <span>Share</span>
          </button>
        </nav>
      </header>
      {!dataset || !geo ? (
        <main className="initial-loading">
          <div className="loading-mark">
            <Layers3 size={30} />
          </div>
          <h1>
            {loadError ? "We couldn’t load the data" : "Explore Montevideo."}
          </h1>
          <p>{loadError || "Loading the official data snapshot…"}</p>
          {loadError ? (
            <button
              className="primary-button"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
          ) : (
            <span className="loader" />
          )}
        </main>
      ) : (
        <main className="map-workspace">
          <h1 className="sr-only">Explore Montevideo’s open data</h1>
          <GeoMap
            overlays={overlayData}
            geo={geo}
            areas={areas}
            colorReports={activeLayers.length > 0}
            selected={selected}
            onSelect={chooseArea}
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
              <Layers3 size={18} /> Layers{" "}
              <span>
                {activeLayers.length +
                  overlayIds.length +
                  Number(parcelEnabled)}
              </span>
            </button>
            <span className="view-caption">
              {activeLayers.length === 1
                ? activeLayers[0].label
                : activeLayers.length
                  ? `${activeLayers.length} report layers combined`
                  : "Explore the map"}
            </span>
          </div>
          {overlayError && (
            <div className="map-notice" role="alert">
              {overlayError}
              <button onClick={() => setSidebar(true)}>Review layers</button>
            </div>
          )}
          {!periods.length && activeLayers.length > 0 && (
            <div className="map-notice" role="status">
              These report layers have no dates in common. Choose another period
              or layer.
            </div>
          )}
          {activeLayers.length === 0 &&
            !parcelEnabled &&
            !overlayIds.length && (
              <div className="map-welcome">
                <Layers3 size={24} />
                <h2>What would you like to explore?</h2>
                <p>Choose reports, places, or cadastral boundaries.</p>
                <button onClick={() => setSidebar(true)}>Choose a layer</button>
              </div>
            )}
          {current && (
            <section
              className="selection-card"
              aria-label="Selected neighborhood"
              aria-live="polite"
            >
              <div className="selection-heading">
                <span>NEIGHBORHOOD</span>
                <button
                  aria-label="Clear selected neighborhood"
                  onClick={() => setSelected(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <h2>{current.name}</h2>
              <p className="selection-period">{period}</p>
              <div className="selection-score">
                <strong>
                  {current.score === null ? "—" : Math.round(current.score)}
                </strong>
                <span>
                  relative report volume
                  <br />
                  out of 100
                </span>
              </div>
              <div className="selection-counts">
                {activeLayers.map((layer) => (
                  <div key={layer.id}>
                    <span>{layer.label}</span>
                    <b>
                      {current.counts[layer.id] == null
                        ? "No data"
                        : formatCount(current.counts[layer.id]!)}
                    </b>
                  </div>
                ))}
              </div>
              <p className="selection-note">
                Neighborhood totals, not adjusted for population. Report volume
                does not measure personal safety.
              </p>
              <button
                className="selection-export"
                onClick={() => openDialog("history")}
              >
                <Clock3 size={15} /> View report history
              </button>
            </section>
          )}
          {selectedParcel && parcels && (
            <section
              className="selection-card parcel-card"
              aria-label="Selected padrón"
              aria-live="polite"
            >
              <div className="selection-heading">
                <span>CADASTRAL PARCEL · MONTEVIDEO</span>
                <button
                  aria-label="Clear selected padrón"
                  onClick={() => setSelectedParcel(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <h2>Padrón {selectedParcel.padron}</h2>
              <div className="selection-counts">
                {selectedParcel.areatot !== undefined && (
                  <div>
                    <span>Total area</span>
                    <b>{formatCount(selectedParcel.areatot)} m²</b>
                  </div>
                )}
                {selectedParcel.areacat !== undefined && (
                  <div>
                    <span>Cadastral area (DNC)</span>
                    <b>{formatCount(selectedParcel.areacat)} m²</b>
                  </div>
                )}
                {selectedParcel.ph !== undefined && (
                  <div>
                    <span>Property regime</span>
                    <b>
                      {selectedParcel.ph === 1 ? "Horizontal (PH)" : "Common"}
                    </b>
                  </div>
                )}
                {!!selectedParcel.carpeta_ph && (
                  <div>
                    <span>PH folder</span>
                    <b>{selectedParcel.carpeta_ph}</b>
                  </div>
                )}
              </div>
              <p className="selection-note">
                {selectedParcel.multiple
                  ? "Several parcels share this number. Select one on the map for its details. "
                  : ""}
                Reference boundaries from IM. Neighborhood report counts are not
                assigned to individual properties.
              </p>
              <a
                className="selection-source"
                href={parcels.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Official cadastral source <ExternalLink size={13} />
              </a>
            </section>
          )}
          <div className="map-bottom-controls">
            <button
              className="compact-legend"
              onClick={() => openDialog("method")}
              aria-label="Explain the report-volume colors"
            >
              <span className="legend-ramp" />
              <span>
                Lower <b>Report volume</b> Higher
              </span>
              <CircleHelp size={14} />
            </button>
            <div className="compact-period">
              <label>
                <span className="sr-only">Year</span>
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
                <span className="sr-only">Month</span>
                <select
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                >
                  <option value="all">All available months</option>
                  {MONTHS.map((label, index) => {
                    const value = String(index + 1).padStart(2, "0");
                    return (
                      <option
                        key={value}
                        value={value}
                        disabled={!allYearPeriods.includes(`${year}-${value}`)}
                      >
                        {label}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown size={12} />
              </label>
              <button
                className="history-launcher"
                onClick={() => openDialog("history")}
                aria-label="Open report history"
                title="Report history"
              >
                <Clock3 size={16} />
                <span>History</span>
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
              status={status}
              outlines={outlines}
              parcels={parcels}
              parcelEnabled={parcelEnabled}
              onSetting={updateSetting}
              onOverlay={(id) =>
                setOverlayIds((ids) =>
                  ids.includes(id)
                    ? ids.filter((value) => value !== id)
                    : [...ids, id],
                )
              }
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
        <Modal title="Data sources" onClose={() => setDialog(null)}>
          <p className="modal-lead">
            Official records, aggregated by neighborhood. Every layer has a
            source and an observation period. The catalog preserves original
            issue codes and labels. Historical category changes can affect
            comparisons.
          </p>
          <div className="snapshot-date">
            Snapshot generated{" "}
            {new Date(dataset.generatedAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            . Refreshes are manual in this version.
          </div>
          {dataset.sources.map((source) => (
            <article className="source-card" key={source.id}>
              <span className="source-frequency">{source.frequency}</span>
              <h3>{source.name}</h3>
              <p>{source.description}</p>
              <dl>
                <div>
                  <dt>Observed records</dt>
                  <dd>
                    {source.observedFrom} to {source.observedThrough}
                  </dd>
                </div>
                <div>
                  <dt>Included full months</dt>
                  <dd>
                    {source.periods[0]} to {source.periods.at(-1)}
                  </dd>
                </div>
                <div>
                  <dt>Reuse</dt>
                  <dd>{source.license}</dd>
                </div>
              </dl>
              <a href={source.url} target="_blank" rel="noreferrer">
                Open official source <ExternalLink size={14} />
              </a>
              {!!source.diagnostics?.unmatchedNeighborhood && (
                <p className="source-warning">
                  {formatCount(source.diagnostics.unmatchedNeighborhood)}{" "}
                  selected crime records could not be matched to a neighborhood
                  and were excluded.
                </p>
              )}
              {!!source.diagnostics?.outsideBoundary && (
                <p className="source-warning">
                  {formatCount(source.diagnostics.outsideBoundary)} selected
                  service records outside these boundaries were excluded.
                </p>
              )}
            </article>
          ))}
          {dataset.overlays?.map((overlay) => (
            <article className="source-card" key={overlay.id}>
              <h3>{overlay.label}</h3>
              <p>{overlay.description}</p>
              <dl>
                <div>
                  <dt>Source date / snapshot</dt>
                  <dd>{overlay.observedAt}</dd>
                </div>
                <div>
                  <dt>Fetched</dt>
                  <dd>{overlay.fetchedAt.slice(0, 10)}</dd>
                </div>
                <div>
                  <dt>Map features</dt>
                  <dd>{formatCount(overlay.count)}</dd>
                </div>
              </dl>
              <a href={overlay.sourceUrl} target="_blank" rel="noreferrer">
                Official context source <ExternalLink size={14} />
              </a>
            </article>
          ))}
          {parcels && (
            <article className="source-card">
              <h3>Padrones · Montevideo</h3>
              <p>
                Official parcel geometry and public cadastral identifiers from
                IM Servicio de Catastro y Avalúo. Boundaries are tiled and
                quantized for display. They are separate from neighborhood
                report aggregates.
              </p>
              <dl>
                <div>
                  <dt>Parcel geometries</dt>
                  <dd>{formatCount(parcels.count)}</dd>
                </div>
                {parcels.sourceRevision && (
                  <div>
                    <dt>Source metadata revision</dt>
                    <dd>{parcels.sourceRevision}</dd>
                  </div>
                )}
                <div>
                  <dt>Snapshot fetched</dt>
                  <dd>{parcels.fetchedAt.slice(0, 10)}</dd>
                </div>
                <div>
                  <dt>Reuse</dt>
                  <dd>{parcels.license}</dd>
                </div>
              </dl>
              <a href={parcels.sourceUrl} target="_blank" rel="noreferrer">
                Official parcel metadata <ExternalLink size={14} />
              </a>
            </article>
          )}
          <article className="source-card">
            <h3>Neighborhood boundaries</h3>
            <p>
              {dataset.boundaries.name}. Boundaries are simplified for display.
              Crime uses the source’s neighborhood field; municipal reports are
              spatially matched to these polygons.
            </p>
            <a href={dataset.boundaries.url} target="_blank" rel="noreferrer">
              Boundary metadata <ExternalLink size={14} />
            </a>
          </article>
          <p className="fine-print">
            Independent project, not an official government service. Map:
            OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors.
            User-uploaded layers stay in this browser session.
          </p>
        </Modal>
      )}

      {dialog === "method" && (
        <Modal title="How the colors work" onClose={() => setDialog(null)}>
          <p className="modal-lead">
            The map shows relative report volume, giving each layer a comparable
            scale.
          </p>
          <div className="method-step">
            <b>01</b>
            <div>
              <h3>Use the same dates</h3>
              <p>
                Only months available in every enabled layer are included.
                Partial trailing months are excluded from the official
                snapshots. Observation dates are not a guarantee of complete
                reporting.
              </p>
            </div>
          </div>
          <div className="method-step">
            <b>02</b>
            <div>
              <h3>Normalize each layer</h3>
              <p>
                Sum each neighborhood’s records in the chosen period, then
                divide by the largest neighborhood total for that layer. The
                highest total becomes 100.
              </p>
            </div>
          </div>
          <div className="method-step">
            <b>03</b>
            <div>
              <h3>Combine with your weights</h3>
              <p>
                The index is the weighted average of those normalized values. A
                weight of 2 gives a layer twice the influence of a weight of 1.
                Missing observations remain no data.
              </p>
            </div>
          </div>
          <div className="method-callout">
            This is an exploration index, not a safety rating. Larger
            populations, visitors, access to reporting, and different reporting
            practices all affect counts. No causal conclusions are implied.
          </div>
          <p className="fine-print">
            Crime counts include attempts. Cleanliness includes service requests
            and complaints. Broader categories and their specific issues cannot
            be enabled together. The municipal status filter uses the status in
            the saved snapshot, not the status at the historical date. Separate
            reporting systems are not deduplicated across sources. Changing the
            period or active layers changes the scale.
          </p>
        </Modal>
      )}

      {dialog === "import" && (
        <Modal
          title="Import a CSV layer"
          onClose={() => {
            setDialog(null);
            setSidebar(true);
          }}
        >
          <p className="modal-lead">
            Add neighborhood-level data from a CSV. Your file stays in this
            browser session and is never uploaded.
          </p>
          <label className="form-label">
            Layer name
            <input
              maxLength={40}
              value={layerName}
              onChange={(event) => setLayerName(event.target.value)}
              placeholder="e.g. Noise complaints"
            />
          </label>
          <label className="file-input">
            <FileUp size={25} />
            <strong>{file?.name ?? "Choose a CSV file"}</strong>
            <span>neighborhood, date, value · up to 10 MB</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <pre className="csv-example">
            {"neighborhood,date,value\nCentro,2025-01,12\nCordón,2025-01,8"}
          </pre>
          <p className="fine-print">
            Use INE neighborhood names or IDs, YYYY-MM dates and nonnegative
            values. Duplicate rows are summed. Missing rows mean no data;
            include explicit zeroes for complete coverage. Imported layers use
            the same normalized-volume formula.
          </p>
          <button
            className="text-button template-link"
            onClick={() => {
              const csv = `neighborhood,date,value\n${geo?.features.map((f) => `"${f.properties.name}",${year}-01,0`).join("\n")}`;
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
            Download a 62-neighborhood template <Download size={14} />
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
            {importing ? "Reading file…" : "Add layer to map"}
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
