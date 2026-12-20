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
            if ident in ("public-spaces", "health-centers", "ev-chargers"):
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
    heat_files = ("frequency.json", "land.json", "access.json")
    frequency, land, access = (load(root, path) for path in heat_files)
    if not gtfs or gtfs["sha256"] != frequency["sha256"] or land["period"] != valuations["period"]:
        raise ValueError("Los mapas de calor deben coincidir con las fuentes publicadas")
    names = (*names, *heat_files)
    crime = next(s for s in atlas["sources"] if s["id"] == "crime")
    sur = next(s for s in atlas["sources"] if s["id"] == "sur")
    collection = next(s for s in atlas["overlays"] if s["id"] == "collection")
    urban = load(root, "urban.json")
    drive = load(root, "urban-drive.json")
    for model in (urban, drive):
        if any(model["inputs"][entry["file"]] != entry["sha256"] for entry in hashes(root, model["inputs"])):
            raise ValueError("Recalcular brechas urbanas con scripts/urban.py")
    if drive["streets"] != urban["streets"] or drive["census"] != urban["census"]:
        raise ValueError("Redes de distintas fechas")
    names = (*names, "urban.json", "urban-drive.json", "urban-census.geojson", "urban-streets.geojson")
    for ident, title, org, uuid, terms, description in [
        ("urban-census", "Población por zona censal 2023", "INE", "4066deb1-cd58-4b37-a898-e66f310ea806",
         "Uso libre con cita al INE.", "Polígonos, código de zona y personas (POB_TOT_23). Los totales difieren del censo por barrios."),
        ("urban-streets", "Ejes de calles para estimar recorridos", "Intendencia de Montevideo", "14264354-5ed5-4ecf-86e8-7d2188af59bc",
         "Uso libre · Resolución IM 640/10.", "Tramos con geometría, rutas nacionales solo en vehículo, sin vías proyectadas, carriles exclusivos ni ejes ajenos a Montevideo.")]:
        filename = ident + ".geojson"
        data = load(root, filename)
        sources.append({"id": ident, "title": title, "publisher": org, "group": "Brechas urbanas",
                        "url": "https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/" + uuid,
                        "file": "/data/" + filename, "date": "2023" if ident == "urban-census" else None,
                        "from": None, "license": None, "reuseTerms": terms, "description": description,
                        **{k: data[k] for k in ("resourceUrl", "fetchedAt", "sha256", "received", "published")}})
    parents = ["urban-census", "urban-streets", "boundaries", *access["dates"]]
    walking = (" INE 2023. Un punto interior por zona, hasta 200 m de conexión a la red principal de calles por extremo. "
               "15 min equivalen a 1.200 m. Sin verificar veredas, cruces ni capacidad. Se omiten zonas sin conexión.")
    layers = [
        ("tendencias", "Problemas en aumento", "profiles.json", "Diferencia de reclamos SUR en 3, 6 o 12 meses contra los mismos meses del año anterior. Incluye meses en alza y contexto municipal.",
         sur["observedFrom"], sur["observedThrough"], ["sur", "boundaries"]),
        ("transporte", "Brechas de transporte", "urban.json", "Zonas con población INE 2023. Máximo de salidas STM en una parada hasta 400 m en línea recta del punto interior. Comparación con lunes a las 8.",
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), ["urban-census", "stm-gtfs", "boundaries"]),
        ("brechas", "Carencias acumuladas", "urban.json", "Falta de servicios en 15 min y de una parada con 6 salidas por hora a 400 m en línea recta. Cada factor elegido pesa uno." + walking,
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), [*parents, "stm-gtfs"]),
        ("caminata", "Ciudad de 15 minutos", "urban.json", "Categorías alcanzables a pie desde zonas habitadas." + walking,
         None, urban["streets"][:10], parents),
        ("inversion", "Dónde invertir", "urban.json",
         "Simulación por zona censal INE 2023 con umbrales editables. A pie de 1 a 15 min a 80 m/min. En vehículo de 1 a 5 min a 24 km/h en red bidireccional sin vías peatonales, sin tránsito ni tiempos de despacho. Conexiones rectas hasta 200 m. "
         "Ordená por nueva cobertura geográfica, menor recorrido con acceso previo (ahorro mínimo de 1 a 5 min) o minutos-persona ahorrados en una ida por residente dentro del umbral. "
         "Todas las edades. Ambos destinos sobre el eje vial. Se limita el trayecto previo a 15 min a pie o 5 en vehículo para el ahorro. Con base se mide el aporte marginal de un segundo sitio. Sensibilidad del puesto y valor a un minuto de diferencia. Los valores iniciales son supuestos de Atlas. "
         "Por defecto se comparan todos los puntos ASSE. Primer nivel excluye nombres con PPL. La variante STM exige al menos seis salidas programadas en la hora elegida. "
         "Solo cargadores UTE públicos y contenedores sin inactividad declarada. Vistas puntos y excluidos por servicio y modelo. En salud se compara la cobertura nueva con los dos inventarios de ASSE.",
         None, urban["streets"][:10], ["urban-census", "urban-streets", "boundaries", "stm-gtfs", *urban["dates"]]),
        ("frecuencia", "Frecuencia de ómnibus", "frequency.json", "Salidas por hora y parada GTFS. Semana regular desde el lunes, 168 horas locales. Excluye finales de viaje. La vista zonas muestra el máximo por parada en cuadros de unos 400 m de lado.",
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), ["stm-gtfs"]),
        ("suelo", "Valor del suelo", "land.json", "Mediana del avalúo fiscal del terreno por m² catastral en celdas de 250 m. Padrón común asignado por centro de su rectángulo envolvente.",
         None, land["period"], ["valuations", "parcels"]),
        ("servicios", "Acceso a servicios", "access.json", "Distancia en metros desde el centro de cada celda de 250 m al punto más cercano de cada categoría. Fechas por inventario en el archivo.",
         min(access["dates"].values()), max(access["dates"].values()), [*access["dates"], "boundaries"]),
        ("delitos", "Evolución del delito", "profiles.json", "Denuncias por barrio, indicador y mes de ocurrencia en las fichas.",
         crime["observedFrom"], crime["observedThrough"], ["crime", "boundaries"]),
        ("recoleccion", "Recolección de residuos", "collection.geojson", "Días desde el último levante registrado por circuito y posición.",
         None, collection["observedAt"], ["collection"]),
        ("poblacion", "Densidad de población", "profiles.json", "Residentes por km² de barrio en cada censo. Poblaciones y superficies en las fichas.",
         "2011", "2023", ["census-2011", "census-2023", "boundaries"]),
        ("nocturno", "Ómnibus de noche", "frequency.json", "Cantidad de franjas de una hora con salidas programadas de 22 a 5, por noche de inicio y zona de unos 400 m.",
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), ["stm-gtfs"]),
        ("lineas", "Líneas cercanas", "access.json", "Líneas STM distintas a 400, 800 o 1200 m del centro de la celda. El archivo agrupa líneas por el menor radio que las alcanza.",
         None, access["dates"]["bus-stops"], ["bus-stops", "boundaries"]),
        ("cambio", "Cambio de población", "profiles.json", "Variación porcentual de residentes entre los censos de 2011 y 2023 por barrio.",
         "2011", "2023", ["census-2011", "census-2023", "boundaries"]),
        ("reclamos", "Reclamos municipales", "profiles.json", "Reclamos SUR por barrio, motivo y mes de ingreso. Las series tienen distintas fechas de inicio.",
         sur["observedFrom"], sur["observedThrough"], ["sur", "boundaries"]),
    ]
    for key, category in [("paradas", "Ómnibus"), ("salud", "Salud (ASSE)"), ("educacion", "Educación"),
                          ("caif", "CAIF"), ("espacios", "Espacios públicos"), ("reciclaje", "Reciclaje")]:
        parents = access["categories"][category]
        dates = sorted(access["dates"][source] for source in parents)
        layers.append((key, f"Distancia · {category}", "access.json",
                       "Metros en línea recta desde el centro de cada celda de 250 m al punto más cercano del inventario.",
                       dates[0] if dates[0] != dates[-1] else None, dates[-1], [*parents, "boundaries"]))
    for key, title, filename, description, start, end, parents in layers:
        terms = sorted({s.get("reuseTerms") or s["license"] or f'Consultar a {s["publisher"]}'
                        for s in sources if s["id"] in parents})
        sources.append({"id": "calor-" + key, "title": title, "group": "Mapas de calor",
                        "publisher": "Atlas Uruguay", "url": "/calor?mapa=" + key,
                        "description": description + " MCP · consultar_calor con mapa " + key + ".",
                        "file": "/data/" + filename, "date": end, "from": start, "license": None,
                        "reuseTerms": " · ".join(terms), "parents": parents})
    investment = next(s for s in sources if s["id"] == "calor-inversion")
    investment["resourceUrl"] = "/data/urban-drive.json"
    investment["models"] = {"general": "/data/urban.json", "vehiculo": "/data/urban-drive.json"}
    names = (*names, *(overlay["url"].removeprefix("/data/") for overlay in atlas["overlays"]))
    generated = max(atlas["generatedAt"], *(overlay["fetchedAt"] for overlay in atlas["overlays"]))
    if graph is not None:
        graph["generatedAt"] = generated
    write(root, "catalog.json", {"version": 1, "generatedAt": max(generated, action["generatedAt"], urban["census"], urban["streets"]),
                                 "inputs": hashes(root, names), "sources": sources})
    if graph is not None:
        write(root, "graph.json", graph)
    print(f"Catálogo: {len(sources)} fuentes")


if __name__ == "__main__":
    main()
