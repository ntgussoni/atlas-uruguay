"""Prebuilt files for the national map of the site: areas, totals by area and places.

They are read from the published release, so the map never shows data that did not pass its checks.
"""
import json
import os
import re
from pathlib import Path

import duckdb
import numpy
import pandas
import shapely
from pyproj import Transformer

from . import stands
from .buses import network
from .fetch import SourceError
from .geo import DEPARTMENTS
from .names import spanish
from .release import assign, local
from .store import ROOT, read_json, work_dir
from .walking import LONGEST, METRES_PER_MINUTE, Streets, middle, project

OUT = ROOT / "public/data/pais"
AREAS = {"departamento": "department", "seccional": "police_precinct", "barrio": "neighborhood", "localidad": "census_locality", "zona": "census_segment"}
# The areas of the agricultural census only have the values of that census, so they stay out of the rest.
FARMING = "agricultural_area"
# Census segments are many, so their values and outlines have their own files and load with each department.
MAIN = ("departamento", "seccional", "barrio", "localidad")
# Precincts share the simplified edge, about 150 m. The joined departments carry noise on their shared edges
# that blocks that method, so each one is simplified by itself, to about 80 m.
SIMPLIFY = {"departamento": (shapely.simplify, 0.0008), "seccional": (shapely.coverage_simplify, 0.0015),
            "barrio": (shapely.coverage_simplify, 0.0001), "localidad": (shapely.simplify, 0.0003), "zona": (shapely.coverage_simplify, 0.0004),
            # The official outlines do not match each other exactly, so each one is simplified by itself.
            "agro": (shapely.simplify, 0.0012)}
CITY = 0.0002
# Square degrees, about 10 hectares.
SPECK = 1e-5
# A layer or series that loses more than this keeps the published file.
MAX_DROP = 0.35
FAR = 0.2

THEMES = {"seguridad": "Seguridad", "poblacion": "Población", "hogares": "Hogares y agua", "cercania": "Cerca de casa", "catastro": "Catastro",
          "transporte": "Transporte y tránsito", "campo": "Campo", "lugares": "Lugares"}
PER = {1000: "cada 1.000 habitantes", 10000: "cada 10.000 habitantes", 100000: "cada 100.000 habitantes"}

# id, theme, source, indicator in the release, label, unit, rate base, areas, what it measures
CRIME = "Denuncias según la fecha del hecho. Incluyen tentativas. No son todos los delitos que ocurren."
OSE = "Reclamos que recibió OSE. Los cuenta cuando los resuelve, así que a los últimos meses les pueden faltar algunos."
SERIES = [
    ("hurtos", "seguridad", "crime-reports", "theft", "Hurtos", "denuncias", 1000, ("departamento", "seccional", "barrio"), CRIME),
    ("rapinas", "seguridad", "crime-reports", "robbery", "Rapiñas", "denuncias", 1000, ("departamento", "seccional", "barrio"), CRIME),
    ("lesiones", "seguridad", "crime-reports", "injuries", "Lesiones", "denuncias", 1000, ("departamento", "seccional", "barrio"), CRIME),
    ("abigeato", "seguridad", "crime-reports", "cattle-theft", "Abigeato", "denuncias", 1000, ("departamento", "seccional"), "Robo de ganado. " + CRIME),
    ("violencia-domestica", "seguridad", "crime-reports", "domestic-violence", "Violencia doméstica", "denuncias", 1000, ("departamento", "barrio"),
     CRIME + " Por privacidad, la fuente no la publica por seccional."),
    ("homicidios", "seguridad", "homicides", "homicides", "Homicidios", "víctimas", 100000, ("departamento",),
     "Víctimas de homicidio. En departamentos con poca población, un solo caso mueve mucho la tasa. Algunos casos no indican el departamento y no se cuentan."),
    ("roturas-agua", "hogares", "water-main-breaks", "water-main-breaks", "Roturas de cañerías de agua", "roturas", 1000, ("departamento", "localidad"),
     "Roturas que registró OSE en la red de agua potable."),
    ("falta-agua", "hogares", "water-requests", "no-water", "Reclamos por falta de agua", "reclamos", 1000, ("departamento",), OSE),
    ("perdidas-agua", "hogares", "water-requests", "leaks", "Reclamos por pérdidas de agua", "reclamos", 1000, ("departamento",), OSE),
    ("calidad-agua", "hogares", "water-requests", "water-quality-requests", "Reclamos por la calidad del agua", "reclamos", 1000, ("departamento",), OSE),
    ("muertes-transito", "transporte", "road-deaths", "road-deaths", "Muertes en el tránsito", "personas", 100000, ("departamento", "seccional"),
     "Personas que murieron en siniestros de tránsito. La Unasev no publicó archivos con años más nuevos."),
]
SHARES = [
    ("menores-15", "poblacion", "age-0-14", "Menores de 15 años", "% de las personas"),
    ("mayores-65", "poblacion", "age-65", "Personas de 65 años o más", "% de las personas"),
    ("nacidos-exterior", "poblacion", "born-abroad", "Personas nacidas en otro país", "% de las personas"),
    ("universidad", "poblacion", "university", "Llegaron a la universidad", "% de las personas de 25 años o más"),
    ("desocupacion", "poblacion", "unemployed", "Buscan trabajo", "% de quienes trabajan o buscan trabajo"),
    ("saneamiento", "hogares", "sewer", "Con conexión al saneamiento", "% de los hogares"),
    ("agua-red", "hogares", "water-network", "Con agua de la red", "% de las viviendas"),
    ("internet", "hogares", "internet", "Con internet", "% de los hogares"),
    ("computadora", "hogares", "computer", "Con computadora", "% de los hogares"),
    ("propia", "hogares", "owner", "Con vivienda propia", "% de los hogares"),
    ("alquiler", "hogares", "renting", "Que alquilan", "% de los hogares"),
    ("inundadas", "hogares", "flooded", "Inundadas en los últimos cinco años", "% de las viviendas"),
]
PUBLIC_SPACE = ("properties->>'type' IN ('PLAZA', 'PARQUE', 'PLAYA', 'COSTANERO', 'PUBLICO', 'PLAZA DE DEPORTES') "
                "AND (properties->>'restricted') IS DISTINCT FROM 'SI'")
SPACES = {"PLAZA": "Plaza", "PARQUE": "Parque", "PLAYA": "Playa", "COSTANERO": "Espacio costero", "PUBLICO": "Espacio libre público",
          "PLAZA DE DEPORTES": "Plaza de deportes"}
LEVELS = {"PRIMER NIVEL": "Primer nivel de atención", "SEGUNDO NIVEL": "Segundo nivel de atención", "TERCER NIVEL": "Tercer nivel de atención"}


def pick(key, names=None):
    def detail(p):
        value = p.get(key)
        return (names or {}).get(value, value if names is None else None)
    return detail


# id, group, source, kinds, label, singular, icon, color, filter, detail, note
# The price list mixes pharmacies with supermarkets and only the chain tells them apart.
PHARMACY = "coalesce(properties->>'chain' IN ('Farmashop', 'San Roque', 'Pigalle', 'FarmaGlobal'), false)"

