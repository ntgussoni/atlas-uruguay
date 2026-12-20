"""Aggregate public inventories in a 250 m grid in UTM zone 21S."""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from statistics import median

import shapely
from pyproj import Transformer
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1] / "public/data"
PROJECT = Transformer.from_crs(4326, 32721, always_xy=True).transform
INVERSE = Transformer.from_crs(32721, 4326, always_xy=True).transform
STEP = 250
RADII = (400, 800, 1200)
CATEGORIES = {
    "Ómnibus": ["bus-stops"], "Salud (ASSE)": ["health-centers"],
    "Educación": ["schools", "high-schools", "utu"], "CAIF": ["caif"],
    "Espacios públicos": ["public-spaces"], "Reciclaje": ["recycling"],
}


def load(root, name):
    return json.loads((root / name).read_bytes())


class Neighborhoods:
    def __init__(self, root):
        features = load(root, "neighborhoods.geojson")["features"]
        self.names = [f["properties"]["name"] for f in features]
        self.tree = shapely.STRtree([shape(f["geometry"]) for f in features])

    def at(self, coordinates):
        indices = self.tree.query(shapely.Point(*coordinates), predicate="within")
        return self.names[indices[0]] if len(indices) == 1 else None


def cell(x, y, neighborhoods):
    def corner(i, j):
        return [round(v, 7) for v in INVERSE(x + i * STEP, y + j * STEP)]
    return {"id": f"{x}-{y}", "area": neighborhoods.at(corner(0.5, 0.5)),
            "corners": [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]}


def land(root):
    manifest = load(root, "avaluos/manifest.json")
    parcels = load(root, "padrones/manifest.json")
    groups = defaultdict(list)
    inputs = ["neighborhoods.geojson"]
    neighborhoods = Neighborhoods(root)
    for prefix in manifest["prefixes"]:
        appraisals = f"avaluos/padron-{prefix}.json"
        lookup = f"padrones/lookup-{prefix}.json"
        inputs.extend([appraisals, lookup])
        shard = load(root, appraisals)
        if shard["period"] != manifest["period"]:
            raise ValueError("Período catastral inconsistente")
        locations = load(root, lookup)
        for key, (value, _, _) in shard["values"].items():
            (west, south, east, north), details = locations[key]
            if not details or details[2] != 0 or value <= 0 or not details[1] or details[1] < 0:
                raise ValueError("Padrón sin área catastral válida")
            x, y = PROJECT((west + east) / 2, (south + north) / 2)
            groups[int(x // STEP) * STEP, int(y // STEP) * STEP].append(value / details[1])
    if sum(map(len, groups.values())) != manifest["count"]:
        raise ValueError("Faltan padrones con avalúo")
    return {"period": manifest["period"], "parcelDate": parcels["fetchedAt"], "size": STEP,
            "inputs": hashes(root, inputs), "count": manifest["count"],
            "cells": [dict(cell(*key, neighborhoods), value=round(median(vals), 2), count=len(vals))
                      for key, vals in sorted(groups.items())]}


def hashes(root, names):
    return {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in sorted(names)}


def services(root):
    inputs = ["neighborhoods.geojson"]
    neighborhoods = Neighborhoods(root)
    # Project the centers back to WGS84 for the same containment check used for labels.
    areas = neighborhoods.tree.geometries
    city = shapely.union_all(areas)
    shapely.prepare(city)
    x0, y0, x1, y1 = Transformer.from_crs(4326, 32721, always_xy=True).transform_bounds(*city.bounds)
    grid = [(x, y) for x in range(int(x0 // STEP) * STEP, int(x1) + 1, STEP)
            for y in range(int(y0 // STEP) * STEP, int(y1) + 1, STEP)
            if shapely.contains_xy(city, *INVERSE(x + STEP / 2, y + STEP / 2))]
    centers = shapely.points([(x + STEP / 2, y + STEP / 2) for x, y in grid])
    distances, nearest_ids, places = [], [], []
    line_bands = [[] for _ in grid]
    for sources in CATEGORIES.values():
        points = []
        offset = len(places)
        for source in sources:
            name = source + ".geojson"
            inputs.append(name)
            features = load(root, name)["features"]
            if not features:
                raise ValueError(f"Inventario vacío: {source}")
            for feature in features:
                coords = feature["geometry"]["coordinates"][:2]
                props = feature["properties"]
                points.append(PROJECT(*coords))
                places.append({"source": source, "name": props["title"], "coordinates": coords,
                               "id": props.get("stopId") or props["assetId"]})
        tree = shapely.STRtree(shapely.points(points))
        ids = tree.nearest(centers)
        nearest_ids.append(ids + offset)
        nearest = tree.geometries.take(ids)
        if sources == ["bus-stops"]:
            # Store each line just once, in the smallest radius that reaches it.
            seen = [set() for _ in grid]
            for radius in RADII:
                inside = [set() for _ in grid]
                for i, stop in zip(*tree.query(centers, predicate="dwithin", distance=radius)):
                    inside[i].update(features[stop]["properties"]["lines"])
                for i, lines in enumerate(inside):
                    line_bands[i].append(sorted(lines - seen[i]))
                    seen[i].update(lines)
        distances.append(shapely.distance(centers, nearest))
    dates = {s["id"]: s["observedAt"] for s in load(root, "atlas.json")["overlays"]
             if s["id"] + ".geojson" in inputs}
    return {"categories": CATEGORIES, "dates": dates, "size": STEP, "inputs": hashes(root, inputs),
            "places": places, "lineRadii": RADII,
            "cells": [dict(cell(*key, neighborhoods), metres=[round(d[i], 1) for d in distances],
                           nearest=[int(ids[i]) for ids in nearest_ids], lineBands=line_bands[i])
                      for i, key in enumerate(grid)]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT)
    root = parser.parse_args().data
    for name, result in [("land", land(root)), ("access", services(root))]:
        target = root / f"{name}.json"
        temp = target.with_suffix(".tmp")
        temp.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temp.replace(target)
        print(name, len(result["cells"]))
