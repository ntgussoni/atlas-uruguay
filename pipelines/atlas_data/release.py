"""Join every current table into one DuckDB file, check it, and publish it as the latest release."""
import hashlib
import json
from pathlib import Path

import duckdb
import numpy
import pandas
import shapely

from .fetch import SourceError, digest, now
from .store import read_json, work_dir, write_json

SHARED = {
    "places": "source VARCHAR, place_type VARCHAR, place_id VARCHAR, name VARCHAR, department VARCHAR, parent_id VARCHAR, lon DOUBLE, lat DOUBLE, geometry BLOB",
    "features": "source VARCHAR, kind VARCHAR, id VARCHAR, name VARCHAR, address VARCHAR, locality VARCHAR, stated_department VARCHAR, lon DOUBLE, lat DOUBLE, geometry BLOB, properties JSON",
    "indicators": "source VARCHAR, indicator VARCHAR, label VARCHAR, unit VARCHAR, parent VARCHAR, description VARCHAR",
    "observations": "source VARCHAR, indicator VARCHAR, place_type VARCHAR, place_id VARCHAR, period VARCHAR, value DOUBLE",
}
# Boundaries that every feature is assigned to. The first match wins, in id order.
AREAS = ("department", "police_precinct", "neighborhood", "municipality", "census_segment")
# About 500 m: piers, bridges and bus stops on the shore fall just outside the simplified coastline.
COAST = 0.005


def names(text):
    return [part.split()[0] for part in text.split(", ")]


def local(store, entry):
    path = work_dir() / "tables" / entry["key"].replace("/", "_")
    if not path.exists():
        store.get(entry["key"], path)
    return path


def assign(lon, lat, geometries, idents, reach=0):
    """Identifier of the area that covers each point, or of the nearest one within `reach` degrees, or None."""
    result = numpy.full(len(lon), None, dtype=object)
    usable = numpy.flatnonzero(~(numpy.isnan(lon) | numpy.isnan(lat)))
    if not len(usable) or not len(geometries):
        return result
    tree = shapely.STRtree(geometries)
    points, areas = tree.query(shapely.points(lon[usable], lat[usable]), predicate="covered_by")
    best = numpy.full(len(usable), len(geometries))
    numpy.minimum.at(best, points, areas)
    lost = numpy.flatnonzero(best == len(geometries))
    if reach and len(lost):
        near, areas = tree.query_nearest(shapely.points(lon[usable[lost]], lat[usable[lost]]), max_distance=reach, all_matches=False)
        best[lost[near]] = areas
    found = best < len(geometries)
    result[usable[found]] = numpy.asarray(idents, dtype=object)[best[found]]
    return result


def build(store, sources, states, path):
    """Write the DuckDB file. `states` holds the last good version of each source."""
    path.unlink(missing_ok=True)
    db = duckdb.connect(str(path))
    db.execute("SET memory_limit='6GB'; SET preserve_insertion_order=false")
    for name, columns in SHARED.items():
        db.execute(f"CREATE TABLE {name} ({columns})")
    db.execute("CREATE TABLE sources (id VARCHAR PRIMARY KEY, title VARCHAR, publisher VARCHAR, theme VARCHAR, description VARCHAR, url VARCHAR, "
               "license VARCHAR, coverage VARCHAR, place VARCHAR, cadence VARCHAR, limits VARCHAR, status VARCHAR, checked_at VARCHAR, "
               "changed_at VARCHAR, latest_period VARCHAR, version VARCHAR)")
    db.execute("CREATE TABLE source_files (source VARCHAR, file VARCHAR, url VARCHAR, sha256 VARCHAR, bytes BIGINT, downloaded_at VARCHAR, original VARCHAR)")
    db.execute("CREATE TABLE source_tables (source VARCHAR, name VARCHAR, relation VARCHAR, description VARCHAR, rows BIGINT, parquet VARCHAR, columns JSON)")
    for ident, source in sources.items():
        state = states.get(ident) or {}
        tables = state.get("tables") or {}
        periods = [t["latest"] for t in tables.values() if t.get("latest")]
        status = "link" if source["fetch"]["type"] == "link" else state.get("status", "pending")
        db.execute(f"INSERT INTO sources VALUES ({', '.join('?' * 16)})", [
            ident, source["title"], source["publisher"], source["theme"], source["description"].strip(), source["url"], source["license"],
            source["coverage"], source["place"], source.get("cadence"), source.get("limits"), status, state.get("checked_at"),
            state.get("changed_at"), max(periods, default=None), state.get("fingerprint")])
        for slot, file in (state.get("files") or {}).items():
            db.execute("INSERT INTO source_files VALUES (?, ?, ?, ?, ?, ?, ?)",
                       [ident, slot, file["url"], file["sha256"], file["size"], file["fetched_at"], file["raw"]])
        for name, entry in tables.items():
            rules = source["checks"].get(name) or {}
            relation = None
            if name in SHARED:
                relation = name
                wanted = names(SHARED[name])[1:]
                picked = ", ".join(c if c in entry["columns"] else f"NULL AS {c}" for c in wanted)
                # Two sources can describe the same place, such as a weather station. The first one is kept.
                fresh = "WHERE NOT EXISTS (SELECT 1 FROM places p WHERE p.place_type = t.place_type AND p.place_id = t.place_id AND p.name = t.name)" if name == "places" else ""
                db.execute(f"INSERT INTO {name} SELECT '{ident}', {picked} FROM '{local(store, entry)}' t {fresh}")
            elif rules.get("release", True):
                relation = f"{ident}_{name}".replace("-", "_")
                db.execute(f"CREATE TABLE {relation} AS SELECT * FROM '{local(store, entry)}'")
            db.execute("INSERT INTO source_tables VALUES (?, ?, ?, ?, ?, ?, ?)",
                       [ident, name, relation, rules.get("description"), entry["rows"], entry["key"], json.dumps(entry["columns"])])
    locate(db)
    verify(db)
    db.execute("CHECKPOINT")
    db.close()
    return path


