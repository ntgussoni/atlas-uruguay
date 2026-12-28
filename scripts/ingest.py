"""Download public source files locally; publish only neighborhood/month aggregates.

Run with Python 3.9+ and scripts/requirements.txt. Cached files are ignored by Git.
Use --offline to rebuild from cached downloads. No raw incident data is deployed.
"""
import argparse
import csv
import io
import json
import os
import re
import shutil
import time
import unicodedata
import urllib.request
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, mapping, shape
from shapely.strtree import STRtree

import originals

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("ATLAS_DATA_CACHE", str(ROOT / ".data-cache")))
PUBLIC = ROOT / "public/data"
CRIME_URL = "https://catalogodatos.gub.uy/dataset/999f2edc-5ef5-4d41-bed7-824a5635ea8d/resource/4d76b716-a06a-45dd-ba1c-01fc6d88ee99/download/otros-delitos-2.csv"
SUR_URL = "https://ckan-data.montevideo.gub.uy/dataset/c34e11ea-c547-46d5-80c6-d0bf283c002f/resource/ccb644b1-79b0-4caa-a353-6cfa816f3f70/download/reclamos.zip"
BOUNDARY_URL = "https://montevideo.gub.uy/app/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=mapstore-tematicas:zon_v_sig_barrios&outputFormat=application/json&srsName=EPSG:4326"
# Explicit source-name variants, reviewed against the official 62-neighborhood layer.
# No fuzzy matching: unclassified or unknown locations remain excluded.
CRIME_ALIASES = {
    "PQUE BATLLE V DOLORES": "PQUE BATLLE VILLA DOLORES",
    "PTA RIELES BELLA ITALIA": "PUNTA RIELES BELLA ITALIA",
    "MERCADO MODELO BOLIVAR": "MERCADO MODELO Y BOLIVAR",
    "TRES OMBUES VICTORIA": "TRES OMBUES PBLO VICTORIA",
    "CASTRO P CASTELLANOS": "CASTRO CASTELLANOS",
    "LA FIGURITA": "FIGURITA",
}


def normalize(value):
    value = unicodedata.normalize("NFKD", value.upper())
    return " ".join("".join(c if c.isalnum() else " " for c in value if not unicodedata.combining(c)).split())


def stream_file(url, out, *, use_ranges=False):
    headers = {"User-Agent": "Atlas-Uruguay/1.0"}
    if not use_ranges:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=120) as response:
            shutil.copyfileobj(response, out)
        return

    probe = urllib.request.Request(url, headers={**headers, "Range": "bytes=0-0"})
    with urllib.request.urlopen(probe, timeout=60) as response:
        if response.status == 200:
            shutil.copyfileobj(response, out)
            return
        match = re.fullmatch(r"bytes 0-0/(\d+)", response.headers.get("Content-Range", ""))
        if response.status != 206 or not match:
            raise RuntimeError("Invalid range response from the source")
        total = int(match[1])
        etag = response.headers.get("ETag")
        modified = response.headers.get("Last-Modified")

    def read_range(start):
        end = min(start + chunk - 1, total - 1)
        request = urllib.request.Request(url, headers={**headers, "Range": f"bytes={start}-{end}"})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    if (response.status != 206 or response.headers.get("Content-Range") != f"bytes {start}-{end}/{total}"
                            or (etag and response.headers.get("ETag") != etag)
                            or (modified and response.headers.get("Last-Modified") != modified)):
                        raise RuntimeError("Source changed during download")
                    data = response.read(end - start + 2)
                if len(data) != end - start + 1:
                    raise OSError("Incomplete download range")
                return data
            except (OSError, TimeoutError):
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)

    chunk, workers = 4 * 1024 * 1024, 6
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for start in range(0, total, chunk * workers):
            offsets = range(start, min(start + chunk * workers, total), chunk)
            for block in pool.map(read_range, offsets):
                out.write(block)


