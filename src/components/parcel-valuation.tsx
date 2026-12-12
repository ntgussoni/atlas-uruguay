"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type {
  CadastralValues,
  ParcelSelection,
  ValuationManifest,
  ValuationShard,
} from "@/lib/parcels";

const catastralOffice =
  "https://www.gub.uy/ministerio-economia-finanzas/tramites-y-servicios/servicios/sede-electronica-direccion-nacional-catastro";
const pesos = new Intl.NumberFormat("es-UY", {
  style: "currency",
  currency: "UYU",
  currencyDisplay: "code",
  maximumFractionDigits: 0,
});
const monthFormat = new Intl.DateTimeFormat("es-UY", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export default function ParcelValuation({
  parcel,
}: {
  parcel: ParcelSelection;
}) {
  const [result, setResult] = useState<{
    manifest: ValuationManifest;
    values?: CadastralValues;
  }>();
  const [error, setError] = useState(false);
  const { padron, ph, multiple } = parcel;
  const matchable = !multiple && ph === 0 && /^\d{1,9}$/.test(padron);

  useEffect(() => {
    if (!matchable) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function lookup() {
      const index = await fetch("/data/avaluos/manifest.json", { signal });
      if (!index.ok) throw new Error("Cadastral valuation index unavailable");
      const manifest: ValuationManifest = await index.json();
      const prefix = padron.slice(0, 2);
      if (!manifest.prefixes.includes(prefix)) {
        setResult({ manifest });
        return;
      }
      const response = await fetch(`${manifest.lookupBase}${prefix}.json`, {
        signal,
      });
      if (!response.ok)
        throw new Error("Cadastral valuation shard unavailable");
      const shard: ValuationShard = await response.json();
      if (shard.period !== manifest.period)
        throw new Error("Cadastral data versions differ");
      setResult({ manifest, values: shard.values[padron] });
    }
    lookup().catch(() => {
      if (!signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [matchable, padron]);

  const values = result?.values;
  return (
    <div className="parcel-valuation">
      <h3>Avalúo catastral</h3>
      {values && result ? (
        <>
          <dl className="parcel-value-list">
            <div>
              <dt>Terreno</dt>
              <dd>{pesos.format(values[0])}</dd>
            </div>
            <div>
              <dt>Mejoras</dt>
              <dd>{pesos.format(values[1])}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{pesos.format(values[2])}</dd>
            </div>
          </dl>
          <p>
            Valores fiscales ·{" "}
            {monthFormat.format(
              new Date(`${result.manifest.period}-01T00:00:00Z`),
            )}
          </p>
          <a href={result.manifest.sourceUrl} target="_blank" rel="noreferrer">
            {result.manifest.attribution} <ExternalLink size={12} />
          </a>
        </>
      ) : (
        <>
          <p>
            {multiple
              ? "Varias parcelas comparten el número. Seleccioná una en el mapa para consultar su ficha."
              : ph === 1
                ? "Para una propiedad horizontal, consultá el avalúo de la unidad en Catastro."
                : !matchable || result
                  ? "Avalúo sin correspondencia verificada en esta publicación."
                  : error
                    ? "No se pudo cargar el avalúo."
                    : "Consultando el avalúo…"}
          </p>
          {(ph === 1 || !matchable || error || result) && (
            <a href={catastralOffice} target="_blank" rel="noreferrer">
              Consultar en Catastro <ExternalLink size={12} />
            </a>
          )}
        </>
      )}
    </div>
  );
}
