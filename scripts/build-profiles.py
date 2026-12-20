"""Build the public evidence for every neighborhood profile and comparison."""

import argparse
import hashlib
import json
import re
import unicodedata
from itertools import combinations
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform


ROOT = Path(__file__).resolve().parents[1] / "public/data"
BOUNDARY_MIN_METRES = 25
INPUTS = ("atlas.json", "catalog.json", "graph.json", "neighborhoods.geojson", "population.json")
REPORTS = (
    ("robbery", "Rapiñas denunciadas", "Seguridad", "Rapiñas", "Registros policiales clasificados como rapiñas, por mes de ocurrencia.", "shield"),
    ("robbery-transeunte", "Rapiñas a transeúntes", "Seguridad", "Rapiñas", "Parte de las rapiñas en las que la Policía registró a un transeúnte como tipo de víctima.", "walk"),
    ("robbery-comercio", "Rapiñas a comercios", "Seguridad", "Rapiñas", "Parte de las rapiñas clasificadas por la Policía como dirigidas a un comercio.", "store"),
    ("theft", "Hurtos denunciados", "Seguridad", "Hurtos", "Registros policiales clasificados como hurtos, por mes de ocurrencia.", "shield"),
    ("theft-de-vehiculo", "Hurtos de vehículos", "Seguridad", "Hurtos", "Parte de los hurtos registrados en los que se denunció la sustracción de un vehículo.", "car"),
    ("theft-en-int-de-vehiculo", "Hurtos dentro de vehículos", "Seguridad", "Hurtos", "Parte de los hurtos registrados por sustracciones en el interior de un vehículo.", "car"),
    ("injuries", "Lesiones denunciadas", "Seguridad", "Otros registros", "Registros policiales en la categoría de lesiones.", "shield"),
    ("domestic-violence", "Denuncias de violencia doméstica", "Seguridad", "Otros registros", "Registros policiales en la categoría de violencia doméstica, agrupados por mes y barrio.", "shield"),
    ("waste-outside", "Residuos fuera de contenedores", "Servicios urbanos", "Residuos y limpieza", "Reclamos ingresados por residuos en el entorno de contenedores.", "trash"),
    ("full-containers", "Contenedores llenos", "Servicios urbanos", "Residuos y limpieza", "Reportes al sistema municipal por contenedores llenos.", "trash"),
    ("broken-containers", "Contenedores rotos", "Servicios urbanos", "Residuos y limpieza", "Reclamos ingresados por roturas de contenedores domiciliarios.", "trash"),
    ("missed-collection", "Recolección manual sin realizar", "Servicios urbanos", "Residuos y limpieza", "Reclamos por falta de recolección manual en el lugar indicado.", "collection"),
    ("dump-sites", "Reclamos por basurales", "Servicios urbanos", "Residuos y limpieza", "Reclamos clasificados por la Intendencia como basurales.", "trash"),
    ("bulky-waste", "Retiro de residuos voluminosos", "Servicios urbanos", "Residuos y limpieza", "Solicitudes y reclamos por el retiro de residuos voluminosos.", "collection"),
    ("lighting", "Reclamos de alumbrado", "Servicios urbanos", "Calles y alumbrado", "Registros del área municipal de alumbrado, agrupados por fecha de ingreso.", "lamp"),
    ("potholes", "Reclamos por baches", "Servicios urbanos", "Calles y alumbrado", "Reportes de baches ingresados al sistema de reclamos de la Intendencia.", "road"),
    ("blocked-drains", "Reclamos por desagües obstruidos", "Servicios urbanos", "Calles y alumbrado", "Reportes municipales por desagües obstruidos.", "drain"),
    ("bus-service", "Reclamos por el servicio de ómnibus", "Transporte", "Servicio reportado", "Reclamos municipales en la categoría de atrasos, faltas o incumplimientos del servicio de ómnibus.", "bus"),
    ("damaged-trees", "Reclamos por árboles dañados", "Ambiente", "Arbolado reportado", "Reclamos que clasifican un árbol como dañado o peligroso.", "tree"),
    ("fallen-trees", "Reclamos por árboles o ramas caídos", "Ambiente", "Arbolado reportado", "Reportes municipales de caída de árboles o ramas.", "tree"),
)
INVENTORIES = (
    ("bus-stops", "Paradas de ómnibus", "Transporte", "paradas"),
    ("ev-chargers", "Puntos de carga eléctrica de UTE", "Transporte", "puntos"),
    ("containers", "Contenedores domiciliarios", "Servicios urbanos", "contenedores"),
    ("recycling", "Puntos de reciclaje", "Servicios urbanos", "registros"),
    ("public-spaces", "Espacios públicos", "Ambiente", "registros"),
    ("rain", "Pluviómetros con lectura validada en el corte", "Ambiente", "estaciones"),
    ("health-centers", "Unidades asistenciales de ASSE", "Salud", "unidades"),
    ("schools", "Escuelas y jardines públicos", "Educación", "centros"),
    ("high-schools", "Liceos públicos", "Educación", "centros"),
    ("utu", "UTU · sedes y anexos", "Educación", "locales"),
    ("teacher-training", "Formación docente", "Educación", "centros"),
    ("caif", "Centros CAIF", "Cuidados", "centros"),
    ("fire-stations", "Destacamentos de bomberos", "Seguridad", "destacamentos"),
    ("police-stations", "Comisarías", "Seguridad", "comisarías"),
    ("domestic-violence-units", "Comisarías de violencia doméstica y género", "Seguridad", "comisarías"),
)
INVENTORY_CATEGORIES = {
    "Plaza": "Plazas", "Plazoleta": "Plazoletas", "Espacio libre": "Espacios libres", "Playa": "Playas",
    "POLICLINICA": "Policlínicas", "CENTRO DE SALUD": "Centros de salud", "HOSPITAL": "Hospitales",
    "DISP SALUD MENTAL": "Dispositivos de salud mental", "CONSULTORIO": "Consultorios",
    "COLONIA, RESIDENCIA": "Colonias y residencias", "SIN DATO": "Sin categoría informada", "7": "Código ASSE 7",
}
DISPLAY_NAMES = {"Cordon": "Cordón", "Union": "Unión", "Malvin": "Malvín", "Malvin Norte": "Malvín Norte",
                 "Parque Rodo": "Parque Rodó", "Nuevo Paris": "Nuevo París", "Ituzaingo": "Ituzaingó",
                 "Penarol Lavalleja": "Peñarol Lavalleja", "Colon Centro Y Noroeste": "Colón Centro y Noroeste",
                 "Colon Sureste Abayuba": "Colón Sureste Abayubá"}