def download(url, filename, offline, *, use_ranges=False):
    target = CACHE / filename
    if target.exists():
        return target
    if offline:
        raise RuntimeError(f"Missing cached source: {target}")
    if originals.restore(url, target):
        print(f"Read {filename} from the store", flush=True)
        return target
    print(f"Downloading {filename}", flush=True)
    temporary = target.with_suffix(target.suffix + ".part")
    for attempt in range(3):
        try:
            with temporary.open("wb") as out:
                stream_file(url, out, use_ranges=use_ranges or filename == "crime.csv")
            temporary.replace(target)
            originals.keep(url, target)
            break
        except (OSError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
        finally:
            temporary.unlink(missing_ok=True)
    return target


def periods_between(start, end):
    year, month = map(int, start.split("-"))
    result = []
    while f"{year:04}-{month:02}" <= end:
        result.append(f"{year:04}-{month:02}")
        month += 1
        if month == 13:
            month, year = 1, year + 1
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    raw = json.loads(download(BOUNDARY_URL, "barrios-raw.geojson", args.offline).read_text())
    geometries, features, ids, names = [], [], [], {}
    for feature in raw["features"]:
        props = feature["properties"]
        ident = str(props["nrobarrio"])
        geom = shape(feature["geometry"])
        geometries.append(geom)
        ids.append(ident)
        names[normalize(props["barrio"])] = ident
        center = geom.representative_point()
        features.append({
            "type": "Feature", "id": int(ident),
            "properties": {"id": ident, "name": props["barrio"].title(), "center": [center.x, center.y]},
            "geometry": mapping(geom.simplify(0.00006, preserve_topology=True)),
        })
    if len(features) != 62:
        raise RuntimeError(f"Expected 62 Montevideo neighborhoods, got {len(features)}; review boundary source")
    tree = STRtree(geometries)
    transform = Transformer.from_crs("EPSG:32721", "EPSG:4326", always_xy=True)
    values = defaultdict(lambda: defaultdict(Counter))
    open_values = defaultdict(lambda: defaultdict(Counter))
    definitions = {}
    area_meta = {}
    first_seen = {}
    diagnostics = {"crime": Counter(), "sur": Counter()}
    offense_layers = {"HURTO": "theft", "RAPINA": "robbery", "LESIONES": "injuries", "VIOLENCIA DOMESTICA": "domestic-violence", "ABIGEATO": "cattle-theft"}
    crime_labels = {"theft": "Theft", "robbery": "Robbery", "injuries": "Injuries", "domestic-violence": "Domestic violence reports", "cattle-theft": "Cattle theft"}
    areas_config = {"1": ("waste", "Waste & containers", "Cleanliness"), "121": ("lighting", "Street lighting", "Street lighting"), "3": ("sur-area-3", "Drainage & sewage", "Drainage & sewage · all"), "101": ("sur-area-101", "Trees & green spaces", "Trees & green spaces · all"), "41": ("sur-area-41", "Roads & sidewalks", "Roads & sidewalks · all"), "161": ("sur-area-161", "Transport", "Transport reports · all"), "61": ("sur-area-61", "Sanitation services", "Septic services · all"), "221": ("sur-area-221", "Emergency response", "Emergency response · all"), "241": ("sur-area-241", "Environmental health", "Environmental health · all"), "141": ("sur-area-141", "Public spaces", "Public spaces · all"), "341": ("sur-area-341", "Water & environment", "Environment reports · all"), "321": ("sur-area-321", "Municipal operations", "Municipal operations · all"), "361": ("sur-area-361", "Social services", "Social service requests · all")}
    special = {"1301": ("full-containers", "Full garbage containers"), "1321": ("waste-outside", "Waste outside containers"), "1421": ("broken-containers", "Broken containers"), "1422": ("container-obstructions", "Containers blocking access"), "1423": ("moved-containers", "Containers moved by residents"), "1424": ("container-relocation", "Container relocation requests"), "1425": ("more-containers", "Additional container requests"), "1342": ("dump-sites", "Large illegal dumps"), "1681": ("street-waste", "Waste in public streets"), "1323": ("street-sweeping", "Missed street sweeping"), "1322": ("avenue-sweeping", "Missed avenue sweeping"), "1346": ("missed-collection", "Missed manual waste collection"), "1402": ("bulky-waste", "Bulky waste removal requests"), "1381": ("garden-waste", "Garden waste removal requests"), "1401": ("rubble-removal", "Rubble removal requests"), "1343": ("dirty-beaches", "Beach cleaning complaints"), "1344": ("dirty-rambla", "Rambla cleaning complaints"), "1345": ("after-market-cleaning", "Post-market cleaning complaints"), "1361": ("overflowing-skips", "Overflowing private skips"), "401": ("potholes", "Potholes"), "441": ("blocked-drains", "Blocked storm drains"), "621": ("damaged-trees", "Damaged or dangerous trees"), "622": ("fallen-trees", "Fallen trees or branches"), "921": ("bus-service", "Late, missing or skipped buses"), "2681": ("dirty-waterways", "Dirty waterways")}
    victim_labels = {"DE VEHICULO": "Vehicle theft", "EN INT DE VEHICULO": "Theft from vehicles", "A TRANSEUNTE ARREBATO": "Snatch theft from pedestrians", "COMERCIO": "Businesses", "CASA DE FAMILIA": "Homes", "TRANSEUNTE": "Pedestrians", "MOTOCICLISTA": "Motorcyclists", "AUTOMOVILISTA": "Motorists", "REPARTIDOR": "Delivery workers", "TAXIMETRISTA": "Taxi drivers", "MENOR": "Minors", "OMNIBUS": "Buses", "OTROS": "Other recorded types"}
    def define(ident, label, subtitle, source, category, parent=None, filters=None):
        if ident not in definitions:
            definitions[ident] = {"id": ident, "label": label, "subtitle": subtitle, "sourceId": source, "category": category, "color": "#cf7854" if source == "crime" else "#5c9b82", "unit": "reports", "parentId": parent, "scope": "detail" if parent else "summary", "filters": filters or {}, "completeCoverage": True}
    for key, ident in offense_layers.items():
        define(ident, crime_labels[ident], key.title(), "crime", "Crime", filters={"DELITO": key})
    dates = {"crime": [], "sur": []}

    crime_file = download(CRIME_URL, "crime.csv", args.offline)
    with crime_file.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        required = {"DELITO", "FECHA", "DEPTO", "BARRIO_MONTEVIDEO"}
        if not required.issubset(reader.fieldnames or []):
            raise RuntimeError("Crime schema changed: " + str(reader.fieldnames))
        for row in reader:
            diagnostics["crime"]["rowsRead"] += 1
            if row["DEPTO"] != "MONTEVIDEO":
                continue
            try:
                date = datetime.strptime(row["FECHA"], "%d.%m.%Y").date().isoformat()
            except ValueError:
                diagnostics["crime"]["invalidDate"] += 1
                continue
            if date < "2013-01-01":
                continue
            dates["crime"].append(date)
            layer = offense_layers.get(normalize(row["DELITO"]))
            if not layer:
                continue
            name = normalize(row["BARRIO_MONTEVIDEO"])
            if name in CRIME_ALIASES:
                name = CRIME_ALIASES[name]
                diagnostics["crime"]["aliasMatchedRecords"] += 1
            ident = names.get(name)
            if ident is None:
                diagnostics["crime"]["unmatchedNeighborhood"] += 1
                continue
            values[layer][date[:7]][ident] += 1
            first_seen[layer] = min(first_seen.get(layer, date[:7]), date[:7])
            if layer in ("theft", "robbery"):
                victim = row["VICT_HUR"] if layer == "theft" else row["VICT_RAP"]
                victim_key = normalize(victim)
                child = layer + "-" + victim_key.lower().replace(" ", "-")
                title = ("Theft · " if layer == "theft" else "Robbery · ") + victim_labels.get(victim_key, victim.title())
                define(child, title, victim, "crime", "Crime", layer, {"DELITO": row["DELITO"], "victimType": victim})
                values[child][date[:7]][ident] += 1
                first_seen[child] = min(first_seen.get(child, date[:7]), date[:7])
            diagnostics["crime"]["matchedRecords"] += 1
    print("Crime aggregated", dict(diagnostics["crime"]), flush=True)

    with zipfile.ZipFile(download(SUR_URL, "reclamos.zip", args.offline)) as archive:
        csv_files = [f for f in archive.namelist() if f.lower().endswith(".csv")]
        if len(csv_files) != 1:
            raise RuntimeError("Expected exactly one SUR CSV")
        with archive.open(csv_files[0]) as source:
            reader = csv.DictReader(io.TextIOWrapper(source, encoding="utf-8-sig", newline=""))
            fields = set(reader.fieldnames or [])
            latlng = {"LATITUD", "LONGITUD"}.issubset(fields)
            utm = {"COORD_X", "COORD_Y"}.issubset(fields)
            if not {"FECHA_INGRESO_RECLAMO", "DESC_AREA"}.issubset(fields) or not (latlng or utm):
                raise RuntimeError("SUR schema changed: " + str(reader.fieldnames))
            for row in reader:
                diagnostics["sur"]["rowsRead"] += 1
                date = row["FECHA_INGRESO_RECLAMO"][:10]
                try:
                    datetime.strptime(date, "%Y-%m-%d")
                except ValueError:
                    diagnostics["sur"]["invalidDate"] += 1
                    continue
                if date < "2016-11-01":
                    continue
                dates["sur"].append(date)
                area_code = row["CODIGO_AREA"]
                layer, category, area_label = areas_config.get(area_code, ("sur-area-" + area_code, row["DESC_AREA"], row["DESC_AREA"] + " · all"))
                define(layer, area_label, row["DESC_AREA"] + " · all recorded requests", "sur", category, filters={"CODIGO_AREA": area_code})
                type_code = row["CODIGO_TIPOPROBLEMA"]
                child, child_label = special.get(type_code, ("sur-" + area_code + "-" + type_code, row["DESC_TIPOPROBLEMA"].strip()))
                if layer == "lighting" and type_code == "821":
                    child = layer
                else:
                    define(child, child_label, row["DESC_TIPOPROBLEMA"].strip(), "sur", category, layer, {"CODIGO_AREA": area_code, "CODIGO_GRUPO": row["CODIGO_GRUPO"], "CODIGO_TIPOPROBLEMA": type_code, "groupLabel": row["DESC_GRUPO"], "originalLabel": row["DESC_TIPOPROBLEMA"].strip()})
                try:
                    if latlng:
                        lng, lat = float(row["LONGITUD"]), float(row["LATITUD"])
                    else:
                        lng, lat = transform.transform(float(row["COORD_X"]), float(row["COORD_Y"]))
                    if not (-57 < lng < -55 and -36 < lat < -34):
                        raise ValueError("Out of bounds")
                    point = Point(lng, lat)
                    matches = [int(i) for i in tree.query(point) if geometries[int(i)].covers(point)]
                    if not matches:
                        diagnostics["sur"]["outsideBoundary"] += 1
                        continue
                    ident = ids[min(matches)]
                except (ValueError, TypeError):
                    diagnostics["sur"]["invalidCoordinates"] += 1
                    continue
                for target in set([layer, child]):
                    values[target][date[:7]][ident] += 1
                    first_seen[target] = min(first_seen.get(target, date[:7]), date[:7])
                    if row["CODIGO_ESTADO"] in ("39", "41"):
                        open_values[target][date[:7]][ident] += 1
                diagnostics["sur"]["matchedRecords"] += 1
    print("SUR aggregated", dict(diagnostics["sur"]), flush=True)

    source_info = {
        "crime": {"id": "crime", "name": "Ministerio del Interior", "url": "https://catalogodatos.gub.uy/dataset/ministerio-del-interior-delitos_denunciados_en_el_uruguay", "frequency": "Quarterly", "description": "Reported incidents, grouped by the published Montevideo neighborhood field. Counts include attempts. No incident locations are published here.", "license": "Licencia de DAG de Uruguay"},
        "sur": {"id": "sur", "name": "Intendencia de Montevideo · SUR", "url": "https://catalogodatos.gub.uy/dataset/intendencia-montevideo-reclamos-registrados-en-el-sistema-unico-de-reclamos-de-la-intendencia-d", "frequency": "Monthly snapshot", "description": "Requests and complaints grouped by submission month and location. Cleanliness includes service requests; lighting includes all reports. These are reports, not a census of physical problems. Status is not used as evidence of resolution.", "license": "Licencia de DAG de Uruguay"},
    }
    for key, source in source_info.items():
        if not dates[key]:
            raise RuntimeError(f"No dated records found for {key}")
        source["observedFrom"], source["observedThrough"] = min(dates[key]), max(dates[key])
        # Exclude the last observed month unless observations reach its calendar end.
        import calendar
        final = datetime.strptime(source["observedThrough"], "%Y-%m-%d")
        if final.day < calendar.monthrange(final.year, final.month)[1]:
            year, month = final.year, final.month - 1
            if month == 0:
                year, month = year - 1, 12
            last_period = f"{year:04}-{month:02}"
        else:
            last_period = source["observedThrough"][:7]
        source["periods"] = periods_between("2013-01" if key == "crime" else "2016-11", last_period)
        source["diagnostics"] = dict(diagnostics[key])
    source_info["crime"]["neighborhoodAliases"] = CRIME_ALIASES

    layers = []
    for ident, layer in definitions.items():
        source = layer["sourceId"]
        periods = [p for p in source_info[source]["periods"] if p >= first_seen.get(ident, "9999-12")]
        if not periods:
            continue
        values[ident] = {period: values[ident].get(period, {}) for period in periods}
        if source == "sur":
            open_values[ident] = {period: open_values[ident].get(period, {}) for period in periods}
        layer.update({"periods": periods, "recordedFrom": first_seen.get(ident), "snapshotTotal": sum(sum(v.values()) for v in values[ident].values())})
        layers.append(layer)
    layers.sort(key=lambda l: (l["category"], bool(l["parentId"]), l["label"]))
    payload = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "geography": "Montevideo · 62 INE neighborhoods",
        "sources": list(source_info.values()), "layers": layers, "values": values, "openValues": open_values,
        "boundaries": {"name": "INE 2011 · Intendencia de Montevideo", "url": "https://geoweb.montevideo.gub.uy/geonetwork/srv/api/records/1277c8cd-3e7a-4afd-8289-aeae893ce0db", "downloadUrl": BOUNDARY_URL, "license": "Free use under IM resolution 640/10", "simplificationDegrees": 0.00006},
    }
    print("Layer catalog:", len(layers), "layers across", len(set(l["category"] for l in layers)), "categories", flush=True)
    # Publish completed snapshots for the frontend.
    for filename, data in [("neighborhoods.geojson", {"type": "FeatureCollection", "features": features}), ("atlas.json", payload)]:
        temporary = PUBLIC / (filename + ".tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
        os.replace(temporary, PUBLIC / filename)
    print("Published", len(features), "neighborhoods;", [(s["id"], s["observedThrough"]) for s in source_info.values()], flush=True)


if __name__ == "__main__":
    main()
