"""List the satellite images of Uruguay that NASA publishes, and keep a copy of each one.

The map loads the images from NASA (GIBS). `satelite.json` says which dates cover the country, in which order they
are drawn and where each one falls. --archive saves the periods that no longer change in the bucket, as map tiles.
"""
import argparse
import hashlib
import io
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data"
FILE = "satelite.json"
GIBS = "https://gibs.earthdata.nasa.gov"
CAPABILITIES = f"{GIBS}/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml"
WMS = f"{GIBS}/wms/epsg3857/best/wms.cgi"
# Longitude and latitude of the country, with a margin.
BOUNDS = (-58.55, -35.1, -53.05, -30.05)
RADIUS = 6378137 * math.pi
WIDTH = 300
# Late images still arrive during these days. Until then a period can change.
SETTLES = 20
# A period that shows less of the country than this is left out.
MINIMUM = 60
# A date is only drawn if it adds this share of the country.
ADDS = 0.5
# NASA publishes some dates with an empty image. A date near it, up to these days away, takes its place.
NEAR = 5

# How the dates of each layer are grouped:
#   mosaico: consecutive windows of `dias`, the newest image on top.
#   foto: one window per month, the images with fewer clouds on top.
#   mes, anio: one image that already sums up the period.
#   dia: one image on each of the `fechas` of the month.
LAYERS = [
    {"id": "sat-radar", "capa": "NISAR_L2_Geocoded_Polarimetric_Covariance", "modo": "mosaico", "dias": 12, "desde": "2026-06-17"},
    {"id": "sat-foto", "capa": "HLS_S30_Nadir_BRDF_Adjusted_Reflectance", "modo": "foto", "desde": "2019-01-01"},
    {"id": "sat-agua", "capa": "OPERA_L3_Dynamic_Surface_Water_Extent-Sentinel-1", "modo": "mosaico", "dias": 12, "desde": "2023-12-15"},
    {"id": "sat-cambios", "capa": "OPERA_L3_DIST-ANN-HLS_Color_Index", "modo": "anio"},
    {"id": "sat-vegetacion", "capa": "VIIRS_NOAA20_L3_NDVI_Monthly", "modo": "mes"},
    {"id": "sat-temperatura", "capa": "VIIRS_NOAA20_L3_Land_Surface_Temp_Monthly_Day", "modo": "mes"},
    {"id": "sat-humedad", "capa": "SMAP_L4_Analyzed_Surface_Soil_Moisture", "modo": "dia", "fechas": [1, 11, 21]},
    {"id": "sat-luces", "capa": "VIIRS_NOAA20_GapFilled_BRDF_Corrected_DayNightBand_Radiance", "modo": "dia", "fechas": [1]},
]


def fetch(url, attempts=4):
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "atlas-uruguay"}), timeout=120) as answer:
                return answer.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == attempts - 1:
                raise
            time.sleep(3 * 2 ** attempt)


def mercator(lon, lat):
    return lon / 180 * RADIUS, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi * RADIUS


def degrees(x, y):
    return x / RADIUS * 180, math.degrees(2 * math.atan(math.exp(y / RADIUS * math.pi)) - math.pi / 2)


def image(layer, day, box, size):
    """One picture of the layer. `box` is in EPSG:3857."""
    query = urllib.parse.urlencode({"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.3.0", "CRS": "EPSG:3857", "FORMAT": "image/png", "TRANSPARENT": "true", "STYLES": "",
                                    "BBOX": ",".join(map(str, box)), "WIDTH": size[0], "HEIGHT": size[1], "LAYERS": layer, "TIME": day})
    for attempt in range(4):
        body = fetch(f"{WMS}?{query}")
        if body.startswith(b"\x89PNG"):
            return Image.open(io.BytesIO(body)).convert("RGBA")
        # When it is busy, the server answers with a text and no error code.
        time.sleep(3 * 2 ** attempt)
    raise ValueError(f"{layer} {day}: NASA respondió otra cosa en lugar de una imagen")


