"""Compare the soil moisture of each department with the same dates of the other years.

NASA publishes SMAP L4 root zone moisture (first meter of soil) as images. The official color table turns each color
back into a value, in steps of 0.003 m³/m³. `humedad-diaria.json` keeps one mean per department and day, so each run
only asks for the new days. `humedad.json` has the comparison that the page and the MCP show.
The rules were reviewed before calculating: see docs/hechos-review.md.
"""
import argparse
import importlib.util
import io
import json
import re
import statistics
import urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

spec = importlib.util.spec_from_file_location("satellite", Path(__file__).with_name("build-satellite.py"))
satellite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(satellite)

DATA = satellite.DATA
LAYER = "SMAP_L4_Analyzed_Root_Zone_Soil_Moisture"
COLORS = f"{satellite.GIBS}/colormaps/v1.3/SMAP_Analyzed_Soil_Moisture.xml"
WMS = f"{satellite.GIBS}/wms/epsg4326/best/wms.cgi"
DAILY, SUMMARY = "humedad-diaria.json", "humedad.json"
# Degrees per pixel. The cells of the source measure about 0.09.
STEP = 0.02
WEEK = 7
# Fewer days than this do not make a week.
MINIMUM_DAYS = 4
# Fewer years than this do not make a comparison.
MINIMUM_YEARS = 8
# One step of the color table. Two years closer than this are the same.
SAME = 0.003
# The difference from the usual value has to move this much in four weeks to count as a change.
CHANGE = 0.01
# NASA can replace the last images. They are asked for again during these days.
SETTLES = 20
# Share of the other years that have to be clearly wetter (or drier).
AMONG, MORE = 0.8, 0.6


def color_values(xml):
    """Color -> middle of its class, in m³/m³."""
    table = {}
    for entry in ET.fromstring(xml).iter("ColorMapEntry"):
        limits = re.fullmatch(r"\[([\d.]+),([\d.]+)\)", entry.get("value"))
        if entry.get("transparent") == "false" and limits:
            red, green, blue = map(int, entry.get("rgb").split(","))
            table[red << 16 | green << 8 | blue] = sum(map(float, limits.groups())) / 2
    if len(table) < 200:
        raise ValueError(f"La tabla de colores cambió: {len(table)} clases")
    return table


def measure(picture, table):
    """Moisture of each pixel. Water and anything without data are NaN."""
    rgba = np.asarray(picture.convert("RGBA")).astype(int)
    codes = rgba[..., 0] << 16 | rgba[..., 1] << 8 | rgba[..., 2]
    values = np.full(codes.shape, np.nan)
    known = np.zeros(codes.shape, bool)
    for code in np.unique(codes):
        if code in table:
            values[codes == code], known[codes == code] = table[code], True
    seen = rgba[..., 3] > 0
    if (seen & ~known).sum() > 0.01 * max(1, seen.sum()):
        raise ValueError("La imagen tiene colores que no están en la tabla de la NASA")
    values[~seen] = np.nan
    return values


def fetch_day(day, table, size):
    west, south, east, north = satellite.BOUNDS
    query = urllib.parse.urlencode({"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.3.0", "CRS": "EPSG:4326", "FORMAT": "image/png", "TRANSPARENT": "true", "STYLES": "",
                                    "BBOX": f"{south},{west},{north},{east}", "WIDTH": size[0], "HEIGHT": size[1], "LAYERS": LAYER, "TIME": day.isoformat()})
    for attempt in range(4):
        body = satellite.fetch(f"{WMS}?{query}")
        if body.startswith(b"\x89PNG"):
            return measure(Image.open(io.BytesIO(body)), table)
        satellite.time.sleep(3 * 2 ** attempt)
    raise ValueError(f"{day}: NASA respondió otra cosa en lugar de una imagen")


def departments(root, size):
    """Name, pixels and weights of each department. A pixel covers less ground the farther south it is."""
    west, south, east, north = satellite.BOUNDS
    latitudes = north - (np.arange(size[1]) + 0.5) * (north - south) / size[1]
    area = np.repeat(np.cos(np.radians(latitudes))[:, None], size[0], axis=1)
    result = {}
    for feature in json.loads((root / "pais/departamentos.geojson").read_text(encoding="utf-8"))["features"]:
        mask = Image.new("1", size)
        draw, shape = ImageDraw.Draw(mask), feature["geometry"]
        for polygon in [shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]:
            for ring, fill in zip(polygon, [1] + [0] * len(polygon)):
                draw.polygon([((x - west) / (east - west) * size[0], (north - y) / (north - south) * size[1]) for x, y, *_ in ring], fill=fill)
        result[feature["properties"]["id"]] = {"nombre": feature["properties"]["name"], "peso": np.array(mask) * area}
    return result


