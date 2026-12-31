"""Build the public source catalog and the reproducible neighborhood graph."""
import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "public/data"
DAG = "Licencia de Datos Abiertos de Uruguay"
OVERLAYS = {
    "containers": ("Contenedores domiciliarios", "Residuos", "Dónde está cada contenedor de basura y cada cuánto está previsto que pase el camión."),
    "collection": ("Recolección de contenedores", "Residuos", "La última vez que el camión vació cada contenedor."),
    "recycling": ("Puntos de reciclaje", "Residuos", "Lugares de la Intendencia donde se pueden dejar residuos secos para reciclar."),
    "rain": ("Estaciones de lluvia", "Ambiente", "La última medición revisada de cada estación de lluvia de la Intendencia."),
    "bus-stops": ("Paradas y líneas STM", "Transporte", "Las paradas de ómnibus de la ciudad y las líneas que pasan por cada una."),
    "public-spaces": ("Espacios públicos", "Ambiente", "Plazas, plazoletas, espacios libres y playas de la lista de la Intendencia. Cada uno se marca con un punto."),
    "health-centers": ("Unidades asistenciales de ASSE", "Salud", "Dónde están los centros de salud públicos de ASSE en Montevideo y qué nivel de atención dan."),
}
# Plain catalog text for inventories whose description comes from atlas.json.
DESCRIPTIONS = {
    "schools": "Escuelas y jardines públicos de Montevideo, según la lista oficial de ANEP.",
    "high-schools": "Liceos públicos de Montevideo, según la lista oficial de ANEP.",
    "utu": "Sedes y anexos de UTU en Montevideo. Un mismo centro puede tener varios locales.",
    "teacher-training": "Centros públicos de formación docente en Montevideo, según la lista oficial de ANEP.",
    "fire-stations": "Destacamentos de bomberos en Montevideo, según la lista oficial del Ministerio del Interior.",
    "police-stations": "Comisarías de Montevideo, según la lista oficial del Ministerio del Interior.",
    "domestic-violence-units": "Comisarías especializadas en violencia doméstica y género en Montevideo, según la lista oficial del Ministerio del Interior.",
    "caif": "Centros CAIF (Centros de Atención a la Infancia y la Familia) en Montevideo. La lista es del SIG MIDES y la publica el MVOT.",
    "ev-chargers": "Cargadores de autos eléctricos de UTE en Montevideo, tal como aparecen en el mapa del MIEM. Incluye dirección, "
                   "si son de uso público o para taxis, tipo de conector y potencia en kW. No muestra si están libres en este momento "
                   "y puede no estar completo. La fecha indica cuándo consultamos el mapa.",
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


def catalog_sources(atlas, census, parcels, valuations, gtfs=None, stop_times=None):
    sources = []

    def add(ident, title, group, publisher, url, license_name, description, file=None, date=None, start=None, mcp=None):
        sources.append({
            "id": ident, "title": title, "group": group, "publisher": publisher, "url": url,
            "license": license_name, "description": description, "file": file, "date": date, "from": start,
            **({"mcp": mcp} if mcp else {}),
        })

    series = {
        "crime": ("Delitos denunciados", "Seguridad", "Cuántas denuncias de delitos hubo en cada barrio, mes a mes, según la fecha del hecho."),
        "sur": ("Sistema Único de Reclamos", "Servicios urbanos", "Cuántos reclamos recibió la Intendencia en cada barrio, mes a mes, por tipo de problema."),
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
            DESCRIPTIONS.get(ident, description), overlay["url"], overlay["observedAt"])
        sources[-1].update({key: overlay[key] for key in ("fetchedAt", "resourceUrl", "reuseTerms", "sha256") if key in overlay})
    transit_docs = "https://api.montevideo.gub.uy/apidocs/publictransport"
    add("stm-live", "Ómnibus STM en tiempo real", "Transporte", "Intendencia de Montevideo", transit_docs, None,
        "Dónde está cada ómnibus del STM ahora, con su línea, destino y hora (UTC). Atlas consulta cada 30 segundos "
        "y solo muestra posiciones de los últimos 5 minutos. Para desarrolladores: la API es gratuita, pide registro "
        "y credenciales de servidor, y permite 10 consultas por minuto.",
        mcp="extraer_dataset · fuente stm-live · filtro por línea y paginación")
    add("ute-live", "Cargadores eléctricos en tiempo real", "Transporte", "UTE",
        "https://apps.apple.com/uy/app/ute-mueve/id1463591379", None,
        "Qué cargadores de autos eléctricos de todo el país están libres, ocupados, no disponibles o con falla, según UTE. "
        "Atlas lo consulta como máximo una vez por minuto en el servicio que usa la app UTE Mueve. "
        "No es un conjunto de datos abiertos ni una API documentada: UTE puede cambiarla. Incluye el estado de cada tipo de conector. "
        "Los conectores, la potencia y el cable se actualizan una vez por día y la dirección sale del mapa de la Ruta Eléctrica.",
        mcp="extraer_dataset · fuente ute-live · filtros por estado, conector, red, potencia_minima y cable, con paginación")
    sources[-1]["reuseTerms"] = ("Estado informado por UTE. No tiene una licencia de reutilización publicada: "
                                 "consultá las condiciones de UTE antes de reutilizarlo.")
    add("stm-gtfs", "Horarios y recorridos del STM (GTFS)", "Transporte", "Intendencia de Montevideo", transit_docs, None,
        "El horario previsto de todos los ómnibus del STM: recorridos, paradas, viajes y horarios. "
        "Para descargar el archivo oficial (google_transit.zip) hace falta registrarse en la Intendencia. "
        + ("Atlas usa este archivo para los mapas de ómnibus; la fecha en que lo procesó está en el archivo."
           if gtfs else "Todavía no está cargado en Atlas."),
        "/data/gtfs-routes.geojson" if gtfs else None,
        gtfs.get("feed", {}).get("validThrough") if gtfs else None,
        gtfs.get("feed", {}).get("validFrom") if gtfs else None,
        mcp="extraer_dataset · fuente stm-gtfs · tipo_gtfs recorridos, paradas o lineas" if gtfs else None)
    if stop_times:
        add("stm-horarios", "Horarios por parada del STM", "Transporte", "Intendencia de Montevideo", stop_times["sourceUrl"], DAG,
            "A qué hora está previsto que pase cada línea urbana por cada parada, según el tipo de día. "
            "La Intendencia lo estima con la velocidad promedio y la distancia entre paradas. No incluye feriados, desvíos ni demoras.",
            "/data/stm/index.json", stop_times["date"],
            mcp="extraer_dataset · fuente stm-horarios · filtros parada, linea y dia · sin filtros devuelve las paradas")
    bounds = atlas["boundaries"]
    add("boundaries", "Límites de barrios", "Territorio", "INE · Intendencia de Montevideo", bounds["url"],
        "Libre reutilización · Resolución IM 640/10", "El contorno simplificado de cada uno de los 62 barrios que usa el INE.",
        "/data/neighborhoods.geojson", "2011")
    for source in census["sources"]:
        year = str(source["year"])
        add(f"census-{year}", f"Censo {year}", "Población", "Instituto Nacional de Estadística", source["url"], None,
            f"Cuántas personas vivían en cada barrio en {year}. Tabla del INE: {source['table']}.", "/data/population.json", year)
    add("parcels", "Mapa de padrones", "Catastro", parcels["attribution"], parcels["sourceUrl"],
        "Libre reutilización · Resolución IM 640/10", "El dibujo de cada padrón (terreno) de Montevideo, con sus datos de Catastro.",
        "/data/padrones/manifest.json", parcels["fetchedAt"][:10])
    add("valuations", "Avalúos fiscales", "Catastro", valuations["attribution"], valuations["sourceUrl"], DAG,
        "El valor oficial de cada terreno, de lo construido y del total, en pesos. Solo padrones comunes con datos verificados, no apartamentos.",
        "/data/avaluos/manifest.json", valuations["period"])
    add("basemap", "Mapa base", "Cartografía", "OpenStreetMap · OpenFreeMap", "https://www.openstreetmap.org/copyright",
        "Open Database License (ODbL)", "El mapa de fondo, con calles y nombres de lugares.")
    add("profiles", "Fichas y comparador de barrios", "Calculados por Atlas", "Atlas Uruguay", "/barrios/metodo", None,
        "Los datos de cada barrio mes a mes y cuántos servicios tenía en una fecha dada. Las fichas, el comparador y el MCP usan este mismo archivo.",
        "/data/profiles.json")
    return sources


def national_sources(root):
    """Everything the national map shows. The dates and the official pages come from the map file."""
    data = load(root, "pais/mapa.json")
    official = {source["id"]: source for source in data["fuentes"]}
    licenses = {"Licencia de DAG de Uruguay": DAG, "Free use citing INE": "Uso libre con cita al INE", "Creative Commons Attribution 4.0": "Creative Commons Atribución 4.0"}
    names, sources = ["pais/mapa.json"], []

    def add(ident, title, group, source, description, file, start, end, mcp):
        origin = official[source]
        sources.append({"id": "pais-" + ident, "title": title, "group": group, "publisher": origin["organismo"], "url": origin["url"],
                        "license": licenses.get(origin["licencia"]), "description": description, "file": file, "date": end,
                        "from": start if start != end else None, "fetchedAt": origin["revisado"], "generatedAt": data["generatedAt"], "mcp": mcp})

    for ident, title, source, description in [
            ("departamentos", "Límites de los departamentos", "police-precincts", "El contorno simplificado de los 19 departamentos. Se forma uniendo sus seccionales policiales."),
            ("seccionales", "Seccionales policiales de todo el país", "police-precincts", "El contorno simplificado de cada seccional policial."),
            ("barrios", "Barrios de Montevideo para el mapa del país", "montevideo-neighborhoods", "El contorno simplificado de los 62 barrios."),
            ("localidades", "Localidades de todo el país", "census-areas", "El contorno simplificado de cada localidad del Censo 2023.")]:
        names.append(f"pais/{ident}.geojson")
        checked = official[source]["revisado"][:10]
        add(ident, title, "Todo el país", source, description, f"/data/pais/{ident}.geojson", checked, checked, f"extraer_dataset · fuente pais-{ident}")
    # The first editions had no agricultural census.
    if data["areas"].get("agro"):
        names.append("pais/areas-agro.geojson")
        checked = official["agricultural-census"]["revisado"][:10]
        add("areas-agro", "Áreas del Censo Agropecuario", "Todo el país", "agricultural-census",
            "El contorno simplificado de cada área que usó el Ministerio de Ganadería para el censo de las explotaciones agropecuarias.", "/data/pais/areas-agro.geojson", checked, checked,
            "extraer_dataset · fuente pais-areas-agro · consultar_pais · division agro")
    if data.get("montes"):
        names.append("pais/montes.json")
        year = data["montes"]["anio"]
        add("montes", "Montes plantados, uno por uno", "Todo el país", "planted-forests",
            f"Cartografía Forestal Nacional {year}: hectáreas por departamento, tipo de monte y especie. El contorno de cada monte está en /data/pais/montes.pmtiles, en teselas de vectores. Muestra los árboles que vio el satélite y no lo que declararon las explotaciones al censo.",
            "/data/pais/montes.json", year, year, "extraer_dataset · fuente pais-montes · consultar_base · tabla planted_forests_stands")
    checked = official["census-areas"]["revisado"][:10]
    names.append("pais/zonas.json")
    add("zonas", "Zonas censales de todo el país", "Todo el país", "census-areas",
        "Población, minutos a pie y valor del terreno de cada segmento del Censo 2023. Los contornos están en un archivo por departamento, /data/pais/zonas-<departamento>.geojson.",
        "/data/pais/zonas.json", checked, checked, "consultar_pais · division zona")
    # The land values come with the cadastre, so an edition can be missing them.
    if any(item.get("cuadros") for item in data["indicadores"]):
        grid, month = load(root, "pais/cuadros.json"), next(item["periodos"][0]["hasta"] for item in data["indicadores"] if item.get("cuadros"))
        names.append("pais/cuadros.json")
        add("cuadros", f"Valor del terreno y año de construcción cada {grid['lado']} m", "Todo el país", "cadastre",
            f"Medianas de los padrones urbanos en propiedad común, en cuadrados de {grid['lado']} m con al menos {grid['minimo']} padrones. No es un precio de venta. Los contornos están en un archivo por departamento, /data/pais/cuadros-<departamento>.geojson.",
            "/data/pais/cuadros.json", month, month, "consultar_pais · division cuadro")
    names.extend(("pais/fichas.json", "pais/omnibus.json", "pais/accion.json"))
    checked = official["crime-reports"]["revisado"][:10]
    add("horas", "Rapiñas y lesiones según la hora", "Todo el país", "crime-reports",
        "Denuncias de cada hora del día por departamento, solo donde casi todas las denuncias registran la hora.", "/data/pais/fichas.json", checked, checked, "extraer_dataset · fuente pais-horas")
    checked = official["intercity-buses"]["revisado"][:10]
    add("omnibus", "Ómnibus interdepartamentales y suburbanos", "Todo el país", "intercity-buses",
        "Cada viaje de larga distancia con sus paradas, horarios, empresa y días, y cada línea suburbana con los lugares donde para.", "/data/pais/omnibus.json", checked, checked, "consultar_omnibus")
    checked = official["streets"]["revisado"][:10]
    add("accion", "Personas lejos de un servicio y roturas que se repiten", "Todo el país", "streets",
        "Cuántas personas de cada departamento, localidad y barrio viven a más de 30 minutos a pie de cada servicio, y en cuántos meses del último año se rompieron cañerías en cada localidad.",
        "/data/pais/accion.json", checked, checked, "consultar_accion_pais")
    parcels = load(root, "pais/padrones.json")
    names.append("pais/padrones.json")
    add("padrones", "Padrones de todo el país", "Todo el país", "cadastre",
        f"{parcels['total']:,} padrones urbanos y rurales con superficie, valor catastral y año de construcción.".replace(",", "."),
        "/data/pais/padrones.json", parcels["periodo"], parcels["periodo"], "consultar_padron")
    titles = {
        "crime-reports": ("delitos", "Delitos denunciados en todo el país", "Denuncias por departamento, seccional y barrio de Montevideo, por año y en los últimos 12 meses."),
        "homicides": ("homicidios", "Homicidios por departamento", "Víctimas de homicidio por departamento, por año y en los últimos 12 meses."),
        "water-main-breaks": ("roturas-agua", "Roturas de cañerías de agua", "Roturas en la red de agua potable por departamento y localidad, por año y en los últimos 12 meses."),
        "census-areas": ("poblacion", "Población de cada lugar", "Personas censadas y densidad. La población de cada seccional suma los segmentos del censo que tienen la mayor parte de su superficie en ella."),
        "cadastre": ("catastro", "Valor del terreno y año de construcción", "Mediana del valor catastral por metro cuadrado y del año de construcción de los padrones urbanos en propiedad común."),
        "census-history": ("cambio-poblacion", "Cambio de población entre censos", "Cuánto creció o bajó la población de cada departamento y localidad entre los dos últimos censos."),
        "water-requests": ("reclamos-agua", "Reclamos de agua a OSE", "Reclamos por falta de agua, pérdidas y calidad del agua, por departamento, por año y en los últimos 12 meses."),
        "road-deaths": ("muertes-transito", "Muertes en el tránsito", "Personas muertas en siniestros de tránsito por departamento y seccional, por año."),
        "intercity-buses": ("omnibus-semana", "Ómnibus interdepartamentales por semana", "Cuántos ómnibus de larga distancia paran en cada departamento y localidad en una semana."),
        "agricultural-census": ("campo", "Uso del suelo rural, ganado y tamaño de las explotaciones", "Censo General Agropecuario por departamento y por área rural. Cada explotación cuenta entera donde tiene su casco."),
        "census-people": ("censo", "Personas y hogares por departamento y localidad", "Porcentajes del censo sobre edad, estudios, trabajo, vivienda y servicios del hogar."),
    }
    # Walking times join the streets, the addresses and each kind of place, so they are one source.
    walks = [item for item in data["indicadores"] if item["tema"] == "cercania"]
    if walks:
        checked = walks[0]["periodos"][0]["hasta"]
        add("caminata", "Minutos a pie hasta cada servicio", "Todo el país", "streets", "Mediana de los minutos a pie desde las viviendas hasta el lugar más cercano, por las calles de todo el país.",
            "/data/pais/mapa.json", checked, checked, "consultar_pais · indicador " + ", ".join(item["id"] for item in walks))
    series = [item for item in data["indicadores"] if item["tema"] not in ("lugares", "cercania")]
    for source in dict.fromkeys(item["fuente"] for item in series):
        own = [item for item in series if item["fuente"] == source]
        ident, title, description = titles[source]
        add(ident, title, "Todo el país", source, description, "/data/pais/mapa.json", min(p["desde"] for i in own for p in i["periodos"]),
            max(p["hasta"] for i in own for p in i["periodos"]), "consultar_pais · indicador " + ", ".join(item["id"] for item in own))
    for layer in data["lugares"]:
        checked = official[layer["fuente"]]["revisado"][:10]
        names.append(layer["archivo"].removeprefix("/data/"))
        add(layer["id"], f"{layer['etiqueta']} · todo el país", "Todo el país", layer["fuente"],
            f"{layer['etiqueta']} con su ubicación, departamento y seccional. " + (layer["nota"] or ""), layer["archivo"], checked, checked,
            f"extraer_dataset · fuente pais-{layer['id']} · consultar_pais · indicador lugares-{layer['id']}")
    return sources, names, data["generatedAt"]


SATELLITE_USE = "Datos abiertos de la NASA, de uso libre. Citá: NASA EOSDIS GIBS y ESDIS."
SATELLITE = {
    "sat-radar": ("Radar NISAR", "NASA · ISRO", "https://nisar-docs.asf.alaska.edu/worldview/", "Imágenes de radar de todo el país, que atraviesan las nubes, juntadas por vuelta de 12 días del satélite. Píxeles de 16 m."),
    "sat-foto": ("Fotos satelitales por mes", "NASA · ESA (Copernicus)", "https://www.earthdata.nasa.gov/data/projects/hls", "Fotos de Sentinel-2 corregidas por la NASA. En cada mes van arriba los días con menos nubes. Píxeles de 30 m."),
    "sat-agua": ("Agua en superficie e inundaciones", "NASA · JPL (OPERA)", "https://www.jpl.nasa.gov/go/opera/products/dswx-product-suite/", "Agua detectada con el radar de Sentinel-1, cada 12 días. Una crecida corta puede no verse."),
    "sat-humedad": ("Humedad del suelo", "NASA (SMAP)", "https://nsidc.org/data/spl4smgp", "Agua en los primeros 5 cm del suelo, según el satélite SMAP y un modelo. Tres fechas por mes, en cuadros de unos 9 km."),
    "sat-vegetacion": ("Vegetación por mes (NDVI)", "NASA · NOAA (VIIRS)", "https://www.earthdata.nasa.gov/topics/biosphere/ndvi", "Qué tan verde estuvo cada lugar, en promedio del mes. Cuadros de cerca de 1 km."),
    "sat-temperatura": ("Temperatura del suelo de día", "NASA · NOAA (VIIRS)", "https://www.earthdata.nasa.gov/topics/land-surface/land-surface-temperature", "Promedio mensual de la temperatura de la superficie en días sin nubes. No es la del aire."),
    "sat-cambios": ("Pérdida de vegetación por año", "NASA · JPL · Universidad de Maryland (OPERA)", "https://www.jpl.nasa.gov/go/opera/products/dist-product-suite/", "Lugares con una pérdida confirmada de vegetación en el año. No dice la causa. Píxeles de 30 m."),
    "sat-luces": ("Luces de noche", "NASA · NOAA (Black Marble)", "https://www.earthdata.nasa.gov/data/projects/black-marble", "La luz de cada lugar de noche, sin el efecto de la Luna. Una fecha por mes."),
}


def satellite_sources(root):
    """The images stay at NASA. The file lists the dates that cover the country."""
    data = load(root, "satelite.json")
    return [{"id": layer["id"], "title": title, "group": "Imágenes satelitales", "publisher": publisher, "url": url, "license": None, "reuseTerms": SATELLITE_USE,
             "description": description, "file": "/data/satelite.json", "date": layer["periodos"][-1]["hasta"], "from": layer["periodos"][0]["desde"], "fetchedAt": data["revisado"],
             "resourceUrl": data["fuente"], "mcp": f"consultar_satelite · capa {layer['id']} · filtro fecha y paginación"}
            for layer in data["capas"] for title, publisher, url, description in [SATELLITE[layer["id"]]]]


def moisture_source(root):
    data = load(root, "humedad.json")
    return {"id": "humedad-suelo", "title": "Humedad del suelo por departamento", "group": "Imágenes satelitales", "publisher": "NASA (SMAP)", "url": "https://nsidc.org/data/spl4smgp", "license": None, "reuseTerms": SATELLITE_USE,
            "description": "Agua en el primer metro de suelo, por día y departamento, y comparación de la última semana con las mismas fechas de otros años. Es la estimación de un modelo con datos de satélite en cuadros de unos 9 km. Atlas lee los valores de los colores de las imágenes oficiales.",
            "file": "/data/humedad-diaria.json", "date": data["semana"]["hasta"], "from": data["serie"]["desde"], "fetchedAt": data["revisado"], "resourceUrl": data["fuente"],
            "mcp": "consultar_humedad · filtros departamento, desde y hasta"}


# The timetable shortens the names of places in many ways.
SHORT_NAMES = [(r"\bp(?:l?za|la)\b\.?", "plaza"), (r"\bpque\b\.?", "parque"), (r"\bpta\b\.?", "punta"), (r"\bcno\b\.?", "camino"), (r"\bc\. ?vieja", "ciudad vieja"), (r"\bct?rio\b\.?", "cementerio"),
               (r"\bgta\b\.?(?: de)?", "gruta de"), (r"\bsta\b\.?", "santa"), (r"\bv\. ?(?=farre)", "villa "), (r"\bintercc?\b\.?|\binter\b\.", "intercambiador"), (r"\brbla\b\.?", "rambla"),
               (r"\bp\. ?(?=de la arena)", "paso "), (r"\btnal\b\.?", "terminal"), (r"\binstr(?:ucc)?\b\.?", "instrucciones"), (r"\bc\. ?mald\b\.?", "camino maldonado"), (r"\bbvar\b\.?", "bulevar"),
               (r"\bespana\b", "españa"), (r"\bcasab[oó]\b", "casabó"), (r"\bmalvin\b", "malvín"), (r"\bcolon\b", "colón"), (r"\bparque rodo\b", "parque rodó"), (r"\bsaint bois\b", "saint bois")]


def place_name(text):
    text = re.sub(r"[\s_]+", " ", text).strip(" .").lower()
    for pattern, full in SHORT_NAMES:
        text = re.sub(pattern, full + " ", text)
    return " ".join(word if i and word in ("de", "del", "la", "las", "los", "el", "y", "e") else word[:1].upper() + word[1:] for i, word in enumerate(text.split()))


def line_names(root):
    """'Plaza España – Punta Gorda' for each STM line: the ends of its variant with most departures."""
    path = root / "stm-line-details.json"
    if not path.exists():
        return {}
    names = {}
    for line in json.loads(path.read_text(encoding="utf-8"))["lines"]:
        main = max(line["variants"], key=lambda item: sum(item["departures"]))
        ends = re.sub(r"\s*(\([^)]*\)|/.*$)", "", re.sub(r"_\d*$", "", main["name"]))
        names[line["line"].replace(" ", "")] = " – ".join(place_name(part) for part in re.split(r"\s*-+(?:\s*-+)*\s*", ends) if part.strip(" ."))
    return names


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
    names = line_names(root)
    inputs = ["atlas.json", "neighborhoods.geojson", *(["stm-line-details.json"] if names else [])]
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
            "routes": [{"id": line, **({"name": names[line.replace(" ", "")]} if names.get(line.replace(" ", "")) else {}), "stops": {area: sorted(stops) for area, stops in sorted(by_area.items())}}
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
    stop_times = load(root, "stm/index.json") if (root / "stm/index.json").exists() else None
    if stop_times:
        names = (*names, "stm/index.json")
    sources = catalog_sources(atlas, population, parcels, valuations, gtfs, stop_times)
    action = load(root, "action.json")
    facts = load(root, "facts.json")
    names = (*names, "action.json", "facts.json")
    monthly = [c["monthly"]["periods"] for c in facts["comparisons"] if "monthly" in c]
    sources.append({
        "id": "hechos", "title": "Hechos · comparaciones por barrio y por mes", "group": "Calculados por Atlas",
        "publisher": "Atlas Uruguay · IM · Ministerio del Interior · INE", "url": "/hechos",
        "description": "Cada comparación explica la hipótesis, para qué sirve y sus límites. "
                       "Comparamos tasas por 1.000 habitantes, totales y cambios interanuales en Montevideo. "
                       "En los cruces de alumbrado mostramos las denuncias nocturnas y, como referencia, las de todas las horas.",
        "file": "/data/facts.json", "date": max(p[-1] for p in monthly), "from": min(p[0] for p in monthly),
        "generatedAt": facts["dataUpdatedAt"],
        "license": None, "reuseTerms": "SUR y denuncias · Licencia de Datos Abiertos de Uruguay. "
        "Barrios · Resolución IM 640/10. Consultá las condiciones del Censo 2023 en el INE. Citá a Atlas Uruguay y las fuentes.",
        "mcp": "consultar_hechos · tema, barrio, comparacion y anterior · extraer_dataset con fuente hechos",
        "sha256": hashlib.sha256((root / "facts.json").read_bytes()).hexdigest(),
    })
    sources.append({
        "id": "accion", "title": "Atlas Acción · seguimiento de reclamos", "group": "Calculados por Atlas",
        "publisher": "Atlas Uruguay · Intendencia de Montevideo", "url": "/accion",
        "description": "Reclamos de alumbrado, baches, bocas de tormenta y contenedores que se repiten cerca de una parada de ómnibus. "
                       "Se muestra la ubicación de la parada y el historial de cada caso. " + action["method"],
        "mcp": "consultar_accion · motivo 821 para alumbrado público · extraer_dataset con fuente accion",
        "generatedAt": action["generatedAt"],
        "file": "/data/action.json", "date": action["through"], "from": action["start"],
        "license": None, "reuseTerms": "SUR y paradas STM · Licencia de Datos Abiertos de Uruguay. "
        "Barrios · Resolución IM 640/10. Citá a Atlas Uruguay y las fuentes. Cada foto conserva sus condiciones de uso.",
        "sha256": hashlib.sha256((root / "action.json").read_bytes()).hexdigest(),
    })
    if gtfs:
        names = (*names, "gtfs.json", "gtfs-routes.geojson")
        for ident, filename, title in (
            ("stm-line-details", "stm-line-details.json", "Líneas, variantes y salidas del STM"),
            ("stm-corridors", "stm-corridors.geojson", "Corredores de líneas STM"),
        ):
            if not (root / filename).exists():
                continue
            data = load(root, filename)
            if data["sha256"] != gtfs["sha256"] or data["compiledAt"] != gtfs["compiledAt"]:
                raise ValueError(f"{filename} debe coincidir con el GTFS publicado")
            sources.append({"id": ident, "title": title, "group": "Transporte", "publisher": "Atlas Uruguay · Intendencia de Montevideo",
                            "url": gtfs["sourceUrl"], "description": data["description"], "file": "/data/" + filename,
                            "date": gtfs["feed"].get("validThrough"), "from": gtfs["feed"].get("validFrom"), "license": None,
                            "reuseTerms": "Datos derivados del GTFS oficial. Consultá las condiciones de la API de transporte de la Intendencia y citá la fuente.",
                            "parents": ["stm-gtfs"], "mcp": f"extraer_dataset · fuente {ident} · filtro por línea y paginación"})
            names = (*names, filename)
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
        ("urban-census", "Población por zona del censo 2023", "INE", "4066deb1-cd58-4b37-a898-e66f310ea806",
         "Uso libre con cita al INE.", "Cuántas personas viven en cada zona del Censo 2023 (campo POB_TOT_23), con su contorno y código. "
         "Sumadas, no dan exactamente el total por barrio del censo."),
        ("urban-streets", "Calles para calcular recorridos", "Intendencia de Montevideo", "14264354-5ed5-4ecf-86e8-7d2188af59bc",
         "Uso libre · Resolución IM 640/10.", "Las calles de Montevideo que usamos para calcular cuánto se tarda a pie o en vehículo. "
         "Las rutas nacionales solo cuentan en vehículo. No incluye calles proyectadas, carriles exclusivos ni calles fuera de Montevideo.")]:
        filename = ident + ".geojson"
        data = load(root, filename)
        sources.append({"id": ident, "title": title, "publisher": org, "group": "Población" if ident == "urban-census" else "Territorio",
                        "url": "https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/" + uuid,
                        "file": "/data/" + filename, "date": "2023" if ident == "urban-census" else None,
                        "from": None, "license": None, "reuseTerms": terms, "description": description,
                        **{k: data[k] for k in ("resourceUrl", "fetchedAt", "sha256", "received", "published")}})
    parents = ["urban-census", "urban-streets", "boundaries", *access["dates"]]
    walking = (" Usamos el Censo 2023 y un punto dentro de cada zona, unido a la calle más cercana por hasta 200 m. "
               "Caminando, 15 minutos son 1.200 m. No revisamos veredas, cruces ni cupos. Las zonas que no se conectan con las calles quedan fuera.")
    security = load(root, "security.json")
    lighting = load(root, "alumbrado.json")
    recorded = {entry["file"]: entry["sha256"] for entry in security["inputs"] + lighting["inputs"]}
    if any(recorded[entry["file"]] != entry["sha256"] for entry in hashes(root, recorded)):
        raise ValueError("Recalcular Seguridad con scripts/build-security.py")
    names = (*names, "security.json", "seccionales.geojson", "microzonas.geojson", "alumbrado.json", "alumbrado-100m.json")
    grid = load(root, "alumbrado-100m.json")
    zones = load(root, "microzonas.geojson")
    sources.append({
        "id": "microzonas", "title": "Límites de microzonas delictivas", "group": "Seguridad",
        "publisher": "Atlas Uruguay", "license": None, "reuseTerms": DAG + " · Resolución IM 640/10",
        "url": "/calor?mapa=microzonas", "file": "/data/microzonas.geojson", "parents": ["seccionales", "boundaries"],
        "description": "Intersecciones entre barrios y seccionales de 2024. Las menores de 5 ha se unen a una zona mayor del mismo barrio. El ID combina barrio y seccional principal.",
        "date": "2024", "from": None, "mcp": "extraer_dataset · fuente microzonas",
        "generatedAt": zones["generatedAt"], "sha256": recorded["microzonas.geojson"],
        "barriosSha256": zones["barriosSha256"], "seccionalesSha256": zones["seccionalesSha256"],
    })
    precincts = load(root, "seccionales.geojson")
    sources.append({
        "id": "seccionales", "title": "Seccionales policiales de Montevideo", "group": "Seguridad",
        "publisher": "Ministerio del Interior", "license": DAG, "reuseTerms": DAG,
        "url": "https://catalogodatos.gub.uy/dataset/tic-ministerio-del-interior-seccionales-policiales",
        "description": "Jurisdicciones policiales de Montevideo según el Ministerio del Interior. Excluyen Prefectura. Los límites pueden cambiar.",
        "date": "2024", "from": None, "file": "/data/seccionales.geojson", "mcp": "extraer_dataset · fuente seccionales",
        **{k: precincts[k] for k in ("resourceUrl", "generatedAt", "sha256", "received", "published")},
    })
    traffic = load(root, "traffic.json")
    names = (*names, "traffic.json")
    periods = traffic["periodos"]
    query = "extraer_dataset · fuente hechos-transito · tabla zonas, barrios, esquinas u horas"
    for ident, title, publisher, dataset, period, description in [
            ("multas-transito", "Multas de tránsito", "Intendencia de Montevideo", "intendencia-montevideo-multas-de-transito", periods["multas"],
             f"Cada multa de tránsito con su artículo, fecha y esquina. La última publicación es de {periods['multas'][1]}."),
            ("lesionados-transito", "Personas lesionadas en siniestros de tránsito", "UNASEV · Intendencia de Montevideo",
             "intendencia-montevideo-base-anual-de-personas-lesionadas-en-siniestros-de-transito", periods["siniestros"],
             f"Personas heridas o fallecidas en siniestros de tránsito en Montevideo, con hora y lugar. Atlas usa {periods['siniestros'][1]}, el último año publicado."),
            ("fallecidos-transito", "Fallecidos en siniestros de tránsito", "UNASEV", "unasev-fallecidos_siniestros_transito", periods["fallecidos"],
             "Personas fallecidas en siniestros de tránsito, con fecha y lugar. Atlas usa las de Montevideo."),
            ("conteo-vehicular", "Conteo de vehículos en avenidas", "Intendencia de Montevideo",
             "intendencia-montevideo-conteo-vehicular-en-las-principales-avenidas-de-montevideo", [periods["conteo"][0], periods["conteo"][-1]],
             f"Vehículos que cuentan los sensores de las avenidas cada 5 minutos. Atlas usa marzo, junio y octubre de {periods['siniestros'][1]}.")]:
        sources.append({"id": ident, "title": title, "group": "Tránsito", "publisher": publisher,
                        "url": "https://catalogodatos.gub.uy/dataset/" + dataset, "license": DAG, "description": description,
                        "file": None, "date": period[1], "from": period[0] if period[0] != period[1] else None, "mcp": query})
    sidewalks = load(root, "veredas.geojson")
    names = (*names, "veredas.geojson")
    sources.append({"id": "veredas", "title": "Relevamiento de accesibilidad de veredas", "group": "Servicios urbanos",
                    "publisher": "Intendencia de Montevideo", "license": DAG, "file": "/data/veredas.geojson",
                    "url": "https://ckan.montevideo.gub.uy/dataset/datos-de-accesibilidad-de-veredas",
                    "description": "Veredas que la Intendencia revisó en persona: superficie, ancho, rampas y peligros. No cubre toda la ciudad. "
                                   "Las fechas salen de las fotos. Atlas agrega la calle más cercana y el barrio.",
                    "date": sidewalks["hasta"], "from": sidewalks["desde"], "fetchedAt": sidewalks["generatedAt"], "mcp": "extraer_dataset · fuente veredas",
                    **{key: sidewalks[key] for key in ("resourceUrl", "generatedAt", "checkedAt", "sha256")}})
    plan = load(root, "plan-veredas.geojson")
    sidewalk_facts = load(root, "hechos-veredas.json")
    if hashes(root, [entry["file"] for entry in sidewalk_facts["inputs"]]) != sidewalk_facts["inputs"]:
        raise ValueError("Recalcular los Hechos de veredas con scripts/build-sidewalk-facts.py")
    names = (*names, "plan-veredas.geojson", "hechos-veredas.json")
    published = [item["publicado"] for item in plan["listas"] if item["publicado"]]
    sources.append({"id": "plan-veredas", "title": "Padrones del Plan Veredas", "group": "Servicios urbanos",
                    "publisher": "Intendencia de Montevideo", "license": None, "reuseTerms": "Consultar a la Intendencia de Montevideo",
                    "url": plan["resourceUrl"], "file": "/data/plan-veredas.geojson",
                    "description": "Padrones que la Intendencia incluyó en el plan de reparación de veredas. La lista oficial trae los números y los metros de vereda por reparar. "
                                   "Atlas agrega el dibujo de cada padrón según el catastro, el barrio y si da a una de las calles anunciadas.",
                    "date": max(published, default=None), "from": None, "mcp": "extraer_dataset · fuente plan-veredas, con padron opcional",
                    "parents": ["parcels", "urban-streets", "boundaries"],
                    **{key: plan[key] for key in ("resourceUrl", "generatedAt", "checkedAt", "sha256")}})
    layers = [
        ("veredas", "Estado de las veredas", "veredas.geojson",
         "Estado de cada vereda que relevó la Intendencia: sin vereda, incompleta, inadecuada, regular o aceptable. Puede haber cambiado desde entonces.",
         sidewalks["desde"], sidewalks["hasta"], ["veredas", "urban-streets", "boundaries"]),
        ("tendencias", "Reclamos en aumento", "profiles.json", "Cuántos reclamos más o menos recibió la Intendencia en los últimos 3, 6 o 12 meses, comparando con los mismos meses del año anterior. Muestra en cuántos meses subieron y el total de la ciudad.",
         sur["observedFrom"], sur["observedThrough"], ["sur", "boundaries"]),
        ("transporte", "Zonas con pocos ómnibus", "urban.json", "Cuántos ómnibus por hora pasan por la mejor parada a 400 m o menos de cada zona, en línea recta, según el horario previsto. Se compara con el lunes a las 8. Usa las zonas con personas del Censo 2023.",
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), ["urban-census", "stm-gtfs", "boundaries"]),
        ("brechas", "Servicios que faltan", "urban.json", "Qué servicios quedan a más de 15 minutos a pie y si falta una parada con 6 ómnibus por hora o más a 400 m en línea recta. Cada servicio elegido suma uno." + walking,
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), [*parents, "stm-gtfs"]),
        ("caminata", "Servicios a 15 minutos a pie", "urban.json", "Cuántos tipos de servicio quedan a 15 minutos a pie o menos desde cada zona con personas. Podés elegir la edad, que cambia el paso: "
         "71 metros por minuto de 5 a 10 años, 80 de 20 a 59, 75 de 60 a 79 y 57 desde los 80. Son promedios de personas sanas en terreno llano "
         "(Voss y otros, 2020, para niños; Bohannon y Andrews, 2011, para el resto). No sabemos cuántas personas de cada edad viven en cada zona. "
         "También podés contar el estado de las veredas relevadas: suma 3 % de tiempo en las regulares hasta los 59 años y 8 % desde los 60, según mediciones en piso desparejo, "
         "y 50 % donde faltan, están incompletas o no se pueden transitar. Ese 50 % es un supuesto, tomado de un estudio con GPS en Toronto sobre qué calles prefiere la gente. "
         "Las zonas con menos de la mitad del recorrido relevado quedan fuera de esa vista." + walking.replace("Caminando, 15 minutos son 1.200 m. ", "").replace("No revisamos veredas, cruces", "No revisamos cruces"),
         None, urban["streets"][:10], [*parents, "veredas"]),
        ("inversion", "Dónde sumar un servicio", "urban.json",
         "Simula, zona por zona y con el Censo 2023, dónde convendría sumar un servicio nuevo. Podés elegir el tiempo máximo: de 1 a 15 minutos a pie (80 m por minuto) "
         "o de 1 a 5 minutos en vehículo (24 km/h, sin tránsito ni tiempo de salida, con todas las calles en ambos sentidos y sin calles peatonales). "
         "Desde la zona hasta la calle se mide en línea recta, hasta 200 m, y los servicios se ubican sobre la calle. "
         "Hay tres objetivos: cubrir a más personas (las que hoy están lejos y pasarían a estar cerca), acortar recorridos (quienes ya están cerca y ahorrarían de 1 a 5 minutos) "
         "y ahorrar tiempo total (los minutos que ahorra cada persona en un viaje de ida). Para el ahorro, el recorrido de hoy se cuenta hasta 15 minutos a pie o 5 en vehículo. "
         "Se cuentan personas de todas las edades. Si ya elegiste un primer lugar, se mide lo que suma un segundo. También se muestra cómo cambian el valor y el puesto con un minuto más o menos. "
         "Los valores iniciales son supuestos de Atlas, no metas oficiales. En salud se comparan todos los centros de ASSE o solo el primer nivel, sin las unidades con PPL en el nombre, "
         "que atienden a personas privadas de libertad; también se muestra el resultado con la otra lista. En paradas, la opción del STM pide 6 ómnibus por hora o más en la hora elegida. "
         "Solo se cuentan cargadores públicos de UTE y contenedores que no figuran como fuera de uso. Hay vistas de los lugares que ya existen y de los que no se pudieron calcular.",
         None, urban["streets"][:10], ["urban-census", "urban-streets", "boundaries", "stm-gtfs", *urban["dates"]]),
        ("frecuencia", "Ómnibus por hora", "frequency.json", "Cuántos ómnibus salen de cada parada en cada una de las 168 horas de una semana normal, de lunes a domingo, según el horario previsto. No cuenta los ómnibus que terminan su viaje en la parada. En el mapa, cada cuadrado de unos 400 m de lado muestra la parada con más ómnibus.",
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), ["stm-gtfs"]),
        ("suelo", "Valor del terreno", "land.json", "Cuánto vale un metro cuadrado de terreno según el avalúo oficial, en cuadrados de 250 m. Usamos el valor del medio de cada cuadrado. No es el precio de venta. Cada padrón común se ubica por el centro del rectángulo que lo contiene.",
         None, land["period"], ["valuations", "parcels"]),
        ("servicios", "Servicios cerca", "access.json", "A cuántos metros en línea recta está el servicio más cercano de cada tipo, desde el centro de cada cuadrado de 250 m. Cada lista de servicios tiene su propia fecha en el archivo.",
         min(access["dates"].values()), max(access["dates"].values()), [*access["dates"], "boundaries"]),
        ("delitos", "Denuncias de delitos", "profiles.json", "Cuántas denuncias hubo en cada barrio, mes a mes, por tipo de delito y según la fecha del hecho. Son las mismas series de las fichas de barrio.",
         crime["observedFrom"], crime["observedThrough"], ["crime", "boundaries"]),
        ("recoleccion", "Recolección de basura", "collection.geojson", "Cuántos días pasaron desde que el camión vació cada contenedor por última vez.",
         None, collection["observedAt"], ["collection"]),
        ("poblacion", "Densidad de población", "profiles.json", "Cuántas personas viven por kilómetro cuadrado en cada barrio, en cada censo. La población y la superficie están en las fichas de barrio.",
         "2011", "2023", ["census-2011", "census-2023", "boundaries"]),
        ("nocturno", "Ómnibus de noche", "frequency.json", "En cuántas de las horas entre las 22 y las 5 pasa al menos un ómnibus, según el horario previsto, para cada noche de la semana y en cuadrados de unos 400 m.",
         gtfs["feed"].get("validFrom"), gtfs["feed"].get("validThrough"), ["stm-gtfs"]),
        ("lineas", "Líneas cercanas", "access.json", "Cuántas líneas distintas del STM tienen una parada a 400, 800 o 1.200 m en línea recta del centro de cada cuadrado de 250 m. El archivo agrupa cada línea según la distancia más corta a la que aparece.",
         None, access["dates"]["bus-stops"], ["bus-stops", "boundaries"]),
        ("cambio", "Cambio de población", "profiles.json", "Cuánto creció o bajó, en porcentaje, la cantidad de personas de cada barrio entre los censos de 2011 y 2023.",
         "2011", "2023", ["census-2011", "census-2023", "boundaries"]),
        ("reclamos", "Reclamos a la Intendencia", "profiles.json", "Cuántos reclamos recibió la Intendencia en cada barrio, mes a mes, por tipo de problema. Cada tipo empieza en una fecha distinta.",
         sur["observedFrom"], sur["observedThrough"], ["sur", "boundaries"]),
    ]
    for key, category, name, nearest in [
            ("paradas", "Ómnibus", "paradas", "la parada de ómnibus del STM más cercana"),
            ("salud", "Salud (ASSE)", "centros de ASSE", "el centro de ASSE más cercano"),
            ("educacion", "Educación", "centros educativos", "el centro educativo público más cercano (escuela, jardín, liceo o UTU)"),
            ("caif", "CAIF", "centros CAIF", "el centro CAIF más cercano"),
            ("espacios", "Espacios públicos", "espacios públicos", "la plaza, playa u otro espacio público más cercano"),
            ("reciclaje", "Reciclaje", "reciclaje", "el punto de reciclaje de residuos secos más cercano")]:
        parents = access["categories"][category]
        dates = sorted(access["dates"][source] for source in parents)
        layers.append((key, f"Distancia a {name}", "access.json",
                       f"A cuántos metros en línea recta está {nearest}, desde el centro de cada cuadrado de 250 m.",
                       dates[0] if dates[0] != dates[-1] else None, dates[-1], [*parents, "boundaries"]))
    layers.append(("alumbrado", "Reclamos de alumbrado", "alumbrado.json",
                   "Reclamos al SUR por barrio y meses con reclamos. Un mismo problema puede generar varios avisos.",
                   lighting["desde"], lighting["hasta"], ["sur", "boundaries"]))
    layers.append(("alumbrado-100m", "Alumbrado cada 100 m", "alumbrado-100m.json",
                   "Reclamos de alumbrado y meses con reclamos en cuadros de 100 m de lado. Se muestran solo cuadros con avisos. Una falla puede generar varios avisos.",
                   grid["desde"], grid["hasta"], ["sur", "boundaries"]))
    reports = " Denuncias por barrio, incluidas las tentativas. Todo el día o de 22 a 04:59, hora local."
    for key, title, detail, parents in [
            ("microzonas", "Microzonas delictivas", "Arrebatos a transeúntes y rapiñas a transeúntes o motociclistas por cruce de barrio y seccional. Incluye tentativas. Permite elegir categoría y horario. Excluye Prefectura. Las intersecciones menores de 5 ha se agrupan dentro del barrio.", ["crime", "microzonas"]),
            ("arrebatos", "Arrebatos a transeúntes", "Hurtos clasificados como arrebatos a transeúntes." + reports, ["crime", "boundaries"]),
            ("rapinas-peatones", "Rapiñas a transeúntes", "Rapiñas a personas que iban a pie." + reports, ["crime", "boundaries"]),
            ("rapinas-motociclistas", "Rapiñas a motociclistas", "La víctima iba en moto." + reports, ["crime", "boundaries"]),
            ("homicidios", "Homicidios por seccional", "Víctimas de homicidios dolosos consumados según la jurisdicción registrada. Los conteos de 1 a 4 se agrupan. Los límites pueden haber cambiado.", ["crime", "seccionales"])]:
        data = security["mapas"][key]
        layers.append((key, title, "security.json", detail, data["desde"], data["hasta"], parents))
    for key, title, detail, source, parents in [
            ("siniestros", "Siniestros de tránsito", f"Siniestros con personas lesionadas o fallecidas en cuadrados de 500 m. Permite ver solo los graves o fatales. {periods['siniestros'][1]} es el último año publicado con ubicación.", "siniestros", ["lesionados-transito", "boundaries"]),
            ("multas", "Multas de tránsito", f"Multas en cuadrados de 500 m: velocidad y luz roja puestas por inspectores, estacionamiento y cámaras fijas. La última publicación es de {periods['multas'][1]}.", "multas", ["multas-transito", "boundaries"]),
            ("fallecidos", "Muertes en el tránsito", f"Personas fallecidas en siniestros de tránsito en cada barrio, sumando de {periods['fallecidos'][0]} a {periods['fallecidos'][1]}.", "fallecidos", ["fallecidos-transito", "boundaries"])]:
        first, last = periods[source]
        layers.append((key, title, "traffic.json", detail, first if first != last else None, last, parents))
    for key, title, filename, description, start, end, parents in layers:
        terms = sorted({s.get("reuseTerms") or s["license"] or f'Consultar a {s["publisher"]}'
                        for s in sources if s["id"] in parents})
        sources.append({"id": "calor-" + key, "title": title, "group": "Mapas de calor",
                        "publisher": "Atlas Uruguay", "url": "/calor?mapa=" + key,
                        "description": description, "mcp": "consultar_calor · mapa " + key,
                        "file": "/data/" + filename, "date": end, "from": start, "license": None,
                        "reuseTerms": " · ".join(terms), "parents": parents})
        if key in ("alumbrado", "alumbrado-100m"):
            data = grid if key == "alumbrado-100m" else lighting
            sources[-1].update(resourceUrl=data["resourceUrl"], generatedAt=data["generatedAt"], tema="Alumbrado")
        elif filename == "traffic.json":
            sources[-1].update(generatedAt=traffic["generatedAt"], tema="Tránsito")
            continue
        elif filename == "security.json":
            data = security["mapas"][key]
            sources[-1].update(resourceUrl=data["resourceUrl"], generatedAt=security["generatedAt"], tema="Seguridad")
        else:
            continue
        if "sha256" in data:
            sources[-1]["sha256"] = data["sha256"]
    sources.append({"id": "hechos-transito", "title": "Hechos de tránsito", "group": "Calculados por Atlas", "publisher": "Atlas Uruguay",
                    "url": "/hechos?tema=transito", "license": None, "reuseTerms": DAG + " · Resolución IM 640/10",
                    "description": f"Multas y siniestros por cuadrados de 500 m, barrio, esquina y hora. Las multas llegan hasta {periods['multas'][1]} y los siniestros son de {periods['siniestros'][1]}, el último año publicado con ubicación.",
                    "file": "/data/traffic.json", "date": periods["siniestros"][1], "from": periods["multas"][0], "mcp": query,
                    "generatedAt": traffic["generatedAt"], "parents": [*traffic["fuentes"], "boundaries"]})
    sources.append({"id": "hechos-veredas", "title": "Hechos de veredas", "group": "Calculados por Atlas", "publisher": "Atlas Uruguay",
                    "url": "/hechos?tema=veredas", "license": None, "reuseTerms": DAG + " · Lista del Plan Veredas: consultar a la Intendencia de Montevideo",
                    "description": "Padrones del Plan Veredas por barrio, avenidas que prioriza, accesibilidad de las veredas relevadas y reclamos por raíces y veredas.",
                    "file": "/data/hechos-veredas.json", "date": sidewalk_facts["reclamos"]["hasta"], "from": None, "mcp": "extraer_dataset · fuente hechos-veredas",
                    "generatedAt": sidewalk_facts["generatedAt"], "parents": ["plan-veredas", "veredas", "sur", "boundaries"]})
    investment = next(s for s in sources if s["id"] == "calor-inversion")
    investment["resourceUrl"] = "/data/urban-drive.json"
    investment["models"] = {"general": "/data/urban.json", "vehiculo": "/data/urban-drive.json"}
    names = (*names, *(overlay["url"].removeprefix("/data/") for overlay in atlas["overlays"]))
    national, national_names, national_date = national_sources(root)
    sources.extend(national)
    names = (*names, *national_names)
    # The first editions had no satellite images.
    satellite_date = ""
    if (root / "satelite.json").exists():
        sources.extend(satellite_sources(root))
        names = (*names, "satelite.json")
        satellite_date = json.loads((root / "satelite.json").read_text())["revisado"]
    if (root / "humedad.json").exists():
        sources.append(moisture_source(root))
        names = (*names, "humedad.json", "humedad-diaria.json")
        satellite_date = max(satellite_date, sources[-1]["fetchedAt"])
    generated = max(atlas["generatedAt"], *(overlay["fetchedAt"] for overlay in atlas["overlays"]))
    if graph is not None:
        graph["generatedAt"] = generated
    write(root, "catalog.json", {"version": 1, "generatedAt": max(generated, national_date, satellite_date, traffic["generatedAt"], sidewalks["generatedAt"], plan["generatedAt"], sidewalk_facts["generatedAt"], action["generatedAt"], lighting["generatedAt"], security["generatedAt"], urban["census"], urban["streets"]),
                                 "inputs": hashes(root, names), "sources": sources})
    if graph is not None:
        write(root, "graph.json", graph)
    print(f"Catálogo: {len(sources)} fuentes")


if __name__ == "__main__":
    main()
