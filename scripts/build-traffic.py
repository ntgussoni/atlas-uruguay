"""Build the Hechos and maps about fines, crashes and dangerous hours from the yearly official releases.

With --refresh it first reads the official catalogs and rebuilds only when a file was added or replaced.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import re
import subprocess
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

import originals

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".data-cache/traffic"
DAG = "Licencia de Datos Abiertos de Uruguay"
CROSSINGS = ("https://montevideo.gub.uy/app/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature"
             "&typeName=mapstore-base:cb_v_sig_cruces_montevideo&outputFormat=application%2Fjson&srsName=EPSG:32721")
PACKAGES = {
    "multas": "https://ckan.montevideo.gub.uy/api/3/action/package_show?id=multas-de-transito",
    "lesionados": "https://ckan.montevideo.gub.uy/api/3/action/package_show?id=base-anual-de-personas-lesionadas-en-siniestros-de-transito",
    "fallecidos": "https://catalogodatos.gub.uy/api/3/action/package_show?id=unasev-fallecidos_siniestros_transito",
    "conteo": "https://ckan.montevideo.gub.uy/api/3/action/package_show?id=conteo-vehicular-en-las-principales-avenidas-de-montevideo",
}
# One month per season. Each count file has about 340 MB, so it is summed while it downloads.
COUNT_MONTHS = {"marzo": "03", "junio": "06", "octubre": "10"}
SIDE = 500
MIN_CORNER = 5
SAME_JUNCTION = 150  # Metres between nodes of one pair of streets in a wide junction.
CURL = ["curl", "-fsSL", "--retry", "5", "--retry-all-errors", "--max-time", "600"]


def catalog(kind):
    body = subprocess.run([*CURL, PACKAGES[kind]], check=True, capture_output=True).stdout
    return json.loads(body)["result"]["resources"]


def select(resources):
    """Every year of fines and deaths, the latest year of crashes, and the vehicle counts of that year."""
    files = {}

    def add(name, resource):
        if name in files:
            raise ValueError(f"Hay más de un archivo para {name}")
        files[name] = {"url": resource["url"], "modificado": resource.get("last_modified")}

    crashes = {}
    for kind, word in (("multas", "multas"), ("lesionados", "lesionadas"), ("fallecidos", "fallecidos")):
        for resource in resources[kind]:
            years = re.findall(r"\b20\d\d\b", resource["name"])
            if word not in resource["name"].lower() or not years or not resource["format"].upper().startswith("CSV"):
                continue
            if kind == "lesionados":
                crashes[max(years)] = resource
            else:
                add(f"{kind}-{'-'.join(years)}", resource)
    year = max(crashes)
    add(f"lesionados-{year}", crashes[year])
    for resource in resources["conteo"]:
        words = resource["name"].lower().split()
        for month, number in COUNT_MONTHS.items():
            if month in words and year in words and resource["format"].upper().startswith("CSV"):
                add(f"conteo-{year}-{number}", resource)
    for kind, expected in (("multas", 1), ("fallecidos", 1), ("conteo", len(COUNT_MONTHS))):
        if sum(name.startswith(kind) for name in files) < expected:
            raise ValueError(f"Faltan archivos de {kind}")
    return dict(sorted(files.items()))


def changes(previous, files):
    """Names of the releases that were added, replaced or withdrawn since the published snapshot."""
    old = {entry["nombre"]: (entry["url"], entry["modificado"]) for entry in previous["archivos"]}
    new = {name: (entry["url"], entry["modificado"]) for name, entry in files.items()}
    return sorted(name for name in old.keys() | new.keys() if old.get(name) != new.get(name))


def years_of(files, kind):
    return sorted({year for name in files if name.startswith(kind) for year in re.findall(r"20\d\d", name)})


def cached(name, entry):
    # A replaced release gets its own cache entry.
    revision = hashlib.sha256(f"{entry['url']} {entry['modificado']}".encode()).hexdigest()[:8]
    return CACHE / f"{name}.{revision}"


def fetch(name, entry):
    path = cached(name, entry)
    if not path.exists():
        temp = path.with_suffix(".part")
        subprocess.run([*CURL, "-o", str(temp), entry["url"]], check=True)
        temp.replace(path)
        originals.keep(entry["url"], path)
    return path


def fetch_volume(name, entry):
    """Average vehicles per weekday and hour. Lanes with no reading add nothing."""
    path = cached(name, entry)
    if not path.exists():
        totals, seen, weekdays = Counter(), defaultdict(set), {}
        process = subprocess.Popen([*CURL, entry["url"]], stdout=subprocess.PIPE)
        for row in csv.DictReader(io.TextIOWrapper(process.stdout, encoding="latin-1", newline="")):
            day = row["fecha"]
            if day not in weekdays:
                weekdays[day] = date.fromisoformat(day).weekday()
            slot = f"{weekdays[day]}-{int(row['hora'][:2])}"
            totals[slot] += int(float(row["volume"]))
            seen[slot].add(day)
        if process.wait() or len(totals) != 168:
            raise ValueError(f"Conteo vehicular incompleto en {name}")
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


def read_fines(paths):
    for path in paths:
        with zipfile.ZipFile(path) as archive:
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


def read_crashes(path):
    crashes = {}
    rows = csv.reader(io.StringIO(path.read_bytes().decode("latin-1")))
    header = next(rows)
    if len(header) != 19 or header[11].strip() != "Hora":
        raise ValueError("Cambió el formato de los lesionados")
    people = 0
    for row in rows:
        row = [cell.strip() for cell in row]
        people += 1
        day = datetime.strptime(row[0], "%d/%m/%Y").weekday()
        crash = crashes.setdefault(row[-5], {"day": day, "hour": int(row[11]), "point": (float(row[-2]), float(row[-1])), "severe": False})
        crash["severe"] |= "LEVE" not in row[5]
    return list(crashes.values()), people


def read_deaths(paths):
    located, total = [], 0
    for path in paths:
        for row in csv.reader(io.StringIO(path.read_bytes().decode("latin-1"))):
            if row[1].strip() != "MONTEVIDEO":
                continue
            total += 1
            try:
                located.append((float(row[-2]), float(row[-1])))
            except ValueError:
                pass
    return located, total


def build(root, files):
    from pyproj import Transformer
    from shapely.geometry import Point, shape
    from shapely.strtree import STRtree

    kinds_of_file = ("multas", "lesionados", "fallecidos")
    downloads = {name: entry for name, entry in files.items() if name.startswith(kinds_of_file)}
    with ThreadPoolExecutor(6) as pool:
        streets_file = pool.submit(fetch, "cruces", {"url": CROSSINGS, "modificado": date.today().isoformat()})
        paths = dict(zip(downloads, pool.map(fetch, downloads, downloads.values())))
        volumes = list(pool.map(fetch_volume, *zip(*((n, e) for n, e in files.items() if n.startswith("conteo")))))
    by_kind = {kind: [path for name, path in paths.items() if name.startswith(kind)] for kind in kinds_of_file}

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
    for feature in json.loads(streets_file.result().read_bytes())["features"]:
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
    for article, pair, origin in read_fines(by_kind["multas"]):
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
    crashes, people = read_crashes(by_kind["lesionados"][0])
    deaths, all_deaths = read_deaths(by_kind["fallecidos"])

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

    slots = Counter((c["day"], c["hour"]) for c in crashes)
    severe = Counter((c["day"], c["hour"]) for c in crashes if c["severe"])
    hours = [{"dia": d, "hora": h, "siniestros": slots[d, h], "graves": severe[d, h],
              "vehiculos": round(sum(v[f"{d}-{h}"] for v in volumes) / len(volumes))} for d in range(7) for h in range(24)]
    ranking = [c for c, count in at_corner.items() if count >= MIN_CORNER]
    ranking.sort(key=lambda c: (-at_corner[c], -severe_at_corner[c], labels[c]))
    corners = [{"esquina": labels[c], "centro": lnglat(centre[c]),
                "siniestros": at_corner[c], "graves": severe_at_corner[c]} for c in ranking]
    span = {kind: [years_of(files, kind)[0], years_of(files, kind)[-1]] for kind in kinds_of_file}
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    return {
        "methodVersion": 2, "generatedAt": now, "checkedAt": now,
        "periodos": {"multas": span["multas"], "siniestros": span["lesionados"], "fallecidos": span["fallecidos"],
                     "conteo": [name.removeprefix("conteo-") for name in files if name.startswith("conteo")]},
        "fuentes": ["multas-transito", "lesionados-transito", "fallecidos-transito", "conteo-vehicular"],
        "lado": SIDE, "minimoEsquina": MIN_CORNER,
        "cobertura": {
            "multas": read, "multasSinEsquina": unlocated, "siniestros": len(crashes), "lesionados": people,
            "siniestrosLejosDeEsquina": away, "siniestrosFueraDeCuadros": outside, "fallecidos": all_deaths,
            "fallecidosSinUbicar": all_deaths - len(deaths) + no_area["fallecidos"],
            "zonas": len(zones), "esquinas": len(members),
        },
        "archivos": [{"nombre": name, **entry, **({"sha256": hashlib.sha256(paths[name].read_bytes()).hexdigest()} if name in paths else {})}
                     for name, entry in files.items()],
        "resultados": results, "zonas": zones, "barrios": neighborhoods, "esquinas": corners, "horas": hours,
    }


def check_coverage(previous, current):
    """Keep the published snapshot when an official release loses years or records."""
    for kind in ("multas", "siniestros", "fallecidos"):
        before, after = previous["periodos"][kind], current["periodos"][kind]
        if after[-1] < before[-1] or (kind != "siniestros" and after[0] > before[0]):
            raise ValueError(f"La cobertura retrocedió en {kind}")
        # Crashes cover one year, which can be calmer than the last. The others only accumulate.
        floor = 0.6 if kind == "siniestros" else 0.95
        if current["cobertura"][kind] < previous["cobertura"][kind] * floor:
            raise ValueError(f"Caída inesperada de registros en {kind}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    parser.add_argument("--refresh", action="store_true", help="Rebuild only when the official catalogs have new files")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    target = args.data / "traffic.json"
    previous = json.loads(target.read_text(encoding="utf-8")) if target.exists() else None
    with ThreadPoolExecutor(len(PACKAGES)) as pool:
        files = select(dict(zip(PACKAGES, pool.map(catalog, PACKAGES))))
    changed = changes(previous, files) if previous else list(files)
    if args.refresh and not changed:
        data = {**previous, "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        print("Tránsito: sin archivos nuevos en los catálogos oficiales")
    else:
        data = build(args.data, files)
        if previous:
            check_coverage(previous, data)
        if args.refresh:
            print(f"::warning title=Tránsito::Hay archivos nuevos ({', '.join(changed)}). Revisá los textos de los Hechos y la tesis de las cámaras.", flush=True)
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)
    if changed or not args.refresh:
        print(json.dumps({"cobertura": data["cobertura"], "resultados": data["resultados"]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
