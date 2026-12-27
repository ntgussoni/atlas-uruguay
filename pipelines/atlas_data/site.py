"""Prebuilt files for the national map of the site: areas, totals by area and places.

They are read from the published release, so the map never shows data that did not pass its checks.
"""
import json
import re
from pathlib import Path

import duckdb
import shapely
from pyproj import Transformer

from .fetch import SourceError
from .geo import DEPARTMENTS
from .store import ROOT, read_json, work_dir

OUT = ROOT / "public/data/pais"
AREAS = {"departamento": "department", "seccional": "police_precinct"}
# Precincts share the simplified edge, about 150 m. The joined departments carry noise on their shared edges
# that blocks that method, so each one is simplified by itself, to about 80 m.
SIMPLIFY = {"departamento": (shapely.simplify, 0.0008), "seccional": (shapely.coverage_simplify, 0.0015)}
CITY = 0.0002
# Square degrees, about 10 hectares.
SPECK = 1e-5
# A layer or series that loses more than this keeps the published file.
MAX_DROP = 0.35
FAR = 0.2

THEMES = {"seguridad": "Seguridad", "poblacion": "Población", "hogares": "Hogares y agua", "lugares": "Lugares"}
PER = {1000: "cada 1.000 habitantes", 10000: "cada 10.000 habitantes", 100000: "cada 100.000 habitantes"}

# id, theme, source, indicator in the release, label, unit, rate base, areas, what it measures
CRIME = "Denuncias según la fecha del hecho. Incluyen tentativas. No son todos los delitos que ocurren."
SERIES = [
    ("hurtos", "seguridad", "crime-reports", "theft", "Hurtos", "denuncias", 1000, ("departamento", "seccional"), CRIME),
    ("rapinas", "seguridad", "crime-reports", "robbery", "Rapiñas", "denuncias", 1000, ("departamento", "seccional"), CRIME),
    ("lesiones", "seguridad", "crime-reports", "injuries", "Lesiones", "denuncias", 1000, ("departamento", "seccional"), CRIME),
    ("abigeato", "seguridad", "crime-reports", "cattle-theft", "Abigeato", "denuncias", 1000, ("departamento", "seccional"), "Robo de ganado. " + CRIME),
    ("violencia-domestica", "seguridad", "crime-reports", "domestic-violence", "Violencia doméstica", "denuncias", 1000, ("departamento",),
     CRIME + " Por privacidad, solo se muestra por departamento."),
    ("homicidios", "seguridad", "homicides", "homicides", "Homicidios", "víctimas", 100000, ("departamento",),
     "Víctimas de homicidio. En departamentos con poca población, un solo caso mueve mucho la tasa. Algunos casos no indican el departamento y no se cuentan."),
    ("roturas-agua", "hogares", "water-main-breaks", "water-main-breaks", "Roturas de cañerías de agua", "roturas", 1000, ("departamento",),
     "Roturas que registró OSE en la red de agua potable."),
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
    ("radares", "Rutas", "road-infrastructure", ("speed-camera",), "Radares de velocidad", "Radar", "car", "#5b6470", None, None, "Solo rutas nacionales."),
    ("peajes", "Rutas", "road-infrastructure", ("toll",), "Peajes", "Peaje", "road", "#3d4a5c", None, None, None),
]

# Places that do not serve residents, so a rate by population would say nothing.
NO_RATE = {"areas-protegidas", "universidades-privadas", "universidades", "obras-publicas", "asentamientos", "inundaciones", "incendios", "vertederos", "patrimonio", "radares", "peajes"}


def rounded(value, digits=2):
    return None if value is None else (int(value) if float(value).is_integer() else round(float(value), digits))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    return temporary


def read_areas(db):
    """Simplified outlines and exact area in km² of every department and precinct."""
    project = Transformer.from_crs(4326, 32721, always_xy=True).transform
    result = {}
    for name, kind in AREAS.items():
        rows = db.execute("SELECT place_id, name, department, geometry FROM places WHERE place_type = ? AND geometry IS NOT NULL ORDER BY place_id", [kind]).fetchall()
        shapes = shapely.make_valid(shapely.from_wkb([bytes(r[3]) for r in rows]))
        result[name] = [{"id": r[0], "department": r[2] or r[0], "shape": shape, "km2": shapely.transform(shape, project, interleaved=False).area / 1e6}
                        for r, shape in zip(rows, shapes)]
        for area in result[name]:
            department = DEPARTMENTS[area["department"]]
            area["name"] = department if name == "departamento" else f"Seccional {int(area['id'].split('-')[1])} de {department}"
    return result


