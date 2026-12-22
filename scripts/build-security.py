"""Publish 12-month Seguridad totals. Never write victim or event records."""
import argparse
import csv
import hashlib
import io
import zipfile
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

from pyproj import Transformer
from shapely import STRtree, coverage_is_valid, get_parts, point_on_surface, polygonize, transform, union_all
from shapely.geometry import Point, Polygon, mapping, shape
from shapely.ops import unary_union

from ingest import BOUNDARY_URL, CACHE, CRIME_ALIASES, CRIME_URL, SUR_URL, download, normalize, periods_between

ROOT = Path(__file__).resolve().parents[1] / "public/data"
HOMICIDES = "https://catalogodatos.gub.uy/dataset/999f2edc-5ef5-4d41-bed7-824a5635ea8d/resource/5ed98add-f127-4377-b529-aa8ad35b77e3/download/homicidios_dolosos_consumados.csv"
PRECINCTS = "https://catalogodatos.gub.uy/dataset/0d3f05e1-f5b9-45aa-9a3c-5dde755e9fee/resource/4b7423bf-a1c2-49a5-9c36-7e5944d0e7f6/download/seccionalespoliciales-kml.kml"
INDICATORS = {"arrebatos": "theft-a-transeunte-arrebato", "rapinas-peatones": "robbery-transeunte",
              "rapinas-motociclistas": "robbery-motociclista"}


def write(name, data):
    path = ROOT / name
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(path)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def precincts(path):
    def ring(element):
        coords = element.findtext(".//{*}coordinates")
        return [tuple(map(float, pair.split(",")[:2])) for pair in coords.split()]

    features = []
    places = ET.parse(path).findall(".//{*}Placemark")
    for place in places:
        fields = dict(re.findall(r"<td>([^<>]+)</td>\s*<td>([^<>]*)</td>", place.findtext("{*}description")))
        if fields.get("DEPARTAMEN") != "MONTEVIDEO":
            continue
        ident = str(int(fields["SECCION"]))
        polygons = [Polygon(ring(p.find("{*}outerBoundaryIs")), [ring(h) for h in p.findall("{*}innerBoundaryIs")])
                    for p in place.findall(".//{*}Polygon")]
        geometry = unary_union(polygons)
        if geometry.is_empty or not geometry.is_valid:
            raise ValueError(f"Geometría inválida en seccional {ident}")
        center = geometry.representative_point()
        features.append({"type": "Feature", "properties": {"id": ident, "name": f"Seccional {ident}",
                         "center": [center.x, center.y], "codigo": fields["CODIGOSECC"]}, "geometry": mapping(geometry)})
    features.sort(key=lambda f: int(f["properties"]["id"]))
    if [f["properties"]["id"] for f in features] != [str(i) for i in range(1, 26)]:
        raise ValueError("Revisar las jurisdicciones de Montevideo antes de actualizar")
    return {"type": "FeatureCollection", "features": features, "sha256": sha(path), "resourceUrl": PRECINCTS,
            "received": len(places), "published": len(features)}


def month(row):
    return row["FECHA"][6:10] + "-" + row["FECHA"][3:5]


def homicides(path, features, months):
    counts = Counter()
    seen = set()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            period = month(row)
            if period not in months:
                continue
            seen.add(period)
            if row["DEPARTAMENTO"] == "MONTEVIDEO":
                counts[row["JURISDICCION"]] += 1
    rows = []
    for feature in features:
        area = feature["properties"]
        n = counts.pop("SECCIONAL " + area["id"], 0)
        value = {"valor": None, "rango": [1, 4]} if 0 < n < 5 else {"valor": n}
        rows.append({"id": area["id"], "nombre": area["name"], **value})
    if counts or seen != set(months):
        raise ValueError("Revisar cobertura mensual y jurisdicciones de homicidios")
    return {"desde": months[0], "hasta": months[-1], "resourceUrl": HOMICIDES, "sha256": sha(path), "filas": rows}


def is_night(hour):
    return hour.isdigit() and (22 <= int(hour) <= 23 or 0 <= int(hour) < 5)