PLACES = [
    ("espacios-publicos", "Espacios", "parks", ("open-space",), "Parques, plazas y playas", "Espacio público", "tree", "#2f8f4e", PUBLIC_SPACE, pick("type", SPACES),
     "Dejamos afuera canteros, rotondas, clubes, cementerios y espacios con acceso restringido."),
    ("areas-protegidas", "Espacios", "protected-areas", ("protected-area",), "Áreas protegidas", "Área protegida", "tree", "#56702b", None, pick("category"), None),
    ("centros-deportivos", "Espacios", "sports-centers", ("sports-center", "transferred-sports-center", "shared-sports-center"), "Centros deportivos públicos",
     "Centro deportivo", "people", "#8a5a00", None, pick("type"), None),
    ("salud-asse", "Salud", "public-health-centers", ("health-center",), "Centros de salud de ASSE", "Centro de salud", "health", "#c23b4b", None,
     pick("level", LEVELS), "Solo los centros públicos de ASSE."),
    ("desfibriladores", "Salud", "defibrillators", ("defibrillator",), "Desfibriladores", "Desfibrilador", "emergency", "#d1495b", None, pick("hours"), None),
    ("escuelas", "Educación", "primary-schools", ("primary-school",), "Escuelas públicas", "Escuela", "school", "#1f6fc4", None, None, None),
    ("liceos", "Educación", "secondary-schools", ("secondary-school",), "Liceos públicos", "Liceo", "school", "#5a46b8", None, None, None),
    ("utu", "Educación", "technical-schools", ("technical-school",), "UTU", "Sede de UTU", "school", "#a0459b", None, None, None),
    ("formacion-docente", "Educación", "teacher-training", ("teacher-training",), "Formación docente", "Centro de formación docente", "school", "#4b5fa8", None, None, None),
    ("universidades", "Educación", "public-universities", ("udelar-site", "utec-site"), "Udelar y UTEC", "Sede universitaria", "school", "#17369c", None, None, None),
    ("caif", "Educación", "caif-centers", ("caif-center",), "Centros CAIF", "Centro CAIF", "care", "#b85c00", None, None, None),
    ("mutualistas", "Salud", "private-education-and-health", ("mutualista-site",), "Mutualistas", "Sede de mutualista", "health", "#a8557a", None, None,
     "Lista del ministerio de vivienda, con sedes centrales y secundarias."),
    ("escuelas-privadas", "Educación", "private-education-and-health", ("private-school",), "Escuelas y jardines privados", "Escuela o jardín privado", "school", "#4d8fc9", None, None,
     "Lista del ministerio de vivienda. Algunos centros no tienen nombre en la fuente."),
    ("liceos-privados", "Educación", "private-education-and-health", ("private-high-school",), "Liceos privados", "Liceo privado", "school", "#8b7bd6", None, None,
     "Lista del ministerio de vivienda."),
    ("universidades-privadas", "Educación", "private-education-and-health", ("private-university",), "Universidades privadas", "Universidad privada", "school", "#4f64b5", None, None, None),
    ("supermercados", "Servicios", "supermarket-prices", ("supermarket",), "Supermercados y autoservicios", "Supermercado", "store", "#9a6a00", f"NOT {PHARMACY}", None,
     "Solo los que declaran sus precios al Ministerio de Economía, con algunos comercios de otro tipo. No son todos los del país."),
    ("farmacias", "Salud", "supermarket-prices", ("supermarket",), "Farmacias de cadena", "Farmacia", "health", "#2f8a6b", PHARMACY, None,
     "Solo las cadenas que declaran sus precios al Ministerio de Economía. Faltan las farmacias de barrio y otras cadenas."),
    ("comisarias", "Seguridad", "police-stations", ("police-station",), "Comisarías", "Comisaría", "shield", "#29406b", None, None, None),
    ("bomberos", "Seguridad", "fire-stations", ("fire-station",), "Bomberos", "Destacamento de bomberos", "fire", "#c8401f", None, None, None),
    ("violencia-domestica-unidades", "Seguridad", "domestic-violence-units", ("domestic-violence-unit",), "Unidades de violencia doméstica y género",
     "Unidad especializada", "shield", "#7a3d8f", None, None, None),
    ("reciclaje", "Servicios", "recycling-points", ("recycling-point",), "Puntos de reciclaje", "Punto de reciclaje", "recycle", "#2b7a63", None, None, None),
    ("cargadores", "Servicios", "ev-chargers", ("ev-charger",), "Cargadores eléctricos de UTE", "Cargador", "charger", "#0f7f8c", None, pick("access"), None),
    ("obras-publicas", "Obras y vivienda", "public-works", ("public-work", "transport-work"), "Obras públicas", "Obra", "road", "#94600e", None, pick("category"),
     "Solo las obras que la fuente ubica en el mapa."),
    ("asentamientos", "Obras y vivienda", "informal-settlements", ("informal-settlement",), "Asentamientos", "Asentamiento", "neighborhood", "#8c4a3c", None, None, None),
    ("inundaciones", "Ambiente", "flood-areas", ("past-flood", "flood-area-high", "flood-area-medium", "flood-area-low"), "Zonas inundables", "Zona inundable",
     "water", "#2276b5", None, pick("river"), "Zonas con riesgo de inundación y crecidas pasadas que mapeó el ministerio. No cubre todas las ciudades."),
    ("incendios", "Ambiente", "wildfires", ("wildfire",), "Incendios forestales", "Incendio forestal", "fire", "#b3471d", None, None, None),
    ("vertederos", "Ambiente", "landfills", ("active-landfill",), "Vertederos en uso", "Vertedero", "trash", "#6b5b45", None, None, None),
    ("patrimonio", "Espacios", "heritage", ("heritage-site",), "Patrimonio histórico", "Sitio patrimonial", "records", "#7b5a2e", None, None, None),
    ("siniestros-fatales", "Rutas", "road-deaths", ("fatal-crash",), "Siniestros de tránsito fatales", "Siniestro fatal", "car", "#a3263c", None, pick("year"),
     "Cada punto es un siniestro donde murió al menos una persona. La Unasev no publicó archivos con años más nuevos."),
    ("paradas-interdepartamentales", "Ómnibus", "intercity-stops", ("intercity-stop",), "Paradas de ómnibus interdepartamentales", "Parada interdepartamental", "bus", "#5946a0", None, None,
     "Cada punto marca la localidad o el empalme, no siempre el lugar exacto de la parada."),
    ("paradas-suburbanas", "Ómnibus", "suburban-buses", ("bus-stop",), "Paradas de ómnibus suburbanos", "Parada suburbana", "bus", "#7a6bc4", None, None,
     "Paradas del área metropolitana: Canelones, San José, Florida y Montevideo."),
    ("radares", "Rutas", "road-infrastructure", ("speed-camera",), "Radares de velocidad", "Radar", "car", "#5b6470", None, None, "Solo rutas nacionales."),
    ("peajes", "Rutas", "road-infrastructure", ("toll",), "Peajes", "Peaje", "road", "#3d4a5c", None, None, None),
]

