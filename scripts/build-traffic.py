"""Build the Hechos about fines, crashes and dangerous hours from closed official releases.

The inputs are historical files that no longer change, so the weekly refresh does not run this script.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import subprocess
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".data-cache/traffic"
DAG = "Licencia de Datos Abiertos de Uruguay"
CKAN = "https://ckan-data.montevideo.gub.uy/dataset"
CATALOG = "https://catalogodatos.gub.uy/dataset"
FINES = f"{CKAN}/ab33f6c1-b918-4f66-a4c6-b5213d86a765/resource"
COUNTS = f"{CKAN}/a2b2243b-358f-4f03-b7bc-0a32c25ed10c/resource"
DEATHS = f"{CATALOG}/02e693b4-0ea9-4b35-a468-8981a5f7ebea/resource"
FILES = {
    "multas-2013-2014.zip": "https://datos-abiertos.montevideo.gub.uy/multas/multas_transito_sucive_2013_en_adelante.zip",
    "multas-2015.zip": f"{FINES}/66c3691a-e841-4180-9f4f-a5241e3fdb36/download/multas2015_sucive_origen.csv.zip",
    "multas-2016.zip": f"{FINES}/82301b98-2d3a-46e1-9119-64ade22203b7/download/multas2016_sucive_origen.csv.zip",
    "multas-2017.zip": f"{FINES}/f881ab1e-519d-438e-bc90-9dec566de320/download/multas2017_sucive_origen.zip",
    "multas-2018.zip": f"{FINES}/f28a2af5-d089-4685-b5f7-dffc87edf7fd/download/multas2018_sucive_origen.csv.zip",
    "lesionados-2022.csv": f"{CKAN}/d8b39296-5fcf-4a8e-ac9f-d02a24698b97/resource/f1157e84-9577-4d8f-b2f3-92c1d720ae93/download/siniestros2022.csv",
    "fallecidos-2013.csv": f"{DEATHS}/89008a45-d126-4d9e-aca0-da34384c14c4/download/datos-fallecidos-en-siniestros-de-trnsito-2013.csv",
    "fallecidos-2014.csv": f"{DEATHS}/1cbac119-274b-4c07-a380-74c1f5b02566/download/datos-fallecidos-en-siniestros-de-trnsito-2014.csv",
    "fallecidos-2015.csv": f"{DEATHS}/29d32b53-a1bd-47a6-a63b-eed44841f577/download/datos-fallecidos-en-siniestros-de-trnsito-2015.csv",
    "fallecidos-2016.csv": f"{DEATHS}/84389a68-383b-406b-b605-c054f79936ab/download/datos-fallecidos-en-siniestros-de-trnsito-2016.csv",
    "fallecidos-2017.csv": f"{DEATHS}/da4ed9a8-a09c-4e05-8c0c-8efe33debc6e/download/datos-fallecidos-en-siniestros-de-trnsito-2017.csv",
    "fallecidos-2018.csv": f"{DEATHS}/88b9f0e9-2800-4f00-aee4-31f5183bee2f/download/datos-fallecidos-en-siniestros-de-trnsito-2018.csv",
    "fallecidos-2019.csv": f"{DEATHS}/39e86b6b-ae19-4f71-a75a-4a83bfcb2d14/download/fallecidos-nueva-2019.csv",
    "cruces.json": "https://montevideo.gub.uy/app/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature"
                   "&typeName=mapstore-base:cb_v_sig_cruces_montevideo&outputFormat=application%2Fjson&srsName=EPSG:32721",
}
# One month per season. Each file has about 340 MB, so it is summed while it downloads.
VOLUMES = {
    "2022-03": f"{COUNTS}/1f78357e-f7d4-47b7-883b-b50d586d0171/download/autoscope_03_2022_volumen.csv",
    "2022-06": f"{COUNTS}/3e67506c-757f-4fef-af2e-b988c1c02059/download/autoscope_06_2022_volumen.csv",
    "2022-10": f"{COUNTS}/f9fc394d-52c8-4542-8505-6ed22ddcad8a/download/autoscope_10_2022_volumen.csv",
}
SIDE = 500
MIN_CORNER = 5
SAME_JUNCTION = 150  # Metres between nodes of one pair of streets in a wide junction.
CURL = ["curl", "-fsSL", "--retry", "5", "--retry-all-errors", "--max-time", "600"]


def fetch(name):
    path = CACHE / name
    if not path.exists():
        temp = path.with_suffix(".part")
        subprocess.run([*CURL, "-o", str(temp), FILES[name]], check=True)
        temp.replace(path)
    return path


def fetch_volume(month):
    """Average vehicles per weekday and hour. Lanes with no reading add nothing."""
    path = CACHE / f"conteo-{month}.json"
    if not path.exists():
        totals, seen, weekdays = Counter(), defaultdict(set), {}
        process = subprocess.Popen([*CURL, VOLUMES[month]], stdout=subprocess.PIPE)
        for row in csv.DictReader(io.TextIOWrapper(process.stdout, encoding="latin-1", newline="")):
            day = row["fecha"]
            if day not in weekdays:
                weekdays[day] = date.fromisoformat(day).weekday()
            slot = f"{weekdays[day]}-{int(row['hora'][:2])}"
            totals[slot] += int(float(row["volume"]))
            seen[slot].add(day)
        if process.wait() or len(totals) != 168:
            raise ValueError(f"Conteo vehicular incompleto en {month}")
        path.write_text(json.dumps({slot: totals[slot] / len(seen[slot]) for slot in totals}), encoding="utf-8")
    return json.loads(path.read_text(encoding="utf-8"))


def ranks(values):
    order = sorted(range(len(values)), key=values.__getitem__)
    ranked, i = [0.0] * len(values), 0
    while i < len(order):
        end = i + 1
        while end < len(order) and values[order[end]] == values[order[i]]:
            end += 1
        for index in order[i:end]:
            ranked[index] = (i + 1 + end) / 2
        i = end
    return ranked


def pearson(a, b):
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    scale = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / scale


def spearman(a, b, control=None):
    """Spearman's rho, or the partial rho once `control` is held fixed."""
    a, b = ranks(a), ranks(b)
    rho = pearson(a, b)
    if control is not None:
        c = ranks(control)
        ac, bc = pearson(a, c), pearson(b, c)
        rho = (rho - ac * bc) / math.sqrt((1 - ac ** 2) * (1 - bc ** 2))
    return round(rho, 4)