def reports(path, atlas, areas, months):
    names = {normalize(a["name"]): a["id"] for a in areas}
    totals, night, counts = Counter(), Counter(), Counter()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream, delimiter=";"):
            if row["DEPTO"] != "MONTEVIDEO" or month(row) not in months:
                continue
            category = {"RAPINA": "robbery", "HURTO": "theft"}.get(normalize(row["DELITO"]))
            if not category:
                continue
            victim = row["VICT_HUR" if category == "theft" else "VICT_RAP"]
            indicator = category + "-" + normalize(victim).lower().replace(" ", "-")
            if indicator not in INDICATORS.values():
                continue
            name = normalize(row["BARRIO_MONTEVIDEO"])
            area = names.get(CRIME_ALIASES.get(name, name))
            if area is None:
                continue
            totals[indicator, area, month(row)] += 1
            counts[area, row["JURISDICCION"], indicator, "todo"] += 1
            if is_night(row["HORA"]):
                counts[area, row["JURISDICCION"], indicator, "noche"] += 1
                night[indicator, area] += 1

    results = {}
    for key, indicator in INDICATORS.items():
        rows = []
        for a in areas:
            area = a["id"]
            values = [atlas["values"][indicator][m].get(area, 0) for m in months]
            if values != [totals[indicator, area, m] for m in months]:
                raise ValueError(f"Denuncias distintas a atlas.json en {area}, {indicator}")
            rows.append({"id": area, "nombre": a["name"], "todo": sum(values), "noche": night[indicator, area]})
        results[key] = {"desde": months[0], "hasta": months[-1], "resourceUrl": CRIME_URL,
                        "indicador": indicator, "filas": rows}
    return results, counts


def lighting(atlas, areas, months):
    rows = []
    for area in areas:
        series = [atlas["values"]["lighting"][m].get(area["id"], 0) for m in months]
        rows.append({"id": area["id"], "nombre": area["name"], "valor": sum(series),
                     "mesesConReclamos": sum(n > 0 for n in series)})
    return {"desde": months[0], "hasta": months[-1], "resourceUrl": SUR_URL, "indicador": "lighting", "filas": rows}


# Combine tiny intersections before assigning counts. No centroid allocation.
MIN_ZONE_M2 = 50_000
TO_METRES = Transformer.from_crs(4326, 32721, always_xy=True)
TO_DEGREES = Transformer.from_crs(32721, 4326, always_xy=True)


def face_ids(polygons, points):
    # Reconcile sub-metre source overlaps deterministically, using one owner per face.
    keys = list(polygons)
    faces, owners = STRtree(list(polygons.values())).query(points, predicate="covered_by")
    result = {}
    for face, owner in zip(faces, owners):
        key = keys[owner]
        if face not in result or int(key) < int(result[face]):
            result[face] = key
    return result


def shared_boundaries(raw, precincts):
    """Node the two original layers together, so no edge is simplified independently."""
    barrios = {str(f["properties"]["nrobarrio"]): shape(f["geometry"])
               for f in json.loads(raw.read_bytes())["features"]}
    districts = {f["properties"]["id"]: shape(f["geometry"]) for f in precincts}
    lines = union_all([g.boundary for g in [*barrios.values(), *districts.values()]], grid_size=1e-8)
    faces = get_parts(polygonize(get_parts(lines)))
    points = point_on_surface(faces)
    neighborhoods = face_ids(barrios, points)
    jurisdictions = face_ids(districts, points)
    pieces, outlines = defaultdict(list), defaultdict(list)
    for i, code in jurisdictions.items():
        outlines[code].append(faces[i])
        if i in neighborhoods:
            pieces[neighborhoods[i], code].append(faces[i])

    # The precinct map and the microzone map share exactly the same precinct edges.
    for feature in precincts:
        props = feature["properties"]
        geom = union_all(outlines[props["id"]])
        feature["geometry"] = mapping(geom)
        props["center"] = list(geom.representative_point().coords[0])

    parts = defaultdict(dict)
    for (area, code), geometries in sorted(pieces.items()):
        parts[area][code] = union_all(geometries)
    if set(parts) != set(barrios):
        raise ValueError("Barrios sin seccional")
    return parts