def dimensions(xml):
    """Layer -> largest zoom and intervals of dates, from the official list of layers."""
    space = {"w": "http://www.opengis.net/wmts/1.0", "o": "http://www.opengis.net/ows/1.1"}
    wanted, found = {layer["capa"] for layer in LAYERS}, {}
    for node in ET.fromstring(xml).iterfind(".//w:Contents/w:Layer", space):
        name = node.findtext("o:Identifier", namespaces=space)
        if name in wanted:
            zoom = int(node.findtext(".//w:TileMatrixSet", namespaces=space).rsplit("Level", 1)[1])
            found[name] = zoom, [tuple(value.text.split("/")) for value in node.iterfind(".//w:Dimension/w:Value", space)]
    if missing := wanted - set(found):
        raise ValueError(f"NASA ya no publica {', '.join(sorted(missing))}")
    return found


def next_month(day):
    return (day.replace(day=1) + timedelta(days=32)).replace(day=1)


def available(intervals):
    """Every date of the intervals `start/end/step`."""
    days = set()
    for start, end, step in intervals:
        day, last = date.fromisoformat(start), date.fromisoformat(end)
        while day <= last:
            days.add(day)
            if step == "P1D":
                day += timedelta(days=1)
            elif step == "P1M":
                day = next_month(day)
            elif step == "P1Y":
                day = day.replace(year=day.year + 1)
            else:
                raise ValueError(f"Intervalo desconocido: {step}")
    return sorted(days)


def windows(layer, days):
    """First day, last day and dates with images of each period, from the oldest."""
    mode, last = layer["modo"], days[-1]
    if mode == "mes":
        return [(day, next_month(day) - timedelta(days=1), [day]) for day in days]
    if mode == "anio":
        return [(day, day.replace(month=12, day=31), [day]) for day in days]
    if mode == "dia":
        return [(day, day, [day]) for day in days if day.day in layer["fechas"] or day == last]
    result, start = [], date.fromisoformat(layer["desde"])
    while start <= last:
        end = next_month(start) - timedelta(days=1) if mode == "foto" else start + timedelta(days=layer["dias"] - 1)
        first = start
        if end > last:
            # The satellites have not finished this round. The latest period always goes back a whole one.
            end, first = last, last - timedelta(days=(30 if mode == "foto" else layer["dias"]) - 1)
        result.append((first, end, [day for day in days if first <= day <= end]))
        start = (next_month(start) if mode == "foto" else start + timedelta(days=layer["dias"]))
    return result


def country(root, width, box):
    """Pixels that fall inside the country."""
    height = round(width * (box[3] - box[1]) / (box[2] - box[0]))
    mask = Image.new("1", (width, height))
    draw = ImageDraw.Draw(mask)
    for feature in json.loads((root / "pais/departamentos.geojson").read_text(encoding="utf-8"))["features"]:
        shape = feature["geometry"]
        for polygon in [shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]:
            points = [mercator(*point[:2]) for point in polygon[0]]
            draw.polygon([((x - box[0]) / (box[2] - box[0]) * width, (box[3] - y) / (box[3] - box[1]) * height) for x, y in points], fill=1)
    return np.array(mask)


def seen(mode, picture):
    """Pixels where a date shows the ground. Clouds are bright and have no color."""
    rgba = np.asarray(picture).astype(int)
    pixels = rgba[..., 3] > 0
    if mode == "foto":
        rgb = rgba[..., :3]
        # Dark pixels are the empty corners of the scenes.
        pixels &= ~((rgb.min(axis=2) > 110) & (rgb.max(axis=2) - rgb.min(axis=2) < 45)) & (rgb.max(axis=2) > 12)
    return pixels