def group_corners(crossings):
    """Join the nodes of a divided avenue. Returns street pair -> corner, and corner -> nodes."""
    pairs = defaultdict(list)
    for a, b, point in crossings:
        pairs[frozenset((a, b))].append(point)
    nodes = sorted({point for points in pairs.values() for point in points})
    index = {point: i for i, point in enumerate(nodes)}
    parent = list(range(len(nodes)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for points in pairs.values():
        for i, a in enumerate(points):
            for b in points[i + 1:]:
                if math.dist(a, b) <= SAME_JUNCTION:
                    parent[find(index[a])] = find(index[b])
    near = defaultdict(list)
    for i, (x, y) in enumerate(nodes):
        near[int(x // 50), int(y // 50)].append(i)
    for i, point in enumerate(nodes):
        gx, gy = int(point[0] // 50), int(point[1] // 50)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in near.get((gx + dx, gy + dy), ()):
                    if j > i and math.dist(point, nodes[j]) <= 12:
                        parent[find(i)] = find(j)
    members = defaultdict(list)
    for i, point in enumerate(nodes):
        members[find(i)].append(point)
    corner_of = {}
    for pair, points in pairs.items():
        found = {find(index[p]) for p in points}
        if len(found) == 1:  # Streets that cross twice far apart stay unlocated.
            corner_of[pair] = found.pop()
    return corner_of, dict(members)


def fine_kind(ordinance, article, section, origin):
    if origin == "CGM":
        return "camaras"
    if ordinance == "1" and (article, section) == ("103", "2") or (ordinance, article) == ("1", "106"):
        return "velocidadRoja" if origin in ("", "MNL") else None
    if ordinance == "1" and article in ("108", "110"):
        return "estacionar"
    return None


def read_fines():
    for name in [n for n in FILES if n.startswith("multas")]:
        with zipfile.ZipFile(fetch(name)) as archive:
            for member in sorted(n for n in archive.namelist() if n.lower().endswith(".csv") and "tipos" not in n):
                with archive.open(member) as file:
                    for row in csv.reader(io.TextIOWrapper(file, encoding="latin-1", newline="")):
                        if len(row) < 7 or row[0] == "Ordenanza":
                            continue
                        ordinance = row[0].rsplit("\0", 1)[-1]  # The 2017 file starts with a tar header.
                        try:
                            corner = frozenset((int(row[4]), int(row[5])))
                        except ValueError:
                            corner = None
                        yield (ordinance, row[1], row[2].strip()), corner, row[7].strip() if len(row) > 7 else ""


def read_crashes():
    crashes = {}
    rows = csv.reader(io.StringIO(fetch("lesionados-2022.csv").read_bytes().decode("latin-1")))
    next(rows)
    people = 0
    for row in rows:
        row = [cell.strip() for cell in row]
        people += 1
        day = datetime.strptime(row[0], "%d/%m/%Y").weekday()
        crash = crashes.setdefault(row[-5], {"day": day, "hour": int(row[11]), "point": (float(row[-2]), float(row[-1])), "severe": False})
        crash["severe"] |= "LEVE" not in row[5]
    return list(crashes.values()), people


def read_deaths():
    located, total = [], 0
    for name in [n for n in FILES if n.startswith("fallecidos")]:
        for row in csv.reader(io.StringIO(fetch(name).read_bytes().decode("latin-1"))):
            if row[1].strip() != "MONTEVIDEO":
                continue
            total += 1
            try:
                located.append((float(row[-2]), float(row[-1])))
            except ValueError:
                pass
    return located, total


def build(root):
    from pyproj import Transformer
    from shapely.geometry import Point, shape
    from shapely.strtree import STRtree

    geography = json.loads((root / "neighborhoods.geojson").read_bytes())["features"]
    names = {f["properties"]["id"]: f["properties"]["name"] for f in geography}
    ids = [f["properties"]["id"] for f in geography]
    tree = STRtree([shape(f["geometry"]) for f in geography])
    to_wgs = Transformer.from_crs("EPSG:32721", "EPSG:4326", always_xy=True)

    def lnglat(point):
        return [round(value, 5) for value in to_wgs.transform(*point)]

    def neighborhood(point):
        found = tree.query(Point(to_wgs.transform(*point)), predicate="covered_by")
        return ids[int(found[0])] if len(found) else None

    streets, crossings = {}, []
    for feature in json.loads(fetch("cruces.json").read_bytes())["features"]:
        p = feature["properties"]
        for end in ("ini", "fin"):
            streets[p[f"cod_nombre_via_{end}"]] = p[f"nom_calle_{end}"]
        crossings.append((p["cod_nombre_via_ini"], p["cod_nombre_via_fin"], tuple(feature["geometry"]["coordinates"][:2])))
    corner_of, members = group_corners(crossings)
    centre = {c: tuple(sum(axis) / len(points) for axis in zip(*points)) for c, points in members.items()}
    corner_at = {point: corner for corner, points in members.items() for point in points}
    labels = {}
    for a, b, point in sorted(crossings, key=lambda c: (frozenset(c[:2]) not in corner_of, sorted(c[:2]), c[2])):
        labels.setdefault(corner_at[point], " y ".join(streets[code] for code in sorted((a, b))))
    grid = defaultdict(list)
    for corner, points in members.items():
        for x, y in points:
            grid[int(x // 60), int(y // 60)].append((x, y, corner))

    def nearest(point):
        gx, gy = int(point[0] // 60), int(point[1] // 60)
        options = [(math.dist(point, (x, y)), corner) for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                   for x, y, corner in grid.get((gx + dx, gy + dy), ()) if math.dist(point, (x, y)) <= 60]
        return min(options)[1] if options else None

    kinds = ("velocidadRoja", "estacionar", "camaras")
    fines, speeding, read, unlocated = {k: Counter() for k in kinds}, Counter(), 0, 0
    for article, pair, origin in read_fines():
        read += 1
        corner = corner_of.get(pair)
        if corner is None:
            unlocated += 1
            continue
        if article == ("1", "103", "2"):
            speeding[corner] += 1
        kind = fine_kind(*article, origin)
        if kind:
            fines[kind][corner] += 1
    crashes, people = read_crashes()
    deaths, all_deaths = read_deaths()

    at_corner, severe_at_corner, away = Counter(), Counter(), 0
    for crash in crashes:
        corner = nearest(crash["point"])
        if corner is None:
            away += 1
            continue
        at_corner[corner] += 1
        severe_at_corner[corner] += crash["severe"]

    def cell(point):
        return int(point[0] // SIDE), int(point[1] // SIDE)

    cells = {cell(point): Counter() for point in centre.values()}
    for kind in kinds:
        for corner, count in fines[kind].items():
            cells[cell(centre[corner])][kind] += count
    outside = 0
    for crash in crashes:
        target = cells.get(cell(crash["point"]))
        if target is None:
            outside += 1
            continue
        target["siniestros"] += 1
        target["graves"] += crash["severe"]
    zones = [{"id": f"{x}-{y}", "barrio": names.get(neighborhood(((x + .5) * SIDE, (y + .5) * SIDE))),
              "centro": lnglat(((x + .5) * SIDE, (y + .5) * SIDE)),
              "esquinas": [lnglat(((x + dx) * SIDE, (y + dy) * SIDE)) for dx, dy in ((0, 0), (1, 0), (1, 1), (0, 1))],
              **{k: counts[k] for k in (*kinds, "siniestros", "graves")}} for (x, y), counts in sorted(cells.items())]

    def column(key):
        return [z[key] for z in zones]

    results = {kind: {
        "zonas": spearman(column(kind), column("siniestros")),
        "zonasGraves": spearman(column(kind), column("graves")),
        "esquinas": spearman([fines[kind][c] for c in members], [at_corner[c] for c in members]),
    } for kind in kinds}
    results["velocidadRoja"]["zonasSinActividad"] = spearman(column("velocidadRoja"), column("siniestros"), column("estacionar"))

    areas = {ident: Counter() for ident in ids}
    no_area = Counter()

    def tally(point, key, count=1):
        ident = neighborhood(point)
        (areas[ident] if ident else no_area)[key] += count

    for corner, count in speeding.items():
        tally(centre[corner], "multasVelocidad", count)
    for point in deaths:
        tally(point, "fallecidos")
    for crash in crashes:
        tally(crash["point"], "siniestros")
        tally(crash["point"], "graves", int(crash["severe"]))
    neighborhoods = [{"id": i, "barrio": names[i], **{k: areas[i][k] for k in ("fallecidos", "multasVelocidad", "siniestros", "graves")}} for i in ids]
    neighborhoods.sort(key=lambda row: (-row["fallecidos"], row["barrio"]))

    with ThreadPoolExecutor(3) as pool:
        volumes = list(pool.map(fetch_volume, VOLUMES))
    slots = Counter((c["day"], c["hour"]) for c in crashes)
    severe = Counter((c["day"], c["hour"]) for c in crashes if c["severe"])
    hours = [{"dia": d, "hora": h, "siniestros": slots[d, h], "graves": severe[d, h],
              "vehiculos": round(sum(v[f"{d}-{h}"] for v in volumes) / len(volumes))} for d in range(7) for h in range(24)]
    ranking = [c for c, count in at_corner.items() if count >= MIN_CORNER]
    ranking.sort(key=lambda c: (-at_corner[c], -severe_at_corner[c], labels[c]))
    corners = [{"esquina": labels[c], "centro": lnglat(centre[c]),
                "siniestros": at_corner[c], "graves": severe_at_corner[c]} for c in ranking]
    return {
        "methodVersion": 2, "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "periodos": {"multas": ["2013", "2018"], "siniestros": ["2022", "2022"], "fallecidos": ["2013", "2019"], "conteo": list(VOLUMES)},
        "fuentes": ["multas-transito", "lesionados-transito", "fallecidos-transito", "conteo-vehicular"],
        "lado": SIDE, "minimoEsquina": MIN_CORNER,
        "cobertura": {
            "multas": read, "multasSinEsquina": unlocated, "siniestros": len(crashes), "lesionados": people,
            "siniestrosLejosDeEsquina": away, "siniestrosFueraDeCuadros": outside, "fallecidos": all_deaths,
            "fallecidosSinUbicar": all_deaths - len(deaths) + no_area["fallecidos"],
            "zonas": len(zones), "esquinas": len(members),
        },
        "archivos": [{"url": FILES[n], "sha256": hashlib.sha256(fetch(n).read_bytes()).hexdigest()} for n in FILES]
                    + [{"url": VOLUMES[m]} for m in VOLUMES],
        "resultados": results, "zonas": zones, "barrios": neighborhoods, "esquinas": corners, "horas": hours,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(fetch, FILES))
    data = build(args.data)
    target = args.data / "traffic.json"
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)
    print(json.dumps({"cobertura": data["cobertura"], "resultados": data["resultados"]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