def outlines(areas, method, tolerance):
    simple = method([a["shape"] for a in areas], tolerance)
    if len(areas) > 19:
        # Montevideo's precincts are a few blocks wide and need finer outlines.
        city = [i for i, a in enumerate(areas) if a["department"] == "MO"]
        simple[city] = shapely.coverage_simplify([areas[i]["shape"] for i in city], CITY)
    features = []
    for area, shape in zip(areas, simple):
        parts = [p for p in shapely.get_parts(shapely.make_valid(shape)) if p.geom_type == "Polygon"] or [p for p in shapely.get_parts(area["shape"]) if p.geom_type == "Polygon"]
        # Joining precincts leaves slivers and pinholes. The largest part always stays.
        largest = max(parts, key=lambda p: p.area)
        kept = [shapely.Polygon(p.exterior, [hole for hole in p.interiors if shapely.Polygon(hole).area > SPECK])
                for p in parts if p is largest or p.area > SPECK]
        shape = shapely.set_precision(shapely.MultiPolygon(kept), 1e-4)
        center = largest.representative_point()
        features.append({"type": "Feature", "properties": {"id": area["id"], "name": area["name"], "department": area["department"],
                                                           "km2": rounded(area["km2"], 1), "center": [round(center.x, 4), round(center.y, 4)]},
                         "geometry": shapely.geometry.mapping(shape)})
    return {"type": "FeatureCollection", "features": features}


def population(db, areas):
    """Residents of each area. Precincts take the census segments that have most of their area inside."""
    totals = dict(db.execute("SELECT place_id, value FROM observations WHERE source = 'census-areas' AND indicator = 'population' AND place_type = 'department'").fetchall())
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
    return {"departamento": totals, "seccional": result}, {"repartida": rounded(100 * split / everyone, 1), "sinSeccional": rounded(lost)}


def yearly(db, source, indicator, kind):
    """Totals by year, plus the last twelve months for monthly series. Returns the periods and the values by area."""
    rows = db.execute("SELECT place_id, period, value FROM observations WHERE source = ? AND indicator = ? AND place_type = ?", [source, indicator, kind]).fetchall()
    if not rows:
        raise SourceError(f"{source} has no {indicator} by {kind}")
    monthly = len(rows[0][1]) == 7
    # The end of the series is the end of the source, not of the last place with a report.
    last, first = db.execute("SELECT max(period), min(period) FROM observations WHERE source = ?", [source]).fetchone()
    periods, year = {}, int(last[:4])
    if monthly:
        month = int(last[5:])
        start = f"{year - (month < 12):04}-{month % 12 + 1:02}"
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
    rows = db.execute(f"""SELECT id, name, address, locality, lon, lat, geometry, properties, department, police_precinct FROM features
        WHERE source = ? AND kind IN ({', '.join('?' * len(kinds))}) {f'AND {condition}' if condition else ''} ORDER BY kind, id""", [source, *kinds]).fetchall()
    features, missing = [], 0
    for key, name, address, locality, lon, lat, geometry, properties, department, precinct in rows:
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
        lines = [part for part in (about, address, locality) if part]
        features.append({"type": "Feature", "properties": {
            "id": str(key), "title": tidy(name) or singular, "detail": " · ".join(dict.fromkeys(str(x).strip() for x in lines)) or singular,
            "center": [round(lon, 5), round(lat, 5)], "departamento": department, "seccional": precinct}, "geometry": shapely.geometry.mapping(shape)})
    return {"type": "FeatureCollection", "features": features}, missing