# Layers of places that people walk to, and how to say "the nearest one".
WALKS = {"escuelas": "la escuela pública más cercana", "liceos": "el liceo público más cercano", "utu": "la sede de UTU más cercana", "caif": "el centro CAIF más cercano",
         "salud-asse": "el centro de salud de ASSE más cercano", "espacios-publicos": "el parque, plaza o playa más cercano", "comisarias": "la comisaría más cercana",
         "supermercados": "el supermercado más cercano", "farmacias": "la farmacia de cadena más cercana", "reciclaje": "el punto de reciclaje más cercano"}
# Public services with a complete list for the whole country. Shops and pharmacies only list some chains.
BASIC = ("escuelas", "liceos", "caif", "salud-asse", "espacios-publicos", "comisarias")
CLOSE, FAR_WALK = 15, 30
# A change between censuses says little about a place with fewer residents than this.
MIN_BEFORE = 100
# Fewer parcels than this do not describe an area.
MIN_PARCELS = 10
# Metres on each side. Most squares of a town have a few dozen parcels, so they need fewer.
SQUARE = 250
MIN_IN_SQUARE = 3

# Places that do not serve residents, so a rate by population would say nothing.
NO_RATE = {"siniestros-fatales", "paradas-interdepartamentales", "paradas-suburbanas", "areas-protegidas", "universidades-privadas", "universidades", "obras-publicas", "asentamientos", "inundaciones", "incendios", "vertederos", "patrimonio", "radares", "peajes"}


