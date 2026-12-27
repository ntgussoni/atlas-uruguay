"""Find the current files of a source, download the ones that changed and keep every original."""
import hashlib
import json
import os
import re
import shutil
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import zstandard

from .store import work_dir

AGENT = {"User-Agent": "Atlas-Uruguay/1.0"}
CHUNK = 4 * 1024 * 1024
TEXT = {".csv", ".json", ".geojson", ".kml", ".xml", ".txt", ".tif"}
# Hosts that reject parallel requests get one at a time.
LIMITS = {"datos.ose.com.uy": 1, "sit.mvot.gub.uy": 2}
_gates, _lock = {}, threading.Lock()


class SourceError(RuntimeError):
    """The official source failed, or no longer looks as declared."""


@dataclass
class File:
    """One official file. `key` groups it; `sha256` identifies the content."""
    key: str
    name: str
    url: str
    ext: str
    version: str = ""
    part: str = ""
    sha256: str = ""
    size: int = 0
    raw: str = ""
    fetched_at: str = ""
    extra: dict = field(default_factory=dict)

    @property
    def slot(self):
        return f"{self.key}/{self.part}" if self.part else self.key

    @property
    def path(self):
        return work_dir() / "raw" / f"{self.sha256}{self.ext}"


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def gate(url):
    host = urllib.parse.urlparse(url).hostname or ""
    with _lock:
        return _gates.setdefault(host, threading.Semaphore(LIMITS.get(host, 6)))


def request(url, headers=None, timeout=120, attempts=4):
    """Open a URL, waiting between retries. The caller closes the response."""
    for attempt in range(attempts):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={**AGENT, **(headers or {})}), timeout=timeout)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == attempts - 1:
                raise SourceError(f"HTTP {error.code} at {url}") from error
            wait = int(error.headers.get("Retry-After") or 0) if (error.headers.get("Retry-After") or "").isdigit() else 0
            time.sleep(min(60, max(wait, 3 * 2 ** attempt)))
        except (OSError, TimeoutError) as error:
            if attempt == attempts - 1:
                raise SourceError(f"No response from {url}: {error}") from error
            time.sleep(2 ** attempt)


def get_json(url):
    for attempt in range(3):
        with gate(url), request(url) as response:
            body = response.read()
        try:
            data = json.loads(body)
        except ValueError as error:
            raise SourceError(f"Expected JSON from {url}") from error
        # ArcGIS reports failures inside a normal response.
        if isinstance(data, dict) and isinstance(data.get("error"), dict) and "code" in data["error"]:
            if attempt == 2:
                raise SourceError(f"{url}: {data['error'].get('message')}")
            time.sleep(3 * (attempt + 1))
            continue
        return data


def download(url, target):
    """Save a URL to a file, in ranges when the server supports them."""
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".part")
    with gate(url), request(url, {"Range": "bytes=0-0"}) as probe:
        match = re.fullmatch(r"bytes 0-0/(\d+)", probe.headers.get("Content-Range") or "")
        tag = probe.headers.get("ETag") or probe.headers.get("Last-Modified")
        if probe.status == 200:
            with temporary.open("wb") as out:
                shutil.copyfileobj(probe, out)
            expected = probe.headers.get("Content-Length")
            if expected and not probe.headers.get("Content-Encoding") and int(expected) != temporary.stat().st_size:
                raise SourceError(f"Incomplete download of {url}")
            os.replace(temporary, target)
            return
    if not match:
        raise SourceError(f"Invalid range response from {url}")
    total = int(match[1])
    with temporary.open("wb") as out:
        out.truncate(total)

    def part(start):
        end = min(start + CHUNK, total) - 1
        for attempt in range(5):
            try:
                with gate(url), request(url, {"Range": f"bytes={start}-{end}"}, timeout=90) as response:
                    current = response.headers.get("ETag") or response.headers.get("Last-Modified")
                    if response.status != 206 or (tag and current != tag):
                        raise SourceError(f"{url} changed during the download")
                    data = response.read()
                if len(data) != end - start + 1:
                    raise OSError("Incomplete range")
                with temporary.open("r+b") as out:
                    out.seek(start)
                    out.write(data)
                return
            except (OSError, TimeoutError):
                if attempt == 4:
                    raise SourceError(f"Incomplete download of {url}") from None
                time.sleep(2 ** attempt)

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(part, range(0, total, CHUNK)))
    os.replace(temporary, target)


def digest(path):
    value = hashlib.sha256()
    with open(path, "rb") as stream:
        while block := stream.read(1 << 20):
            value.update(block)
    return value.hexdigest()