def slug(name):
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def geography(features):
    project = Transformer.from_crs(4326, 32721, always_xy=True).transform
    areas, polygons = {}, {}
    for feature in features:
        ident, official = (feature["properties"][key] for key in ("id", "name"))
        polygon = transform(project, shape(feature["geometry"]))
        polygons[ident] = polygon.boundary
        areas[ident] = {"id": ident, "slug": slug(official), "name": DISPLAY_NAMES.get(official, official),
                        "areaM2": round(polygon.area), "neighbors": []}
    if len(areas) != 62 or len({area["slug"] for area in areas.values()}) != len(areas):
        raise ValueError("Los perfiles requieren 62 códigos y nombres de barrio únicos")
    for a, b in combinations(areas, 2):
        length = polygons[a].intersection(polygons[b]).length
        if length >= BOUNDARY_MIN_METRES:
            metres = round(length)
            areas[a]["neighbors"].append({"id": b, "sharedMetres": metres})
            areas[b]["neighbors"].append({"id": a, "sharedMetres": metres})
    for area in areas.values():
        if area["areaM2"] <= 0 or not area["neighbors"]:
            raise ValueError(f"Geografía inesperada para {area['name']}")
        area["neighbors"].sort(key=lambda row: (-row["sharedMetres"], row["id"]))
    return list(areas.values())


