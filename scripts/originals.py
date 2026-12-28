"""Share the official files with the data pipelines, so the map and the database read the same ones.

A file that the pipelines already saved in the store is read from there. Any other file is downloaded
by the script that needs it and saved too. Without a store (ATLAS_BUCKET or ATLAS_STORE), nothing is kept.
"""
import hashlib
import json
import os
import re
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipelines"))


def enabled():
    return bool(os.environ.get("ATLAS_BUCKET") or os.environ.get("ATLAS_STORE"))


def index(store):
    """Address -> last good file of every pipeline source. Read once per run."""
    from atlas_data import catalog
    from atlas_data.store import read_json, work_dir

    saved = work_dir() / "originals-index.json"
    if saved.exists():
        return json.loads(saved.read_text(encoding="utf-8"))
    names = [name for name, source in catalog.load().items() if source["fetch"]["type"] in ("ckan", "http")]
    with ThreadPoolExecutor(12) as pool:
        states = pool.map(lambda name: read_json(store, f"state/{name}.json", {}), names)
        files = {file["url"]: file for state in states for file in (state.get("files") or {}).values()
                 if not (file.get("extra") or {}).get("reduced_by")}
    saved.write_text(json.dumps(files), encoding="utf-8")
    return files


def restore(url, target):
    """Copy the file that the pipelines saved from this address. Returns whether there was one."""
    if not enabled():
        return False
    from atlas_data.fetch import File, materialize
    from atlas_data.store import open_store

    store = open_store()
    found = index(store).get(url)
    if not found:
        return False
    shutil.copyfile(materialize(store, File(**found)), target)
    return True


def keep(url, path):
    """Save an official file under its content, and note where it came from for the catalog of the edition."""
    if not enabled():
        return
    from atlas_data.fetch import digest, now
    from atlas_data.store import open_store, work_dir

    path = Path(path)
    sha = digest(path)
    # The cache names some files after their revision. The folder must not change with it.
    folder = re.sub(r"\.[0-9a-f]{8,}$|-[0-9a-f]{16}$", "", path.stem if path.suffix else path.name)
    key = f"raw/site/{folder}/{sha[:16]}{path.suffix}"
    store = open_store()
    if not store.exists(key):
        store.put(key, path)
    notes = work_dir() / "originals"
    notes.mkdir(parents=True, exist_ok=True)
    entry = {"file": folder, "url": url, "sha256": sha, "bytes": path.stat().st_size, "downloaded_at": now(), "original": key}
    (notes / f"{hashlib.sha256(url.encode()).hexdigest()[:20]}.json").write_text(json.dumps(entry), encoding="utf-8")


def keep_bytes(url, name, body):
    if not enabled():
        return
    from atlas_data.store import work_dir

    path = work_dir() / "scratch" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    keep(url, path)
    path.unlink()