def mean(values, weight):
    """Mean of the land with data. Without half of the department there is none."""
    good = ~np.isnan(values)
    return float((np.where(good, values, 0) * weight).sum() / (weight * good).sum()) if (weight * good).sum() >= 0.5 * weight.sum() else None


def same_day(day, year):
    try:
        return day.replace(year=year)
    except ValueError:
        return day.replace(year=year, day=28)


def week_of(days, end):
    """Dates with an image in the week that ends that day."""
    return [day for day in (end - timedelta(days=WEEK - 1 - i) for i in range(WEEK)) if day in days]


def matching(week, year_shift, days):
    """The same calendar dates, `year_shift` years apart, that have an image."""
    return sorted({same_day(day, day.year + year_shift) for day in week} & set(days))


def compare(value, others):
    """Class and counts of a value against the other years. Closer than one color step is a tie."""
    count = len(others)
    drier = sum(other < value - SAME for other in others)
    wetter = sum(other > value + SAME for other in others)
    if wetter == count: kind = "mas-seco"
    elif wetter >= AMONG * count: kind = "entre-secos"
    elif wetter >= MORE * count: kind = "seco"
    elif drier == count: kind = "mas-humedo"
    elif drier >= AMONG * count: kind = "entre-humedos"
    elif drier >= MORE * count: kind = "humedo"
    else: kind = "habitual"
    return {"clase": kind, "masHumedos": wetter, "similares": count - drier - wetter, "masSecos": drier}


def weekly(series, week):
    values = [series[day] for day in week if series.get(day) is not None]
    return sum(values) / len(values) if len(values) >= MINIMUM_DAYS else None


def reference(series, days, week, first, last):
    """Year -> mean of the same dates. The year is the one of the last day of the week."""
    result, end = {}, week[-1].year
    for year in range(first, last + 1):
        if year != end and (value := weekly(series, matching(week, year - end, days))) is not None:
            result[year] = value
    return result


def summarize(series, days, first, last):
    """Everything about one department that comes from its daily means."""
    end = days[-1]
    week = week_of(set(days), end)
    value, others = weekly(series, week), reference(series, days, week, first, last)
    if value is None or len(others) < MINIMUM_YEARS:
        return None
    usual = statistics.median(others.values())
    before = week_of(set(days), end - timedelta(days=28))
    old, old_others = (weekly(series, before), reference(series, days, before, first, last)) if len(before) >= MINIMUM_DAYS else (None, {})
    earlier = {"habitual": statistics.median(old_others.values()), **compare(old, list(old_others.values()))} if old is not None and len(old_others) >= MINIMUM_YEARS else None
    # The normal change of the season is in both differences, so it cancels out.
    change = value - usual - (old - earlier["habitual"]) if earlier else None
    curve = []
    for back in range(52, -1, -1):
        day = end - timedelta(days=7 * back)
        dates = [day - timedelta(days=WEEK - 1 - i) for i in range(WEEK)]
        past = reference(series, days, dates, first, last)
        now = weekly(series, [d for d in dates if d in series])
        known = sorted(past.values()) if len(past) >= MINIMUM_YEARS else None
        curve.append([day.isoformat(), *(None if v is None else round(v, 4) for v in (now, known and known[0], known and statistics.median(known), known and known[-1]))])
    return {"humedad": round(value, 4), "habitual": round(usual, 4), "diferenciaMm": round((value - usual) * 1000), **compare(value, list(others.values())),
            "anios": {str(year): round(other, 4) for year, other in others.items()},
            "cambioMm": None if change is None else round(change * 1000),
            "hace4Semanas": earlier and {"diferenciaMm": round((old - earlier["habitual"]) * 1000), **{key: earlier[key] for key in ("clase", "masHumedos", "similares", "masSecos")}},
            "tendencia": None if change is None else "mas-seco" if change < -CHANGE else "mas-humedo" if change > CHANGE else "estable", "curva": curve}


