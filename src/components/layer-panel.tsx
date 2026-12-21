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
import {
  pointIcon,
  reportIcon,
  type DatasetIconName,
} from "@/lib/dataset-icons";
import type { ParcelManifest } from "@/lib/parcels";
import { busStopsOverlayId, transitApiDocs } from "@/lib/transit";
import DatasetIcon from "./dataset-icon";
import Modal from "./modal";

type Props = {
  dataset: Dataset;
  settings: Settings;
  areas: Area[];
  overlayIds: string[];
  overlayError: string;
  busLines: string[];
  busLine: string;
  liveEnabled: boolean;
  liveStatus: string;
  routesEnabled: boolean;
  routesStatus: string;
  onLive: () => void;
  onRoutes: () => void;
  status: "all" | "open";
  outlines: boolean;
  parcels: ParcelManifest | null;
  parcelEnabled: boolean;
  onSetting: (id: string, value: Partial<Settings[string]>) => void;
  onOverlay: (id: string) => void;
  onBusLine: (line: string) => void;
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
  const safetyIds = new Set(["police-stations", "domestic-violence-units", "fire-stations"]);
  const safetyOverlays = dataset.overlays?.filter((overlay) => safetyIds.has(overlay.id)) ?? [];
  return (
    <Modal title="Capas del mapa" panel onClose={props.onClose}>
      <div className="panel-tabs" role="tablist" aria-label="Tipo de capa">
        <button
          role="tab"
          aria-selected={tab === "reports"}
          onClick={() => setTab("reports")}
        >
          Registros <span>{active.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "places"}
          onClick={() => setTab("places")}
        >
          Lugares y límites
          {overlayIds.length + Number(props.parcelEnabled) > 0 && (
            <span>{overlayIds.length + Number(props.parcelEnabled)}</span>
          )}
        </button>
      </div>
      {tab === "reports" ? (
        <div className="panel-content" role="tabpanel" aria-label="Registros">
          <p className="panel-intro">
            Elegí qué muestran los colores del mapa.
          </p>
          {!!safetyOverlays.length && (
            <button className="panel-add" onClick={() => setTab("places")}>
              <DatasetIcon name="shield" /> Ubicar policía y bomberos <ChevronRight size={16} />
            </button>
          )}
          <div className="active-report-list">
            {active.map((layer) => (
              <div className="active-report" key={layer.id}>
                <DatasetIcon name={reportIcon(layer)} color={layer.color} />
                <div>
                  <strong>{layer.label}</strong>
                  <small>
                    {formatCount(
                      areas.reduce(
                        (sum, area) => sum + (area.counts[layer.id] ?? 0),
                        0,
                      ),
                    )}{" "}
                    {layer.unit} en este período
                  </small>
                </div>
                <button
                  aria-label={`Quitar la capa ${layer.label}`}
                  onClick={() => props.onSetting(layer.id, { enabled: false })}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
          {!active.length && (
            <p className="panel-empty">
              No hay capas de registros seleccionadas.
            </p>
          )}
          <button className="panel-add" onClick={props.onCatalog}>
            <Plus size={17} /> Agregar capas de registros{" "}
            <ChevronRight size={16} />
          </button>
          <div className="quick-start">
            <h3>Capas frecuentes</h3>
            <div>
              {[
                ["full-containers", "Contenedores llenos"],
                ["waste-outside", "Residuos afuera"],
                ["potholes", "Baches"],
                ["blocked-drains", "Desagües obstruidos"],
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
              <SlidersHorizontal size={15} /> Ajustar la vista{" "}
              <ChevronRight size={15} />
            </summary>
            <label className="status-filter">
              <span>Estado del reclamo municipal</span>
              <select
                aria-label="Estado del reclamo municipal"
                value={props.status}
                onChange={(event) =>
                  props.onStatus(event.target.value as "all" | "open")
                }
              >
                <option value="all">Todos los reclamos</option>
                <option value="open">Abiertos o en trámite</option>
              </select>
              <small>
                Estado en la última publicación. Solo se aplica a los reclamos
                municipales.
              </small>
            </label>
            {active.length > 1 && (
              <div className="panel-weights">
                <h3>Peso de cada capa</h3>
                {active.map((layer) => (
                  <label key={layer.id}>
                    <span>
                      {layer.label} <b>{settings[layer.id].weight}×</b>
                    </span>
                    <input
                      aria-label={`Peso de ${layer.label}`}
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
              <Plus size={15} /> Importar una capa CSV
            </button>
            <button className="panel-text-button" onClick={props.onExport}>
              <Download size={15} /> Exportar esta vista
            </button>
          </details>
        </div>
      ) : (
        <div
          className="panel-content"
          role="tabpanel"
          aria-label="Lugares y límites"
        >
          <p className="panel-intro">
            Agregá lugares y límites al mapa. Estas capas son independientes de
            los colores y del período de los registros.
          </p>
          {!!safetyOverlays.length && (
            <section aria-label="Policía y bomberos">
              <h3>Policía y bomberos</h3>
              {safetyOverlays.map((overlay) => (
                <Toggle
                  key={overlay.id}
                  label={overlay.label}
                  icon={pointIcon(overlay.id) ?? "shield"}
                  detail={`${formatCount(overlay.count)} ubicaciones · ${overlay.observedAt}`}
                  color={overlay.color}
                  checked={overlayIds.includes(overlay.id)}
                  onClick={() => props.onOverlay(overlay.id)}
                />
              ))}
              <div className="panel-rule" />
            </section>
          )}
          <Toggle
            label="Padrones"
            icon="parcel"
            detail={
              parcels
                ? `${formatCount(parcels.count)} parcelas · Montevideo`
                : "Cargando datos catastrales…"
            }
            color="#41627b"
            checked={props.parcelEnabled}
            onClick={props.onParcels}
            disabled={!parcels}
          />
          <Toggle
            label="Límites barriales"
            icon="boundary"
            color="#64716a"
            checked={props.outlines}
            onClick={props.onOutlines}
          />
          <div className="panel-rule" />
          <Toggle label="Ómnibus en vivo" icon="bus" color="#087f8c"
            detail="Posiciones GPS · actualización cada 30 segundos"
            checked={props.liveEnabled} onClick={props.onLive} />
          {props.liveEnabled && <p className="panel-intro" role="status">{props.liveStatus}</p>}
          <Toggle label="Explorador STM" icon="route" color="#087f8c"
            detail="Recorridos, corredores y frecuencia de líneas"
            checked={props.routesEnabled} onClick={props.onRoutes} />
          {props.routesEnabled && <p className="panel-intro" role="status">{props.routesStatus}</p>}
          {props.liveEnabled && !props.routesEnabled && (
            <label className="panel-bus-filter">
              <span>Filtrar transporte por línea</span>
              <select value={props.busLine} onChange={(event) => props.onBusLine(event.target.value)}>
                <option value="">Todas las líneas</option>
                {props.busLines.map((line) => <option value={line} key={line}>{line}</option>)}
              </select>
            </label>
          )}
          <p className="panel-intro"><a href={transitApiDocs} target="_blank" rel="noreferrer">Fuente oficial de transporte</a></p>
          {dataset.overlays?.filter((overlay) => !safetyIds.has(overlay.id)).map((overlay) => (
            <div key={overlay.id}>
              <Toggle
                label={overlay.label}
                icon={pointIcon(overlay.id) ?? "records"}
                detail={
                  overlay.id === busStopsOverlayId
                    ? `${formatCount(overlay.count)} paradas de la red urbana STM`
                    : `${formatCount(overlay.count)} puntos · ${overlay.observedAt}`
                }
                color={overlay.color}
                checked={overlayIds.includes(overlay.id)}
                onClick={() => props.onOverlay(overlay.id)}
              />
              {overlay.id === "ev-chargers" && overlayIds.includes(overlay.id) && (
                <p className="panel-intro">
                  El mapa del MIEM es parcial e incluye puntos exclusivos para taxis.
                  Consultá la disponibilidad en tiempo real en{" "}
                  <a href="https://www.ute.com.uy/ute-mueve" target="_blank" rel="noreferrer">UTE Mueve</a>.
                </p>
              )}
              {overlay.id === busStopsOverlayId && !props.liveEnabled && !props.routesEnabled &&
                overlayIds.includes(overlay.id) && (
                  <label className="panel-bus-filter">
                    <span>Filtrar paradas por línea</span>
                    <select
                      value={props.busLine}
                      disabled={!props.busLines.length}
                      onChange={(event) => props.onBusLine(event.target.value)}
                    >
                      <option value="">
                        {props.busLines.length
                          ? "Todas las líneas"
                          : "Líneas pendientes de carga"}
                      </option>
                      {props.busLines.map((line) => (
                        <option value={line} key={line}>
                          {line}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
            </div>
          ))}
          {props.overlayError && (
            <p role="alert" className="form-error">
              {props.overlayError}
            </p>
          )}
        </div>
      )}
      <div className="panel-footer">
        <button onClick={props.onSources}>Fuentes y fechas</button>
        <button className="panel-done" onClick={props.onClose}>
          Ver mapa
        </button>
      </div>
    </Modal>
  );
}

function Toggle({
  label,
  detail,
  icon,
  color,
  checked,
  onClick,
  disabled,
}: {
  label: string;
  detail?: string;
  icon: DatasetIconName;
  color: string;
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className="place-toggle"
      role="switch"
      aria-label={`Capa de ${label}`}
      aria-checked={checked}
      onClick={onClick}
      disabled={disabled}
    >
      <DatasetIcon name={icon} color={color} />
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
