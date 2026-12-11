"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUpRight, Loader2, Search, X } from "lucide-react";
import { normalizeName, type Area } from "@/lib/data";
import {
  parcelNumber,
  type ParcelLookup,
  type ParcelManifest,
  type ParcelTarget,
} from "@/lib/parcels";
import type { BusStop } from "@/lib/transit";

export default function MapSearch({
  areas,
  parcels,
  stops,
  onArea,
  onParcel,
  onStop,
}: {
  areas: Area[];
  parcels: ParcelManifest | null;
  stops?: BusStop[];
  onArea: (id: string) => void;
  onParcel: (target: ParcelTarget) => void;
  onStop: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const padron = parcelNumber(query);
  const search = normalizeName(query);
  const stopSearch = search.replace(/^PARADA /, "");
  const stopWords = stopSearch.split(" ");
  const matches = areas
    .filter((area) => normalizeName(area.name).includes(search))
    .sort((a, b) => a.name.localeCompare(b.name));
  const stopIndex = useMemo(
    () =>
      stops?.map(({ properties }) => ({
        id: properties.stopId,
        title: properties.title,
        searchable: normalizeName(properties.title),
      })) ?? [],
    [stops],
  );
  const stopMatches = /^\d+$/.test(stopSearch)
    ? stopIndex.filter((stop) => stop.id === stopSearch)
    : stopSearch.length >= 3
      ? stopIndex
          .filter((stop) =>
            stopWords.every((word) => stop.searchable.includes(word)),
          )
          .slice(0, 8)
      : [];
  const cache = useRef(new Map<string, ParcelLookup>());

  function chooseStop(id: string) {
    onStop(id);
    setOpen(false);
    setQuery("");
  }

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
          } else if (stopMatches[0]) chooseStop(stopMatches[0].id);
        }}
      >
        <Search size={18} aria-hidden="true" />
        <input
          aria-label={
            stops
              ? "Buscar barrio, parada o número de padrón"
              : "Buscar barrio o número de padrón"
          }
          aria-controls={open ? "place-results" : undefined}
          autoComplete="off"
          placeholder={
            stops ? "Barrio, parada o padrón" : "Barrio o número de padrón"
          }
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
          {(padron || matches.length > 0) && (
            <span className="result-caption">
              {padron ? "MONTEVIDEO · PARCELAS CATASTRALES" : "BARRIOS"}
            </span>
          )}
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
          {stopMatches.length > 0 && (
            <>
              <span className="result-caption">PARADAS DE ÓMNIBUS</span>
              {stopMatches.map((stop) => (
                <button
                  className="place-result"
                  key={stop.id}
                  onClick={() => chooseStop(stop.id)}
                >
                  <span>
                    {stop.title} · {stop.id}
                  </span>
                  <ArrowUpRight size={16} />
                </button>
              ))}
            </>
          )}
          {!padron && !matches.length && !stopMatches.length && (
            <p>
              {stops
                ? "No encontramos ese lugar. Probá con el nombre de la calle o el número de parada."
                : "No encontramos ese barrio. Probá con otro nombre o número de padrón."}
            </p>
          )}
          {error && <p role="status">{error}</p>}
        </div>
      )}
    </div>
  );
}