# --- Discovery -------------------------------------------------------------

def extension(resource):
    path = urllib.parse.urlparse(resource["url"]).path
    suffix = Path(path).suffix.lower()
    if suffix in (".csv", ".zip", ".rar", ".kml", ".kmz", ".geojson", ".json", ".gpkg", ".xlsx", ".xls", ".tif", ".tiff", ".txt"):
        return suffix
    kind = resource.get("format", "").lower()
    if "outputformat=" in resource["url"].lower() and "shape" in resource["url"].lower():
        return ".zip"
    return {"csv": ".csv", "shp": ".zip", "zip": ".zip", "csv zip": ".zip", "kml": ".kml", "geojson": ".geojson",
            "json": ".json", "xlsx": ".xlsx", "xls": ".xls"}.get(kind, ".bin")


def ckan_files(fetch):
    base = fetch.get("api", "https://catalogodatos.gub.uy/api/3/action/package_show?id=")
    package = get_json(base + urllib.parse.quote(fetch["dataset"]))["result"]
    files = []
    for rule in fetch["resources"]:
        found = [resource for resource in package["resources"]
                 if re.search(rule.get("name", ""), resource["name"], re.I)
                 and (not rule.get("not") or not re.search(rule["not"], resource["name"], re.I))
                 and re.fullmatch(rule.get("format", ".*"), (resource.get("format") or "").strip(), re.I)
                 and re.search(rule.get("file", ""), resource["url"], re.I)]
        if not found:
            if rule.get("optional"):
                continue
            raise SourceError(f"{fetch['dataset']}: no resource matches {rule['key']}")
        if rule.get("latest"):
            found = sorted(found, key=lambda r: release_date(r["name"]) or (r.get("last_modified") or r.get("created") or ""))[-rule["latest"]:]
        elif not rule.get("many") and len(found) > 1:
            raise SourceError(f"{fetch['dataset']}: {len(found)} resources match {rule['key']}, expected one")
        multiple = rule.get("many") or (rule.get("latest") or 1) > 1
        for resource in found:
            files.append(File(
                key=rule["key"], name=resource["name"].strip(), url=resource["url"], ext=extension(resource),
                part=resource["id"][:8] if multiple else "",
                version="|".join(str(resource.get(k) or "") for k in ("id", "last_modified", "size", "hash", "url")),
                extra={"last_modified": resource.get("last_modified") or resource.get("created")}))
    return files


