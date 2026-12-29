"""Publish an edition of the site: every file that the map reads, and a database that also holds what the map shows.

Files are named after their content and never change. `site/latest.json` lists the files of the current edition and
moves last, so the site never mixes a half-uploaded edition with the previous one. Going back is copying an older
`site/editions/<edition>.json` over it.
"""
import gzip
import hashlib
import json
import os
import secrets
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb

from .fetch import SourceError, digest, now
from .store import ROOT, read_json, work_dir, write_json
from .tables import add_site_tables

DATA = ROOT / "public/data"
SITE = (os.environ.get("ATLAS_SITE") or "https://atlas-uruguay.vercel.app").rstrip("/")
LATEST = "site/latest.json"
NOTICE = "site/notice.json"
PACKED = {".json", ".geojson"}
# The parcels of the whole country have their own editions in `catastro/`.
APART = {"catastro"}
# An edition without these would break the site.
NEEDED = ("atlas.json", "action.json", "catalog.json", "facts.json", "graph.json", "profiles.json", "neighborhoods.geojson",
          "urban.json", "stm/index.json", "pais/mapa.json", "pais/zonas.json", "pais/omnibus.json", "pais/accion.json", "pais/padrones.json")


def site_files(root):
    root = Path(root)
    return {path.relative_to(root).as_posix(): path for path in sorted(root.rglob("*"))
            if path.is_file() and path.relative_to(root).parts[0] not in APART and not path.name.startswith(".") and path.suffix in (*PACKED, ".pmtiles")}


def put_file(store, name, path):
    body = path.read_bytes()
    sha = hashlib.sha256(body).hexdigest()
    packed = path.suffix in PACKED
    key = f"site/files/{sha[:32]}{path.suffix}{'.gz' if packed else ''}"
    if not store.exists(key):
        small = work_dir() / "edition" / (sha[:32] + path.suffix)
        small.parent.mkdir(parents=True, exist_ok=True)
        # Without a time inside, the same content always gives the same bytes.
        small.write_bytes(gzip.compress(body, 9, mtime=0) if packed else body)
        store.put(key, small)
        small.unlink()
    return name, {"key": key, "sha256": sha, "bytes": len(body)}


def review(files, previous):
    """Stop an edition that lost files."""
    missing = [name for name in NEEDED if name not in files]
    if missing:
        raise SourceError("The edition was not published. Missing: " + ", ".join(missing))
    if previous and len(files) < 0.9 * len(previous["files"]):
        raise SourceError(f"The edition was not published: {len(files)} files, and the last one had {len(previous['files'])}")


def protect(db):
    """Remove what anyone could use to find a person. The database of the edition answers public queries."""
    if db.execute("SELECT 1 FROM duckdb_tables() WHERE table_name = 'operations_center_requests_requests'").fetchone():
        # Reports about people who sleep in the street keep their neighborhood, never the point.
        db.execute("UPDATE operations_center_requests_requests SET lon = NULL, lat = NULL WHERE strip_accents(lower(kind)) LIKE '%situacion de calle%'")


def publish(store, root=DATA):
    release = read_json(store, "latest.json")
    if not release:
        raise SourceError("There is no release yet. Run the pipelines first.")
    files, previous = site_files(root), read_json(store, LATEST)
    review(files, previous)
    # The map and the database must come from the same release. When the national map could not be updated, both keep the last one.
    built = json.loads(files["pais/mapa.json"].read_text(encoding="utf-8")).get("release")
    if built != release["version"]:
        if not previous or previous["release"] != built:
            raise SourceError(f"The national map comes from release {built} and the database from {release['version']}")
        release = {"version": built, "database": previous["release_database"]}
    path = work_dir() / "edition.duckdb"
    path.unlink(missing_ok=True)
    store.get(release["database"], path)
    notes = [json.loads(p.read_text(encoding="utf-8")) for p in sorted((work_dir() / "originals").glob("*.json"))]
    db = duckdb.connect(str(path))
    try:
        protect(db)
        tables = add_site_tables(db, Path(root), notes)
        db.execute("CHECKPOINT")
    finally:
        db.close()
    with ThreadPoolExecutor(8) as pool:
        entries = dict(pool.map(lambda item: put_file(store, *item), files.items()))
    published = now()
    mark = hashlib.sha256(json.dumps([release["version"], {k: v["sha256"] for k, v in entries.items()}]).encode()).hexdigest()[:12]
    edition = f"{published[:10]}-{mark}"
    key = f"site/databases/{edition}.duckdb"
    store.put(key, path)
    entry = {"edition": edition, "published_at": published, "release": release["version"], "release_database": release["database"], "database": key, "database_bytes": path.stat().st_size,
             "database_sha256": digest(path), "files": entries}
    write_json(store, f"site/editions/{edition}.json", entry)
    write_json(store, LATEST, entry)
    return entry, tables


def pull(store, root=DATA):
    """Bring the published files to the working folder. The builders compare with them and keep the history of the cases."""
    entry = read_json(store, LATEST)
    if not entry:
        return None

    def bring(item):
        name, file = item
        target = Path(root) / name
        if target.exists() and digest(target) == file["sha256"]:
            return
        temporary = work_dir() / "pull" / file["sha256"]
        store.get(file["key"], temporary)
        body = temporary.read_bytes()
        temporary.unlink()
        if file["key"].endswith(".gz"):
            body = gzip.decompress(body)
        if hashlib.sha256(body).hexdigest() != file["sha256"]:
            raise SourceError(f"The published {name} is damaged")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)

    with ThreadPoolExecutor(12) as pool:
        list(pool.map(bring, entry["files"].items()))
    return entry


def announce(store, site=SITE):
    """Ask the site to renew what it has cached. Its servers can take a minute to see the new edition, so wait before calling.

    The site has its own key, which can only read the bucket. A new code each time, whose hash is in the bucket, proves that the call comes from here.
    """
    entry = read_json(store, LATEST)
    if not entry:
        raise SourceError("Nothing is published yet")
    code = secrets.token_hex(32)
    write_json(store, NOTICE, {"edition": entry["edition"], "sha256": hashlib.sha256(code.encode()).hexdigest()})
    request = urllib.request.Request(f"{site}/api/edicion", data=code.encode(), method="POST",
                                     headers={"Content-Type": "text/plain", "User-Agent": "atlas-pipelines"})
    with urllib.request.urlopen(request, timeout=60) as answer:
        return json.load(answer)["edicion"]
