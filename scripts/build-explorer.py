"""Build the public source catalog and the reproducible neighborhood graph."""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "public/data"
DAG = "Licencia de Datos Abiertos de Uruguay"
OVERLAYS = {
    "containers": ("Contenedores domiciliarios", "Residuos", "Ubicaciones y horarios programados."),
    "collection": ("Recolección de contenedores", "Residuos", "Último registro de levante por circuito y posición."),
    "recycling": ("Puntos de reciclaje", "Residuos", "Inventario municipal de recepción de residuos secos."),
    "rain": ("Estaciones de lluvia", "Ambiente", "Última lectura validada de cada estación municipal."),
    "bus-stops": ("Paradas y líneas STM", "Transporte", "Paradas urbanas vinculadas a las líneas que las sirven."),
    "public-spaces": ("Espacios públicos", "Ambiente", "Puntos representativos de plazas, plazoletas, espacios libres y playas del inventario municipal."),
    "health-centers": ("Unidades asistenciales de ASSE", "Salud", "Ubicaciones y niveles de atención de la red pública de ASSE en Montevideo."),
}
CATALOG_URLS = {
    "containers": "https://catalogodatos.gub.uy/dataset/contenedores-de-residuos-domiciliarios-ubicacion-circuitos-y-frecuencia-de-recoleccion/resource/40e4a8ed-ed23-4910-a71c-bcf5d109e097",
    "rain": "https://catalogodatos.gub.uy/dataset/intendencia-montevideo-informacion-pluviometrica",
}
INDICATORS = {"waste-outside": "Residuos fuera del contenedor", "robbery": "Rapiñas denunciadas"}


def load(root, name):
    return json.loads((root / name).read_bytes())


def write(root, name, data):
    path = root / name
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(path)


def hashes(root, names):
    return [{"file": name, "sha256": hashlib.sha256((root / name).read_bytes()).hexdigest()} for name in sorted(names)]