def build(database, release, out=OUT):
    db = duckdb.connect(str(database), read_only=True)
    areas = read_areas(db)
    people, quality = population(db, areas)
    order = {name: [a["id"] for a in rows] for name, rows in areas.items()}
    listed = lambda name, values, empty=None: [rounded(values.get(ident, empty)) for ident in order[name]]
    indicators, files, used = [], {}, {"census-areas", "police-precincts"}

    def add(ident, theme, source, label, unit, per, periods, values, note):
        used.add(source)
        indicators.append({"id": ident, "tema": theme, "fuente": source, "etiqueta": label, "unidad": unit, "por": per, "nota": note, "periodos": periods, "valores": values})

    for ident, theme, source, indicator, label, unit, per, kinds, note in SERIES:
        found = {}
        for name in kinds:
            periods, values = yearly(db, source, indicator, AREAS[name])
            # In a table of reports, a missing row means zero reports.
            found[name] = {key: listed(name, sums, 0) for key, sums in values.items()}
        add(ident, theme, source, label, unit, per, periods, found, note)
    census = [{"id": "2023", "desde": "2023", "hasta": "2023"}]
    add("poblacion", "poblacion", "census-areas", "Población", "personas", None, census, {n: {"2023": listed(n, people[n])} for n in AREAS},
        "Personas censadas en 2023.")
    add("densidad", "poblacion", "census-areas", "Densidad", "personas por km²", None, census,
        {n: {"2023": [rounded(people[n].get(a["id"], 0) / a["km2"], 1) for a in rows]} for n, rows in areas.items()}, "Personas censadas en 2023 por kilómetro cuadrado.")
    for ident, theme, indicator, label, unit in SHARES:
        values = dict(db.execute("SELECT place_id, value FROM observations WHERE source = 'census-people' AND indicator = ? AND place_type = 'department'", [indicator]).fetchall())
        add(ident, theme, "census-people", label, unit, None, census, {"departamento": {"2023": listed("departamento", values)}}, "Censo 2023, sobre quienes respondieron la pregunta.")
    places = []
    departments = {a["id"]: a["shape"] for a in areas["departamento"]}
    for spec in PLACES:
        ident, group, source, _, label, _, icon, color, _, _, note = spec
        layer, missing = feature_layer(db, spec, departments)
        if ident == "espacios-publicos":
            unknown = db.execute("SELECT count(*), count(*) FILTER (department = 'MO') FROM features WHERE source = 'parks' AND (properties->>'type') IS NULL").fetchone()
            note += f" Sin clasificar: {unknown[0]}, de los que {unknown[1]} son de Montevideo, así que su total puede ser mayor."
        rows = [f["properties"] for f in layer["features"]]
        if not rows:
            raise SourceError(f"{source} has no places for {ident}")
        # Points are counted by the area that contains them, so the map and the totals agree.
        counts = {name: {} for name in AREAS}
        for row in rows:
            for name in AREAS:
                if row[name]:
                    counts[name][row[name]] = counts[name].get(row[name], 0) + 1
        files[f"{ident}.geojson"] = layer
        places.append({"id": ident, "grupo": group, "etiqueta": label, "icono": icon, "color": color, "fuente": source, "total": len(rows), "sinUbicacion": missing,
                       "sinDepartamento": sum(not r["departamento"] for r in rows), "sinSeccional": sum(not r["seccional"] for r in rows),
                       "archivo": f"/data/pais/{ident}.geojson", "nota": note})
        date = db.execute("SELECT left(checked_at, 10) FROM sources WHERE id = ?", [source]).fetchone()[0]
        add(f"lugares-{ident}", "lugares", source, label, "lugares", None if ident in NO_RATE else 10000, [{"id": "actual", "desde": date, "hasta": date}],
            {name: {"actual": listed(name, counts[name], 0)} for name in AREAS}, note)
    unplaced = db.execute("""SELECT 1 - sum(value) FILTER (place_type = 'police_precinct') / sum(value) FILTER (place_type = 'department') FROM observations
        WHERE source = 'crime-reports' AND indicator IN ('theft', 'robbery', 'injuries', 'cattle-theft')""").fetchone()[0]
    columns = ("id", "titulo", "organismo", "url", "licencia", "limites", "revisado", "actualizado")
    sources = [dict(zip(columns, row)) for row in db.execute(f"""SELECT id, title, publisher, url, license, limits, checked_at, changed_at FROM sources
        WHERE id IN ({', '.join('?' * len(used))}) ORDER BY id""", sorted(used)).fetchall()]
    if broken := [s["id"] for s in sources if not s["revisado"]]:
        raise SourceError(f"Never loaded: {', '.join(broken)}")
    files["mapa.json"] = {
        "version": 1, "generatedAt": release["built_at"], "release": release["version"], "temas": THEMES, "por": {str(k): v for k, v in PER.items()},
        "areas": {name: [{"id": a["id"], "nombre": a["name"], "departamento": a["department"], "km2": rounded(a["km2"], 1), "poblacion": rounded(people[name].get(a["id"], 0))}
                         for a in rows] for name, rows in areas.items()},
        "calidad": {"denunciasSinSeccional": rounded(100 * unplaced, 1), "poblacionRepartida": quality["repartida"], "poblacionSinSeccional": quality["sinSeccional"]},
        "indicadores": indicators, "lugares": places, "fuentes": sources}
    for name, file in (("departamento", "departamentos"), ("seccional", "seccionales")):
        files[f"{file}.geojson"] = outlines(areas[name], *SIMPLIFY[name])
    db.close()
    review(files, out)
    # Every file is written before any replaces the published one.
    ready = [(write(out / name, data), out / name) for name, data in files.items()]
    for temporary, target in ready:
        temporary.replace(target)
    return files


def review(files, out):
    """Compare with the published files. A loss of coverage stops the update."""
    new, problems = files["mapa.json"], []
    if len(new["areas"]["departamento"]) != 19:
        problems.append(f"{len(new['areas']['departamento'])} departments")
    path = Path(out) / "mapa.json"
    if path.exists():
        old = json.loads(path.read_text(encoding="utf-8"))
        layers, series = {p["id"]: p for p in new["lugares"]}, {i["id"]: i for i in new["indicadores"]}
        if len(new["areas"]["seccional"]) < 0.95 * len(old["areas"]["seccional"]):
            problems.append("fewer precincts")
        for place in old["lugares"]:
            if place["id"] in layers and layers[place["id"]]["total"] < (1 - MAX_DROP) * place["total"]:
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
    files = build(path, latest, out)
    return latest, {name: (Path(out) / name).stat().st_size for name in files}