def reports(atlas, ids):
    layers = {layer["id"]: layer for layer in atlas["layers"]}
    for ident, label, group, subgroup, description, icon in REPORTS:
        layer = layers[ident]
        periods = sorted(layer["periods"])
        if not layer["completeCoverage"] or not periods or len(set(periods)) != len(periods):
            raise ValueError(f"Cobertura inesperada en {ident}")
        by_month = [atlas["values"][ident].get(month, {}) for month in periods]
        values = {area: [month.get(area, 0) for month in by_month] for area in ids}
        if any(type(value) is not int or value < 0 for row in values.values() for value in row):
            raise ValueError(f"Conteos inesperados en {ident}")
        yield {"id": ident, "label": label, "group": group, "subgroup": subgroup, "description": description, "icon": icon,
               "periods": periods, "values": values,
               "source": layer["sourceId"], "unit": "denuncias" if layer["sourceId"] == "crime" else "reclamos"}


def snapshots(graph):
    inventories = {item["id"]: item for item in graph["inventories"]}
    for ident, label, group, unit in INVENTORIES:
        inv = inventories[ident]
        values = {area["id"]: area["assets"][ident] for area in graph["neighborhoods"]}
        total = sum(values.values())
        if total + inv["unmatched"] != inv["count"]:
            raise ValueError(f"El grafo no conserva el total de {ident}")
        categories = inv["categories"]
        if ident in ("public-spaces", "health-centers", "ev-chargers") and any(
                sum(group[area] for group in categories.values()) != count for area, count in values.items()):
            raise ValueError(f"El desglose no conserva los subtotales de {ident}")
        breakdown = [{"key": key, "label": INVENTORY_CATEGORIES.get(key, key), "values": counts, "total": sum(counts.values())}
                     for key, counts in categories.items()]
        yield {"id": ident, "source": ident, "label": label, "group": group, "unit": unit,
               "date": inv["date"], "values": values, "total": total, "unmatched": inv["unmatched"], "breakdown": breakdown}
    values = {area["id"]: sum(area["id"] in route["stops"] for route in graph["routes"]) for area in graph["neighborhoods"]}
    yield {"id": "stm-lines", "source": "bus-stops", "label": "Líneas STM con al menos una parada", "group": "Transporte",
           "unit": "líneas", "date": inventories["bus-stops"]["date"], "values": values,
           "total": len(graph["routes"]), "unmatched": None, "breakdown": []}


def build(root):
    raw = {name: (root / name).read_bytes() for name in INPUTS}
    atlas, catalog, graph, boundaries, census = (json.loads(raw[name]) for name in INPUTS)
    areas = geography(boundaries["features"])
    ids = {area["id"] for area in areas}
    if ids != {area["id"] for area in graph["neighborhoods"]} or any(ids != set(row) for row in census["byYear"].values()):
        raise ValueError("La geografía, el grafo y los censos deben compartir los mismos barrios")
    series, inventory = list(reports(atlas, sorted(ids))), list(snapshots(graph))
    source_ids = {source["id"] for source in catalog["sources"]}
    if any(item["source"] not in source_ids for item in series + inventory):
        raise ValueError("Falta una fuente primaria en el catálogo")
    generated = max(atlas["generatedAt"], *(overlay["fetchedAt"] for overlay in atlas["overlays"]))
    return {"version": 2, "generatedAt": generated, "areas": areas, "reports": series, "snapshots": inventory,
            "census": census["byYear"], "sources": catalog["sources"], "boundaryMinimumMetres": BOUNDARY_MIN_METRES,
            "inputs": [{"file": name, "sha256": hashlib.sha256(raw[name]).hexdigest()} for name in INPUTS]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT)
    root = parser.parse_args().data
    result = build(root)
    target = root / "profiles.json"
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(target)
    print(f"Fichas: {len(result['areas'])} barrios · {len(result['reports'])} series · {len(result['snapshots'])} inventarios")


if __name__ == "__main__":
    main()
