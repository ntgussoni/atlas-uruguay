"""Build per-line stop times from the open STM timetable. No credentials are needed.

The source lists one row per trip and stop, with a day type (1 weekday, 2 Saturday, 3 Sunday)
that describes the calendar day of the pass. Rows marked `*` happen on the Monday after a Sunday.
Variant codes equal the GTFS shape_id, which supplies the line, destination and geometry.
"""
import argparse
import csv
import io
import json
import re
import shutil
import tempfile
import zipfile
from collections import defaultdict
from pathlib import Path

from ingest import CACHE, PUBLIC, download

URL = "https://datos-abiertos.montevideo.gub.uy/uptu_pasada_variante.zip"
SOURCE = "https://ckan.montevideo.gub.uy/dataset/horarios-de-omnibus-urbanos-por-parada-stm"
COLUMNS = ["tipo_dia", "cod_variante", "frecuencia", "cod_ubic_parada", "ordinal", "hora", "dia_anterior"]
# Calendar days covered by each published day code.
WEEKDAY, WEEKDAY_EARLY, SATURDAY, SUNDAY, MONDAY_EARLY = range(5)
DAY_CODES = ["lunes a viernes", "martes a viernes, madrugada", "sábado", "domingo", "lunes, madrugada"]
EARLY = 4 * 60
DESCRIPTION = ("Horario previsto en que cada ómnibus urbano pasa por cada parada, estimado por la Intendencia según la "
               "velocidad promedio y la distancia entre paradas. No incluye feriados, desvíos ni demoras.")


def line_order(line):
    return [(int(part), "") if part.isdigit() else (10 ** 6, part) for part in re.findall(r"\d+|\D+", line)]


def place_name(value):
    name = " ".join(value.split()).title()
    name = re.sub(r"(?<=\w) - (?=\w)", " y ", name)
    return re.sub(r"(?<=\s)(De|Del|La|Las|Los|El|Y)(?=\s)", lambda match: match[0].lower(), name)


def minutes(value):
    hour, minute = divmod(int(value), 100)
    if not (0 <= hour < 24 and 0 <= minute < 60):
        raise ValueError(f"Hora STM inválida: {value}")
    return hour * 60 + minute


def read_rows(archive_path):
    with zipfile.ZipFile(archive_path) as archive:
        names = [name for name in archive.namelist() if name.endswith(".csv")]
        if len(names) != 1:
            raise ValueError("El horario STM debe tener un único CSV")
        date = "{:04d}-{:02d}-{:02d}".format(*archive.getinfo(names[0]).date_time[:3])
        with archive.open(names[0]) as raw:
            reader = csv.reader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""), delimiter=";")
            if next(reader, None) != COLUMNS:
                raise ValueError("Columnas inesperadas en el horario STM")
            yield date
            yield from reader


def split_passes(day_type, marker, passes):
    """Split one trip at midnight. Yields (day code, [(ordinal, minute)]) by calendar day."""
    passes = sorted(passes)
    cut = next((i for i in range(1, len(passes)) if passes[i][1] < passes[i - 1][1] - 720), len(passes))
    if marker == "*":
        if day_type != 3 or cut < len(passes):
            raise ValueError("Pasada STM del día siguiente inesperada")
        return [(MONDAY_EARLY, passes)]
    if day_type == 1:
        early = marker == "S" or passes[0][1] < EARLY
        parts = [(WEEKDAY_EARLY if early else WEEKDAY, passes[:cut]), (WEEKDAY_EARLY, passes[cut:])]
    else:
        code = {2: SATURDAY, 3: SUNDAY}[day_type]
        if cut < len(passes):
            raise ValueError("Un viaje STM cruza la medianoche sin indicarlo")
        parts = [(code, passes)]
    return [(code, part) for code, part in parts if part]


def simplify(points, tolerance=0.00003):
    """Douglas-Peucker in degrees, about 3 m."""
    keep = {0, len(points) - 1}
    pending = [(0, len(points) - 1)]
    while pending:
        first, last = pending.pop()
        (ax, ay), (bx, by) = points[first], points[last]
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        worst, index = 0, None
        for i in range(first + 1, last):
            x, y = points[i]
            t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / length)) if length else 0
            distance = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
            if distance > worst:
                worst, index = distance, i
        if worst > tolerance ** 2:
            keep.add(index)
            pending += [(first, index), (index, last)]
    return [[round(value, 5) for value in points[i]] for i in sorted(keep)]


