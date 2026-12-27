import Link from "next/link";
import AtlasBrand from "./atlas-brand";

export default function ExplorerNav({ active, map = "/", neighborhood }: {
  active: "hechos" | "fuentes" | "grafo" | "barrios" | "accion" | "calor" | "pais";
  map?: string;
  neighborhood?: string;
}) {
  return (
    <header className="explorer-header">
      <Link href={map} className="map-brand explorer-home" aria-label="Volver al mapa de Atlas Uruguay">
        <AtlasBrand />
        <span>Uruguay</span>
      </Link>
      <nav aria-label="Explorar Atlas">
        <Link href="/pais" aria-label="Todo el país" aria-current={active === "pais" ? "page" : undefined}>País</Link>
        <Link href="/calor" aria-label="Mapas de calor" aria-current={active === "calor" ? "page" : undefined}><span>Mapas de </span>calor</Link>
        <Link href="/barrios" aria-current={active === "barrios" ? "page" : undefined}>Barrios</Link>
        <Link href="/accion" aria-current={active === "accion" ? "page" : undefined}>Acción</Link>
        <Link href={neighborhood ? `/hechos?barrio=${neighborhood}` : "/hechos"} aria-current={active === "hechos" ? "page" : undefined}>Hechos</Link>
        <Link href={neighborhood ? `/grafo?barrio=${neighborhood}` : "/grafo"} aria-current={active === "grafo" ? "page" : undefined}>Grafo</Link>
        <Link href="/fuentes" aria-current={active === "fuentes" ? "page" : undefined}>Fuentes</Link>
      </nav>
    </header>
  );
}