def dry_share(places, week, days, first, last, load):
    """Percentage of each department where the soil is drier than usual, pixel by pixel."""
    # The sea and the lagoons have no value on any day, so a plain mean leaves them out.
    average = lambda dates: np.mean([load(day) for day in dates], axis=0)
    now = average(week)
    past = [average(dates) for year in range(first, last + 1) if year != week[-1].year and len(dates := matching(week, year - week[-1].year, days)) >= MINIMUM_DAYS]
    dry = np.sum([other > now + SAME for other in past], axis=0) >= MORE * len(past)
    land = ~np.isnan(now)
    return {key: round(float((item["peso"] * (dry & land)).sum() / (item["peso"] * land).sum() * 100)) for key, item in places.items()}


def review(days, previous):
    """Stop when the record lost days. The published files stay."""
    if previous and (len(days) < 0.98 * len(previous) or days[-1].isoformat() < previous[-1]):
        raise ValueError(f"La serie quedó con {len(days)} días hasta {days[-1]}. La publicada tiene {len(previous)} hasta {previous[-1]}")


def intervals(xml):
    space = {"w": "http://www.opengis.net/wmts/1.0", "o": "http://www.opengis.net/ows/1.1"}
    for node in ET.fromstring(xml).iterfind(".//w:Contents/w:Layer", space):
        if node.findtext("o:Identifier", namespaces=space) == LAYER:
            return [tuple(value.text.split("/")) for value in node.iterfind(".//w:Dimension/w:Value", space)]
    raise ValueError(f"NASA ya no publica {LAYER}")


def write(path, data):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(path)


def build(root, full=False):
    west, south, east, north = satellite.BOUNDS
    size = round((east - west) / STEP), round((north - south) / STEP)
    table, places = color_values(satellite.fetch(COLORS)), departments(root, size)
    days = satellite.available(intervals(satellite.fetch(satellite.CAPABILITIES)))
    path = root / DAILY
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    previous = old.get("fechas", [])
    review(days, previous)
    settled = (datetime.now(timezone.utc).date() - timedelta(days=SETTLES)).isoformat()
    known = {} if full or set(old.get("valores", {})) != set(places) else {
        date.fromisoformat(day): {key: values[i] for key, values in old["valores"].items()} for i, day in enumerate(previous) if day <= settled}
    recent = {}

    def load(day):
        if day not in recent:
            recent[day] = fetch_day(day, table, size)
        return recent[day]

    def row(day):
        values = fetch_day(day, table, size)
        return day, {key: None if (value := mean(values, item["peso"])) is None else round(value, 4) for key, item in places.items()}

    with ThreadPoolExecutor(12) as pool:
        known.update(pool.map(row, [day for day in days if day not in known]))
        # A date can be in the list of NASA and have an empty image.
        days = [day for day in days if any(value is not None for value in known[day].values())]
        week, first, last = week_of(set(days), days[-1]), days[0].year, days[-1].year
        list(pool.map(load, {day for year in range(first, last + 1) for day in matching(week, year - week[-1].year, days)}))
    review(days, previous)
    checked = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    share, rows = dry_share(places, week, days, first, last, load), []
    for key, item in places.items():
        found = summarize({day: known[day][key] for day in days}, days, first, last)
        if not found:
            raise ValueError(f"{item['nombre']} quedó sin comparación")
        rows.append({"id": key, "nombre": item["nombre"], "superficieSecaPorcentaje": share[key], **found})
    common = {"version": 1, "revisado": checked, "fuente": satellite.CAPABILITIES, "colores": COLORS, "producto": LAYER}
    write(path, {**common, "unidad": "m³/m³", "fechas": [day.isoformat() for day in days], "valores": {key: [known[day][key] for day in days] for key in places}})
    write(root / SUMMARY, {**common, "semana": {"desde": (days[-1] - timedelta(days=WEEK - 1)).isoformat(), "hasta": days[-1].isoformat(), "dias": len(week)},
                           "serie": {"desde": days[0].isoformat(), "dias": len(days)}, "margen": SAME, "cambioMinimoMm": round(CHANGE * 1000),
                           "departamentos": rows})
    print(f"Humedad: {len(days)} días, {days[0]} a {days[-1]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true", help="Ask for every day again")
    args = parser.parse_args()
    build(DATA, args.full)


if __name__ == "__main__":
    main()
