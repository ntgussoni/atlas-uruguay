"""Publish census zones, street axes and modeled access from public snapshots."""
import argparse
import hashlib
import heapq
import json
import math
import os
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("ATLAS_DATA_CACHE", ROOT / ".data-cache"))
LAYERS = {"census": "mapstore-tematicas%3Aicen_poblacion_23", "streets": "mapstore-base%3Acb_v_sig_vias"}
PROJECT = Transformer.from_crs(4326, 32721, always_xy=True).transform
INVERSE = Transformer.from_crs(32721, 4326, always_xy=True).transform
OMIT = {"PROYECTADA", "CARRIL EXCLUSIVO", "NO ES EJE DE MONTEVIDEO"}
LIMIT = 1200  # 15 minutes at 80 m/min
SNAP = 200
SURVEY_REACH = 25  # A surveyed sidewalk belongs to the street axis at most this far from it
POOR = {"sin-vereda", "incompleta", "inadecuada"}
EXTRA_SERVICES = {
    "policia": "police-stations", "bomberos": "fire-stations", "genero": "domestic-violence-units",
    "escuelas": "schools", "liceos": "high-schools", "utu": "utu", "docentes": "teacher-training",
    "cargadores": "ev-chargers", "contenedores": "containers",
}


def publish(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")
    tmp.replace(path)


def source(key, offline):
    url = ("https://montevideo.gub.uy/app/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature"
           "&typeName=" + LAYERS[key] + "&outputFormat=application%2Fjson")
    path = CACHE / f"urban-{key}.json"
    if not offline:
        CACHE.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        subprocess.run(["curl", "-fLsS", "--retry", "3", "--max-time", "180", url, "-o", str(tmp)], check=True)
    else:
        tmp = path
    raw = tmp.read_bytes()
    data = json.loads(raw)
    if (len(data["features"]) != data["numberMatched"] or len(data["features"]) < 10000
            or not data["crs"]["properties"]["name"].endswith("::32721")):
        raise ValueError(f"Incomplete or unprojected WFS response for {key}")
    features = []
    for row in data["features"]:
        p = row["properties"]
        if not row["geometry"]:
            if key == "census":
                raise ValueError("Missing zone polygon")
            continue
        if key == "streets":
            if p["tipo"] in OMIT:
                continue
            props = {"id": p["gid"], "name": p["nom_calle"], "type": p["tipo"]}
        else:
            props = {"id": p["CODCOMP"], "population": p["POB_TOT_23"]}
            if not isinstance(props["population"], int) or props["population"] < 0:
                raise ValueError("Invalid zone population")
        geom = shapely.transform(shape(row["geometry"]), INVERSE, interleaved=False)
        features.append({"type": "Feature", "properties": props,
                         "geometry": json.loads(shapely.to_geojson(shapely.transform(geom, lambda xy: xy.round(7))))})
    features.sort(key=lambda f: f["properties"]["id"])
    if len(set(f["properties"]["id"] for f in features)) != len(features):
        raise ValueError("Duplicate records")
    if not offline:
        tmp.replace(path)
    return {"type": "FeatureCollection", "features": features, "resourceUrl": url,
            "sha256": hashlib.sha256(raw).hexdigest(), "fetchedAt": data["timeStamp"],
            "received": data["numberMatched"], "published": len(features)}


def routes(graph, starts, limit=math.inf):
    queue = list(starts)
    heapq.heapify(queue)
    visited = set()
    while queue:
        distance, node = heapq.heappop(queue)
        if node in visited:
            continue
        if distance > limit:
            break
        visited.add(node)
        yield node, distance
        for other, cost in graph[node]:
            if other not in visited and distance + cost <= limit:
                heapq.heappush(queue, (distance + cost, other))


def site_distances(graph, destinations, offsets, reachable, count):
    # Both the new and reference facilities start on the street. Only the
    # census origin pays its connector, including at a co-located facility.
    distances = dict(routes(graph, [(0, i) for i in destinations]))
    return [math.ceil(distances[i] + offsets[i]) if i in reachable else None for i in range(count)]


def surveyed_streets(lines, sidewalks):
    """Fraction of each street axis with a surveyed sidewalk, then with a regular one and with a poor one.

    Both sides share the axis. Where both were surveyed the states are averaged.
    """
    tree = shapely.STRtree(lines)
    metres = defaultdict(lambda: [0.0, 0.0, 0.0])
    for line, state in sidewalks:
        line = shapely.line_merge(line)
        steps = max(1, int(line.length // 10))
        samples = [line.interpolate((k + 0.5) / steps, normalized=True) for k in range(steps)]
        near = Counter(tree.query_nearest(samples, max_distance=SURVEY_REACH, all_matches=False)[1].tolist())
        for j, count in near.items():
            if count < steps / 4:  # The end of a sidewalk at a corner says nothing about the cross street.
                continue
            row = metres[j]
            row[0] += line.length * count / steps
            row[1] += line.length * count / steps * (state == "regular")
            row[2] += line.length * count / steps * (state in POOR)
    shares = {}
    for j, (total, regular, poor) in metres.items():
        covered = min(1, total / lines[j].length)
        shares[j] = (covered, covered * regular / total, covered * poor / total)
    return shares


def sidewalk_routes(graph, edges, starts, shares):
    """Shortest routes with their street metres: total, surveyed, regular and poor sidewalk."""
    queue = [(distance, node, (0.0,) * 4) for distance, node in starts]
    heapq.heapify(queue)
    done = {}
    while queue:
        distance, node, totals = heapq.heappop(queue)
        if node in done:
            continue
        done[node] = (distance, totals)
        for other, cost in graph[node]:
            if other not in done:
                parts = (1, *shares.get(edges[node, other][1], (0, 0, 0)))
                heapq.heappush(queue, (distance + cost, other, tuple(t + cost * s for t, s in zip(totals, parts))))
    return done


def network(lines, points, edges=None):
    # Split each axis at the projected origins and destinations. Join only shared
    # endpoints, so a crossing drawn over another street need not be a junction.
    graph, splits, ends = defaultdict(list), defaultdict(list), {}
    def endpoint(point):
        key = tuple(round(v, 1) for v in point)
        return ends.setdefault(key, len(points) + len(ends))
    def connect(a, b, cost, street):
        graph[a].append((b, cost))
        graph[b].append((a, cost))
        # Which street joins two nodes. Of two parallel ones, the shorter.
        if edges is not None and ((a, b) not in edges or cost < edges[a, b][0]):
            edges[a, b] = edges[b, a] = (cost, street)
    tree = shapely.STRtree(lines)
    indices = tree.nearest(points)
    nearest = tree.geometries.take(indices)
    offsets = shapely.distance(nearest, points)
    along = shapely.line_locate_point(nearest, points)
    for i, j in enumerate(indices):
        if offsets[i] <= SNAP:
            splits[j].append((float(along[i]), i))
    for j, line in enumerate(lines):
        prev, pos = endpoint(line.coords[0]), 0
        for dist, node in sorted(splits[j]):
            connect(prev, node, dist - pos, j)
            prev, pos = node, dist
        connect(prev, endpoint(line.coords[-1]), line.length - pos, j)
    return graph, offsets, shapely.line_interpolate_point(nearest, along)


def build(root, drive=False):
    inputs = {}
    def load(name):
        raw = (root / name).read_bytes()
        inputs[name] = hashlib.sha256(raw).hexdigest()
        return json.loads(raw)
    zones = load("urban-census.geojson")
    roads = load("urban-streets.geojson")
    access = {"places": [], "categories": {}, "dates": {}} if drive else load("access.json")
    timetable = None if drive else load("frequency.json")
    limit = 2000 if drive else LIMIT  # 5 min at an illustrative 24 km/h
    areas = load("neighborhoods.geojson")["features"]
    districts = shapely.STRtree([shape(f["geometry"]) for f in areas])
    def projected(data):
        return shapely.transform([shape(f["geometry"]) for f in data["features"]], PROJECT, interleaved=False)
    polygons = projected(zones)
    centers = shapely.point_on_surface(polygons)
    n = len(centers)
    places = access["places"]
    categories = dict(access["categories"])
    dates = dict(access["dates"])
    for key, source_id in EXTRA_SERVICES.items():
        if drive and key not in {"policia", "bomberos", "cargadores"}:
            continue
        categories[key] = [source_id]
        if source_id in dates:  # Schools, liceos and UTU already belong to Educación.
            continue
        inventory = load(source_id + ".geojson")
        for feature in inventory["features"]:
            p = feature["properties"]
            if source_id == "ev-chargers" and p["kind"] != "Público":
                continue
            if source_id == "containers" and p["inactivityReason"]:
                continue
            places.append({"source": source_id, "id": p["assetId"], "name": p["title"],
                           "coordinates": feature["geometry"]["coordinates"][:2]})
    for overlay in load("atlas.json")["overlays"]:
        if overlay["id"] in {s for ids in categories.values() for s in ids}:
            dates[overlay["id"]] = overlay["observedAt"]
    if any(s not in dates for ids in categories.values() for s in ids):
        raise ValueError("Missing inventory date")
    points = np.concatenate((centers, shapely.points([PROJECT(*p["coordinates"]) for p in places])))
    if drive:
        foot_only = {"SENDA", "PASAJE PEATONAL", "CIRCULACION INTERNA PEATONAL", "PEATONAL"}
        roads["features"] = [f for f in roads["features"] if f["properties"]["type"] not in foot_only]
    else:
        roads["features"] = [f for f in roads["features"] if f["properties"]["type"] != "RUTA NACIONAL"]
    lines = projected(roads)
    edges = {}
    graph, offsets, projections = network(lines, points, edges)
    shares, survey = {}, None
    if not drive:
        survey = load("veredas.geojson")
        states = [f for f in survey["features"] if f["properties"]["estado"]]
        shares = surveyed_streets(lines, zip(projected({"features": states}), [f["properties"]["estado"] for f in states]))
    street_ids = shapely.STRtree(lines).nearest(centers)
    # Keep the destination connector for door-to-door walking only. Include zones
    # on the main component, avoiding false gaps in disconnected street data.
    anchor = int(np.argmin(shapely.distance(points, shapely.Point(*PROJECT(-56.18, -34.9)))))
    main = {i for i, _ in routes(graph, [(0, anchor)])}
    if sum(i in main for i in range(n)) < n * 0.9:
        raise ValueError("Disconnected street network")
    reachable = {i for i in range(n) if i in main}
    walks, doors, sidewalks, matched, missing = [], [], [], {}, {}
    inventory = defaultdict(list)
    for i, place in enumerate(places, n):
        if i in main:
            inventory[place["source"]].append([place["id"], place["name"], *place["coordinates"]])
    # Preserve the six walking categories and original service indices.
    # Scenario variants reuse the same graph with a different set of destinations.
    subsets = {}
    if not drive:
        subsets["primaria"] = ("health-centers", {
            f["properties"]["assetId"] for f in load("health-centers.geojson")["features"]
            if f["properties"]["detail"].endswith("· PRIMER NIVEL")
            and "PPL" not in f["properties"]["title"].upper()})
        for key, slot in [("lunes8", 8), ("domingo22", 166)]:
            subsets[key] = ("bus-stops", {s["id"] for s in timetable["stops"] if s["departures"][slot] >= 6})
    variants = {}
    for category, sources in list(categories.items()) + [(key, [src]) for key, (src, _) in subsets.items()]:
        candidates = [i for i, p in enumerate(places, n) if p["source"] in sources
                      and (category not in subsets or p["id"] in subsets[category][1])]
        if category in subsets:
            variants[category] = {"index": len(walks), "ids": [places[i - n]["id"] for i in candidates if i in main]}
        starts = [(float(offsets[i]), i) for i in candidates if i in main]
        matched[category] = [len(starts), len(candidates)]
        missing[category] = [{"id": places[i - n]["id"], "name": places[i - n]["name"],
                              "source": places[i - n]["source"], "coordinates": places[i - n]["coordinates"],
                              "offsetMetres": round(float(offsets[i]), 1),
                              "reason": "distancia" if offsets[i] > SNAP else "desconectado"}
                             for i in candidates if i not in main]
        if not starts:
            raise ValueError("Missing destinations")
        walks.append(site_distances(graph, [i for _, i in starts], offsets, reachable, n))
        if category in access["categories"]:
            found = sidewalk_routes(graph, edges, starts, shares)
            doors.append([math.ceil(found[i][0] + offsets[i]) if i in reachable else None for i in range(n)])
            sidewalks.append([[round(v) for v in found[i][1]] if i in reachable else None for i in range(n)])
    if not drive:
        stops = timetable["stops"]
        i, j = shapely.STRtree(shapely.points([PROJECT(*s["coordinates"]) for s in stops])).query(
            centers, predicate="dwithin", distance=400)
        departures = np.zeros((n, 168), dtype=int)
        np.maximum.at(departures, i, np.array([s["departures"] for s in stops])[j])
    rows = []
    for k, feature in enumerate(zones["features"]):
        lng, lat = INVERSE(centers[k].x, centers[k].y)
        area = areas[districts.nearest(shapely.Point(lng, lat))]["properties"]["name"]
        # A proposed facility is at the projected street point of the chosen
        # zone. A resident starts at the zone's interior point, paying its offset.
        nearby, walk_metres = [], []
        if k in reachable:
            for a, distance in routes(graph, [(0, k)], limit):
                if a in reachable and distance + offsets[a] <= limit and zones["features"][a]["properties"]["population"]:
                    nearby.append(a)
                    walk_metres.append(math.ceil(distance + offsets[a]))
        street = roads["features"][street_ids[k]]["properties"]
        site_lng, site_lat = INVERSE(projections[k].x, projections[k].y)
        site_area = areas[districts.nearest(shapely.Point(site_lng, site_lat))]["properties"]["name"]
        rows.append({**feature["properties"], "siteArea": site_area, "street": street["name"],
                     "offsetMetres": round(float(offsets[k]), 1), "area": area, "center": [round(lng, 7), round(lat, 7)],
                     "metres": [w[k] for w in walks] if k in reachable else None,
                     "site": [round(v, 7) for v in INVERSE(projections[k].x, projections[k].y)] if k in reachable else None,
                     "nearby": nearby, **({"roadMetres": walk_metres} if drive else
                     {"walkMetres": walk_metres, "doorMetres": [w[k] for w in doors] if k in reachable else None,
                     "sidewalkMetres": [w[k] for w in sidewalks] if k in reachable else None, "departures": departures[k].tolist()})})
    schedule = {} if drive else {k: timetable[k] for k in ("feed", "compiledAt", "calendar")}
    # Change the snapshot revision when either routing or scoring changes.
    method = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
              for name in ("scripts/urban.py", "src/lib/urban.ts")}
    revision = hashlib.sha256(json.dumps([inputs, drive, method], sort_keys=True).encode()).hexdigest()[:12]
    return {"inputs": inputs, "method": method, "revision": revision, "unmatched": missing, "dates": dates, "inventory": inventory, "sources": categories,
            "variants": variants, "maxMetres": limit, "network": "vehiculo" if drive else "general", **schedule,
            **({} if drive else {"sidewalks": {k: survey[k] for k in ("desde", "hasta", "total")}}),
            "streets": roads["fetchedAt"], "census": zones["fetchedAt"], "matched": matched,
            "categories": list(access["categories"]), "zones": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--reuse-public", action="store_true")
    args = parser.parse_args()
    if not args.reuse_public:
        for key in LAYERS:
            publish(args.data / f"urban-{key}.geojson", source(key, args.offline))
    for drive, name in [(False, "urban.json"), (True, "urban-drive.json")]:
        result = build(args.data, drive)
        publish(args.data / name, result)
        print(name, result["matched"], len(result["zones"]), sum(z["population"] for z in result["zones"] if z["metres"]))