def locate(db):
    """Add the department, precinct, neighborhood, municipality and census area of every feature."""
    points = db.execute("SELECT rowid AS row, lon, lat, stated_department FROM features").df()
    out = {"row": points["row"]}
    for area in AREAS:
        rows = db.execute("SELECT place_id, geometry FROM places WHERE place_type = ? AND geometry IS NOT NULL ORDER BY place_id", [area]).fetchall()
        shapes = shapely.from_wkb([bytes(row[1]) for row in rows]) if rows else []
        if len(shapes):
            shapely.prepare(shapes)
        out[area] = assign(points["lon"].to_numpy(float), points["lat"].to_numpy(float), shapes, [row[0] for row in rows], COAST if area == "department" else 0)
    places = pandas.DataFrame(out)
    # The coast and the borders leave some points just outside. The stated department fills those.
    places["department"] = places["department"].where(places["department"].notna(), points["stated_department"])
    for area in AREAS:
        places[area] = places[area].astype("string")
    db.complete()
    db.register("located", places)
    columns = ", ".join(f"l.{area}" for area in AREAS)
    db.execute(f"CREATE TABLE joined AS SELECT f.*, {columns} FROM features f JOIN located l ON f.rowid = l.row ORDER BY source, kind, id")
    db.execute("DROP TABLE features")
    db.execute("ALTER TABLE joined RENAME TO features")


def verify(db):
    """Rules that hold across sources."""
    problems = []
    for label, sql in {
        "observations without an indicator": "SELECT count(*) FROM observations o ANTI JOIN indicators i USING (source, indicator)",
        "observations in an unknown place": "SELECT count(*) FROM (SELECT DISTINCT place_type, place_id FROM observations WHERE place_type <> 'country') o ANTI JOIN places p USING (place_type, place_id)",
        "repeated observations": "SELECT count(*) FROM (SELECT 1 FROM observations GROUP BY source, indicator, place_type, place_id, period HAVING count(*) > 1)",
        "repeated features": "SELECT count(*) FROM (SELECT 1 FROM features GROUP BY source, kind, id HAVING count(*) > 1)",
        "repeated places": "SELECT count(*) FROM (SELECT 1 FROM places GROUP BY place_type, place_id HAVING count(*) > 1)",
    }.items():
        if count := db.execute(sql).fetchone()[0]:
            problems.append(f"{count} {label}")
    if problems:
        raise SourceError("The release was not published: " + "; ".join(problems))


def publish(store, sources, states):
    """Build a release when a source changed. `latest.json` moves only after the file is stored."""
    mark = hashlib.sha256(json.dumps({k: (states.get(k) or {}).get("fingerprint") for k in sorted(sources)}).encode())
    mark.update(Path(__file__).read_bytes())
    for source in sorted(Path(__file__).resolve().parents[1].glob("sources/*.yaml")):
        mark.update(source.read_bytes())
    version = mark.hexdigest()[:16]
    latest = read_json(store, "latest.json")
    if latest and latest["version"] == version and store.exists(latest["database"]):
        return latest, False
    path = build(store, sources, states, work_dir() / "atlas.duckdb")
    key = f"releases/{now()[:10]}-{version}/atlas.duckdb"
    store.put(key, path)
    entry = {"version": version, "built_at": now(), "database": key, "sha256": digest(path), "bytes": path.stat().st_size,
             "sources": {k: v["fingerprint"] for k, v in states.items() if v and v.get("fingerprint")}}
    write_json(store, key.replace("atlas.duckdb", "release.json"), entry)
    write_json(store, "latest.json", entry)
    return entry, True