def microzones(areas, intersections):
    features = []
    for area in areas:
        parts = intersections[area["id"]]
        sizes = {k: transform(geom, TO_METRES.transform, interleaved=False).area for k, geom in parts.items()}
        groups = {k: [k] for k, size in sizes.items() if size >= MIN_ZONE_M2}
        if not groups:
            raise ValueError(f"Falta una intersección principal para {area['name']}")
        for code, part in parts.items():
            if code not in groups:
                neighbor = max(groups, key=lambda k: (part.boundary.intersection(parts[k].boundary).length,
                                                       -part.distance(parts[k]), sizes[k]))
                groups[neighbor].append(code)
        for primary, codes in groups.items():
            geom = union_all([parts[k] for k in codes])
            if geom.is_empty or not geom.is_valid or geom.geom_type not in ("Polygon", "MultiPolygon"):
                raise ValueError(f"Microzona inválida en {area['name']}")
            point = max(get_parts(geom), key=lambda p: p.area).representative_point()
            label = area["name"] + (" · Secc. " + ", ".join(codes) if len(groups) > 1 else "")
            features.append({"type": "Feature", "geometry": mapping(geom), "properties": {
                "id": area["id"] + "-" + primary, "name": label, "center": [point.x, point.y],
                "barrio": area["id"], "seccionales": codes,
                "superficieKm2": round(sum(sizes[k] for k in codes) / 1e6, 3)}})
    polygons = [shape(f["geometry"]) for f in features]
    expected = union_all([part for parts in intersections.values() for part in parts.values()])
    if not coverage_is_valid(polygons) or not union_all(polygons).equals(expected):
        raise ValueError("Hay solapamientos, huecos o bordes incompatibles entre microzonas")
    return {"type": "FeatureCollection", "features": features, "minimoM2": MIN_ZONE_M2}


def zone_counts(features, counts, months):
    def summarize(area, codes):
        return {key: {slot: sum(counts[area, "SECCIONAL " + code, indicator, slot] for code in codes)
                      for slot in ("todo", "noche")} for key, indicator in INDICATORS.items()}

    rows = []
    used = set()
    for feature in features:
        props = feature["properties"]
        area, codes = props["barrio"], props["seccionales"]
        used.update((area, "SECCIONAL " + code) for code in codes)
        rows.append({"id": props["id"], "nombre": props["name"], "barrio": area, "seccionales": codes,
                     "superficieKm2": props["superficieKm2"], "denuncias": summarize(area, codes)})
    omitted = {key: {"todo": 0, "noche": 0} for key in INDICATORS}
    keys = {value: key for key, value in INDICATORS.items()}
    for (area, district, indicator, slot), n in counts.items():
        if (area, district) not in used:
            if district != "PREFECTURA":
                raise ValueError(f"Revisar el cruce de barrio {area} con {district}")
            omitted[keys[indicator]][slot] += n
    return {"desde": months[0], "hasta": months[-1], "resourceUrl": CRIME_URL, "minimoM2": MIN_ZONE_M2,
            "sinPoligono": omitted, "filas": rows}


def grid_row(x, y, names, months):
    corners = [TO_DEGREES.transform(x + dx, y + dy) for dx, dy in
               [(0, 0), (100, 0), (100, 100), (0, 100), (0, 0)]]
    return {"id": f"{x}-{y}", "nombre": " / ".join(sorted(names)), "valor": sum(months.values()),
            "mesesConReclamos": len(months), "esquinas": [[round(a, 7), round(b, 7)] for a, b in corners]}


