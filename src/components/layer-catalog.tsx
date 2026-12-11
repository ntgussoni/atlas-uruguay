"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import {
  formatCount,
  normalizeName,
  type Layer,
  type Settings,
} from "@/lib/data";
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
  const [category, setCategory] = useState("All categories");
  const categories = [
    ...new Set(layers.map((layer) => layer.category ?? "Your uploads")),
  ].sort();
  const visible = useMemo(
    () =>
      layers.filter(
        (layer) =>
          (category === "All categories" ||
            (layer.category ?? "Your uploads") === category) &&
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
    <Modal title="Add report layers" onClose={onClose}>
      <p className="modal-lead">
        Search {layers.length} report layers in English or Spanish.
      </p>
      <div className="catalog-tools">
        <label className="search-box">
          <Search size={16} />
          <input
            autoFocus
            aria-label="Search data layers"
            placeholder="Full containers, bache, drain…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="catalog-select">
          <span className="sr-only">Layer category</span>
          <select
            aria-label="Layer category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option>All categories</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
      </div>
      <details className="catalog-help">
        <summary>How categories and specific issues combine</summary>
        <p>
          Category totals include their detailed issues. Selecting a detail
          replaces its total, so the same records aren’t counted twice. Dates
          and counts below refer to the imported history.
        </p>
      </details>
      <div className="catalog-results" aria-live="polite">
        {visible.length} matching layers
      </div>
      {categories
        .filter((name) =>
          visible.some((layer) => (layer.category ?? "Your uploads") === name),
        )
        .map((name) => (
          <details
            className="catalog-group"
            key={`${name}-${category}-${Boolean(query)}`}
            open={
              Boolean(query) ||
              category !== "All categories" ||
              name === "Waste & containers"
            }
          >
            <summary>
              <span>{name}</span>
              <b>
                {
                  visible.filter(
                    (layer) => (layer.category ?? "Your uploads") === name,
                  ).length
                }
              </b>
              <ChevronDown size={15} />
            </summary>
            <div>
              {visible
                .filter((layer) => (layer.category ?? "Your uploads") === name)
                .map((layer) => (
                  <button
                    key={layer.id}
                    className={`catalog-row ${settings[layer.id]?.enabled ? "active" : ""}`}
                    role="switch"
                    aria-checked={settings[layer.id]?.enabled ?? false}
                    aria-label={`${layer.label} catalog layer`}
                    onClick={() =>
                      onToggle(layer.id, !settings[layer.id]?.enabled)
                    }
                  >
                    <span className="catalog-checkbox">
                      {settings[layer.id]?.enabled && <Check size={14} />}
                    </span>
                    <span className="catalog-label">
                      <strong>{layer.label}</strong>
                      {layer.subtitle !== layer.label && (
                        <span>{layer.subtitle}</span>
                      )}
                      <small>
                        {layer.scope === "summary"
                          ? "Category total · "
                          : "Specific issue · "}
                        {layer.periods[0]}–{layer.periods.at(-1)}
                        {layer.snapshotTotal !== undefined &&
                          ` · ${formatCount(layer.snapshotTotal)} records`}
                      </small>
                    </span>
                  </button>
                ))}
            </div>
          </details>
        ))}
      {!visible.length && (
        <p className="empty-search">
          No matching layers. Try another term or category.
        </p>
      )}
      <div className="catalog-done">
        <button onClick={onClose}>
          Done · {layers.filter((layer) => settings[layer.id]?.enabled).length}{" "}
          selected
        </button>
      </div>
    </Modal>
  );
}
