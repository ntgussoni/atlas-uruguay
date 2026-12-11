"use client";

import { useState } from "react";
import {
  ChevronRight,
  Download,
  Plus,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  formatCount,
  type Area,
  type Dataset,
  type Settings,
} from "@/lib/data";
import type { ParcelManifest } from "@/lib/parcels";
import Modal from "./modal";

type Props = {
  dataset: Dataset;
  settings: Settings;
  areas: Area[];
  overlayIds: string[];
  overlayError: string;
  status: "all" | "open";
  outlines: boolean;
  parcels: ParcelManifest | null;
  parcelEnabled: boolean;
  onSetting: (id: string, value: Partial<Settings[string]>) => void;
  onOverlay: (id: string) => void;
  onStatus: (value: "all" | "open") => void;
  onOutlines: () => void;
  onParcels: () => void;
  onCatalog: () => void;
  onImport: () => void;
  onExport: () => void;
  onSources: () => void;
  onClose: () => void;
};

export default function LayerPanel(props: Props) {
  const { dataset, settings, areas, overlayIds, parcels } = props;
  const [tab, setTab] = useState<"reports" | "places">("reports");
  const active = dataset.layers.filter((layer) => settings[layer.id]?.enabled);
  return (
    <Modal title="Map layers" panel onClose={props.onClose}>
      <div className="panel-tabs" role="tablist" aria-label="Layer type">
        <button
          role="tab"
          aria-selected={tab === "reports"}
          onClick={() => setTab("reports")}
        >
          Reports <span>{active.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "places"}
          onClick={() => setTab("places")}
        >
          Places & boundaries
          {overlayIds.length + Number(props.parcelEnabled) > 0 && (
            <span>{overlayIds.length + Number(props.parcelEnabled)}</span>
          )}
        </button>
      </div>
      {tab === "reports" ? (
        <div className="panel-content" role="tabpanel" aria-label="Reports">
          <p className="panel-intro">
            Choose what the neighborhood colors show.
          </p>
          <div className="active-report-list">
            {active.map((layer) => (
              <div className="active-report" key={layer.id}>
                <i style={{ background: layer.color }} />
                <div>
                  <strong>{layer.label}</strong>
                  <small>
                    {formatCount(
                      areas.reduce(
                        (sum, area) => sum + (area.counts[layer.id] ?? 0),
                        0,
                      ),
                    )}{" "}
                    {layer.unit} in view
                  </small>
                </div>
                <button
                  aria-label={`Remove ${layer.label} layer`}
                  onClick={() => props.onSetting(layer.id, { enabled: false })}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
          {!active.length && (
            <p className="panel-empty">No report layers selected.</p>
          )}
          <button className="panel-add" onClick={props.onCatalog}>
            <Plus size={17} /> Add report layers <ChevronRight size={16} />
          </button>
          <div className="quick-start">
            <h3>Quick add</h3>
            <div>
              {[
                ["full-containers", "Full containers"],
                ["waste-outside", "Waste outside"],
                ["potholes", "Potholes"],
                ["blocked-drains", "Blocked drains"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={settings[id]?.enabled ?? false}
                  onClick={() =>
                    props.onSetting(id, { enabled: !settings[id]?.enabled })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <details className="panel-advanced">
            <summary>
              <SlidersHorizontal size={15} /> Refine this view{" "}
              <ChevronRight size={15} />
            </summary>
            <label className="status-filter">
              <span>Municipal report status</span>
              <select
                aria-label="Municipal report status"
                value={props.status}
                onChange={(event) =>
                  props.onStatus(event.target.value as "all" | "open")
                }
              >
                <option value="all">All recorded reports</option>
                <option value="open">Open or in progress</option>
              </select>
              <small>Status in the saved snapshot. Crime is unaffected.</small>
            </label>
            {active.length > 1 && (
              <div className="panel-weights">
                <h3>Layer weights</h3>
                {active.map((layer) => (
                  <label key={layer.id}>
                    <span>
                      {layer.label} <b>{settings[layer.id].weight}×</b>
                    </span>
                    <input
                      aria-label={`${layer.label} weight`}
                      type="range"
                      min="0.25"
                      max="3"
                      step="0.25"
                      value={settings[layer.id].weight}
                      onChange={(event) =>
                        props.onSetting(layer.id, {
                          weight: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            )}
            <button className="panel-text-button" onClick={props.onImport}>
              <Plus size={15} /> Import a CSV layer
            </button>
            <button className="panel-text-button" onClick={props.onExport}>
              <Download size={15} /> Export the current view
            </button>
          </details>
        </div>
      ) : (
        <div
          className="panel-content"
          role="tabpanel"
          aria-label="Places and boundaries"
        >
          <p className="panel-intro">
            Add context to the map. These layers don’t change the report colors
            or follow the date filter.
          </p>
          <Toggle
            label="Padrones"
            detail={
              parcels
                ? `${formatCount(parcels.count)} parcels · Montevideo`
                : "Loading cadastral metadata…"
            }
            color="#41627b"
            checked={props.parcelEnabled}
            onClick={props.onParcels}
            disabled={!parcels}
          />
          <Toggle
            label="Neighborhood boundaries"
            color="#64716a"
            checked={props.outlines}
            onClick={props.onOutlines}
          />
          <div className="panel-rule" />
          {dataset.overlays?.map((overlay) => (
            <Toggle
              key={overlay.id}
              label={overlay.label}
              detail={`${formatCount(overlay.count)} points · ${overlay.observedAt}`}
              color={overlay.color}
              checked={overlayIds.includes(overlay.id)}
              onClick={() => props.onOverlay(overlay.id)}
            />
          ))}
          {props.overlayError && (
            <p role="alert" className="form-error">
              {props.overlayError}
            </p>
          )}
        </div>
      )}
      <div className="panel-footer">
        <button onClick={props.onSources}>Sources & dates</button>
        <button className="panel-done" onClick={props.onClose}>
          Show map
        </button>
      </div>
    </Modal>
  );
}

function Toggle({
  label,
  detail,
  color,
  checked,
  onClick,
  disabled,
}: {
  label: string;
  detail?: string;
  color: string;
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className="place-toggle"
      role="switch"
      aria-label={`${label} overlay`}
      aria-checked={checked}
      onClick={onClick}
      disabled={disabled}
    >
      <i style={{ background: color }} />
      <span>
        <strong>{label}</strong>
        {detail && <small>{detail}</small>}
      </span>
      <span className={`switch ${checked ? "checked" : ""}`}>
        <span />
      </span>
    </button>
  );
}