def rounded(value, digits=2):
    return None if value is None else (int(value) if float(value).is_integer() else round(float(value), digits))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_bytes(data if isinstance(data, bytes) else (json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode())
    return temporary


def read_areas(db):
    """Simplified outlines and exact area in km² of every department and precinct."""
    project = Transformer.from_crs(4326, 32721, always_xy=True).transform
    result = {}
    for name, kind in AREAS.items():
        rows = db.execute("SELECT place_id, name, department, geometry FROM places WHERE place_type = ? AND geometry IS NOT NULL ORDER BY place_id", [kind]).fetchall()
        shapes = shapely.make_valid(shapely.from_wkb([bytes(r[3]) for r in rows]))
        names = {r[0]: r[1] for r in rows}
        result[name] = [{"id": r[0], "department": r[2] or r[0], "shape": shape, "km2": shapely.transform(shape, project, interleaved=False).area / 1e6}
                        for r, shape in zip(rows, shapes)]
        for area in result[name]:
            department = DEPARTMENTS[area["department"]]
            if name == "departamento":
                area["name"] = department
            elif name == "seccional":
                area["name"] = f"Seccional {int(area['id'].split('-')[1])} de {department}"
            elif name == "zona":
                place, _, code = names[area["id"]].partition(" · ")
                area["name"] = f"{spanish(place)}, zona {code}" if code else spanish(place)
            elif name == "localidad":
                area["name"] = spanish(names[area["id"]])
            else:
                area["name"] = names[area["id"]]
    return result


def outlines(areas, method, tolerance, digits=4):
    simple = method([a["shape"] for a in areas], tolerance)
    if tolerance > CITY and method is shapely.coverage_simplify:
        # Montevideo's precincts are a few blocks wide and need finer outlines.
        city = [i for i, a in enumerate(areas) if a["department"] == "MO"]
        if city:
            simple[city] = shapely.coverage_simplify([areas[i]["shape"] for i in city], CITY)
    features = []
    for area, shape in zip(areas, simple):
        # A repaired outline can be a collection with several polygons inside one of its parts.
        parts, whole = ([p for p in shapely.get_parts(shapely.get_parts(found)) if p.geom_type == "Polygon"] for found in (shapely.make_valid(shape), area["shape"]))
        parts = parts or whole
        # Joining precincts leaves slivers and pinholes. The largest part always stays.
        largest = max(parts, key=lambda p: p.area)
        kept = [shapely.Polygon(p.exterior, [hole for hole in p.interiors if shapely.Polygon(hole).area > SPECK])
                for p in parts if p is largest or p.area > SPECK]
        shape = shapely.set_precision(shapely.MultiPolygon(kept), 10**-digits)
        center = largest.representative_point()
        features.append({"type": "Feature", "properties": {"id": area["id"], "name": area["name"], "department": area["department"],
                                                           "km2": rounded(area["km2"], 1), "center": [round(center.x, 4), round(center.y, 4)]},
                         "geometry": shapely.geometry.mapping(shape)})
    return {"type": "FeatureCollection", "features": features}


def population(db, areas):
    """Residents of each area. Precincts take the census segments that have most of their area inside."""
    segments = db.execute("""SELECT p.geometry, o.value FROM places p JOIN observations o ON o.source = p.source AND o.place_type = p.place_type AND o.place_id = p.place_id
        WHERE p.source = 'census-areas' AND p.place_type = 'census_segment' AND o.indicator = 'population'""").fetchall()
    shapes = shapely.make_valid(shapely.from_wkb([bytes(r[0]) for r in segments]))
    precincts = shapely.make_valid([a["shape"] for a in areas["seccional"]])
    result, split, lost = {a["id"]: 0 for a in areas["seccional"]}, 0, 0
    tree = shapely.STRtree(precincts)
    for shape, (_, people) in zip(shapes, segments):
        near = tree.query(shape, predicate="intersects")
        if not len(near):
            lost += people
            continue
        shared = shapely.area(shapely.intersection(precincts[near], shape))
        result[areas["seccional"][near[shared.argmax()]]["id"]] += people
        if shared.max() < 0.9 * shape.area:
            split += people
    everyone = sum(r[1] for r in segments)
    if lost > 0.01 * everyone:
        raise SourceError(f"{lost:.0f} people live in census segments outside every precinct")
    direct = {name: dict(db.execute("SELECT place_id, value FROM observations WHERE source = 'census-areas' AND indicator = 'population' AND place_type = ?", [kind]).fetchall())
              for name, kind in AREAS.items() if name != "seccional"}
    return {**direct, "seccional": result}, {"repartida": rounded(100 * split / everyone, 1), "sinSeccional": rounded(lost)}


# Series that their publisher stopped updating. Their last year is the newest there is, not the last twelve months.
ENDED = {"road-deaths"}


def crashes(db, periods):
    """Road deaths by precinct and year. Only the crashes have a place, so some deaths stay without one."""
    values = {p["id"]: {} for p in periods}
    for precinct, year, deaths in db.execute("""SELECT police_precinct, properties->>'year', sum((properties->>'deaths')::INT) FROM features
            WHERE source = 'road-deaths' AND kind = 'fatal-crash' AND police_precinct IS NOT NULL GROUP BY ALL""").fetchall():
        if year in values:
            values[year][precinct] = int(deaths)
    return values


def growth(db, people):
    """Change of population between the last two censuses, in percent."""
    before = {"departamento": {}, "localidad": {}}
    last = db.execute("SELECT max(period) FROM observations WHERE source = 'census-history'").fetchone()[0]
    for kind, place, value in db.execute("""SELECT place_type, CASE WHEN place_type = 'census_locality' THEN place_id ELSE left(place_id, 2) END, sum(value) FROM observations
            WHERE source = 'census-history' AND indicator = 'past-population' AND period = ? GROUP BY ALL""", [last]).fetchall():
        before["localidad" if kind == "census_locality" else "departamento"][place] = value
    return last, {name: {place: round(100 * (people[name].get(place, 0) - value) / value, 1) for place, value in found.items() if value >= MIN_BEFORE and people[name].get(place)}
                  for name, found in before.items()}


def yearly(db, source, indicator, kind):
    """Totals by year, plus the last twelve months for monthly series. Returns the periods and the values by area."""
    rows = db.execute("SELECT place_id, period, value FROM observations WHERE source = ? AND indicator = ? AND place_type = ?", [source, indicator, kind]).fetchall()
    if not rows:
        raise SourceError(f"{source} has no {indicator} by {kind}")
    monthly = len(rows[0][1]) == 7
    # The end of the series is the end of the source, not of the last place with a report.
    last, first = db.execute("SELECT max(period), min(period) FROM observations WHERE source = ?", [source]).fetchone()
    ended = source in ENDED
    if ended:
        # A few cases carry a date after the last file, so the end is the last year with all of its months.
        last = db.execute("SELECT max(year) || '-12' FROM (SELECT left(period, 4) AS year FROM observations WHERE source = ? AND length(period) = 7 GROUP BY 1 HAVING count(DISTINCT period) = 12)", [source]).fetchone()[0]
    periods, year = {}, int(last[:4])
    if monthly:
        month = int(last[5:])
        start = f"{year - (month < 12):04}-{month % 12 + 1:02}"
        if not ended:
            periods["12m"] = (start, last)
        if month < 12:
            year -= 1
    for y in range(year, int(first[:4]) - (first[5:] in ("", "01")), -1):
        periods[str(y)] = (f"{y}-01", f"{y}-12") if monthly else (str(y), str(y))
    values = {}
    for key, (start, end) in periods.items():
        sums = values[key] = {}
        for place, period, value in rows:
            if start <= period <= end:
                sums[place] = sums.get(place, 0) + value
    return [{"id": k, "desde": v[0], "hasta": v[1]} for k, v in periods.items()], values


def tidy(name):
    """The price list writes the chain before the branch, which often repeats it: 'Frog Frog 24'."""
    return re.sub(r"^(\S.{2,}?) \1\b", r"\1", name.removeprefix("Sin Cadena "), flags=re.I) if name else None


def feature_layer(db, spec, departments):
    ident, _, source, kinds, _, singular, _, _, condition, detail, _ = spec
    rows = db.execute(f"""SELECT id, name, address, locality, lon, lat, geometry, properties, department, police_precinct, neighborhood FROM features
        WHERE source = ? AND kind IN ({', '.join('?' * len(kinds))}) {f'AND {condition}' if condition else ''} ORDER BY kind, id""", [source, *kinds]).fetchall()
    features, missing, inside = [], 0, {}
    for key, name, address, locality, lon, lat, geometry, properties, department, precinct, neighborhood in rows:
        if lon is None or lat is None:
            missing += 1
            continue
        # A point far from its own department has wrong coordinates. Islands are up to 0.12 degrees away.
        if department and shapely.distance(departments[department], shapely.Point(lon, lat)) > FAR:
            missing += 1
            continue
        about = detail(json.loads(properties or "{}")) if detail else None
        shape = shapely.from_wkb(bytes(geometry)) if geometry else shapely.Point(lon, lat)
        if shape.geom_type in ("Polygon", "MultiPolygon"):
            shape = shapely.set_precision(shapely.make_valid(shapely.simplify(shape, 0.00005)), 1e-5)
        if shape.is_empty or shape.geom_type not in ("Polygon", "MultiPolygon"):
            shape = shapely.Point(round(lon, 5), round(lat, 5))
        if neighborhood:
            inside[neighborhood] = inside.get(neighborhood, 0) + 1
        lines = [part for part in (about, address, locality) if part]
        features.append({"type": "Feature", "properties": {
            "id": str(key), "title": tidy(name) or singular, "detail": " · ".join(dict.fromkeys(str(x).strip() for x in lines)) or singular,
            "center": [round(lon, 5), round(lat, 5)], "departamento": department, "seccional": precinct}, "geometry": shapely.geometry.mapping(shape)})
    return {"type": "FeatureCollection", "features": features}, missing, inside


def center(shape):
    point = max(shapely.get_parts(shape), key=lambda part: part.area).representative_point()
    return [round(point.x, 4), round(point.y, 4)]


def locate(areas):
    """The precinct, neighborhood and locality where most of each census segment is, or none."""
    points = shapely.point_on_surface([a["shape"] for a in areas["zona"]])
    lon, lat = shapely.get_x(points), shapely.get_y(points)
    found = {name: assign(lon, lat, numpy.array([a["shape"] for a in areas[name]]), [a["id"] for a in areas[name]]) for name in ("seccional", "barrio", "localidad")}
    return {a["id"]: {"departamento": a["department"], **{name: values[i] for name, values in found.items()}} for i, a in enumerate(areas["zona"])}


def walks(db, areas, people, inner, reachable, order, away):
    """Minutes on foot to the nearest place of each kind. `away` gets the people who live far from each one. Every address of a census segment counts the same."""
    streets = Streets(shapely.from_wkb([bytes(r[0]) for r in db.execute("SELECT geometry FROM streets_streets WHERE geometry IS NOT NULL").fetchall()]))
    zones = areas["zona"]
    lon, lat = (numpy.array(c, float) for c in zip(*db.execute("SELECT DISTINCT lon, lat FROM addresses_addresses ORDER BY lon, lat").fetchall()))
    where = {a["id"]: i for i, a in enumerate(zones)}
    zone = numpy.array([where.get(z, -1) for z in assign(lon, lat, numpy.array([a["shape"] for a in zones]), order["zona"])])
    lon, lat, zone = lon[zone >= 0], lat[zone >= 0], zone[zone >= 0]
    # A segment without addresses uses a point inside it.
    empty = numpy.setdiff1d(numpy.arange(len(zones)), zone)
    points = shapely.point_on_surface([zones[i]["shape"] for i in empty])
    lon, lat, zone = numpy.concatenate([lon, shapely.get_x(points)]), numpy.concatenate([lat, shapely.get_y(points)]), numpy.concatenate([zone, empty])
    homes = streets.nearest(project(lon, lat))
    residents = numpy.array([people["zona"].get(a["id"], 0) for a in zones], float)
    share = residents[zone] / numpy.bincount(zone, minlength=len(zones))[zone]
    groups = {name: numpy.array([inner[a["id"]][name] or "" for a in zones])[zone] for name in MAIN}
    groups["zona"] = numpy.array(order["zona"])[zone]
    # Sorting once by area is much faster than searching every area.
    sorted_groups = {}
    for name, labels in groups.items():
        ranks = numpy.argsort(labels, kind="stable")
        starts = numpy.flatnonzero(numpy.r_[True, labels[ranks][1:] != labels[ranks][:-1]])
        sorted_groups[name] = [(labels[part[0]], part) for part in numpy.split(ranks, starts[1:])]
    near, far = numpy.zeros(len(zone)), {}
    for ident, (label, date, shapes) in reachable.items():
        shapes = shapely.from_geojson([json.dumps(g) for g in shapes])
        # People enter a park from its edge, so every corner counts as an entrance.
        entrances = shapely.get_coordinates(shapes)
        minutes = streets.minutes(homes, project(entrances[:, 0], entrances[:, 1]))
        near += (minutes <= CLOSE) if ident in BASIC else 0
        far[ident] = {name: {key: round(float(share[part][minutes[part] > FAR_WALK].sum())) for key, part in sorted_groups[name] if key} for name in ("departamento", "barrio", "localidad")}
        values = {name: {"actual": [None if v is None else round(v, 1) for v in (found.get(i) for i in order[name])]}
                  for name, parts in sorted_groups.items() for found in [{key: middle(minutes[part], share[part]) for key, part in parts if key}]}
        yield (f"a-pie-{ident}", "cercania", next(p[2] for p in PLACES if p[0] == ident), label, "minutos a pie", None,
               [{"id": "actual", "desde": date, "hasta": date}], values,
               f"Cuánto se camina por la calle hasta {WALKS[ident]}. La mitad de los habitantes de cada lugar vive más cerca que este tiempo y la otra mitad, más lejos. "
               f"Suponemos {METRES_PER_MINUTE} metros por minuto. {LONGEST} minutos quiere decir dos horas o más. No sabemos el estado de las veredas ni si hay rutas o cañadas difíciles de cruzar.")
    means = {name: {"actual": [None if v is None else round(v, 1) for v in (found.get(i) for i in order[name])]} for name, parts in sorted_groups.items()
             for found in [{key: float((near[part] * share[part]).sum() / share[part].sum()) for key, part in parts if key and share[part].sum() > 0}]}
    yield (f"servicios-{CLOSE}", "cercania", next(p[2] for p in PLACES if p[0] == BASIC[0]), f"Servicios públicos a {CLOSE} minutos", f"de {len(BASIC)} servicios", None,
           [{"id": "actual", "desde": date, "hasta": date}], means,
           f"Cuántos de estos {len(BASIC)} servicios tiene cada persona a {CLOSE} minutos a pie o menos, en promedio: escuela pública, liceo público, centro CAIF, centro de salud de ASSE, "
           "espacio público y comisaría.")
    away.update(far)


def squares(lon, lat, value, year, parcel, owners):
    """Medians in a grid of 250 m, for the parcels with a land value. `owners` has the area of every kind that holds each parcel.

    `parcel` tells apart a parcel cut in several pieces, which counts once in a square. The grid is the one of `scripts/build-heatmaps.py`. A square on a border has a part for each department.
    """
    x, y = Transformer.from_crs(4326, 32721, always_xy=True).transform(lon, lat)
    parcels = pandas.DataFrame({"department": owners["departamento"], "x": numpy.floor(x / SQUARE), "y": numpy.floor(y / SQUARE), "value": value, "year": year, "parcel": parcel,
                                **{name: owners[name] for name in ("seccional", "barrio", "localidad", "zona")}})
    parcels = parcels[parcels["department"].notna() & numpy.isfinite(parcels["value"])].astype({"x": int, "y": int}).drop_duplicates(["department", "x", "y", "parcel"])
    groups = parcels.groupby(["department", "x", "y"], sort=True)
    table = groups.agg(parcels=("value", "size"), value=("value", "median"), dated=("year", "count"), year=("year", "median"))
    table = table[table["parcels"] >= MIN_IN_SQUARE]
    # The area with most of its parcels. A tie takes the first code, so every run gives the same one.
    for name in ("seccional", "barrio", "localidad", "zona"):
        counts = parcels.dropna(subset=[name]).groupby(["department", "x", "y", name], sort=True).size().reset_index(name="n")
        counts = counts.sort_values(["n", name], ascending=[False, True]).drop_duplicates(["department", "x", "y"])
        table[name] = counts.set_index(["department", "x", "y"])[name]
    table = table.reset_index()
    back = Transformer.from_crs(32721, 4326, always_xy=True).transform
    corners = [back((table["x"] + i).to_numpy() * SQUARE, (table["y"] + j).to_numpy() * SQUARE) for i, j in ((0, 0), (1, 0), (1, 1), (0, 1), (0, 0))]
    middle_lon, middle_lat = back((table["x"].to_numpy() + 0.5) * SQUARE, (table["y"].to_numpy() + 0.5) * SQUARE)
    rows, shapes = [], {department: [] for department in DEPARTMENTS}
    for i, row in enumerate(table.itertuples(index=False)):
        ident = f"{row.department}-{row.x}-{row.y}"
        rows.append({"id": ident, "padrones": int(row.parcels), "centro": [round(float(middle_lon[i]), 4), round(float(middle_lat[i]), 4)],
                     **{name: getattr(row, name) for name in ("seccional", "barrio", "localidad", "zona") if isinstance(getattr(row, name), str)}})
        ring = [[round(float(c[0][i]), 5), round(float(c[1][i]), 5)] for c in corners]
        shapes[row.department].append({"type": "Feature", "properties": {"id": ident}, "geometry": {"type": "Polygon", "coordinates": [ring]}})
    return ({"lado": SQUARE, "minimo": MIN_IN_SQUARE, "areas": rows, "valores": {
        "valor-terreno": {"actual": [round(v) for v in table["value"]]},
        "anio-construccion": {"actual": [round(v) if n >= MIN_IN_SQUARE else None for v, n in zip(table["year"], table["dated"])]}}},
        {department: {"type": "FeatureCollection", "features": features} for department, features in shapes.items()})


def land(db, areas, tables, order, grid):
    """Median cadastral land value and building year. Shared buildings are left out because each unit is valued apart. `grid` gets the same by square."""
    lon, lat, value, year, parcel = (numpy.array(c, float) for c in zip(*db.execute(f"""SELECT u.lon, u.lat, p.land_value / nullif(p.land_m2, 0), p.oldest_year,
            dense_rank() OVER (ORDER BY department, locality, parcel)
        FROM '{tables['urban']}' u JOIN cadastre_parcels p USING (department, locality, parcel)
        WHERE p.units = 1 AND p.land_value > 0 AND p.regime = 'CO' ORDER BY department, locality, parcel""").fetchall()))
    month = db.execute("SELECT max(period) FROM observations WHERE source = 'cadastre'").fetchone()[0]
    values, owners = {"valor": {}, "anio": {}}, {}
    for name in AREAS:
        owner = owners[name] = assign(lon, lat, numpy.array([a["shape"] for a in areas[name]]), order[name])
        known = numpy.flatnonzero(owner != None)  # noqa: E711
        labels = owner[known].astype(str)
        ranks = numpy.argsort(labels, kind="stable")
        starts = numpy.flatnonzero(numpy.r_[True, labels[ranks][1:] != labels[ranks][:-1]])
        found = {"valor": {}, "anio": {}}
        for part in numpy.split(ranks, starts[1:]):
            for key, column in (("valor", value), ("anio", year)):
                sample = column[known[part]]
                sample = sample[numpy.isfinite(sample)]
                if len(sample) >= MIN_PARCELS:
                    found[key][labels[part[0]]] = round(float(numpy.median(sample)))
        for key in values:
            values[key][name] = {"actual": [found[key].get(i) for i in order[name]]}
    grid.update(zip(("values", "shapes"), squares(lon, lat, value, year, parcel, owners)))
    period = [{"id": "actual", "desde": month, "hasta": month}]
    yield ("valor-terreno", "catastro", "cadastre", "Valor catastral del terreno", "pesos por m²", None, period, values["valor"],
           "La mitad de los terrenos urbanos vale menos que esto por metro cuadrado y la otra mitad, más. Es el valor que usa Catastro para los impuestos. No es un precio de venta. No incluye apartamentos ni terrenos rurales.")
    yield ("anio-construccion", "catastro", "cadastre", "Año de construcción", "año", None, period, values["anio"],
           "La mitad de los padrones urbanos tiene su primera construcción declarada antes de este año y la otra mitad, después. No incluye apartamentos ni terrenos rurales.")


# Farms from this size on are the two largest classes that every department has.
LARGE = 2500
# People need a town that they know to place an area of the countryside.
KNOWN_TOWN = 2000
WHOLE_FARM = ("Censo General Agropecuario. Cada explotación cuenta entera donde tiene su casco, aunque tenga campos en otra zona o en otro departamento. "
              "Por eso el dato describe a las explotaciones de la zona y no a cada hectárea que se ve en el mapa.")
RESERVED = " Sin dato quiere decir que en la zona no hay ninguna o que son tres o menos. En ese caso el ministerio no publica el valor."
# id, label, unit, what is added up, what divides it, factor, note
FARM_SERIES = [
    ("bosque-plantado", "Bosques plantados", "% de la superficie de las explotaciones", ("planted-forest",), "farm-area", 100, "Eucaliptos, pinos y otros árboles plantados."),
    ("monte-nativo", "Monte nativo", "% de la superficie de las explotaciones", ("native-forest",), "farm-area", 100, "Bosques naturales dentro de las explotaciones."),
    ("campo-natural", "Campo natural", "% de la superficie de las explotaciones", ("natural-grassland", "oversown-grassland", "fertilized-grassland"), "farm-area", 100,
     "Pasturas naturales donde pastorea el ganado. Incluye las fertilizadas y las sembradas en cobertura."),
    ("cultivos", "Cultivos de granos e industriales", "% de la superficie de las explotaciones", ("field-crops",), "farm-area", 100, "Soja, trigo, arroz, maíz, cebada, colza y otros."),
    ("praderas", "Praderas y forrajes sembrados", "% de la superficie de las explotaciones", ("sown-pasture", "annual-forage"), "farm-area", 100, "Pasturas sembradas y cultivos para alimentar al ganado."),
    ("vacunos", "Vacunos", "animales cada 100 hectáreas", ("cattle",), "farm-area", 100, "Vacunos de carne y de leche, sobre toda la superficie de las explotaciones."),
    ("ovinos", "Ovinos", "animales cada 100 hectáreas", ("sheep",), "farm-area", 100, "Ovejas y corderos, sobre toda la superficie de las explotaciones."),
    ("ganaderas", "Viven sobre todo de la ganadería de carne", "% de las explotaciones", ("beef-farms",), "farms", 100, "Explotaciones que tienen a los vacunos de carne como principal fuente de ingreso."),
    ("tamano-campo", "Tamaño medio de las explotaciones", "hectáreas", ("farm-area",), "farms", 1, "Superficie total dividida entre la cantidad de explotaciones. Unas pocas muy grandes suben el promedio."),
]


def farming(db, areas, people, outlined):
    """Land use, livestock and size of the farms, by department and by area of the agricultural census. `outlined` gets the areas."""
    rows = db.execute("SELECT place_id, department, geometry FROM places WHERE place_type = ? AND geometry IS NOT NULL ORDER BY place_id", [FARMING]).fetchall()
    if not rows:
        return
    to_metres = Transformer.from_crs(4326, 32721, always_xy=True).transform
    values, years = {}, set()
    for indicator, kind, place, year, value in db.execute("SELECT indicator, place_type, place_id, period, value FROM observations WHERE source = 'agricultural-census'").fetchall():
        values.setdefault((indicator, kind), {})[place] = value
        years.add(year)
    if len(years) != 1:
        raise SourceError(f"The agricultural census has the years {sorted(years)}")
    towns = [a for a in areas["localidad"] if a["department"] != "MO" and people["localidad"].get(a["id"], 0) >= KNOWN_TOWN] + [a for a in areas["departamento"] if a["id"] == "MO"]
    tree = shapely.STRtree([a["shape"] for a in towns])
    shapes = shapely.make_valid(shapely.from_wkb([bytes(r[2]) for r in rows]))
    for (ident, department, _), shape in zip(rows, shapes):
        town, code = towns[tree.nearest(shape.representative_point())], ident.split("-")[1]
        code = f"{code[:2]}-{code[2:4]}-{code[4:]}"
        outlined.append({"id": ident, "department": department, "shape": shape, "km2": shapely.transform(shape, to_metres, interleaved=False).area / 1e6,
                         "name": f"Montevideo rural (área {code})" if department == "MO" else f"Cerca de {town['name']} (área {code})",
                         "farms": rounded(values[("farms", FARMING)][ident]), "hectares": rounded(values[("farm-area", FARMING)][ident], 0)})
    order = {"departamento": ("department", [a["id"] for a in areas["departamento"]]), "agro": (FARMING, [a["id"] for a in outlined])}
    period = [{"id": year, "desde": year, "hasta": year} for year in years]

    def share(parts, base, factor, kind, place):
        known = [values[(part, kind)][place] for part in parts if place in values.get((part, kind), {})]
        whole = values[(base, kind)].get(place)
        return None if not known or not whole else rounded(factor * sum(known) / whole, 1)

    for ident, label, unit, parts, base, factor, note in FARM_SERIES:
        found = {name: {period[0]["id"]: [share(parts, base, factor, kind, place) for place in places]} for name, (kind, places) in order.items()}
        yield (ident, "campo", "agricultural-census", label, unit, None, period, found, f"{note} {WHOLE_FARM}{RESERVED if any(v is None for v in found['agro'][period[0]['id']]) else ''}")
    large = dict(db.execute("SELECT department, 100 * sum(hectares) FILTER (from_hectares >= ?) / sum(hectares) FROM agricultural_census_sizes GROUP BY department", [LARGE]).fetchall())
    yield ("campos-grandes", "campo", "agricultural-census", "Superficie en explotaciones muy grandes", "% de la superficie de las explotaciones", None, period,
           {"departamento": {period[0]["id"]: [rounded(large.get(place) or 0, 1) for place in order["departamento"][1]]}},
           f"Qué parte de la tierra está en explotaciones de {LARGE:,} hectáreas o más. {WHOLE_FARM}".replace(",", ".", 1))


def cards(db):
    """What only some places have: crimes by hour of the day, by department."""
    last = db.execute("SELECT max(period) FROM observations WHERE source = 'crime-reports'").fetchone()[0]
    year = int(last[:4]) - (last[5:] < "12")
    hours = {}
    # Most theft reports have no hour. An offense is shown only where nearly all of its reports have one.
    for department, offense, hour, count in db.execute("""WITH counted AS (SELECT department, offense, hour, sum(reports) AS reports FROM crime_reports_by_hour
                WHERE year = ? AND offense IN ('theft', 'robbery', 'injuries') GROUP BY ALL)
            SELECT * FROM counted QUALIFY hour IS NOT NULL
                AND sum(reports) FILTER (WHERE hour IS NOT NULL) OVER (PARTITION BY department, offense) >= 0.9 * sum(reports) OVER (PARTITION BY department, offense)""", [year]).fetchall():
        name = {"theft": "hurtos", "robbery": "rapinas", "injuries": "lesiones"}[offense]
        hours.setdefault(department, {}).setdefault(name, [0] * 24)[hour] = int(count)
    return {"horas": {"anio": year, "valores": hours}}


def weekly(buses, order):
    """Intercity buses that stop in each department and town in a week. A bus counts once per place."""
    found = {"departamento": {}, "localidad": {}}
    for _, days, calls in buses["viajes"]:
        count = len(set(days.split(",")) - {"Fe"})
        for name, places in found.items():
            for place in {buses["paradas"][stop].get(name) for stop, _ in calls} - {None}:
                places[place] = places.get(place, 0) + count
    return {name: {"actual": [places.get(ident, 0) for ident in order[name]]} for name, places in found.items()}


def repairs(db):
    """Towns by water main breaks in the last twelve months, with how many of those months had at least one."""
    periods, values = yearly(db, "water-main-breaks", "water-main-breaks", AREAS["localidad"])
    period = periods[0]
    months = dict(db.execute("""SELECT place_id, count(DISTINCT period) FROM observations WHERE source = 'water-main-breaks' AND place_type = ? AND value > 0
        AND period BETWEEN ? AND ? GROUP BY 1""", [AREAS["localidad"], period["desde"], period["hasta"]]).fetchall())
    return {"desde": period["desde"], "hasta": period["hasta"], "localidades": {place: [int(count), months.get(place, 0)] for place, count in sorted(values[period["id"]].items()) if count}}


def farmland_rows(farmland):
    return [{"id": a["id"], "nombre": a["name"], "departamento": a["department"], "km2": rounded(a["km2"], 1), "explotaciones": a["farms"], "hectareas": a["hectares"]} for a in farmland]


def build(database, release, out=OUT, tables=None):
    db = duckdb.connect(str(database), read_only=True)
    areas = read_areas(db)
    people, quality = population(db, areas)
    order = {name: [a["id"] for a in rows] for name, rows in areas.items()}
    listed = lambda name, values, empty=None: [rounded(values.get(ident, empty)) for ident in order[name]]
    indicators, files, used = [], {}, {"census-areas", "police-precincts", "intercity-stops", "montevideo-neighborhoods"}

    def add(ident, theme, source, label, unit, per, periods, values, note):
        used.add(source)
        indicators.append({"id": ident, "tema": theme, "fuente": source, "etiqueta": label, "unidad": unit, "por": per, "nota": note, "periodos": periods, "valores": values})

    for ident, theme, source, indicator, label, unit, per, kinds, note in SERIES:
        found = {}
        for name in kinds:
            if source == "road-deaths" and name == "seccional":
                values = crashes(db, periods)
            else:
                periods, values = yearly(db, source, indicator, AREAS[name])
            # In a table of reports, a missing row means zero reports.
            # The water network does not reach every locality, so there a missing row is not a zero.
            empty = None if name == "localidad" else 0
            known = {place for sums in values.values() for place in sums}
            found[name] = {key: listed(name, {place: sums.get(place, 0) for place in known}, empty) for key, sums in values.items()}
        add(ident, theme, source, label, unit, per, periods, found, note)
    census = [{"id": "2023", "desde": "2023", "hasta": "2023"}]
    add("poblacion", "poblacion", "census-areas", "Población", "personas", None, census, {n: {"2023": listed(n, people[n], 0)} for n in AREAS},
        "Personas censadas en 2023.")
    add("densidad", "poblacion", "census-areas", "Densidad", "personas por km²", None, census,
        {n: {"2023": [rounded(people[n].get(a["id"], 0) / a["km2"], 1) for a in rows]} for n, rows in areas.items()}, "Personas censadas en 2023 por kilómetro cuadrado.")
    before, change = growth(db, people)
    add("cambio-poblacion", "poblacion", "census-history", "Cambio de población", "% entre los dos últimos censos", None, [{"id": "2023", "desde": before, "hasta": "2023"}],
        {name: {"2023": listed(name, values)} for name, values in change.items()},
        f"Cuánto creció o bajó la población entre el censo de {before} y el de 2023. No incluye las localidades que tenían menos de {MIN_BEFORE} personas ni las que cambiaron de nombre o de límites.")
    for ident, theme, indicator, label, unit in SHARES:
        found = {}
        for name in ("departamento", "localidad"):
            values = dict(db.execute("SELECT place_id, value FROM observations WHERE source = 'census-people' AND indicator = ? AND place_type = ?", [indicator, AREAS[name]]).fetchall())
            found[name] = {"2023": listed(name, values)}
        add(ident, theme, "census-people", label, unit, None, census, found,
            "Censo 2023, sobre quienes respondieron la pregunta. Las localidades con pocas respuestas quedan sin dato.")
    places, reachable = [], {}
    departments = {a["id"]: a["shape"] for a in areas["departamento"]}
    for spec in PLACES:
        ident, group, source, _, label, _, icon, color, _, _, note = spec
        layer, missing, inside = feature_layer(db, spec, departments)
        if ident == "espacios-publicos":
            unknown = db.execute("SELECT count(*), count(*) FILTER (department = 'MO') FROM features WHERE source = 'parks' AND (properties->>'type') IS NULL").fetchone()
            note += f" Sin clasificar: {unknown[0]}, de los que {unknown[1]} son de Montevideo, así que su total puede ser mayor."
        rows = [f["properties"] for f in layer["features"]]
        if not rows:
            raise SourceError(f"{source} has no places for {ident}")
        # Points are counted by the area that contains them, so the map and the totals agree.
        counts = {"departamento": {}, "seccional": {}, "barrio": inside}
        for row in rows:
            for name in ("departamento", "seccional"):
                if row[name]:
                    counts[name][row[name]] = counts[name].get(row[name], 0) + 1
        files[f"{ident}.geojson"] = layer
        places.append({"id": ident, "grupo": group, "etiqueta": label, "icono": icon, "color": color, "fuente": source, "total": len(rows), "sinUbicacion": missing,
                       "sinDepartamento": sum(not r["departamento"] for r in rows), "sinSeccional": sum(not r["seccional"] for r in rows),
                       "archivo": f"/data/pais/{ident}.geojson", "nota": note})
        date = db.execute("SELECT left(checked_at, 10) FROM sources WHERE id = ?", [source]).fetchone()[0]
        add(f"lugares-{ident}", "lugares", source, label, "lugares", None if ident in NO_RATE else 10000, [{"id": "actual", "desde": date, "hasta": date}],
            {name: {"actual": listed(name, counts[name], 0)} for name in counts}, note)
        if ident in WALKS:
            reachable[ident] = (label, date, [f["geometry"] for f in layer["features"]])
    inner, away = locate(areas), {}
    if db.execute("SELECT count(*) FROM information_schema.tables WHERE table_name IN ('streets_streets', 'addresses_addresses')").fetchone()[0] == 2:
        for item in walks(db, areas, people, inner, reachable, order, away):
            add(*item)
        used.update(("streets", "addresses"))
    if tables:
        grid = {}
        for item in land(db, areas, tables, order, grid):
            add(*item)
            # The map offers the squares only where this says that they exist.
            indicators[-1]["cuadros"] = True
        files["cuadros.json"] = grid["values"]
        files.update({f"cuadros-{department.lower()}.geojson": shapes for department, shapes in grid["shapes"].items()})
    farmland = []
    for item in farming(db, areas, people, farmland):
        add(*item)
    forests = stands.build(db)
    files.update(forests)
    if forests:
        used.add(stands.SOURCE)
    buses = network(db, areas["localidad"], areas["barrio"])
    trips = buses["interdepartamental"]
    used.update(("intercity-buses", "suburban-buses"))
    checked = db.execute("SELECT left(checked_at, 10) FROM sources WHERE id = 'intercity-buses'").fetchone()[0]
    valid = " al ".join("/".join(reversed(trips[key].split("-"))) for key in ("desde", "hasta"))
    add("omnibus-semana", "transporte", "intercity-buses", "Ómnibus interdepartamentales", "por semana", None, [{"id": "actual", "desde": checked, "hasta": checked}],
        weekly(trips, order), f"Ómnibus de larga distancia que paran en cada lugar en una semana, según los horarios del Ministerio de Transporte del {valid}. No incluye los suburbanos ni las líneas locales.")
    unplaced = db.execute("""SELECT 1 - sum(value) FILTER (place_type = 'police_precinct') / sum(value) FILTER (place_type = 'department') FROM observations
        WHERE source = 'crime-reports' AND indicator IN ('theft', 'robbery', 'injuries', 'cattle-theft')""").fetchone()[0]
    columns = ("id", "titulo", "organismo", "url", "licencia", "limites", "revisado", "actualizado")
    sources = [dict(zip(columns, row)) for row in db.execute(f"""SELECT id, title, publisher, url, license, limits, checked_at, changed_at FROM sources
        WHERE id IN ({', '.join('?' * len(used))}) ORDER BY id""", sorted(used)).fetchall()]
    if broken := [s["id"] for s in sources if not s["revisado"]]:
        raise SourceError(f"Never loaded: {', '.join(broken)}")
    files["mapa.json"] = {
        "version": 1, "generatedAt": release["built_at"], "release": release["version"], "temas": THEMES, "por": {str(k): v for k, v in PER.items()},
        "areas": {name: [{"id": a["id"], "nombre": a["name"], "departamento": a["department"], "km2": rounded(a["km2"], 1), "poblacion": rounded(people[name].get(a["id"], 0)),
                          **({"centro": center(a["shape"])} if name in ("barrio", "localidad") else {})}
                         for a in areas[name]] for name in MAIN} | ({"agro": farmland_rows(farmland)} if farmland else {}),
        "calidad": {"denunciasSinSeccional": rounded(100 * unplaced, 1), "poblacionRepartida": quality["repartida"], "poblacionSinSeccional": quality["sinSeccional"]},
        "indicadores": indicators, "lugares": places, "fuentes": sources, **({"montes": {"anio": forests["montes.json"]["anio"]}} if forests else {})}
    files["zonas.json"] = {
        "areas": [{"id": a["id"], "nombre": a["name"], "departamento": a["department"], "km2": rounded(a["km2"], 3), "poblacion": rounded(people["zona"].get(a["id"], 0)),
                   **{name: place for name, place in inner[a["id"]].items() if place}} for a in areas["zona"]],
        "valores": {item["id"]: item["valores"].pop("zona") for item in indicators if "zona" in item["valores"]}}
    files["fichas.json"] = cards(db)
    files["omnibus.json"] = buses
    files["accion.json"] = {"minutos": FAR_WALK, "lejos": [{"id": ident, "etiqueta": next(p[4] for p in PLACES if p[0] == ident), "personas": values} for ident, values in away.items()],
                            "roturas": repairs(db)}
    for name, file in (("departamento", "departamentos"), ("seccional", "seccionales"), ("barrio", "barrios"), ("localidad", "localidades")):
        files[f"{file}.geojson"] = outlines(areas[name], *SIMPLIFY[name])
    if farmland:
        files["areas-agro.geojson"] = outlines(farmland, *SIMPLIFY["agro"])
    for department in DEPARTMENTS:
        files[f"zonas-{department.lower()}.geojson"] = outlines([a for a in areas["zona"] if a["department"] == department], *SIMPLIFY["zona"], 5 if department == "MO" else 4)
    db.close()
    review(files, out)
    # Every file is written before any replaces the published one.
    ready = [(write(out / name, data), out / name) for name, data in files.items()]
    for temporary, target in ready:
        temporary.replace(target)
    return files


def review(files, out):
    """Compare with the published files. A loss of coverage stops the update, except in the sources whose drop someone reviewed."""
    accepted = os.environ.get("ATLAS_ACCEPTED_DROPS", "").split()
    new, problems = files["mapa.json"], []
    if len(new["areas"]["departamento"]) != 19:
        problems.append(f"{len(new['areas']['departamento'])} departments")
    path = Path(out) / "mapa.json"
    if path.exists():
        old = json.loads(path.read_text(encoding="utf-8"))
        layers, series = {p["id"]: p for p in new["lugares"]}, {i["id"]: i for i in new["indicadores"]}
        if len(new["areas"]["seccional"]) < 0.95 * len(old["areas"]["seccional"]):
            problems.append("fewer precincts")
        if old["areas"].get("agro") and len(new["areas"].get("agro", [])) < 0.95 * len(old["areas"]["agro"]):
            problems.append("fewer areas of the agricultural census")
        before = Path(out) / "cuadros.json"
        if before.exists() and "cuadros.json" in files:
            old_squares, new_squares = len(json.loads(before.read_text(encoding="utf-8"))["areas"]), len(files["cuadros.json"]["areas"])
            if new_squares < (1 - MAX_DROP) * old_squares:
                problems.append(f"land squares fell from {old_squares} to {new_squares}")
        for place in old["lugares"]:
            if place["id"] in layers and place["fuente"] not in accepted and layers[place["id"]]["total"] < (1 - MAX_DROP) * place["total"]:
                problems.append(f"{place['id']} fell from {place['total']} to {layers[place['id']]['total']}")
        for item in old["indicadores"]:
            if item["id"] in series and series[item["id"]]["periodos"][0]["hasta"] < item["periodos"][0]["hasta"]:
                problems.append(f"{item['id']} ends earlier than before")
    if problems:
        raise SourceError("The national map was not updated: " + "; ".join(problems))


def publish(store, out=OUT):
    latest = read_json(store, "latest.json")
    if not latest:
        raise SourceError("There is no release yet. Run the pipelines first.")
    path = work_dir() / "site" / f"{latest['version']}.duckdb"
    if not path.exists():
        store.get(latest["database"], path)
    states = {name: read_json(store, f"state/{name}.json", {}) for name in ("cadastre-map",)}
    tables = {name: local(store, entry) for state in states.values() for name, entry in (state.get("tables") or {}).items() if name == "urban"}
    files = build(path, latest, out, tables)
    return latest, {name: (Path(out) / name).stat().st_size for name in files}
