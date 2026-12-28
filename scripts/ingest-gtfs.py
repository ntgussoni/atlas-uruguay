"""Import the official authenticated STM GTFS archive; keep raw schedules in the cache.

No credentials are needed with --offline or --archive. No raw ZIP is published.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import os
import sys
import unicodedata
import zipfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import originals

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("ATLAS_DATA_CACHE", ROOT / ".data-cache"))
PUBLIC = ROOT / "public/data"
BASE = "https://api.montevideo.gub.uy/api/transportepublico"
TOKEN = "https://mvdapi-auth.montevideo.gub.uy/auth/realms/pci/protocol/openid-connect/token"
DOCS = "https://api.montevideo.gub.uy/apidocs/publictransport"
LIMIT = 512 * 1024 * 1024


def download_archive(path):
    client = os.environ.get("MONTEVIDEO_CLIENT_ID")
    secret = os.environ.get("MONTEVIDEO_CLIENT_SECRET")
    if not client or not secret:
        raise ValueError("Configurá MONTEVIDEO_CLIENT_ID y MONTEVIDEO_CLIENT_SECRET para descargar GTFS")
    body = urlencode({"grant_type": "client_credentials", "client_id": client, "client_secret": secret}).encode()
    request = Request(TOKEN, data=body, headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urlopen(request, timeout=30) as response:
        token = json.load(response)["access_token"]
    request = Request(f"{BASE}/buses/gtfs/static/latest/google_transit.zip", headers={"Authorization": f"Bearer {token}"})
    temporary = path.with_suffix(".part")
    try:
        with urlopen(request, timeout=120) as response, temporary.open("wb") as out:
            size = 0
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                if size > LIMIT:
                    raise ValueError("El GTFS supera el tamaño máximo admitido")
                out.write(chunk)
        # A failed or invalid response must not replace the previous cached ZIP.
        with zipfile.ZipFile(temporary) as archive:
            if archive.testzip() is not None:
                raise ValueError("El GTFS tiene archivos dañados")
        temporary.replace(path)
        originals.keep(f"{BASE}/buses/gtfs/static/latest/google_transit.zip", path)
    finally:
        temporary.unlink(missing_ok=True)


DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
GRID = (0.00125, 0.001)


def line_label(value):
    return "".join(unicodedata.normalize("NFKC", value).upper().split())


def line_details(routes, variants, first, last, calendar, services):
    days = {row["service_id"]: [i for i, key in enumerate(DAYS) if row[key] == "1"] for row in calendar}
    if any(not days.get(service) for service in services.values()):
        raise ValueError("Servicio sin calendario semanal STM")
    lines = {}
    for (route_id, direction, destination), variant in variants.items():
        route = routes[route_id]
        line = line_label(route["line"])
        record = lines.setdefault(line, {"line": line, "variants": [], "departures": [0] * 168, "stopIds": set()})
        departures = [0] * 168
        origins, terminals = set(), set()
        for trip in variant["trips"]:
            if trip not in first:
                continue
            _, origin, time = first[trip]
            origins.add(origin)
            terminals.add(last[trip][1])
            hour, minute, second = map(int, time.split(":"))
            if not (0 <= hour < 48 and 0 <= minute < 60 and 0 <= second < 60):
                raise ValueError("Hora de salida STM inválida")
            for day in days[services[trip]]:
                departures[(day * 24 + hour) % 168] += 1
        record["variants"].append({"routeId": route_id, "name": route["name"], "direction": direction,
                                   "destination": destination, "originIds": sorted(origins), "terminalIds": sorted(terminals),
                                   "shapeIds": sorted(variant["shapes"]), "stopIds": sorted(variant["stops"]),
                                   "departures": departures})
        record["stopIds"].update(variant["stops"])
        record["departures"] = [a + b for a, b in zip(record["departures"], departures)]
    for record in lines.values():
        record["stopIds"] = sorted(record["stopIds"])
        record["variants"].sort(key=lambda row: (row["name"], row["direction"], row["destination"], row["routeId"]))
    return sorted(lines.values(), key=lambda row: row["line"])


def corridor_cells(features):
    """Count distinct line labels traversing each roughly 110 m cell, including between shape vertices."""
    dx, dy = GRID
    cells = defaultdict(set)
    for feature in features:
        lines = [line_label(line) for line in feature["properties"]["lines"]]
        points = [(lng / dx, lat / dy) for lng, lat in feature["geometry"]["coordinates"]]
        for (x1, y1), (x2, y2) in zip(points, points[1:]):
            breaks = [0, 1]
            for a, b in ((x1, x2), (y1, y2)):
                if a != b:
                    breaks.extend((edge - a) / (b - a) for edge in range(math.floor(min(a, b)) + 1, math.ceil(max(a, b))))
            breaks.sort()
            for a, b in zip(breaks, breaks[1:]):
                if b - a < 1e-10:
                    continue
                t = (a + b) / 2
                cells[math.floor(x1 + (x2 - x1) * t), math.floor(y1 + (y2 - y1) * t)].update(lines)
    features = []
    for (x, y), lines in sorted(cells.items()):
        west, south, east, north = round(x * dx, 6), round(y * dy, 6), round((x + 1) * dx, 6), round((y + 1) * dy, 6)
        ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
        features.append({"type": "Feature", "id": f"{x}:{y}", "geometry": {"type": "Polygon", "coordinates": [ring]},
                         "properties": {"lines": sorted(lines), "count": len(lines)}})
    return features


def weekly_schedule(calendar, services, stops, times):
    """Regular local clock week. Keep the highest sequence of each trip out of departures."""
    days = {row["service_id"]: [i for i, key in enumerate(DAYS) if row[key] == "1"] for row in calendar}
    if any(not days.get(service) for service in services.values()):
        raise ValueError("Servicio sin calendario semanal STM")
    counts = {stop: [0] * 168 for stop in stops}
    terminals = {}
    for row in times:
        trip = row["trip_id"]
        sequence = int(row["stop_sequence"])
        if trip not in terminals or sequence > terminals[trip][0]:
            previous = terminals.get(trip)
            terminals[trip] = sequence, row
            if previous is None:
                continue
            row = previous[1]
        if row.get("pickup_type") == "1":
            continue
        hour, minute, second = map(int, row["departure_time"].split(":"))
        if not (0 <= hour < 48 and 0 <= minute < 60 and 0 <= second < 60):
            raise ValueError("Hora de salida STM inválida")
        for day in days[services[trip]]:
            counts[row["stop_id"]][(day * 24 + hour) % 168] += 1
    return {"calendar": calendar, "stops": [dict(stop, departures=counts[key]) for key, stop in stops.items()]}


def build(archive_path, frequency=None, explorer=None):
    feed = {}
    with zipfile.ZipFile(archive_path) as archive:
        if sum(info.file_size for info in archive.infolist()) > LIMIT:
            raise ValueError("GTFS descomprimido demasiado grande")
        names = {}
        for info in archive.infolist():
            if info.is_dir():
                continue
            name = Path(info.filename).name
            if name in names:
                raise ValueError(f"Archivo GTFS duplicado: {name}")
            names[name] = info.filename

        def rows(name, columns):
            if name not in names:
                raise ValueError(f"Falta {name} en el GTFS")
            with archive.open(names[name]) as raw:
                reader = csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""))
                if not set(columns) <= set(reader.fieldnames or []):
                    raise ValueError(f"Columnas inesperadas en {name}")
                yield from reader

        if "feed_info.txt" in names:
            info = list(rows("feed_info.txt", ["feed_publisher_name", "feed_publisher_url", "feed_lang"]))
            if len(info) != 1:
                raise ValueError("El GTFS debe declarar un único editor del feed")
            record = info[0]
            feed = {"publisher": record["feed_publisher_name"], "version": record.get("feed_version", "")}
            for field, key in (("feed_start_date", "validFrom"), ("feed_end_date", "validThrough")):
                if record.get(field):
                    feed[key] = datetime.strptime(record[field], "%Y%m%d").date().isoformat()
            if feed.get("validFrom", "") > feed.get("validThrough", "9999-12-31"):
                raise ValueError("El GTFS declara una vigencia invertida")

        routes = {}
        for row in rows("routes.txt", ["route_id", "route_short_name"]):
            ident = row["route_id"]
            if not ident or ident in routes:
                raise ValueError("Identificador de línea GTFS vacío o duplicado")
            routes[ident] = {"id": ident, "line": row["route_short_name"] or row.get("route_long_name", ident),
                             "name": row.get("route_long_name", "")}
        stops = {}
        for row in rows("stops.txt", ["stop_id", "stop_name", "stop_lat", "stop_lon"]):
            ident = row["stop_id"]
            lng, lat = float(row["stop_lon"]), float(row["stop_lat"])
            if not ident or ident in stops or not (-58 < lng < -53 and -36 < lat < -30):
                raise ValueError(f"Parada GTFS inválida: {ident}")
            stops[ident] = {"id": ident, "name": row["stop_name"], "coordinates": [lng, lat]}
        shape_routes = defaultdict(set)
        trips = {}
        trip_variants = {}
        variants = defaultdict(lambda: {"trips": [], "shapes": set(), "stops": set()})
        first, last = {}, {}
        for row in rows("trips.txt", ["route_id", "service_id", "trip_id", "shape_id"]):
            if row["route_id"] not in routes or not row["trip_id"] or row["trip_id"] in trips:
                raise ValueError("Viaje GTFS sin línea válida o duplicado")
            trips[row["trip_id"]] = row["service_id"]
            if explorer is not None:
                trip, route_id = row["trip_id"], row["route_id"]
                key = (route_id, row.get("direction_id", ""), row.get("trip_headsign", ""))
                variant = variants[key]
                variant["trips"].append(trip)
                if row["shape_id"]:
                    variant["shapes"].add(row["shape_id"])
                trip_variants[trip] = variant
            if row["shape_id"]:
                shape_routes[row["shape_id"]].add(row["route_id"])
        stop_times = 0
        def departures():
            nonlocal stop_times
            for row in rows("stop_times.txt", ["trip_id", "stop_id", "stop_sequence", "arrival_time", "departure_time"]):
                if row["trip_id"] not in trips or row["stop_id"] not in stops:
                    raise ValueError("Horario GTFS sin viaje o parada válida")
                stop_times += 1
                if explorer is not None:
                    trip, stop = row["trip_id"], row["stop_id"]
                    sequence = int(row["stop_sequence"])
                    trip_variants[trip]["stops"].add(stop)
                    if trip not in first or sequence < first[trip][0]:
                        first[trip] = sequence, stop, row["departure_time"]
                    if trip not in last or sequence > last[trip][0]:
                        last[trip] = sequence, stop
                yield row

        if frequency is not None or explorer is not None:
            calendar = list(rows("calendar.txt", ["service_id", "start_date", "end_date", *DAYS]))
        if frequency is not None:
            frequency.update(weekly_schedule(calendar, trips, stops, departures()))
        else:
            for _ in departures():
                pass
        shapes = defaultdict(list)
        sequences = defaultdict(set)
        for row in rows("shapes.txt", ["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"]):
            ident = row["shape_id"]
            if ident not in shape_routes:
                continue
            lng, lat = float(row["shape_pt_lon"]), float(row["shape_pt_lat"])
            sequence = int(row["shape_pt_sequence"])
            if not math.isfinite(lng) or not math.isfinite(lat) or not (-58 < lng < -53 and -36 < lat < -30) or sequence in sequences[ident]:
                raise ValueError(f"Coordenada o secuencia GTFS inválida: {ident}")
            sequences[ident].add(sequence)
            shapes[ident].append((sequence, [round(lng, 6), round(lat, 6)]))
        if set(shape_routes) - set(shapes):
            raise ValueError("Hay viajes con trazados ausentes")
        features = []
        for ident, points in sorted(shapes.items()):
            if len(points) < 2:
                raise ValueError(f"Trazado GTFS incompleto: {ident}")
            route_ids = sorted(shape_routes[ident])
            features.append({"type": "Feature", "id": ident,
                             "geometry": {"type": "LineString", "coordinates": [point for _, point in sorted(points)]},
                             "properties": {"lines": sorted({routes[key]["line"] for key in route_ids}), "routeIds": route_ids}})
        if not routes or not stops or not trips or not stop_times or not features:
            raise ValueError("El GTFS está vacío o no contiene recorridos utilizables")

    compiled = datetime.now(timezone.utc).isoformat()
    manifest = {"sourceUrl": DOCS, "endpoint": f"{BASE}/buses/gtfs/static/latest/google_transit.zip",
                "compiledAt": compiled, "sha256": hashlib.sha256(archive_path.read_bytes()).hexdigest(),
                "feed": feed,
                "counts": {"routes": len(routes), "stops": len(stops), "trips": len(trips), "stopTimes": stop_times, "shapes": len(features)},
                "routes": list(routes.values()), "stops": list(stops.values()),
                "description": "GTFS estático: recorridos y oferta programada; no indica buses circulando ni arribos en vivo."}
    if explorer is not None:
        explorer["lines"] = {"calendar": calendar, "lines": line_details(routes, variants, first, last, calendar, trips),
                             "description": "Salidas programadas desde la primera parada de cada viaje, por hora local de una semana normal. No incluye feriados ni cambios especiales. Las paradas y trazados se agrupan por variante, sentido y destino."}
        explorer["corridors"] = {"type": "FeatureCollection", "features": corridor_cells(features), "gridDegrees": GRID,
                                 "description": "Líneas distintas cuyos trazados GTFS atraviesan cada celda de aproximadamente 110 m. Cada línea cuenta una vez por celda; una celda puede abarcar varias calles."}
    return manifest, {"type": "FeatureCollection", "features": features, "compiledAt": compiled, "sourceUrl": DOCS, "feed": feed}


def today():
    return datetime.now(timezone(timedelta(hours=-3))).date()


def check_validity(feed, day, days=0):
    """Reject a feed that does not cover the local day that is `days` after `day`."""
    end = feed.get("validThrough")
    if not end:
        raise ValueError("El GTFS no declara hasta cuándo es válido")
    if date.fromisoformat(end) < day + timedelta(days=days):
        when = "ya venció" if date.fromisoformat(end) < day else "vence antes de la próxima actualización"
        raise ValueError(f"El horario STM {when}: es válido hasta {end}")


def check_replacement(manifest, frequency, previous, day):
    """Keep the published schedule when the download is expired, older or suspiciously different."""
    check_validity(manifest["feed"], day)
    if manifest["feed"]["validThrough"] < previous["feed"].get("validThrough", ""):
        raise ValueError("La vigencia del GTFS retrocedió respecto del publicado")
    for key, old in previous["counts"].items():
        # The upper bound catches overlapping calendars, which would count the same departures twice.
        if not old * 0.65 <= manifest["counts"][key] <= old * 1.5:
            raise ValueError(f"Cambio inesperado en {key} del GTFS: {old} → {manifest['counts'][key]}")
    for index in range(7):
        if not any(sum(stop["departures"][index * 24:(index + 1) * 24]) for stop in frequency["stops"]):
            raise ValueError(f"El GTFS no tiene salidas para {DAYS[index]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--archive", type=Path, help="Use an already downloaded official ZIP")
    parser.add_argument("--output", type=Path, default=PUBLIC)
    parser.add_argument("--explorer-only", action="store_true", help="Build explorer data from the same ZIP as the published GTFS snapshot")
    parser.add_argument("--check-validity", type=int, metavar="DAYS",
                        help="Only check that the published schedule is still valid DAYS from today")
    args = parser.parse_args()
    if args.check_validity is not None:
        feed = json.loads((args.output / "gtfs.json").read_text(encoding="utf-8"))["feed"]
        check_validity(feed, today(), args.check_validity)
        print(f"Horario STM válido hasta {feed['validThrough']}")
        return
    if args.offline and args.refresh:
        parser.error("--offline y --refresh son incompatibles")
    path = args.archive or CACHE / "stm-gtfs.zip"
    if args.archive and not path.is_file():
        parser.error("No se encontró el archivo GTFS")
    if not args.archive and (args.refresh or not path.exists()):
        if args.offline:
            parser.error("No hay un GTFS en caché")
        CACHE.mkdir(parents=True, exist_ok=True)
        download_archive(path)
    frequency, explorer = {}, {}
    manifest, geometry = build(path, None if args.explorer_only else frequency, explorer)
    if args.explorer_only:
        published = json.loads((args.output / "gtfs.json").read_text())
        if published["sha256"] != manifest["sha256"] or published["feed"] != manifest["feed"]:
            raise ValueError("El GTFS en caché no coincide con el publicado")
        manifest = published
    published = args.output / "gtfs.json"
    if args.refresh and not args.explorer_only and published.exists():
        previous = json.loads(published.read_text(encoding="utf-8"))
        check_replacement(manifest, frequency, previous, today())
        if previous["sha256"] == manifest["sha256"]:
            print(f"El GTFS no cambió: válido hasta {previous['feed']['validThrough']}")
            return
    metadata = {key: manifest[key] for key in ("compiledAt", "sha256", "feed", "sourceUrl")}
    frequency.update(metadata)
    for data in explorer.values():
        data.update(metadata)
    args.output.mkdir(parents=True, exist_ok=True)
    # Validate everything before changing the public files.
    outputs = [("stm-line-details.json", explorer["lines"]), ("stm-corridors.geojson", explorer["corridors"])]
    if not args.explorer_only:
        outputs.extend((("gtfs-routes.geojson", geometry), ("gtfs.json", manifest), ("frequency.json", frequency)))
    for name, data in outputs:
        target = args.output / name
        temporary = target.with_suffix(target.suffix + ".tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temporary.replace(target)
    print(f"GTFS importado: {manifest['counts']}, válido hasta {manifest['feed'].get('validThrough', 'sin fecha')}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Authentication responses and credentials must never be logged.
        print(f"No se pudo importar GTFS: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
