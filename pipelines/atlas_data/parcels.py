"""Map tiles and a search index with every urban and rural parcel of the country.

One pair of archives per department keeps each visit light. The browser reads only the tiles on screen.
"""
import gzip
import hashlib
import json
import math
import shutil
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import duckdb
import mapbox_vector_tile
import numpy
import shapely
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from pyproj import Transformer

from .fetch import SourceError
from .geo import DEPARTMENTS
from .names import spanish
from .release import local
from .store import ROOT, S3Store, read_json

OUT = ROOT / "public/data/catastro"
WORLD = 20037508.342789244
EXTENT = 4096
# One zoom each. The browser enlarges it when it goes closer.
ZOOMS = {"urbano": 14, "rural": 11}
SHARDS = 1000
MAX_DROP = 0.05
# A few outlines are lines without an area. They stay in the search.
MAX_LOST = 0.0005

SQL = {
    "urbano": """SELECT m.geometry, m.lon, m.lat, m.parcel, m.locality, coalesce(p.regime, replace(m.regime, 'PC', 'CO')), p.land_m2, p.built_m2, p.land_value, p.total_value, p.oldest_year, p.units
        FROM '{shapes}' m LEFT JOIN '{register}' p USING (department, locality, parcel) WHERE m.department = ? AND m.parcel IS NOT NULL ORDER BY m.locality, m.parcel, m.lon""",
    "rural": """SELECT m.geometry, m.lon, m.lat, m.parcel, m.section, m.hectares, p.total_value
        FROM '{shapes}' m LEFT JOIN '{register}' p USING (department, parcel) WHERE m.department = ? AND m.parcel IS NOT NULL ORDER BY m.parcel, m.lon"""}
# Short names, because every parcel repeats them.
FIELDS = {"urbano": ("padron", "loc", "reg", "terreno", "edificado", "vterreno", "vtotal", "anio", "unidades"), "rural": ("padron", "sec", "ha", "vtotal")}

# After the department, the locality and the point, each search entry lists these values.
VALUES = {"urbano": ("terreno", "edificado", "vterreno", "vtotal", "anio", "unidades"), "rural": ("ha", "vtotal")}


def clean(value):
    if value is None or value != value:
        return None
    if isinstance(value, str):
        return value
    return int(value) if float(value).is_integer() else round(float(value), 2)


def tile(department, kind, shapes, register, out):
    """Write one archive. Returns the number of parcels and the search rows."""
    rows = duckdb.connect().execute(SQL[kind].format(shapes=shapes, register=register), [department]).fetchall()
    zoom, span = ZOOMS[kind], 2 * WORLD / 2 ** ZOOMS[kind]
    project = Transformer.from_crs(4326, 3857, always_xy=True).transform
    geometry = shapely.from_wkb([bytes(r[0]) for r in rows])
    west, south, east, north = shapely.total_bounds(geometry)
    geometry = shapely.transform(geometry, project, interleaved=False)
    broken = ~shapely.is_valid(geometry)
    geometry[broken] = shapely.make_valid(geometry[broken])
    records = [{name: value for name, value in zip(FIELDS[kind], map(clean, row[3:])) if value is not None} for row in rows]
    boxes = shapely.bounds(geometry)
    tiles = {}
    first = numpy.floor((boxes[:, [0, 3]] * [1, -1] + WORLD) / span - 8 / EXTENT).astype(int)
    last = numpy.floor((boxes[:, [2, 1]] * [1, -1] + WORLD) / span + 8 / EXTENT).astype(int)
    for i, ((x0, y0), (x1, y1)) in enumerate(zip(first, last)):
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                tiles.setdefault((x, y), []).append(i)
    shown = numpy.zeros(len(rows), bool)
    path = Path(out) / f"{department.lower()}-{kind}.pmtiles"
    with path.open("wb") as file:
        writer = Writer(file)
        for ident, (x, y) in sorted((zxy_to_tileid(zoom, x, y), (x, y)) for x, y in tiles):
            bounds = (-WORLD + x * span, WORLD - (y + 1) * span, -WORLD + (x + 1) * span, WORLD - y * span)
            margin = span / EXTENT * 8
            index = numpy.array(tiles[x, y])
            parts = shapely.clip_by_rect(geometry[index], bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin)
            features = []
            for i, part in zip(index, parts):
                if part.is_empty or part.geom_type not in ("Polygon", "MultiPolygon"):
                    part = shapely.MultiPolygon([p for p in shapely.get_parts(part) if p.geom_type == "Polygon"])
                    if part.is_empty:
                        continue
                features.append({"geometry": part, "properties": records[i], "id": int(i) + 1})
                shown[i] = True
            if features:
                encoded = mapbox_vector_tile.encode({"name": kind, "features": features}, default_options={"quantize_bounds": bounds, "extents": EXTENT})
                writer.write_tile(ident, gzip.compress(encoded, mtime=0))
        writer.finalize({"tile_type": TileType.MVT, "tile_compression": Compression.GZIP, "min_zoom": zoom, "max_zoom": zoom,
                         "min_lon_e7": round(west * 1e7), "min_lat_e7": round(south * 1e7), "max_lon_e7": round(east * 1e7), "max_lat_e7": round(north * 1e7)},
                        {"name": f"Padrones de {DEPARTMENTS[department]}", "attribution": "Dirección Nacional de Catastro",
                         "vector_layers": [{"id": kind, "fields": {name: "Number" for name in FIELDS[kind]}}]})
    lost = int((~shown).sum())
    if lost > MAX_LOST * len(rows):
        raise SourceError(f"{lost} parcels of {department} were lost while cutting the tiles")
    search = [(int(row[3]), [row[4] if kind == "urbano" else 0, round(row[1], 5), round(row[2], 5), *(record.get(name) for name in VALUES[kind])]) for row, record in zip(rows, records)]
    matched = sum("vtotal" in record for record in records)
    return department, kind, len(rows), lost, matched, [round(float(v), 4) for v in (west, south, east, north)], search