def mosaic(masks, inside, newest_first):
    """Choose the dates that together cover the country. Returns them from the bottom to the top, and the share covered."""
    total, covered, chosen, left = inside.sum(), np.zeros_like(inside), [], dict(masks)
    while left:
        gain = {day: (mask & inside & ~covered).sum() / total * 100 for day, mask in left.items()}
        useful = [day for day in left if gain[day] >= ADDS]
        if not useful:
            break
        day = max(useful) if newest_first else max(useful, key=gain.get)
        chosen.append(day)
        covered |= left.pop(day) & inside
    return chosen[::-1], round(covered.sum() / total * 100, 1)


def nearby(day, days):
    """The day itself, the next ones and then the earlier ones."""
    close = [other for other in days if abs((other - day).days) <= NEAR]
    return [other for other in close if other >= day] + [other for other in reversed(close) if other < day]


def extent(pixels, box):
    """Longitudes and latitudes that hold the pixels, so the map does not ask for empty tiles."""
    rows, columns = np.flatnonzero(pixels.any(axis=1)), np.flatnonzero(pixels.any(axis=0))
    height, width = pixels.shape
    step = (box[2] - box[0]) / width
    west, north = degrees(box[0] + (columns[0] - 1) * step, box[3] - (rows[0] - 1) * step)
    east, south = degrees(box[0] + (columns[-1] + 2) * step, box[3] - (rows[-1] + 2) * step)
    return [round(value, 2) for value in (max(west, BOUNDS[0]), max(south, BOUNDS[1]), min(east, BOUNDS[2]), min(north, BOUNDS[3]))]


def periods(layer, intervals, previous, inside, box, today):
    """The periods of a layer. The ones that no longer change are taken from the published file."""
    days = available(intervals)
    settled = {item["hasta"]: item for item in previous if item["hasta"] <= (today - timedelta(days=SETTLES)).isoformat() and not item.get("abierto")
               # The first lists did not measure the layers with one image per period.
               and "cobertura" in item}
    result = []
    size = (inside.shape[1], inside.shape[0])
    # Radar and photos have images on most days, but each one only shows a strip.
    several = layer["modo"] in ("mosaico", "foto")
    with ThreadPoolExecutor(8) as pool:
        for first, end, dates in windows(layer, days):
            name = end.isoformat()
            if name in settled:
                result.append(settled[name])
                continue
            item = {"desde": first.isoformat(), "hasta": name}
            if several:
                pictures = dict(zip(dates, pool.map(lambda day: image(layer["capa"], day.isoformat(), box, size), dates)))
                masks = {day: seen(layer["modo"], picture) for day, picture in pictures.items()}
                chosen, share = mosaic(masks, inside, layer["modo"] == "mosaico")
                if share < MINIMUM:
                    continue
                item["cobertura"] = share
                item["imagenes"] = [[day.isoformat(), extent(np.asarray(pictures[day])[..., 3] > 0, box)] for day in chosen]
                if end == days[-1]:
                    item["abierto"] = True
            else:
                for day in nearby(first, days) if layer["modo"] == "dia" else dates:
                    share = mosaic({day: seen(layer["modo"], image(layer["capa"], day.isoformat(), box, size))}, inside, True)[1]
                    if share >= MINIMUM:
                        break
                else:
                    print(f"{layer['id']} {name}: la NASA publicó la imagen vacía", flush=True)
                    continue
                if layer["modo"] == "dia":
                    item = {"desde": day.isoformat(), "hasta": day.isoformat()}
                    if result and result[-1]["hasta"] >= item["hasta"]:
                        continue
                item |= {"cobertura": share, "imagenes": [[day.isoformat(), list(BOUNDS)]]}
            result.append(item)
    return result


def review(layers, previous):
    """Stop when a layer lost periods. The published file stays."""
    for layer in layers:
        old = next((item for item in previous.get("capas", []) if item["id"] == layer["id"]), None)
        if not layer["periodos"] or old and len(layer["periodos"]) < 0.9 * len(old["periodos"]):
            raise ValueError(f"{layer['id']} quedó con {len(layer['periodos'])} períodos")
        if old and layer["periodos"][-1]["hasta"] < old["periodos"][-1]["hasta"]:
            raise ValueError(f"{layer['id']} termina antes que la edición publicada")


