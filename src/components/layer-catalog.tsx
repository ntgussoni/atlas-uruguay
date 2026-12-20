"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import {
  formatCount,
  normalizeName,
  type Layer,
  type Settings,
} from "@/lib/data";
import { reportIcon } from "@/lib/dataset-icons";
import DatasetIcon from "./dataset-icon";
import Modal from "./modal";

export default function LayerCatalog({
  layers,
  settings,
  onToggle,
  onClose,
}: {
  layers: Layer[];
  settings: Settings;
  onToggle: (id: string, enabled: boolean) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todas las categorías");
  const categories = [
    ...new Set(layers.map((layer) => layer.category ?? "Capas importadas")),
  ].sort();
  const visible = useMemo(
    () =>
      layers.filter(
        (layer) =>
          (category === "Todas las categorías" ||
            (layer.category ?? "Capas importadas") === category) &&
          normalizeName(
            [
              layer.label,
              layer.subtitle,
              layer.category,
              ...Object.values(layer.filters ?? {}),
            ].join(" "),
          ).includes(normalizeName(query)),
      ),
    [layers, category, query],
  );
  return (
    <Modal
      title="Agregar capas de registros"
      onClose={onClose}
      footer={
        <button className="catalog-done" onClick={onClose}>
          Listo · {layers.filter((layer) => settings[layer.id]?.enabled).length}{" "}
          seleccionadas
        </button>
      }
    >
      <p className="modal-lead">
        Buscá entre {layers.length} capas de denuncias y reclamos.
      </p>
      <div className="catalog-tools">
        <label className="search-box">
          <Search size={16} />
          <input
            autoFocus
            aria-label="Buscar capas"
            placeholder="Contenedores, baches, hurto…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="catalog-select">
          <span className="sr-only">Categoría</span>
          <select
            aria-label="Categoría"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option>Todas las categorías</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
      </div>
      <details className="catalog-help">
        <summary>
          Cómo se combinan los totales y los problemas específicos
        </summary>
        <p>
          Si elegís un problema específico, se desactiva el total de su
          categoría para evitar contar los mismos registros dos veces. Las
          fechas y cifras corresponden al histórico disponible.
        </p>
      </details>
      <div className="catalog-results" aria-live="polite">
        {visible.length} capas encontradas
      </div>
      {categories
        .filter((name) =>
          visible.some(
            (layer) => (layer.category ?? "Capas importadas") === name,
          ),
        )
        .map((name) => (
          <details
            className="catalog-group"
            key={`${name}-${category}-${Boolean(query)}`}
            open={
              Boolean(query) ||
              category !== "Todas las categorías" ||
              name === "Residuos y contenedores"
            }
          >
            <summary>
              <span>{name}</span>
              <b>
                {
                  visible.filter(
                    (layer) => (layer.category ?? "Capas importadas") === name,
                  ).length
                }
              </b>
              <ChevronDown size={15} />
            </summary>
            <div>
              {visible
                .filter(
                  (layer) => (layer.category ?? "Capas importadas") === name,
                )
                .map((layer) => (
                  <button
                    key={layer.id}
                    className={`catalog-row ${settings[layer.id]?.enabled ? "active" : ""}`}
                    role="switch"
                    aria-checked={settings[layer.id]?.enabled ?? false}
                    aria-label={`Capa ${layer.label}`}
                    onClick={() =>
                      onToggle(layer.id, !settings[layer.id]?.enabled)
                    }
                  >
                    <span className="catalog-checkbox">
                      {settings[layer.id]?.enabled && <Check size={14} />}
                    </span>
                    <span className="catalog-label">
                      <strong>
                        <DatasetIcon name={reportIcon(layer)} /> {layer.label}
                      </strong>
                      {layer.subtitle !== layer.label && (
                        <span>{layer.subtitle}</span>
                      )}
                      <small>
                        {layer.scope === "summary"
                          ? "Total de la categoría · "
                          : "Problema específico · "}
                        {layer.periods[0]}–{layer.periods.at(-1)}
                        {layer.snapshotTotal !== undefined &&
                          ` · ${formatCount(layer.snapshotTotal)} registros`}
                      </small>
                    </span>
                  </button>
                ))}
            </div>
          </details>
        ))}
      {!visible.length && (
        <p className="empty-search">
          No encontramos capas. Probá con otro término o categoría.
        </p>
      )}
    </Modal>
  );
}