def edition(shapes, register):
    """Name of the folder of the files. The same tables and the same code always give the same one."""
    code = b"".join((Path(__file__).with_name(name)).read_bytes() for name in ("parcels.py", "names.py"))
    return hashlib.sha256(json.dumps([shapes["tables"], register["tables"]], sort_keys=True).encode() + code).hexdigest()[:12]


def upload(store, folder, name, workers=16):
    """The manifest goes last, so a folder that has one is complete."""
    files = sorted(p for p in Path(folder).rglob("*") if p.is_file())
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(lambda path: store.put(f"catastro/{name}/{path.relative_to(folder)}", path), files))
    store.put(f"catastro/{name}/manifest.json", Path(folder).with_name("manifest.json"))


def publish(store, out=OUT, workers=4, index=ROOT / "public/data/pais/padrones.json"):
    shapes, register = (read_json(store, f"state/{name}.json", {}) for name in ("cadastre-map", "cadastre"))
    if not shapes.get("tables") or not register.get("tables"):
        raise SourceError("The cadastre has no data yet. Run cadastre-map and cadastre first.")
    name = edition(shapes, register)
    if isinstance(store, S3Store) and store.exists(f"catastro/{name}/manifest.json"):
        # Nothing changed since the last run, so the files that the site reads are already there.
        store.get(f"catastro/{name}/manifest.json", index)
        return json.loads(Path(index).read_text(encoding="utf-8"))
    paths = {"urbano": (local(store, shapes["tables"]["urban"]), local(store, register["tables"]["parcels"])),
             "rural": (local(store, shapes["tables"]["rural"]), local(store, register["tables"]["rural"]))}
    names = {}
    for table in (shapes["tables"]["places"], register["tables"]["places"]):
        names.update(duckdb.connect().execute(f"SELECT place_id, name FROM '{local(store, table)}' WHERE place_type = 'cadastral_locality' AND name IS NOT NULL").fetchall())
    new = Path(out).with_name("catastro.new")
    shutil.rmtree(new, ignore_errors=True)
    files = new / name
    (files / "buscar").mkdir(parents=True)
    departments, shards = {d: {} for d in DEPARTMENTS}, [{} for _ in range(SHARDS)]
    with ProcessPoolExecutor(workers) as pool:
        # The largest first, so no process ends alone with Montevideo.
        jobs = [pool.submit(tile, d, kind, *paths[kind], files) for kind in ZOOMS for d in sorted(DEPARTMENTS, key=lambda d: d not in ("MO", "CA", "MA"))]
        for job in jobs:
            department, kind, count, lost, matched, bounds, search = job.result()
            departments[department][kind] = {"padrones": count, "sinDibujo": lost, "conRegistro": matched, "limites": bounds, "archivo": f"{department.lower()}-{kind}.pmtiles"}
            for parcel, entry in search:
                while entry[-1] is None:
                    entry.pop()
                shards[parcel % SHARDS].setdefault(parcel, []).append([department, *entry])
    for i, shard in enumerate(shards):
        (files / "buscar" / f"{i}.json").write_text(json.dumps(shard, separators=(",", ":")), encoding="utf-8")
    localities = {}
    for ident, title in sorted(names.items()):
        department, _, code = ident.partition("-")
        localities.setdefault(department, {})[code] = spanish(title.title())
    total = sum(entry[kind]["padrones"] for entry in departments.values() for kind in ZOOMS)
    manifest = {"version": 2, "edicion": name, "actualizado": register["changed_at"], "mapaActualizado": shapes["changed_at"], "periodo": register["tables"]["observations"].get("latest"),
                "total": total, "zoom": ZOOMS, "valores": VALUES, "departamentos": departments, "localidades": localities,
                "fuente": "https://catalogodatos.gub.uy/dataset/direccion-nacional-de-catastro-padrones-urbanos-y-rurales",
                "mapa": "https://catalogodatos.gub.uy/dataset/direccion-nacional-de-catastro-shapes-del-parcelario-rural-y-urbano",
                "licencia": "Licencia de DAG de Uruguay", "organismo": "Dirección Nacional de Catastro"}
    (new / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    old = Path(index)
    if old.exists() and total < (1 - MAX_DROP) * json.loads(old.read_text(encoding="utf-8"))["total"]:
        shutil.rmtree(new)
        raise SourceError(f"The parcels were not updated: only {total} arrived")
    if isinstance(store, S3Store):
        upload(store, files, name)
    shutil.rmtree(out, ignore_errors=True)
    new.rename(out)
    # The parcel files are too many for the repository. This copy of their index tells the site which edition to read.
    shutil.copyfile(Path(out) / "manifest.json", index)
    return manifest
