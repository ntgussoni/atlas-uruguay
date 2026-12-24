import type { DisplayRow } from "@/lib/heatmaps";
import { sidewalkStates } from "@/lib/sidewalks";

export function SidewalkDetails({ row }: { row: DisplayRow }) {
  const { ancho, problemas, rampa, relevada } = row.vereda!;
  return <>
    <strong>{sidewalkStates[row.estado!]}</strong>
    {ancho && <p>Ancho para pasar · {ancho}</p>}
    {problemas.length > 0 && <p>Problemas · {problemas.join(", ")}</p>}
    {rampa !== null && <p>{rampa ? "Tiene rampa" : "No tiene rampa"}</p>}
    <small>{row.barrio}{relevada && " · revisada en " + relevada.split("-").reverse().join("/")}</small>
    <small>Vereda {row.id}</small>
  </>;
}
