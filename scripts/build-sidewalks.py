"""Build the sidewalk map from the Intendencia's accessibility survey.

With --refresh it reads the official layer again and rebuilds only when its records changed.
"""
import argparse
import hashlib
import json
import re
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

import originals

ROOT = Path(__file__).resolve().parents[1]
WFS = "https://montevideo.gub.uy/app/geoserver/ows?"
LAYER = "mapstore-tematicas:acc_veredas_accesibles"
SOURCE = WFS + urlencode({"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": LAYER,
                          "outputFormat": "application/json", "srsName": "EPSG:4326"})
CAPABILITIES = WFS + urlencode({"service": "WFS", "version": "2.0.0", "request": "GetCapabilities"})
CURL = ["curl", "-fsSL", "--retry", "5", "--retry-all-errors", "--max-time", "600"]
WIDTHS = ("inadecuado", "regular", "aceptable")
SURFACES = ("inadecuada", "regular", "aceptable")
PROBLEMS = {"PEL_HUND": "hundimientos", "PEL_PUNZ": "objetos punzantes", "DESNIVEL": "desnivel al costado",
            "EXC_PEND": "pendiente excesiva", "VEHI_OBST": "vehículos u obstáculos", "OBS_MEN_PU": "obstáculos menores"}
LOWERCASE = {"De", "Del", "La", "Las", "Los", "El", "Y", "E"}


def fetch(url):
    return subprocess.run([*CURL, url], check=True, capture_output=True).stdout


def survey_layers(capabilities):
    """Published layers about sidewalks, to notice when a new survey appears next to this one."""
    return sorted(set(re.findall(r"<Name>([^<]*vereda[^<]*)</Name>", capabilities, re.IGNORECASE)))


def digest(features):
    rows = sorted(json.dumps([f["geometry"], f["properties"]], sort_keys=True, ensure_ascii=False) for f in features)
    return hashlib.sha256("\n".join(rows).encode()).hexdigest()


def condition(fields):
    """One state per sidewalk. None when the form left the surface blank or contradicts itself."""
    exists, surface = fields["EXIST_VER"], fields["TRANSITAB"]
    if exists in (0, 1):
        return None if surface is not None else ("sin-vereda", "incompleta")[exists]
    return SURFACES[surface] if exists == 2 and surface is not None else None


def surveyed_month(fields):
    """Photo names start with the time in milliseconds. The layer has no other date."""
    stamps = [int(match[1]) for key, value in fields.items() if key.startswith("FOT") and value
              for match in [re.match(r"(\d{13})\D", value)] if match]
    return datetime.fromtimestamp(min(stamps) / 1000, timezone.utc).strftime("%Y-%m") if stamps else None


def street_name(value):
    words = " ".join(value.split()).title().split(" ")
    return " ".join(word.lower() if i and word in LOWERCASE else word for i, word in enumerate(words))


def build(root, features):
    import shapely
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.strtree import STRtree

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32721", always_xy=True)
    to_wgs = Transformer.from_crs("EPSG:32721", "EPSG:4326", always_xy=True)

    def project(geometry, transformer):
        return shapely.transform(geometry, transformer.transform, interleaved=False)

    areas = json.loads((root / "neighborhoods.geojson").read_bytes())["features"]
    area_tree = STRtree([project(shape(f["geometry"]), to_utm) for f in areas])
    streets = json.loads((root / "urban-streets.geojson").read_bytes())["features"]
    street_tree = STRtree([project(shape(f["geometry"]), to_utm) for f in streets])

    rows = []
    for feature in features:
        fields = feature["properties"]
        line = shapely.line_merge(project(shape(feature["geometry"]), to_utm))
        # A sidewalk can turn a corner. The street that runs along most of it gives the name.
        samples = [line.interpolate(d) for d in range(5, max(6, int(line.length)), 10)]
        near = Counter()
        for index in street_tree.query_nearest(samples, max_distance=40, all_matches=False)[1]:
            name = streets[index]["properties"]["name"]
            if name:
                near[street_name(name)] += 1
        middle = line.interpolate(0.5, normalized=True)
        inside = area_tree.query(middle, predicate="covered_by")
        drawn = json.loads(shapely.to_geojson(shapely.set_precision(project(line.simplify(0.5), to_wgs), 1e-6, mode="pointwise")))
        state = condition(fields)
        width, ramps = fields["ITIN_ANCHO"], fields["RAMPAS"]
        rows.append({"type": "Feature", "geometry": drawn, "properties": {
            "id": fields["ID_VEREDA"], "calle": min(near, key=lambda n: (-near[n], n)) if near else None,
            "barrio": areas[int(inside[0])]["properties"]["name"] if len(inside) else None, "municipio": fields["MUNICIPIO"],
            "estado": state, "ancho": WIDTHS[width] if width is not None else None,
            "problemas": [label for key, label in PROBLEMS.items() if fields[key] == 1],
            # The form asks first if there is any hazard. Some answers say yes and then mark none of the listed ones.
            "riesgo": None if fields["RIESG_PUNT"] is None else fields["RIESG_PUNT"] == 1,
            "rampa": None if ramps is None else ramps == 1, "indice": fields["ACCESIB100"], "relevada": surveyed_month(fields),
        }})
    rows.sort(key=lambda row: row["properties"]["id"])
    months = sorted(row["properties"]["relevada"] for row in rows if row["properties"]["relevada"])
    states = Counter(row["properties"]["estado"] or "sin-dato" for row in rows)
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    return {"type": "FeatureCollection", "generatedAt": now, "checkedAt": now, "resourceUrl": SOURCE, "sha256": digest(features),
            "desde": months[0], "hasta": months[-1], "total": len(rows), "estados": dict(sorted(states.items())), "features": rows}


def check_coverage(previous, current):
    if current["hasta"] < previous["hasta"]:
        raise ValueError("La cobertura de veredas retrocedió")
    if current["total"] < previous["total"] * 0.95:
        raise ValueError("Caída inesperada en la cantidad de veredas")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    parser.add_argument("--refresh", action="store_true", help="Rebuild only when the official layer changed")
    args = parser.parse_args()
    target = args.data / "veredas.geojson"
    previous = json.loads(target.read_bytes()) if target.exists() else None
    layers = survey_layers(fetch(CAPABILITIES).decode())
    if LAYER not in layers:
        raise ValueError("La Intendencia ya no publica la capa de veredas")
    body = fetch(SOURCE)
    source = json.loads(body)
    features = source["features"]
    if not features or len(features) != source["numberMatched"] or len({f["properties"]["ID_VEREDA"] for f in features}) != len(features):
        raise ValueError("La Intendencia devolvió una capa de veredas incompleta")
    if args.refresh and previous and previous["sha256"] == digest(features):
        data = {**previous, "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        print("Veredas: sin cambios en la capa oficial")
    else:
        originals.keep_bytes(SOURCE, "veredas.geojson", body)
        data = build(args.data, features)
        if previous:
            check_coverage(previous, data)
        print(json.dumps({key: data[key] for key in ("desde", "hasta", "total", "estados")}, ensure_ascii=False))
    if previous and (added := sorted(set(layers) - set(previous["capas"]))):
        print(f"::warning title=Veredas::Hay capas nuevas sobre veredas ({', '.join(added)}). Revisá si son un relevamiento más reciente.", flush=True)
    data["capas"] = layers
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)


if __name__ == "__main__":
    main()
