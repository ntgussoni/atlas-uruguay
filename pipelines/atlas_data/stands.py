"""Map tiles with the planted forests, stand by stand.

From far away a stand is smaller than a pixel. There, the stands of one kind that touch are joined, and only what can be seen stays.
"""
import gzip
import io
import math
from concurrent.futures import ProcessPoolExecutor

import mapbox_vector_tile
import numpy
import pandas
import shapely
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

from .fetch import SourceError
from .geo import DEPARTMENTS
from .parcels import EXTENT, WORLD

SOURCE = "planted-forests"
KINDS = {"eucalyptus": "eucalipto", "pine": "pino", "other": "otras", "young": "joven", "shelter": "abrigo"}
FILE = "montes.pmtiles"
# Every stand has its own outline and data at the last zoom. The browser enlarges it when it goes closer.
FIRST, DETAIL = 5, 11
MAX_LOST = 0.001


def mercator(lonlat):
    x, y = lonlat[:, 0], numpy.radians(lonlat[:, 1])
    return numpy.column_stack([x / 180 * WORLD, numpy.log(numpy.tan(math.pi / 4 + y / 2)) / math.pi * WORLD])


def polygons(shapes):
    """The polygons of each shape. Cutting and repairing can leave lines and points."""
    parts, index = shapely.get_parts(shapes, return_index=True)
    parts, inner = shapely.get_parts(parts, return_index=True)
    good = (shapely.get_type_id(parts) == 3) & ~shapely.is_empty(parts)
    return parts[good], index[inner][good]


def tiles_of(shapes, zoom, columns, margin):
    """(x, y) -> positions of the shapes that touch each tile, in some columns of the map."""
    span, found = 2 * WORLD / 2 ** zoom, {}
    # A stand thinner than a pixel can lose its outline. It stays in the totals.
    solid = numpy.flatnonzero(~shapely.is_empty(shapes))
    boxes = shapely.bounds(shapes[solid])
    first = numpy.floor((boxes[:, [0, 3]] * [1, -1] + WORLD - margin) / span).astype(int)
    last = numpy.floor((boxes[:, [2, 1]] * [1, -1] + WORLD + margin) / span).astype(int)
    for i, (x0, y0), (x1, y1) in zip(solid, first, last):
        for x in range(max(x0, columns[0]), min(x1 + 1, columns[1])):
            for y in range(y0, y1 + 1):
                found.setdefault((x, y), []).append(i)
    return found


def joined(shapes, pixel):
    """Stands of one kind seen from far away: gaps under a quarter of a pixel close, and specks under half a square pixel go."""
    shapes = shapely.simplify(shapes[shapely.area(shapes) > pixel ** 2 / 200], pixel / 8)
    parts, _ = polygons(numpy.array([shapely.union_all(shapely.buffer(shapes, pixel / 8, quad_segs=1, join_style="mitre"))]))
    parts, _ = polygons(shapely.simplify(shapely.buffer(parts, -pixel / 8, quad_segs=1, join_style="mitre"), pixel / 4))
    return parts[shapely.area(parts) > pixel ** 2 / 2]


def strip(shapes, records, zoom, columns):
    """The tiles of one zoom in some columns of the map, and the positions of the stands drawn one by one."""
    span, tiles, shown = 2 * WORLD / 2 ** zoom, {}, set()
    margin, pixel = span / EXTENT * 8, span / 512
    kinds = numpy.array([record["tipo"] for record in records])
    for (x, y), index in tiles_of(shapes, zoom, columns, margin if zoom == DETAIL else pixel).items():
        index = numpy.array(index)
        bounds = (-WORLD + x * span, WORLD - (y + 1) * span, -WORLD + (x + 1) * span, WORLD - y * span)
        if zoom == DETAIL:
            groups = [(shapes[index], [records[i] for i in index])]
        else:
            there = kinds[index]
            groups = [(numpy.array([shapely.MultiPolygon(list(joined(shapes[index[there == name]], pixel)))]), [{"tipo": name}]) for name in KINDS.values() if (there == name).any()]
        features = []
        for found, properties in groups:
            parts, owner = polygons(shapely.clip_by_rect(found, bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin))
            for i in numpy.unique(owner):
                features.append({"geometry": shapely.MultiPolygon(list(parts[numpy.searchsorted(owner, i):numpy.searchsorted(owner, i, "right")])), "properties": properties[i]})
            if zoom == DETAIL:
                shown.update(index[numpy.unique(owner)].tolist())
        if features:
            body = mapbox_vector_tile.encode({"name": "montes", "features": features}, default_options={"quantize_bounds": bounds, "extents": EXTENT})
            tiles[zxy_to_tileid(zoom, x, y)] = gzip.compress(body, mtime=0)
    return tiles, shown