def lighting_grid(path, raw, atlas, areas, months):
    # Use the same unsimplified boundaries and tie-break as ingest.py.
    features = json.loads(raw.read_bytes())["features"]
    shapes = [shape(f["geometry"]) for f in features]
    tree = STRtree(shapes)
    ids = [str(f["properties"]["nrobarrio"]) for f in features]
    names = {a["id"]: a["name"] for a in areas}
    totals, cells, labels = Counter(), defaultdict(Counter), defaultdict(set)
    skipped = 0
    with zipfile.ZipFile(path) as archive:
        filename, = [f for f in archive.namelist() if f.lower().endswith(".csv")]
        with archive.open(filename) as source:
            reader = csv.reader(io.TextIOWrapper(source, encoding="utf-8-sig", newline=""))
            columns = next(reader)
            code, date = columns.index("CODIGO_AREA"), columns.index("FECHA_INGRESO_RECLAMO")
            degrees = "LONGITUD" in columns and "LATITUD" in columns
            a, b = [columns.index(k) for k in (("LONGITUD", "LATITUD") if degrees else ("COORD_X", "COORD_Y"))]
            for row in reader:
                if not row or row[code] != "121" or row[date][:7] not in months:
                    continue
                try:
                    coords = float(row[a]), float(row[b])
                    lon, lat = coords if degrees else TO_DEGREES.transform(*coords)
                    if not (-57 < lon < -55 and -36 < lat < -34):
                        raise ValueError
                except ValueError:
                    skipped += 1
                    continue
                matches = tree.query(Point(lon, lat), predicate="covered_by")
                if not len(matches):
                    skipped += 1
                    continue
                area = ids[min(matches)]
                period = row[date][:7]
                totals[area, period] += 1
                x, y = TO_METRES.transform(lon, lat) if degrees else coords
                cell = (int(x // 100) * 100, int(y // 100) * 100)
                cells[cell][period] += 1
                labels[cell].add(names[area])
    for area in names:
        for period in months:
            if totals[area, period] != atlas["values"]["lighting"][period].get(area, 0):
                raise ValueError(f"Alumbrado distinto a atlas.json en {area}, {period}")
    rows = [grid_row(*cell, labels[cell], cells[cell]) for cell in sorted(cells)]
    rows.sort(key=lambda r: -r["valor"])
    return {"desde": months[0], "hasta": months[-1], "resourceUrl": SUR_URL, "sha256": sha(path),
            "limitesSha256": sha(raw), "sinUbicacion": skipped, "totalReclamos": sum(totals.values()), "filas": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    atlas = json.loads((ROOT / "atlas.json").read_bytes())
    neighborhoods = json.loads((ROOT / "neighborhoods.geojson").read_bytes())["features"]
    areas = [f["properties"] for f in neighborhoods]
    periods = {s["id"]: s["periods"][-12:] for s in atlas["sources"]}
    for months in periods.values():
        if len(months) != 12 or months != periods_between(months[0], months[-1]):
            raise ValueError("Se requieren 12 meses consecutivos")
    geo = precincts(download(PRECINCTS, "seccionales.kml", args.offline, use_ranges=True))
    maps, counts = reports(download(CRIME_URL, "crime.csv", args.offline), atlas, areas, periods["crime"])
    maps["homicidios"] = homicides(download(HOMICIDES, "homicidios.csv", args.offline), geo["features"], periods["crime"])
    raw = download(BOUNDARY_URL, "barrios-raw.geojson", args.offline)
    intersections = shared_boundaries(raw, geo["features"])
    zones = microzones(areas, intersections)
    zones.update(barriosSha256=sha(raw), seccionalesSha256=geo["sha256"])
    maps["microzonas"] = zone_counts(zones["features"], counts, periods["crime"])
    grid = lighting_grid(download(SUR_URL, "reclamos.zip", args.offline), raw, atlas, areas, periods["sur"])
    generated = datetime.now(timezone.utc).isoformat()
    write("seccionales.geojson", {**geo, "generatedAt": generated})
    write("microzonas.geojson", {**zones, "generatedAt": generated})
    write("alumbrado-100m.json", {**grid, "generatedAt": generated})
    def inputs(*files):
        return [{"file": name, "sha256": sha(ROOT / name)} for name in ("atlas.json", "neighborhoods.geojson", *files)]

    write("alumbrado.json", {**lighting(atlas, areas, periods["sur"]), "generatedAt": generated,
                              "inputs": inputs("alumbrado-100m.json")})
    write("security.json", {"generatedAt": generated, "inputs": inputs("seccionales.geojson", "microzonas.geojson"),
                            "mapas": maps})
    print(f"Seguridad: {len(areas)} barrios y {len(geo['features'])} seccionales")


if __name__ == "__main__":
    main()