MONTHS = {name: number for number, name in enumerate(
    ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"), 1)}


def release_date(name):
    """Year and month in a resource name, so a late upload does not look like the newest release."""
    text = name.lower().replace("septiembre", "setiembre")
    if match := re.search(r"\b(\d{1,2})[/-](20\d\d)\b", text):
        return f"{match[2]}-{int(match[1]):02}"
    if match := re.search(rf"({'|'.join(MONTHS)})\D{{0,6}}(20\d\d)", text):
        return f"{match[2]}-{MONTHS[match[1]]:02}"
    if match := re.search(r"\b(20\d\d)\b", text):
        return match[1]
    return None


def arcgis_file(rule, base):
    """Every record of a map server layer, in a stable order."""
    layer = f"{base.rstrip('/')}/{rule['layer']}"
    meta = get_json(layer + "?f=json")
    oid = next((f["name"] for f in meta.get("fields") or [] if f["type"] == "esriFieldTypeOID"), "OBJECTID")
    where = rule.get("where", "1=1")
    count = get_json(f"{layer}/query?" + urllib.parse.urlencode({"where": where, "returnCountOnly": "true", "f": "json"}))["count"]
    ids = get_json(f"{layer}/query?" + urllib.parse.urlencode({"where": where, "returnIdsOnly": "true", "f": "json"}))
    ids = sorted(ids.get("objectIds") or [])
    if len(ids) != count or not ids:
        raise SourceError(f"{layer}: {len(ids)} identifiers for {count} records")
    size = min(meta.get("maxRecordCount") or 1000, rule.get("page", 1000))

    def page(start):
        block = ids[start:start + size]
        query = urllib.parse.urlencode({
            "where": f"({where}) AND {oid}>={block[0]} AND {oid}<={block[-1]}", "outFields": "*", "outSR": 4326,
            "f": "geojson", "resultRecordCount": size, "orderByFields": oid})
        rows = get_json(f"{layer}/query?{query}")["features"]
        if len(rows) != len(block):
            raise SourceError(f"{layer}: a page returned {len(rows)} of {len(block)} records")
        return rows

    with ThreadPoolExecutor(2) as pool:
        rows = [row for block in pool.map(page, range(0, len(ids), size)) for row in block]
    return {"type": "FeatureCollection", "name": meta.get("name"), "features": rows}


def wfs_file(rule, base):
    query = urllib.parse.urlencode({"service": "WFS", "version": "1.0.0", "request": "GetFeature", "typeName": rule["layer"],
                                    "outputFormat": rule.get("output", "application/json"), "srsName": "EPSG:4326"})
    data = get_json(f"{base}{'&' if '?' in base else '?'}{query}")
    if not data.get("features"):
        raise SourceError(f"{rule['layer']}: the map service returned no records")
    # Some servers stamp each answer. Without this the same data would look new every week.
    data.pop("timeStamp", None)
    data["features"].sort(key=lambda row: json.dumps(row.get("id") or row["properties"], sort_keys=True, default=str))
    return data


# --- Archive ---------------------------------------------------------------

def archive(store, source, file, path):
    """Name the original after its content and keep it. Returns the updated file."""
    file.sha256, file.size, file.fetched_at = digest(path), Path(path).stat().st_size, now()
    if file.size == 0:
        raise SourceError(f"{file.url} is empty")
    packed = file.ext in TEXT
    file.raw = f"raw/{source}/{file.key}/{file.sha256[:16]}{file.ext}{'.zst' if packed else ''}"
    file.path.parent.mkdir(parents=True, exist_ok=True)
    if Path(path) != file.path:
        os.replace(path, file.path)
    if not store.exists(file.raw):
        if packed:
            small = file.path.with_name(file.path.name + ".zst")
            with file.path.open("rb") as src, small.open("wb") as out:
                zstandard.ZstdCompressor(level=6, threads=-1).copy_stream(src, out)
            store.put(file.raw, small)
            small.unlink()
        else:
            store.put(file.raw, file.path)
    return file


def materialize(store, file):
    """Bring an archived original back to the working folder and confirm it is intact."""
    if file.path.exists():
        return file.path
    packed = file.raw.endswith(".zst")
    target = file.path.with_name(file.path.name + (".zst" if packed else ".tmp"))
    store.get(file.raw, target)
    if packed:
        temporary = file.path.with_name(file.path.name + ".tmp")
        with target.open("rb") as src, temporary.open("wb") as out:
            zstandard.ZstdDecompressor().copy_stream(src, out)
        target.unlink()
        target = temporary
    if digest(target) != file.sha256:
        target.unlink()
        raise SourceError(f"The saved original {file.raw} is damaged")
    os.replace(target, file.path)
    return file.path


def update(store, source, previous, offline=False):
    """Current files of a source. Downloads only what changed since `previous` (slot -> file)."""
    old = {slot: File(**data) for slot, data in (previous or {}).items()}
    if offline:
        if not old:
            raise SourceError("There are no saved originals yet")
        return list(old.values())
    fetch, ident = source["fetch"], source["id"]
    kind = fetch["type"]
    if kind == "derived":
        return []
    result = []
    scratch = work_dir() / "scratch" / ident
    scratch.mkdir(parents=True, exist_ok=True)
    if kind in ("arcgis", "wfs"):
        for rule in fetch["layers"]:
            base = rule.get("service", fetch.get("service"))
            data = (arcgis_file if kind == "arcgis" else wfs_file)(rule, base)
            path = scratch / f"{rule['key']}.geojson"
            path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            url = f"{base.rstrip('/')}/{rule['layer']}" if kind == "arcgis" else base
            result.append(settle(store, ident, File(rule["key"], str(data.get("name") or rule["layer"]), url, ".geojson"), path, old))
        return result
    if kind == "ckan":
        files = ckan_files(fetch)
    else:
        files = [File(r["key"], r.get("name", r["key"]), r["url"], r.get("ext") or extension({"url": r["url"]})) for r in fetch["files"]]
    for file in files:
        before = old.get(file.slot)
        if before and file.version and before.version == file.version and store.exists(before.raw):
            result.append(before)
            continue
        path = scratch / f"{file.slot.replace('/', '_')}{file.ext}"
        with_retry(file.url, path)
        result.append(settle(store, ident, file, path, old))
    return result


def with_retry(url, path):
    for attempt in range(2):
        try:
            return download(url, path)
        except SourceError as error:
            if attempt or "changed during" not in str(error):
                raise


def settle(store, ident, file, path, old):
    file = archive(store, ident, file, path)
    before = old.get(file.slot)
    if before and before.sha256 == file.sha256:
        # Checked again, same content: keep the first download date.
        file.fetched_at = before.fetched_at
    return file


def dump(files):
    return {file.slot: asdict(file) for file in files}