def archive(rows, workers=4):
    """The tiles of the stands: rows of (kind, category, age, hectares, wkb). Returns the bytes of the file."""
    lonlat = shapely.from_wkb([bytes(r[4]) for r in rows])
    shapes = shapely.make_valid(shapely.transform(lonlat, mercator))
    records = numpy.array([{"tipo": KINDS[r[0]], "ha": round(float(r[3]), 1), "especie": r[1], **({"edad": r[2]} if r[2] else {})} for r in rows], dtype=object)
    boxes, tiles, shown = shapely.bounds(shapes), {}, set()
    with ProcessPoolExecutor(workers) as pool:
        jobs = []
        # The closest zoom first, because it has the most tiles.
        for zoom in range(DETAIL, FIRST - 1, -1):
            span = 2 * WORLD / 2 ** zoom
            west, count = (boxes[:, 0] + WORLD) / span, max(1, 2 ** (zoom - 8))
            # Strips of the map with the same number of stands, so every process has the same work.
            edges = sorted({0, 2 ** zoom, *(int(v) for v in numpy.nanquantile(west, numpy.linspace(0, 1, count + 1)[1:-1]))})
            for start, end in zip(edges, edges[1:]):
                inside = numpy.flatnonzero((boxes[:, 2] + WORLD >= (start - 1) * span) & (boxes[:, 0] + WORLD <= (end + 1) * span))
                jobs.append((inside, pool.submit(strip, shapes[inside], records[inside], zoom, (start, end))))
        for inside, job in jobs:
            found, seen = job.result()
            tiles.update(found)
            shown.update(inside[list(seen)].tolist())
    if len(rows) - len(shown) > MAX_LOST * len(rows):
        raise SourceError(f"{len(rows) - len(shown)} stands were lost while cutting the tiles")
    west, south, east, north = shapely.total_bounds(lonlat)
    out = io.BytesIO()
    writer = Writer(out)
    for ident in sorted(tiles):
        writer.write_tile(ident, tiles[ident])
    writer.finalize({"tile_type": TileType.MVT, "tile_compression": Compression.GZIP, "min_zoom": FIRST, "max_zoom": DETAIL,
                     "min_lon_e7": round(west * 1e7), "min_lat_e7": round(south * 1e7), "max_lon_e7": round(east * 1e7), "max_lat_e7": round(north * 1e7)},
                    {"name": "Montes plantados", "attribution": "Ministerio de Ganadería, Agricultura y Pesca",
                     "vector_layers": [{"id": "montes", "fields": {"tipo": "String", "especie": "String", "edad": "String", "ha": "Number"}}]})
    return out.getvalue()


def summary(rows, year):
    """Hectares by department and kind, and by species, as the official report gives them."""
    data = pandas.DataFrame([(KINDS[r[0]], r[1], r[2] or "", float(r[3]), r[5]) for r in rows], columns=["tipo", "especie", "edad", "ha", "departamento"])
    def by_kind(frame):
        sums = frame.groupby("tipo")["ha"].sum()
        return {name: round(float(sums.get(name, 0)), 1) for name in KINDS.values()}
    species = data.groupby(["tipo", "especie"], as_index=False)["ha"].sum().sort_values("ha", ascending=False)
    return {"anio": year, "archivo": f"/data/pais/{FILE}", "montes": len(data), "hectareas": round(float(data["ha"].sum()), 1), "tipos": by_kind(data),
            "departamentos": [{"id": place, "hectareas": round(float(data["ha"][data["departamento"] == place].sum()), 1), "montes": int((data["departamento"] == place).sum()),
                               "tipos": by_kind(data[data["departamento"] == place])} for place in DEPARTMENTS],
            "especies": [{"nombre": r.especie, "tipo": r.tipo, "hectareas": round(float(r.ha), 1)} for r in species.itertuples()]}


def build(db):
    """{name: content} of the forest files. Nothing before the first download of the map."""
    if not db.execute("SELECT count(*) FROM information_schema.tables WHERE table_name = 'planted_forests_stands'").fetchone()[0]:
        return {}
    rows = db.execute("SELECT kind, category, age, hectares, geometry, department, year FROM planted_forests_stands ORDER BY stand").fetchall()
    return {"montes.json": summary(rows, rows[0][6]), FILE: archive(rows)} if rows else {}