def catalog_sources(atlas, census, parcels, valuations, gtfs=None):
    sources = []

    def add(ident, title, group, publisher, url, license_name, description, file=None, date=None, start=None):
        sources.append({
            "id": ident, "title": title, "group": group, "publisher": publisher, "url": url,
            "license": license_name, "description": description, "file": file, "date": date, "from": start,
        })

    series = {
        "crime": ("Delitos denunciados", "Seguridad", "Conteos por barrio y mes de ocurrencia."),
        "sur": ("Sistema Único de Reclamos", "Servicios urbanos", "Reclamos por categoría, barrio y mes de ingreso."),
    }
    for source in atlas["sources"]:
        title, group, description = series[source["id"]]
        add(source["id"], title, group, source["name"], source["url"], source["license"], description,
            "/data/atlas.json", source["observedThrough"], source["observedFrom"])
    for overlay in atlas["overlays"]:
        ident = overlay["id"]
        title, group, description = OVERLAYS.get(ident, (overlay["label"], overlay.get("group", "Servicios urbanos"), overlay["description"]))
        publisher = overlay.get("publisher", "ASSE" if ident == "health-centers" else "Intendencia de Montevideo")
        add(ident, title, group, publisher, CATALOG_URLS.get(ident, overlay["sourceUrl"]), overlay.get("license", DAG),
            description, overlay["url"], overlay["observedAt"])
        sources[-1].update({key: overlay[key] for key in ("fetchedAt", "resourceUrl", "reuseTerms", "sha256") if key in overlay})
    transit_docs = "https://api.montevideo.gub.uy/apidocs/publictransport"
    add("stm-live", "Ómnibus STM en tiempo real", "Transporte", "Intendencia de Montevideo", transit_docs, None,
        "Posiciones GPS, línea, destino y hora UTC. API gratuita con registro y credenciales de servidor. "
        "Límite oficial: 10 llamadas por minuto. Atlas consulta cada 30 segundos y omite posiciones de más de 5 minutos. "
        "MCP: extraer_dataset con fuente stm-live; admite filtro por línea y paginación.")
    add("stm-gtfs", "STM · GTFS estático", "Transporte", "Intendencia de Montevideo", transit_docs, None,
        "Archivo ZIP con rutas, paradas, viajes, horarios y trazados programados. "
        "Descarga autenticada: /buses/gtfs/static/latest/google_transit.zip. "
        + ("Recorridos importados en Atlas; fecha de compilación en el archivo. MCP: extraer_dataset con fuente stm-gtfs "
           "y tipo_gtfs recorridos, paradas o lineas." if gtfs else "Pendiente de importación en Atlas."),
        "/data/gtfs-routes.geojson" if gtfs else None,
        gtfs.get("feed", {}).get("validThrough") if gtfs else None,
        gtfs.get("feed", {}).get("validFrom") if gtfs else None)
    bounds = atlas["boundaries"]
    add("boundaries", "Límites de barrios", "Territorio", "INE · Intendencia de Montevideo", bounds["url"],
        "Libre reutilización · Resolución IM 640/10", "Geometrías simplificadas de los 62 barrios estadísticos.",
        "/data/neighborhoods.geojson", "2011")
    for source in census["sources"]:
        year = str(source["year"])
        add(f"census-{year}", f"Censo {year}", "Población", "Instituto Nacional de Estadística", source["url"], None,
            f"Población por barrio publicada en {source['table']}.", "/data/population.json", year)
    add("parcels", "Geometría de padrones", "Catastro", parcels["attribution"], parcels["sourceUrl"],
        "Libre reutilización · Resolución IM 640/10", "Geometría y atributos catastrales de Montevideo.",
        "/data/padrones/manifest.json", parcels["fetchedAt"][:10])
    add("valuations", "Avalúos fiscales", "Catastro", valuations["attribution"], valuations["sourceUrl"], DAG,
        "Valores de terreno, mejoras y total en pesos uruguayos para padrones comunes verificados.",
        "/data/avaluos/manifest.json", valuations["period"])
    add("basemap", "Mapa base", "Cartografía", "OpenStreetMap · OpenFreeMap", "https://www.openstreetmap.org/copyright",
        "Open Database License (ODbL)", "Cartografía de referencia del mapa interactivo.")
    add("profiles", "Fichas y comparador de barrios", "Datos derivados", "Atlas Uruguay", "/barrios/metodo", None,
        "Series mensuales y fotografías fechadas por barrio. Las fichas y el MCP calculan los resultados con el mismo archivo.",
        "/data/profiles.json")
    return sources