def build(root, only=None):
    path = root / FILE
    previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    known = {item["id"]: item for item in previous.get("capas", [])}
    box = (*mercator(BOUNDS[0], BOUNDS[1]), *mercator(BOUNDS[2], BOUNDS[3]))
    inside, found, layers = country(root, WIDTH, box), dimensions(fetch(CAPABILITIES)), []
    today = datetime.now(timezone.utc).date()
    for layer in LAYERS:
        if only and layer["id"] not in only:
            continue
        zoom, intervals = found[layer["capa"]]
        old = known.get(layer["id"], {})
        # Another product under the same subject starts over.
        rows = periods(layer, intervals, old.get("periodos", []) if old.get("capa") == layer["capa"] else [], inside, box, today)
        layers.append({"id": layer["id"], "capa": layer["capa"], "zoom": zoom, "periodos": rows})
        print(f"{layer['id']}: {len(rows)} períodos, {rows[0]['desde']} a {rows[-1]['hasta']}", flush=True)
    review(layers, previous)
    data = {"version": 1, "revisado": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"), "limites": list(BOUNDS), "fuente": CAPABILITIES, "capas": layers}
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(path)


# --- Our own copy ---

TILE = 256
# Tiles on each side of one request.
BLOCK = 8
# Colors with a meaning are kept exactly. Radar and photos are pictures and take ten times less this way.
LOSSY = {"sat-radar", "sat-foto"}
ARCHIVE_ZOOM = 12


def tile_of(lon, lat, zoom):
    x, y = mercator(lon, lat)
    return int((x + RADIUS) / (2 * RADIUS) * 2 ** zoom), int((RADIUS - y) / (2 * RADIUS) * 2 ** zoom)


def encode(picture, lossy):
    body = io.BytesIO()
    picture.save(body, "WEBP", **({"quality": 70, "method": 4} if lossy else {"lossless": True, "method": 4}))
    return body.getvalue()


def tiles(layer, period, zoom, pool):
    """Every tile of a period, with its dates already joined, in four zooms."""
    lossy = layer["id"] in LOSSY
    span = 2 * RADIUS / 2 ** zoom
    west, south, east, north = BOUNDS
    (x0, y0), (x1, y1) = tile_of(west, north, zoom), tile_of(east, south, zoom)
    # Blocks start on multiples of the block, so each one also gives whole tiles of the wider zooms.
    x0, y0 = x0 // BLOCK * BLOCK, y0 // BLOCK * BLOCK

    def block(corner):
        x, y = corner
        box = (x * span - RADIUS, RADIUS - (y + BLOCK) * span, (x + BLOCK) * span - RADIUS, RADIUS - y * span)
        (w, s), (e, n) = degrees(*box[:2]), degrees(*box[2:])
        whole = Image.new("RGBA", (TILE * BLOCK, TILE * BLOCK))
        for day, (left, bottom, right, top) in period["imagenes"]:
            if left < e and right > w and bottom < n and top > s:
                whole.alpha_composite(image(layer["capa"], day, box, whole.size))
        return corner, whole

    for (x, y), whole in pool.map(block, [(x, y) for x in range(x0, x1 + 1, BLOCK) for y in range(y0, y1 + 1, BLOCK)]):
        # The same block gives the finest tiles and the ones of the three zooms above.
        for up in range(min(zoom, 3) + 1):
            side = BLOCK >> up
            # Averaging would invent colors in the maps of classes.
            level = whole if not up else whole.resize((TILE * side,) * 2, Image.Resampling.BOX if lossy else Image.Resampling.NEAREST)
            for i in range(side):
                for j in range(side):
                    piece = level.crop((i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE))
                    if piece.getchannel("A").getextrema()[1]:
                        yield zoom - up, (x >> up) + i, (y >> up) + j, encode(piece, lossy)


def archive(root, minutes, only=None):
    """Save the periods that no longer change. What does not fit in the time waits for the next run."""
    sys.path.insert(0, str(ROOT / "pipelines"))
    from atlas_data.store import open_store, read_json, work_dir, write_json
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer

    store, limit = open_store(), time.monotonic() + minutes * 60
    index = read_json(store, "satelite/indice.json", {})
    until = (datetime.now(timezone.utc).date() - timedelta(days=SETTLES)).isoformat()
    year_ago = (datetime.now(timezone.utc).date() - timedelta(days=365)).isoformat()
    pending = []
    data = json.loads((root / FILE).read_text(encoding="utf-8"))
    for layer in data["capas"]:
        if only and layer["id"] not in only:
            continue
        for period in layer["periodos"]:
            key = f"satelite/{layer['id']}/{period['desde']}_{period['hasta']}.pmtiles"
            # The photos weigh the most and their whole history is safe at NASA and ESA. The copy starts a year back.
            if not period.get("abierto") and period["hasta"] <= until and key not in index and (layer["id"] != "sat-foto" or period["hasta"] >= year_ago):
                pending.append((layer, period, key))
    # The newest radar rounds first: they are the ones that exist nowhere else as a map of the country.
    pending.sort(key=lambda item: (item[0]["id"] != "sat-radar", -date.fromisoformat(item[1]["hasta"]).toordinal()))
    saved = failed = 0
    with ThreadPoolExecutor(6) as pool:
        for layer, period, key in pending:
            if time.monotonic() > limit:
                break
            zoom = min(layer["zoom"], ARCHIVE_ZOOM)
            path = work_dir() / "satelite.pmtiles"
            try:
                rows = sorted(((zxy_to_tileid(z, x, y), body) for z, x, y, body in tiles(layer, period, zoom, pool)), key=lambda row: row[0])
                if not rows:
                    raise ValueError("la imagen está vacía")
            except (OSError, ValueError) as error:
                # One bad date must not stop the others.
                print(f"{key}: no se guardó, {error}", flush=True)
                failed += 1
                if failed == 5:
                    break
                continue
            with open(path, "wb") as file:
                writer = Writer(file)
                for ident, body in rows:
                    writer.write_tile(ident, body)
                west, south, east, north = (round(value * 1e7) for value in BOUNDS)
                writer.finalize({"tile_type": TileType.WEBP, "tile_compression": Compression.NONE, "min_zoom": max(0, zoom - 3), "max_zoom": zoom,
                                 "min_lon_e7": west, "min_lat_e7": south, "max_lon_e7": east, "max_lat_e7": north, "center_zoom": max(0, zoom - 3),
                                 "center_lon_e7": (west + east) // 2, "center_lat_e7": (south + north) // 2},
                                {"name": layer["id"], "layer": layer["capa"], "period": period, "attribution": "NASA GIBS / ESDIS"})
            store.put(key, path)
            index[key] = {"bytes": path.stat().st_size, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "guardado": datetime.now(timezone.utc).isoformat(timespec="seconds")}
            path.unlink()
            # After each file, so a run that stops halfway loses nothing.
            write_json(store, "satelite/indice.json", index)
            saved += 1
            print(f"{key}: {index[key]['bytes'] / 1e6:.1f} MB", flush=True)
    print(f"Archivo: {saved} períodos nuevos, {len(pending) - saved} pendientes, {len(index)} en total, {sum(item['bytes'] for item in index.values()) / 1e9:.2f} GB")
    if failed:
        raise SystemExit(f"{failed} períodos no se pudieron guardar")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", action="store_true", help="Save the images of the published list in the bucket")
    parser.add_argument("--minutes", type=float, default=60, help="Stop saving after this time")
    parser.add_argument("--only", nargs="*", help="Only these layers, to try them. The file then lists no others")
    args = parser.parse_args()
    if args.archive:
        archive(DATA, args.minutes, args.only)
    else:
        build(DATA, args.only)


if __name__ == "__main__":
    main()
