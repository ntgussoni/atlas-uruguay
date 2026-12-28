"""Build a static, range-readable Montevideo parcel archive and sharded lookup index.

Run with the data-maintenance Python environment; never at request/build time.
Only public geometry and cadastral identifiers/areas are retained.
"""
import argparse
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path
from urllib.request import urlopen

import mapbox_vector_tile
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from pyproj import Transformer
from shapely import STRtree, make_valid, union_all
from shapely.geometry import box, shape
from shapely.ops import transform

import originals

SOURCE = "https://montevideo.gub.uy/app/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=mapstore-base%3Acb_v_mdg_parcelas_citim&outputFormat=application%2Fjson&srsName=EPSG%3A4326"
METADATA = "https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/6b49748c-6fb7-41e4-9540-29656de8ad74"
ROOT = Path(__file__).resolve().parents[1]
ZOOM = 14
WORLD = 20037508.342789244


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".data-cache")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--replace-snapshot", action="store_true", help="Remove superseded generated files after a successful refresh")
    parser.add_argument("--source-revision", help="Revision date shown in the official metadata, if verified")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    raw = args.cache / "padrones.geojson"
    if args.refresh or not raw.exists():
        with urlopen(SOURCE, timeout=240) as response:
            raw.write_bytes(response.read())
        originals.keep(SOURCE, raw)
    data = json.loads(raw.read_text())
    features = data["features"]
    expected = data["numberMatched"]
    assert len(features) == expected == len({f["properties"]["gid"] for f in features}), "Incomplete/duplicate WFS response"
    project = Transformer.from_crs(4326, 3857, always_xy=True).transform
    geoms, records, lookup = [], [], {}
    repaired = 0
    for feature in features:
        source_geom = shape(feature["geometry"])
        geom = transform(project, source_geom)
        if not geom.is_valid:
            geom = make_valid(geom)
            repaired += 1
        if geom.geom_type == "GeometryCollection":
            geom = union_all([part for part in geom.geoms if part.geom_type in ("Polygon", "MultiPolygon")])
        assert not geom.is_empty and geom.geom_type in ("Polygon", "MultiPolygon"), "Unexpected cadastral geometry"
        p = feature["properties"]
        padron = str(p["padron"])
        assert padron.isdigit(), "Unexpected parcel identifier"
        geoms.append(geom)
        records.append({k: p[k] for k in ("gid", "areatot", "areacat", "ph", "carpeta_ph") if p[k] is not None} | {"padron": padron})
        bounds = [round(v, 7) for v in source_geom.bounds]
        if padron in lookup:
            old = lookup[padron][0]
            bounds = [min(old[0], bounds[0]), min(old[1], bounds[1]), max(old[2], bounds[2]), max(old[3], bounds[3])]
            lookup[padron] = [bounds, None]
        else:
            lookup[padron] = [bounds, [p[k] for k in ("areatot", "areacat", "ph", "carpeta_ph")]]
    tree = STRtree(geoms)
    minx, miny, maxx, maxy = transform(project, box(*data["bbox"])).bounds
    span = 2 * WORLD / (2 ** ZOOM)
    tiles = []
    for x in range(math.floor((minx + WORLD) / span), math.floor((maxx + WORLD) / span) + 1):
        for y in range(math.floor((WORLD - maxy) / span), math.floor((WORLD - miny) / span) + 1):
            tiles.append((zxy_to_tileid(ZOOM, x, y), x, y))
    output = ROOT / "public/data/padrones"
    output.mkdir(parents=True, exist_ok=True)
    fetched = data["timeStamp"]
    stamp = fetched[:10]
    archive = output / f"montevideo-{stamp}.pmtiles"
    included = set()
    tile_count = 0
    with archive.open("wb") as file:
        writer = Writer(file)
        for tileid, x, y in sorted(tiles):
            bounds = (-WORLD + x * span, WORLD - (y + 1) * span, -WORLD + (x + 1) * span, WORLD - y * span)
            clip = box(*bounds).buffer(span / 4096 * 8)
            tile_features = []
            for idx in tree.query(clip, predicate="intersects"):
                geom = geoms[idx].intersection(clip)
                if geom.geom_type not in ("Polygon", "MultiPolygon") or geom.is_empty:
                    continue
                tile_features.append({"geometry": geom, "properties": records[idx], "id": records[idx]["gid"]})
                included.add(records[idx]["gid"])
            if not tile_features:
                continue
            encoded = mapbox_vector_tile.encode({"name": "padrones", "features": tile_features}, default_options={"quantize_bounds": bounds, "extents": 4096})
            writer.write_tile(tileid, gzip.compress(encoded, mtime=0))
            tile_count += 1
        assert len(included) == expected, "Some source parcels were lost during tiling"
        writer.finalize({"tile_type": TileType.MVT, "tile_compression": Compression.GZIP, **dict(zip(("min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7"), (round(v * 1e7) for v in data["bbox"])))}, {"name": "Montevideo padrones", "attribution": "Intendencia de Montevideo · Servicio de Catastro y Avalúo", "vector_layers": [{"id": "padrones", "fields": {"padron": "String", "gid": "Number", "areatot": "Number", "areacat": "Number", "ph": "Number", "carpeta_ph": "Number"}}]})
    shards = defaultdict(dict)
    for padron, bounds in lookup.items():
        shards[padron[:2]][padron] = bounds
    for prefix, rows in shards.items():
        (output / f"lookup-{prefix}.json").write_text(json.dumps(rows, separators=(",", ":")))
    manifest = {"url": f"/data/padrones/{archive.name}", "lookupBase": "/data/padrones/lookup-", "prefixes": sorted(shards), "count": expected, "uniquePadrones": len(lookup), "minZoom": ZOOM, "bounds": data["bbox"], "sourceUrl": METADATA, "downloadUrl": SOURCE, "sourceRevision": args.source_revision, "fetchedAt": fetched, "license": "Free reuse · IM resolution 640/10", "attribution": "Intendencia de Montevideo · Servicio de Catastro y Avalúo", "geometryRepairs": repaired}
    (output / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    if args.replace_snapshot:
        for old in output.glob("montevideo-*.pmtiles"):
            if old != archive:
                old.unlink()
        for old in output.glob("lookup-*.json"):
            if old.stem.removeprefix("lookup-") not in shards:
                old.unlink()
    print(json.dumps({"parcels": len(included), "uniquePadrones": len(lookup), "tiles": tile_count, "archiveBytes": archive.stat().st_size, "geometryRepairs": repaired}))


if __name__ == "__main__":
    main()
