import Link from "next/link";
import AtlasBrand from "./atlas-brand";

export default function ExplorerNav({ active, map = "/" }: {
  active?: "fuentes" | "lugares" | "accion";
  map?: string;
}) {
  return (
    <header className="explorer-header">
      <Link href={map} className="map-brand explorer-home" aria-label="Volver al mapa de Atlas Uruguay">
        <AtlasBrand />
        <span>Uruguay</span>
      </Link>
      <nav aria-label="Explorar Atlas">
        <Link href={map}>Mapa</Link>
        <Link href="/lugares" aria-current={active === "lugares" ? "page" : undefined}>Lugares</Link>
        <Link href="/cargadores">Cargadores</Link>
        <Link href="/accion" aria-current={active === "accion" ? "page" : undefined}>Acción</Link>
        <Link href="/fuentes" aria-current={active === "fuentes" ? "page" : undefined}>Fuentes</Link>
      </nav>
    </header>
  );
}