def build(rows, stops, lines, shapes):
    """Return (index stops, line documents, skipped trips). Inputs use the published GTFS records."""
    variants = {shape: (record["line"], variant["destination"], variant["direction"])
                for record in lines for variant in record["variants"] for shape in variant["shapeIds"]}
    patterns, trips, skipped = defaultdict(dict), defaultdict(list), set()
    for day_type, variant, departure, stop, ordinal, time, marker in rows:
        trip = variant, int(day_type), int(departure), marker
        if variant not in variants or variant not in shapes:
            skipped.add(trip)
            continue
        if trip[1] not in (1, 2, 3) or marker not in ("N", "S", "*"):
            raise ValueError("Tipo de día STM inesperado")
        if stop not in stops:
            continue
        if patterns[variant].setdefault(int(ordinal), stop) != stop:
            raise ValueError(f"La variante {variant} repite un ordinal con otra parada")
        trips[trip].append((int(ordinal), minutes(time)))
    if not trips or len(skipped) > len(trips) * 0.02:
        raise ValueError(f"{len(skipped)} viajes STM sin recorrido publicado")

    documents, stop_lines = {}, defaultdict(set)
    positions = {variant: {ordinal: i for i, ordinal in enumerate(sorted(pattern))} for variant, pattern in patterns.items()}
    encoded = defaultdict(lambda: ({}, []))
    for (variant, day_type, departure, marker), passes in sorted(trips.items()):
        for code, part in split_passes(day_type, marker, passes):
            places = [positions[variant][ordinal] for ordinal, _ in part]
            if places != list(range(places[0], places[0] + len(places))):
                raise ValueError(f"El viaje {variant}/{departure} saltea paradas")
            times, latest = [], 0
            for _, time in part:
                latest = max(latest, time)
                times.append(latest)
            deltas = tuple(b - a for a, b in zip(times, times[1:]))
            profiles, records = encoded[variant]
            records.append([departure, code, times[0], places[0], profiles.setdefault(deltas, len(profiles))])
    for variant, (profiles, records) in sorted(encoded.items(), key=lambda item: int(item[0])):
        line, destination, direction = variants[variant]
        pattern = [patterns[variant][ordinal] for ordinal in sorted(patterns[variant])]
        for stop in pattern[:-1]:
            stop_lines[stop].add(line)
        documents.setdefault(line, []).append({
            "id": variant, "destination": place_name(destination), "direction": direction, "stops": pattern,
            "shape": simplify(shapes[variant]), "profiles": [list(deltas) for deltas in profiles],
            "trips": sorted(records, key=lambda row: (row[1], row[2])),
        })
    if any(not re.fullmatch(r"[A-Z0-9]+", line) for line in documents):
        raise ValueError("Nombre de línea STM inesperado")
    index = [[stop, place_name(stops[stop]["name"]), *(round(value, 5) for value in stops[stop]["coordinates"]), sorted(names, key=line_order)]
             for stop, names in sorted(stop_lines.items(), key=lambda item: int(item[0]))]
    return index, documents, len(skipped)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use the cached timetable")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    rows = read_rows(download(URL, "stm-stop-times.zip", args.offline))
    date = next(rows)
    load = lambda name: json.loads((PUBLIC / name).read_text(encoding="utf-8"))
    stops = {stop["id"]: stop for stop in load("gtfs.json")["stops"]}
    shapes = {str(feature["id"]): feature["geometry"]["coordinates"] for feature in load("gtfs-routes.geojson")["features"]}
    index, documents, skipped = build(rows, stops, load("stm-line-details.json")["lines"], shapes)
    target = PUBLIC / "stm"
    metadata = {"date": date, "sourceUrl": SOURCE, "description": DESCRIPTION, "dayCodes": DAY_CODES}
    previous = json.loads((target / "index.json").read_text(encoding="utf-8")) if (target / "index.json").exists() else None
    if previous and (len(index) < len(previous["stops"]) * 0.8 or len(documents) < len(previous["lines"]) * 0.8):
        raise ValueError("El horario STM perdió más del 20 % de las paradas o líneas")
    summary = [{"line": line, "destinations": [name for name, _ in sorted(
        ((name, sum(len(v["trips"]) for v in variants if v["destination"] == name)) for name in {v["destination"] for v in variants}),
        key=lambda item: (-item[1], item[0]))]} for line, variants in sorted(documents.items(), key=lambda item: line_order(item[0]))]
    with tempfile.TemporaryDirectory(dir=PUBLIC) as folder:
        output = Path(folder) / "stm"
        output.mkdir()
        def write(name, data):
            (output / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        for line, variants in documents.items():
            write(f"{line.lower()}.json", {"line": line, "variants": variants})
        write("index.json", {**metadata, "lines": summary, "stops": index})
        if target.exists():
            shutil.rmtree(target)
        output.replace(target)
    print(f"Horarios por parada: {len(documents)} líneas · {len(index)} paradas · {skipped} viajes sin recorrido · {date}")


if __name__ == "__main__":
    main()