def build_graph(root, atlas, features):
    from shapely.geometry import shape
    from shapely.strtree import STRtree

    tree = STRtree([shape(feature["geometry"]) for feature in features])
    area_ids = [feature["properties"]["id"] for feature in features]
    if len(area_ids) != 62 or len(set(area_ids)) != 62:
        raise ValueError("El grafo requiere los mismos 62 barrios de Atlas")
    neighborhoods = {feature["properties"]["id"]: {
        "id": feature["properties"]["id"], "name": feature["properties"]["name"], "assets": {}, "reports": {},
    } for feature in features}
    routes = defaultdict(lambda: defaultdict(set))
    inventories = []
    inputs = ["atlas.json", "neighborhoods.geojson"]
    for overlay in atlas["overlays"]:
        ident = overlay["id"]
        filename = f"{ident}.geojson"
        rows = load(root, filename)["features"]
        if len(rows) != overlay["count"]:
            raise ValueError(f"El inventario {ident} difiere del catálogo")
        inputs.append(filename)
        counts = defaultdict(int)
        categories = defaultdict(lambda: defaultdict(int))
        unmatched = 0
        for feature in rows:
            matches = tree.query(shape(feature["geometry"]), predicate="covered_by")
            if len(matches) != 1:
                unmatched += 1
                continue
            area_id = area_ids[int(matches[0])]
            counts[area_id] += 1
            if ident in ("public-spaces", "health-centers"):
                categories[feature["properties"]["kind"]][area_id] += 1
            if ident == "bus-stops":
                attrs = feature["properties"]
                for line in attrs["lines"]:
                    routes[line][area_id].add(attrs["stopId"])
        for area_id, area in neighborhoods.items():
            area["assets"][ident] = counts[area_id]
        inventories.append({"id": ident, "label": OVERLAYS.get(ident, (overlay["label"],))[0], "date": overlay["observedAt"],
                            "count": len(rows), "unmatched": unmatched,
                            "categories": {kind: {area: values[area] for area in area_ids} for kind, values in sorted(categories.items())}})

    layer_by_id = {layer["id"]: layer for layer in atlas["layers"]}
    indicators = []
    for ident, label in INDICATORS.items():
        layer = layer_by_id[ident]
        periods = sorted(layer["periods"])[-12:]
        if len(periods) != 12 or not layer["completeCoverage"]:
            raise ValueError(f"Cobertura insuficiente en el indicador {ident}")
        values = atlas["values"][ident]
        for area_id, area in neighborhoods.items():
            area["reports"][ident] = sum(values.get(month, {}).get(area_id, 0) for month in periods)
        indicators.append({"id": ident, "label": label, "source": layer["sourceId"], "periods": periods})

    return {"version": 1, "generatedAt": atlas["generatedAt"], "inputs": hashes(root, inputs),
            "inventories": inventories, "indicators": indicators, "neighborhoods": list(neighborhoods.values()),
            "routes": [{"id": line, "stops": {area: sorted(stops) for area, stops in sorted(by_area.items())}}
                       for line, by_area in sorted(routes.items())]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT)
    parser.add_argument("--catalog-only", action="store_true", help="Rebuild only the source catalog (no spatial dependencies)")
    args = parser.parse_args()
    root = args.data
    names = ("atlas.json", "population.json", "padrones/manifest.json", "avaluos/manifest.json")
    atlas, population, parcels, valuations = (load(root, path) for path in names)
    graph = None if args.catalog_only else build_graph(root, atlas, load(root, "neighborhoods.geojson")["features"])
    gtfs = load(root, "gtfs.json") if (root / "gtfs.json").exists() else None
    sources = catalog_sources(atlas, population, parcels, valuations, gtfs)
    action = load(root, "action.json")
    names = (*names, "action.json")
    sources.append({
        "id": "accion", "title": "Atlas Acción · seguimiento de reclamos", "group": "Datos derivados",
        "publisher": "Atlas Uruguay · Intendencia de Montevideo", "url": "/accion",
        "description": action["method"] + " La ubicación corresponde a la parada. Incluye historial y actualizaciones públicas.",
        "file": "/data/action.json", "date": action["through"], "from": action["start"],
        "license": None, "reuseTerms": "SUR y paradas STM · Licencia de Datos Abiertos de Uruguay. "
        "Barrios · Resolución IM 640/10. Citá a Atlas Uruguay y las fuentes. Cada foto conserva sus condiciones de uso.",
        "sha256": hashlib.sha256((root / "action.json").read_bytes()).hexdigest(),
    })
    if gtfs:
        names = (*names, "gtfs.json", "gtfs-routes.geojson")
    names = (*names, *(overlay["url"].removeprefix("/data/") for overlay in atlas["overlays"]))
    generated = max(atlas["generatedAt"], *(overlay["fetchedAt"] for overlay in atlas["overlays"]))
    if graph is not None:
        graph["generatedAt"] = generated
    write(root, "catalog.json", {"version": 1, "generatedAt": max(generated, action["generatedAt"]),
                                 "inputs": hashes(root, names), "sources": sources})
    if graph is not None:
        write(root, "graph.json", graph)
    print(f"Catálogo: {len(sources)} fuentes")


if __name__ == "__main__":
    main()
