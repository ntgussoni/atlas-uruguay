"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Loader2, Search, X } from "lucide-react";
import { normalizeName, type Area } from "@/lib/data";
import {
  parcelNumber,
  type ParcelLookup,
  type ParcelManifest,
  type ParcelTarget,
} from "@/lib/parcels";

export default function MapSearch({
  areas,
  parcels,
  onArea,
  onParcel,
}: {
  areas: Area[];
  parcels: ParcelManifest | null;
  onArea: (id: string) => void;
  onParcel: (target: ParcelTarget) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const padron = parcelNumber(query);
  const matches = areas
    .filter((area) => normalizeName(area.name).includes(normalizeName(query)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cache = useRef(new Map<string, ParcelLookup>());

  async function findParcel() {
    if (!padron || !parcels) return;
    const request = ++sequence.current;
    setBusy(true);
    setError("");
    try {
      const prefix = padron.slice(0, 2);
      let shard = cache.current.get(prefix);
      if (!shard && parcels.prefixes.includes(prefix)) {
        const response = await fetch(`${parcels.lookupBase}${prefix}.json`);
        if (!response.ok)
          throw new Error(
            "La búsqueda de padrones no está disponible. Probá de nuevo.",
          );
        shard = (await response.json()) as ParcelLookup;
        cache.current.set(prefix, shard);
      }
      if (request !== sequence.current) return;
      const match = shard?.[padron];
      if (!match) {
        setError("No encontramos ese padrón en los datos de Montevideo.");
        return;
      }
      const [bounds, details] = match;
      const [areatot, areacat, ph, carpetaPh] = details ?? [];
      onParcel({
        bounds,
        selection: {
          padron,
          areatot: areatot ?? undefined,
          areacat: areacat ?? undefined,
          ph: ph ?? undefined,
          carpeta_ph: carpetaPh ?? undefined,
          multiple: details === null,
        },
      });
      setOpen(false);
      setQuery("");
    } catch (reason) {
      if (request === sequence.current)
        setError(
          reason instanceof Error
            ? reason.message
            : "No se pudo buscar el padrón.",
        );
    } finally {
      if (request === sequence.current) setBusy(false);
    }
  }

  return (
    <div
      className="place-search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOpen(false);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (padron) void findParcel();
          else if (matches[0]) {
            onArea(matches[0].id);
            setQuery("");
            setOpen(false);
          }
        }}
      >
        <Search size={18} aria-hidden="true" />
        <input
          aria-label="Buscar barrio o número de padrón"
          aria-controls={open ? "place-results" : undefined}
          autoComplete="off"
          placeholder="Barrio o número de padrón"
          value={query}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              event.currentTarget.blur();
            }
          }}
          onChange={(event) => {
            sequence.current++;
            setBusy(false);
            setQuery(event.target.value);
            setError("");
            setOpen(true);
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Borrar búsqueda"
            onClick={() => {
              sequence.current++;
              setQuery("");
              setError("");
              setBusy(false);
            }}
          >
            <X size={16} />
          </button>
        )}
      </form>
      {open && (
        <div className="place-results" id="place-results">
          <span className="result-caption">
            {padron ? "MONTEVIDEO · PARCELAS CATASTRALES" : "BARRIOS"}
          </span>
          {padron ? (
            <button
              className="place-result"
              disabled={busy || !parcels}
              onClick={() => void findParcel()}
            >
              <span>Padrón {padron}</span>
              {busy ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <ArrowUpRight size={16} />
              )}
            </button>
          ) : (
            matches.map((area) => (
              <button
                className="place-result"
                key={area.id}
                onClick={() => {
                  onArea(area.id);
                  setQuery("");
                  setOpen(false);
                }}
              >
                <span>{area.name}</span>
                <ArrowUpRight size={16} />
              </button>
            ))
          )}
          {!padron && !matches.length && (
            <p>
              No encontramos ese barrio. Probá con otro nombre o número de
              padrón.
            </p>
          )}
          {error && <p role="status">{error}</p>}
        </div>
      )}
    </div>
  );
}
