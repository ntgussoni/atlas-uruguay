"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Activity, Check, ChevronDown, ChevronRight, CircleHelp, Download, ExternalLink, FileUp, Layers3, Lightbulb, MapPin, Menu, Plus, Search, Share2, Shield, SlidersHorizontal, Trash2, X } from "lucide-react";
import { activateLayer, aggregate, defaultSettings, formatCount, importLayer, MONTHS, normalizeName, periodLabel, sharedPeriods, type Area, type ContextPoints, type Dataset, type Neighborhoods, type Settings } from "@/lib/data";
import Modal from "./modal";
import LayerCatalog from "./layer-catalog";

const GeoMap = dynamic(() => import("./geo-map"), { ssr: false, loading: () => <div className="map-loading"><span className="loader" /> Preparing the map</div> });
const ICONS: Record<string, typeof Shield> = { theft: Shield, robbery: Shield, injuries: Activity, waste: Trash2, lighting: Lightbulb };

function saveJSON(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Atlas() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [geo, setGeo] = useState<Neighborhoods | null>(null);
  const [settings, setSettings] = useState<Settings>({});
  const [year, setYear] = useState("2025");
  const [month, setMonth] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [outlines, setOutlines] = useState(true);
  const [dialog, setDialog] = useState<"sources" | "method" | "import" | "catalog" | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const [toast, setToast] = useState("");
  const [loadError, setLoadError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [layerName, setLayerName] = useState("");
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const [overlayIds, setOverlayIds] = useState<string[]>([]);
  const [overlayData, setOverlayData] = useState<ContextPoints>({ type: "FeatureCollection", features: [] });
  const [overlayError, setOverlayError] = useState("");
  const [status, setStatus] = useState<"all" | "open">("all");
  const [sortBy, setSortBy] = useState<"score" | "name">("score");

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(["/data/atlas.json", "/data/neighborhoods.geojson"].map(async (url) => {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error("The data snapshot could not be loaded.");
      return response.json();
    })).then(([rawData, rawGeometry]) => {
      const data = rawData as Dataset;
      const geometry = rawGeometry as Neighborhoods;
      const params = new URLSearchParams(window.location.search);
      let initial = defaultSettings(data.layers);
      if (params.has("layers")) {
        for (const id of Object.keys(initial)) initial[id].enabled = false;
        for (const entry of (params.get("layers") ?? "").split(",")) {
          const [id, rawWeight] = entry.split(":");
          const weight = Number(rawWeight ?? 1);
          if (Object.hasOwn(initial, id)) { initial = activateLayer(data.layers, initial, id, true); initial[id].weight = Number.isFinite(weight) ? Math.min(3, Math.max(0.25, weight)) : 1; }
        }
      }
      const years = [...new Set(data.layers.flatMap((layer) => layer.periods.map((p) => p.slice(0, 4))))].sort();
      const requestedYear = params.get("year") ?? "2025";
      setYear(years.includes(requestedYear) ? requestedYear : years.at(-1) ?? "2025");
      const requestedMonth = params.get("month") ?? "all";
      setMonth(/^(all|0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : "all");
      const area = params.get("area");
      if (geometry.features.some((feature) => feature.properties.id === area)) setSelected(area);
      setOverlayIds((params.get("overlays") ?? "").split(",").filter((id) => data.overlays?.some((overlay) => overlay.id === id)));
      setStatus(params.get("status") === "open" ? "open" : "all");
      setSettings(initial); setDataset(data); setGeo(geometry);
    }).catch((error) => { if (error.name !== "AbortError") setLoadError(error.message); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!dataset) return;
    const params = new URLSearchParams();
    params.set("year", year);
    if (month !== "all") params.set("month", month);
    if (status !== "all") params.set("status", status);
    params.set("layers", dataset.layers.filter((l) => settings[l.id]?.enabled && l.sourceId !== "local").map((l) => `${l.id}:${settings[l.id].weight}`).join(","));
    if (selected) params.set("area", selected);
    if (overlayIds.length) params.set("overlays", overlayIds.join(","));
    window.history.replaceState(null, "", `?${params}`);
  }, [dataset, settings, year, month, selected, status, overlayIds]);

  useEffect(() => {
    const controller = new AbortController();
    const overlays = dataset?.overlays?.filter((overlay) => overlayIds.includes(overlay.id)) ?? [];
    setOverlayError("");
    if (!overlays.length) { setOverlayData({ type: "FeatureCollection", features: [] }); return () => controller.abort(); }
    Promise.all(overlays.map(async (overlay) => {
      const response = await fetch(overlay.url, { signal: controller.signal });
      if (!response.ok) throw new Error("A context overlay could not be loaded.");
      return response.json() as Promise<ContextPoints>;
    })).then((collections) => setOverlayData({ type: "FeatureCollection", features: collections.flatMap((collection) => collection.features) })).catch((error) => { if (error.name !== "AbortError") { setOverlayError(error.message); setOverlayData({ type: "FeatureCollection", features: [] }); } });
    return () => controller.abort();
  }, [dataset, overlayIds]);

  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(""), 4500); return () => clearTimeout(timer); } }, [toast]);

  const activeLayers = useMemo(() => dataset?.layers.filter((layer) => settings[layer.id]?.enabled) ?? [], [dataset, settings]);
  const periods = useMemo(() => sharedPeriods(dataset?.layers ?? [], settings, year, month), [dataset, settings, year, month]);
  const areas = useMemo(() => dataset && geo ? aggregate(dataset, geo, settings, periods, status) : [], [dataset, geo, settings, periods, status]);
  const ranked = useMemo(() => [...areas].filter((area) => normalizeName(area.name).includes(normalizeName(query))).sort((a, b) => sortBy === "name" ? a.name.localeCompare(b.name) : (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name)), [areas, query, sortBy]);
  const current = areas.find((area) => area.id === selected);
  const mappedCount = areas.filter((area) => area.score !== null).length;
  const total = areas.reduce((sum, area) => sum + area.total, 0);
  const years = [...new Set(dataset?.layers.flatMap((layer) => layer.periods.map((p) => p.slice(0, 4))))].sort().reverse();
  const allYearPeriods = sharedPeriods(dataset?.layers ?? [], settings, year);
  const period = periodLabel(periods, year);

  function chooseArea(id: string) { setSelected(id); setSidebar(false); }
  function updateSetting(id: string, value: Partial<Settings[string]>) { setSettings((state) => { const next = value.enabled === undefined ? state : activateLayer(dataset?.layers ?? [], state, id, value.enabled); return { ...next, [id]: { ...next[id], ...value } }; }); }
  async function share() {
    if (activeLayers.some((layer) => layer.sourceId === "local")) { setToast("Uploaded layers are local. Export this view to include your data."); return; }
    try { await navigator.clipboard.writeText(window.location.href); setToast("Link copied. Your layers, weights and period are included."); }
    catch { setToast("Copy the address from your browser to share this view."); }
  }
  function exportView() {
    saveJSON({ title: "Atlas Uruguay · neighborhood view", exportedAt: new Date().toISOString(), snapshotAt: dataset?.generatedAt, geography: dataset?.geography, overlays: dataset?.overlays?.filter((overlay) => overlayIds.includes(overlay.id)), periods, settings, status, layers: activeLayers, methodology: "Each layer is normalized to its highest neighborhood count in the selected shared period. The index is the weighted mean of these relative values, scaled to 0–100. Missing observations produce no composite score. This measures relative report volume, not safety or population-adjusted risk.", sources: dataset?.sources, neighborhoods: areas }, `atlas-montevideo-${year}.json`);
    setToast("View exported with filters, values and source information.");
  }
  async function addLayer() {
    if (!file || !geo || !dataset) { setImportError("Choose a CSV file first."); return; }
    if (file.size > 10 * 1024 * 1024) { setImportError("Please use a CSV smaller than 10 MB."); return; }
    setImporting(true); setImportError("");
    try {
      const id = `custom-${Date.now()}`;
      const imported = importLayer(await file.text(), layerName, geo, id);
      setDataset({ ...dataset, layers: [...dataset.layers, imported.layer], values: { ...dataset.values, [id]: imported.values } });
      setSettings((state) => ({ ...state, [id]: { enabled: true, weight: 1 } }));
      setMonth("all"); setDialog(null); setFile(null); setLayerName("");
      setToast("Layer added for this session. Missing CSV rows remain no data.");
    } catch (error) { setImportError(error instanceof Error ? error.message : "Could not import that file."); }
    finally { setImporting(false); }
  }

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="/" aria-label="Atlas Uruguay home"><svg width="35" height="35" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="17" fill="currentColor" /><path d="M16 43 29 16h7l13 27h-9l-7-17-8 17Z" fill="#c4e5a0" /><path d="M23 47h20" stroke="#c4e5a0" strokeWidth="4" strokeLinecap="round" /></svg><span>atlas<span className="brand-country">URUGUAY</span></span></a>
      <nav className="primary-nav" aria-label="Main navigation"><button className="nav-active" onClick={() => setDialog(null)}>Explore map</button><button onClick={() => setDialog("sources")}>Data sources <span>{dataset?.sources.length ?? 2}</span></button></nav>
      <div className="header-actions"><span className="pilot"><MapPin size={14} /> Montevideo pilot</span><button className="share-button" onClick={share}><Share2 size={15} /><span>Share view</span></button></div>
    </header>

    {!dataset || !geo ? <main className="initial-loading"><div className="loading-mark"><Layers3 size={30} /></div><h1>{loadError ? "We couldn’t load the data" : "A different view of your city."}</h1><p>{loadError || "Loading official neighborhood data and source information…"}</p>{loadError ? <button className="primary-button" onClick={() => window.location.reload()}>Try again</button> : <span className="loader" />}</main> : <main className="workspace">
      <button className="mobile-layer-button" onClick={() => setSidebar(!sidebar)}><Menu size={18} /> Layers & neighborhoods</button>
      {sidebar && <button className="sidebar-scrim" aria-label="Close layers" onClick={() => setSidebar(false)} />}
      <aside className={`sidebar ${sidebar ? "is-open" : ""}`} aria-label="Map layers and neighborhoods">
        <button className="mobile-sidebar-close" aria-label="Close map layers" onClick={() => setSidebar(false)}><X size={19} /></button>
        <div className="sidebar-intro"><div className="eyebrow">PUBLIC DATA. SHARED PERSPECTIVE.</div><h1>See the city<br />in a different light.</h1><p>Bring open data together.<br />Find the patterns worth exploring.</p></div>
        <div className="layer-heading"><h2><Layers3 size={16} /> Data layers <span>{activeLayers.length}</span></h2><button className="text-button" onClick={() => setSettings(defaultSettings(dataset.layers))}>Reset</button></div>
        <div className="layer-list">
          {activeLayers.map((layer) => {
            const Icon = ICONS[layer.id] ?? Layers3;
            const setting = settings[layer.id] ?? { enabled: false, weight: 1 };
            const layerTotal = areas.reduce((sum, area) => sum + (area.counts[layer.id] ?? 0), 0);
            return <article className={`layer-card ${setting.enabled ? "enabled" : ""}`} key={layer.id} style={{ "--layer-color": layer.color } as CSSProperties}>
              <button className="layer-toggle" role="switch" aria-checked={setting.enabled} aria-label={`${layer.label} layer`} onClick={() => updateSetting(layer.id, { enabled: !setting.enabled })}>
                <span className="layer-icon"><Icon size={18} strokeWidth={1.7} /></span><span className="layer-text"><strong>{layer.label}</strong><small>{layer.subtitle}</small></span><span className={`switch ${setting.enabled ? "checked" : ""}`}><span /></span>
              </button>
              {setting.enabled && <div className="weight-row"><label htmlFor={`weight-${layer.id}`}>Weight <b>{setting.weight}×</b></label><input id={`weight-${layer.id}`} aria-label={`${layer.label} weight`} type="range" min="0.25" max="3" step="0.25" value={setting.weight} onChange={(event) => updateSetting(layer.id, { weight: Number(event.target.value) })} /><span className="layer-count">{periods.length ? formatCount(layerTotal) : "—"}</span></div>}
            </article>;
          })}
        </div>
        <button className="browse-layers" onClick={() => setDialog("catalog")}><Layers3 size={17} /> Browse {dataset.layers.length} data layers <Plus size={16} /></button>
        <div className="quick-layers">{[["full-containers", "Full containers"], ["waste-outside", "Waste outside"], ["potholes", "Potholes"], ["blocked-drains", "Blocked drains"]].filter(([id]) => dataset.layers.some((layer) => layer.id === id)).map(([id, label]) => <button key={id} aria-pressed={settings[id]?.enabled ?? false} onClick={() => updateSetting(id, { enabled: !settings[id]?.enabled })}>{label}</button>)}</div>
        <label className="status-filter"><span>Municipal report status</span><select aria-label="Municipal report status" value={status} onChange={(event) => setStatus(event.target.value as "all" | "open")}><option value="all">All recorded reports</option><option value="open">Open or in progress</option></select><small>Status in the saved SUR snapshot; crime is unaffected.</small></label>
        {!!dataset.overlays?.length && <div className="context-section"><h2>Map context <span>Current snapshots</span></h2><p>Markers do not affect the heatmap index or follow its date filter.</p>{dataset.overlays.map((overlay) => <button key={overlay.id} className="context-toggle" role="switch" aria-checked={overlayIds.includes(overlay.id)} aria-label={`${overlay.label} overlay`} onClick={() => setOverlayIds((ids) => ids.includes(overlay.id) ? ids.filter((id) => id !== overlay.id) : [...ids, overlay.id])}><i style={{ background: overlay.color }} /><span><strong>{overlay.label}</strong><small>{formatCount(overlay.count)} points · {overlay.observedAt}</small></span><span className={`switch ${overlayIds.includes(overlay.id) ? "checked" : ""}`}><span /></span></button>)}{overlayError && <p role="alert" className="form-error">{overlayError}</p>}</div>}
        <button className="add-layer" onClick={() => { setImportError(""); setDialog("import"); }}><Plus size={16} /> Add your own layer <FileUp size={15} /></button>
        <div className="sidebar-note"><SlidersHorizontal size={15} /><span>Adjust weights to explore different perspectives. <button onClick={() => setDialog("method")}>How it works</button></span></div>
        <div className="neighborhood-section">
          <div className="neighborhood-heading"><h2>Neighborhoods <span>{ranked.length}</span></h2><button className="text-button" aria-label="Change neighborhood sorting" onClick={() => setSortBy(sortBy === "score" ? "name" : "score")}>{sortBy === "score" ? "By intensity" : "A–Z"}<ChevronDown size={12} /></button></div>
          <label className="search-box"><Search size={16} /><input placeholder="Find a neighborhood…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search neighborhoods" />{query && <button aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}</label>
          <div className="neighborhood-list">
            {ranked.map((area) => <button key={area.id} className={`neighborhood-row ${area.id === selected ? "selected" : ""}`} onClick={() => chooseArea(area.id)}><span className="area-dot" style={{ background: intensityColor(area.score) }} /><span>{area.name}</span><b>{area.score === null ? "—" : Math.round(area.score)}</b><ChevronRight size={13} /></button>)}
            {!ranked.length && <p className="empty-search">No matching neighborhoods.</p>}
          </div>
        </div>
        <div className="sidebar-footer"><span className="open-data-mark"><span /> Open data, open possibilities.</span><button onClick={() => setDialog("sources")}>Sources & attribution</button></div>
      </aside>

      <section className="map-section" aria-label="Neighborhood heatmap">
        <GeoMap overlays={overlayData} geo={geo} areas={areas} selected={selected} onSelect={chooseArea} outlines={outlines} />
        <div className="map-toolbar"><div className="map-location"><span className="eyebrow">EXPLORE THE EVERYDAY</span><strong>Montevideo <span>UY</span></strong></div><div className="period-controls"><label><span className="sr-only">Year</span><select value={year} onChange={(event) => { setYear(event.target.value); setMonth("all"); }}>{years.map((value) => <option key={value}>{value}</option>)}</select><ChevronDown size={13} /></label><label><span className="sr-only">Month</span><select value={month} onChange={(event) => setMonth(event.target.value)}><option value="all">All available months</option>{MONTHS.map((label, index) => { const value = String(index + 1).padStart(2, "0"); return <option key={value} value={value} disabled={!allYearPeriods.includes(`${year}-${value}`)}>{label}</option>; })}</select><ChevronDown size={13} /></label></div></div>
        <div className="view-bar"><span><span className="live-dot" /> Official data snapshot</span><span className="view-divider" /><span>{period}</span><button onClick={() => setDialog("sources")} aria-label="View data coverage"><CircleHelp size={14} /></button></div>
        <button className={`outline-control ${outlines ? "active" : ""}`} onClick={() => setOutlines(!outlines)} aria-pressed={outlines}><Layers3 size={15} /> Boundaries</button>
        {!activeLayers.length || !periods.length ? <div className="empty-map"><Layers3 size={25} /><h2>{!activeLayers.length ? "Choose a layer to explore" : "No dates in common"}</h2><p>{!activeLayers.length ? "Turn on one or more data layers in the sidebar." : "Try another year, month, or combination of layers."}</p></div> : null}
        <div className="legend-card"><div className="legend-top"><strong>Relative report intensity</strong><button aria-label="How the index is calculated" onClick={() => setDialog("method")}><CircleHelp size={15} /></button></div><div className="legend-gradient" /><div className="legend-labels"><span>Lower</span><span>Higher</span></div><div className="legend-foot"><span className="no-data-swatch" /> No data<span>Index 0–100</span></div><p>Neighborhood totals · not population-adjusted</p></div>
        <div className="insight-card" aria-live="polite">
          {current ? <><div className="insight-eyebrow"><span>NEIGHBORHOOD DETAIL</span><button className="icon-button" aria-label="Clear selected neighborhood" onClick={() => setSelected(null)}><X size={16} /></button></div><h2>{current.name}</h2><p className="insight-period">{period}</p><div className="detail-index"><strong>{current.score === null ? "—" : Math.round(current.score)}</strong><span>relative intensity<br /><b>out of 100</b></span></div><div className="detail-counts">{activeLayers.map((layer) => <div key={layer.id}><span><i style={{ background: layer.color }} />{layer.label}</span><b>{current.counts[layer.id] == null ? "No data" : formatCount(current.counts[layer.id]!)}</b></div>)}</div><p className="detail-note">{current.score === null ? "A composite index needs observations for every enabled layer and shared month." : "Compared with other neighborhoods for this period. Report volume does not measure personal safety."}</p></> : <><div className="insight-eyebrow"><span>YOUR CURRENT VIEW</span><span className="insight-symbol"><Activity size={17} /></span></div><h2>A city. Many perspectives.</h2><p className="overview-copy">Combine layers to see where reported issues overlap.</p><div className="overview-stats"><div><strong>{mappedCount}<span>/62</span></strong><span>neighborhoods mapped</span></div><div><strong>{activeLayers.length}</strong><span>active layers</span></div></div><div className="overview-total"><span>{activeLayers.some((layer) => layer.sourceId === "local") ? "Combined units in view" : "Reported records in view"}</span><strong>{formatCount(total)}</strong></div><p className="detail-note"><MapPin size={13} /> Select a neighborhood to explore its data.</p></>}
          <button className="export-button" onClick={exportView}><Download size={15} /> Export this view</button>
        </div>
        <div className="map-bottom-label">Independent civic project · Montevideo pilot</div>
      </section>
    </main>}

    {dialog === "catalog" && dataset && <LayerCatalog layers={dataset.layers} settings={settings} onToggle={(id, enabled) => updateSetting(id, { enabled })} onClose={() => setDialog(null)} />}
    {dialog === "sources" && dataset && <Modal title="Data you can trace." onClose={() => setDialog(null)}><p className="modal-lead">Official records, aggregated by neighborhood. Every layer has a source and an observation period. The catalog preserves original issue codes and labels. Historical category changes can affect comparisons.</p><div className="snapshot-date">Snapshot generated {new Date(dataset.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. Refreshes are manual in this version.</div>{dataset.sources.map((source) => <article className="source-card" key={source.id}><span className="source-frequency">{source.frequency}</span><h3>{source.name}</h3><p>{source.description}</p><dl><div><dt>Observed records</dt><dd>{source.observedFrom} to {source.observedThrough}</dd></div><div><dt>Included full months</dt><dd>{source.periods[0]} to {source.periods.at(-1)}</dd></div><div><dt>Reuse</dt><dd>{source.license}</dd></div></dl><a href={source.url} target="_blank" rel="noreferrer">Open official source <ExternalLink size={14} /></a>{!!source.diagnostics?.unmatchedNeighborhood && <p className="source-warning">{formatCount(source.diagnostics.unmatchedNeighborhood)} selected crime records could not be matched to a neighborhood and were excluded.</p>}{!!source.diagnostics?.outsideBoundary && <p className="source-warning">{formatCount(source.diagnostics.outsideBoundary)} selected service records outside these boundaries were excluded.</p>}</article>)}{dataset.overlays?.map((overlay) => <article className="source-card" key={overlay.id}><h3>{overlay.label}</h3><p>{overlay.description}</p><dl><div><dt>Source date / snapshot</dt><dd>{overlay.observedAt}</dd></div><div><dt>Fetched</dt><dd>{overlay.fetchedAt.slice(0, 10)}</dd></div><div><dt>Map features</dt><dd>{formatCount(overlay.count)}</dd></div></dl><a href={overlay.sourceUrl} target="_blank" rel="noreferrer">Official context source <ExternalLink size={14} /></a></article>)}<article className="source-card"><h3>Neighborhood boundaries</h3><p>{dataset.boundaries.name}. Boundaries are simplified for display. Crime uses the source’s neighborhood field; municipal reports are spatially matched to these polygons.</p><a href={dataset.boundaries.url} target="_blank" rel="noreferrer">Boundary metadata <ExternalLink size={14} /></a></article><p className="fine-print">Independent project, not an official government service. Map: OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors. User-uploaded layers stay in this browser session.</p></Modal>}

    {dialog === "method" && <Modal title="A transparent starting point." onClose={() => setDialog(null)}><p className="modal-lead">The map shows relative report volume, giving each layer a comparable scale.</p><div className="method-step"><b>01</b><div><h3>Use the same dates</h3><p>Only months available in every enabled layer are included. Partial trailing months are excluded from the official snapshots. Observation dates are not a guarantee of complete reporting.</p></div></div><div className="method-step"><b>02</b><div><h3>Normalize each layer</h3><p>Sum each neighborhood’s records in the chosen period, then divide by the largest neighborhood total for that layer. The highest total becomes 100.</p></div></div><div className="method-step"><b>03</b><div><h3>Combine with your weights</h3><p>The index is the weighted average of those normalized values. A weight of 2 gives a layer twice the influence of a weight of 1. Missing observations remain no data.</p></div></div><div className="method-callout">This is an exploration index, not a safety rating. Larger populations, visitors, access to reporting, and different reporting practices all affect counts. No causal conclusions are implied.</div><p className="fine-print">Crime counts include attempts. Cleanliness includes service requests and complaints. Broader categories and their specific issues cannot be enabled together. The municipal status filter uses the status in the saved snapshot, not the status at the historical date. Separate reporting systems are not deduplicated across sources. Changing the period or active layers changes the scale.</p></Modal>}

    {dialog === "import" && <Modal title="Bring another perspective." onClose={() => setDialog(null)}><p className="modal-lead">Add neighborhood-level data from a CSV. Your file stays in this browser session and is never uploaded.</p><label className="form-label">Layer name<input maxLength={40} value={layerName} onChange={(event) => setLayerName(event.target.value)} placeholder="e.g. Noise complaints" /></label><label className="file-input"><FileUp size={25} /><strong>{file?.name ?? "Choose a CSV file"}</strong><span>neighborhood, date, value · up to 10 MB</span><input type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label><pre className="csv-example">{"neighborhood,date,value\nCentro,2025-01,12\nCordón,2025-01,8"}</pre><p className="fine-print">Use INE neighborhood names or IDs, YYYY-MM dates and nonnegative values. Duplicate rows are summed. Missing rows mean no data; include explicit zeroes for complete coverage. Imported layers use the same normalized-volume formula.</p><button className="text-button template-link" onClick={() => { const csv = `neighborhood,date,value\n${geo?.features.map((f) => `"${f.properties.name}",${year}-01,0`).join("\n")}`; const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); const a = document.createElement("a"); a.href = url; a.download = "atlas-layer-template.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }}>Download a 62-neighborhood template <Download size={14} /></button>{importError && <p role="alert" className="form-error">{importError}</p>}<button className="primary-button" onClick={addLayer} disabled={importing}>{importing ? "Reading file…" : "Add layer to map"}<Plus size={16} /></button></Modal>}
    {toast && <div className="toast" role="status"><Check size={17} />{toast}</div>}
  </div>;
}

function intensityColor(score: Area["score"]) {
  if (score === null) return "#c5cdd1";
  return score >= 80 ? "#b54b4c" : score >= 60 ? "#df7f58" : score >= 40 ? "#e4ad69" : score >= 20 ? "#d8cb7c" : "#b9cc9d";
}
