import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function ExplorerNav({ active, map = "/", neighborhood }: {
  active: "hechos" | "fuentes" | "grafo" | "barrios" | "accion";
  map?: string;
  neighborhood?: string;
}) {
  return (
    <header className="explorer-header">
      <Link href={map} className="explorer-home" aria-label="Volver al mapa de Atlas Uruguay">
        <ArrowLeft size={17} /> <span>Atlas Uruguay</span>
      </Link>
      <nav aria-label="Explorar Atlas">
        <Link href="/barrios" aria-current={active === "barrios" ? "page" : undefined}>Barrios</Link>
        <Link href="/accion" aria-current={active === "accion" ? "page" : undefined}>Acción</Link>
        <Link href={neighborhood ? `/hechos?barrio=${neighborhood}` : "/hechos"} aria-current={active === "hechos" ? "page" : undefined}>Hechos</Link>
        <Link href={neighborhood ? `/grafo?barrio=${neighborhood}` : "/grafo"} aria-current={active === "grafo" ? "page" : undefined}>Grafo</Link>
        <Link href="/fuentes" aria-current={active === "fuentes" ? "page" : undefined}>Fuentes</Link>
      </nav>
    </header>
  );
}
