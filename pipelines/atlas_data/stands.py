"""Map tiles with the planted forests, stand by stand.

From far away a stand is smaller than a pixel. There, the stands of one kind that touch are joined, and only what can be seen stays.
"""
import gzip
import io
import math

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
JOINED, DETAIL = range(5, 11), 11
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


def cut(shapes, zoom):
    """(x, y) -> (positions, pieces) of the shapes, cut to each tile."""
    span, found = 2 * WORLD / 2 ** zoom, {}
    boxes = shapely.bounds(shapes)
    first = numpy.floor((boxes[:, [0, 3]] * [1, -1] + WORLD) / span - 8 / EXTENT).astype(int)
    last = numpy.floor((boxes[:, [2, 1]] * [1, -1] + WORLD) / span + 8 / EXTENT).astype(int)
    for i, ((x0, y0), (x1, y1)) in enumerate(zip(first, last)):
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                found.setdefault((x, y), []).append(i)
    margin = span / EXTENT * 8
    for (x, y), index in found.items():
        bounds = (-WORLD + x * span, WORLD - (y + 1) * span, -WORLD + (x + 1) * span, WORLD - y * span)
        yield (x, y), bounds, numpy.array(index), shapely.clip_by_rect(shapes[index], bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin)


def joined(shapes, pixel):
    """Stands of one kind seen from far away: gaps under half a pixel close, and specks under half a square pixel go."""
    parts, _ = polygons(numpy.array([shapely.union_all(shapely.buffer(shapes, pixel / 4, quad_segs=1, join_style="mitre"))]))
    whole = shapely.simplify(shapely.buffer(parts, -pixel / 4, quad_segs=1, join_style="mitre"), pixel / 4)
    parts, _ = polygons(whole)
    return parts[shapely.area(parts) > pixel ** 2 / 2]


def archive(rows):
    """The tiles of the stands: rows of (kind, category, age, hectares, wkb). Returns the bytes of the file."""
    kinds = numpy.array([KINDS[r[0]] for r in rows])
    shapes = shapely.make_valid(shapely.transform(shapely.from_wkb([bytes(r[4]) for r in rows]), mercator))
    records = [{"tipo": kind, "ha": round(float(r[3]), 1), "especie": r[1], **({"edad": r[2]} if r[2] else {})} for kind, r in zip(kinds, rows)]
    tiles, shown = {}, numpy.zeros(len(rows), bool)

    def put(zoom, place, bounds, features):
        if features:
            body = mapbox_vector_tile.encode({"name": "montes", "features": features}, default_options={"quantize_bounds": bounds, "extents": EXTENT})
            tiles[zxy_to_tileid(zoom, *place)] = gzip.compress(body, mtime=0)

    for place, bounds, index, pieces in cut(shapes, DETAIL):
        features = []
        parts, owner = polygons(pieces)
        for i in numpy.unique(owner):
            features.append({"geometry": shapely.MultiPolygon(list(parts[owner == i])), "properties": records[index[i]]})
            shown[index[i]] = True
        put(DETAIL, place, bounds, features)
    if (~shown).sum() > MAX_LOST * len(rows):
        raise SourceError(f"{(~shown).sum()} stands were lost while cutting the tiles")
    for zoom in JOINED:
        pixel = 2 * WORLD / 2 ** zoom / 512
        far = {name: joined(shapes[kinds == name], pixel) for name in KINDS.values() if (kinds == name).any()}
        names = numpy.concatenate([[name] * len(parts) for name, parts in far.items()])
        for place, bounds, index, pieces in cut(numpy.concatenate(list(far.values())), zoom):
            parts, owner = polygons(pieces)
            there = names[index][owner]
            put(zoom, place, bounds, [{"geometry": shapely.MultiPolygon(list(parts[there == name])), "properties": {"tipo": name}} for name in KINDS.values() if (there == name).any()])
    west, south, east, north = shapely.total_bounds(shapely.from_wkb([bytes(r[4]) for r in rows]))
    out = io.BytesIO()
    writer = Writer(out)
    for ident in sorted(tiles):
        writer.write_tile(ident, tiles[ident])
    writer.finalize({"tile_type": TileType.MVT, "tile_compression": Compression.GZIP, "min_zoom": JOINED[0], "max_zoom": DETAIL,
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
