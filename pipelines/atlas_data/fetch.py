"""Find the current files of a source, download the ones that changed and keep every original."""
import hashlib
import html
import http.client
import importlib
import json
import os
import re
import shutil
import ssl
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

from .store import read_json, work_dir, write_json

AGENT = {"User-Agent": "Atlas-Uruguay/1.0"}
CHUNK = 4 * 1024 * 1024
TEXT = {".csv", ".json", ".geojson", ".kml", ".xml", ".txt", ".tif"}
# Hosts that reject parallel requests get one at a time.
LIMITS = {"datos.ose.com.uy": 1, "sit.mvot.gub.uy": 2}
_gates, _lock = {}, threading.Lock()
# Servers that forget to send their intermediate certificate. Adding it keeps the verification complete.
CERTIFICATES = {"www.rivera.gub.uy": Path(__file__).resolve().parent / "certs" / "rivera-intermediate.pem"}
BROKEN = (OSError, TimeoutError, http.client.HTTPException)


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


def trust(url):
    extra = CERTIFICATES.get(urllib.parse.urlparse(url).hostname)
    if not extra:
        return None
    context = ssl.create_default_context()
    context.load_verify_locations(extra)
    return context


def request(url, headers=None, timeout=120, attempts=4):
    """Open a URL, waiting between retries. The caller closes the response."""
    for attempt in range(attempts):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={**AGENT, **(headers or {})}), timeout=timeout, context=trust(url))
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == attempts - 1:
                raise SourceError(f"HTTP {error.code} at {url}") from error
            wait = int(error.headers.get("Retry-After") or 0) if (error.headers.get("Retry-After") or "").isdigit() else 0
            time.sleep(min(60, max(wait, 3 * 2 ** attempt)))
        except BROKEN as error:
            if attempt == attempts - 1:
                raise SourceError(f"No response from {url}: {error}") from error
            time.sleep(2 ** attempt)


def get_json(url):
    for attempt in range(3):
        try:
            with gate(url), request(url) as response:
                body = response.read()
        except BROKEN as error:
            if attempt == 2:
                raise SourceError(f"Incomplete answer from {url}: {error}") from error
            time.sleep(3 * (attempt + 1))
            continue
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
            except BROKEN:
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
    packages, files = {}, []
    for rule in fetch["resources"]:
        # A source can join files of two datasets.
        dataset = rule.get("dataset", fetch["dataset"])
        if dataset not in packages:
            packages[dataset] = get_json(base + urllib.parse.quote(dataset))["result"]
        package = packages[dataset]
        found = [resource for resource in package["resources"]
                 if re.search(rule.get("name", ""), resource["name"], re.I)
                 and (not rule.get("not") or not re.search(rule["not"], resource["name"], re.I))
                 and re.fullmatch(rule.get("format", ".*"), (resource.get("format") or "").strip(), re.I)
                 and re.search(rule.get("file", ""), resource["url"], re.I)]
        if not found:
            if rule.get("optional"):
                continue
            raise SourceError(f"{dataset}: no resource matches {rule['key']}")
        if rule.get("latest"):
            found = sorted(found, key=lambda r: release_date(r["name"]) or (r.get("last_modified") or r.get("created") or ""))[-rule["latest"]:]
        elif not rule.get("many") and len(found) > 1:
            raise SourceError(f"{dataset}: {len(found)} resources match {rule['key']}, expected one")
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


def polygon(rings):
    """GeoJSON coordinates from ArcGIS rings: clockwise ones are outlines and the others are holes."""
    area = lambda ring: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))

    def contains(ring, point):
        x, y, inside = *point[:2], False
        for (x1, y1), (x2, y2) in zip((p[:2] for p in ring), (p[:2] for p in ring[1:])):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
        return inside

    parts = [[ring] for ring in rings if area(ring) <= 0]
    for ring in rings:
        if area(ring) > 0:
            owner = next((part for part in parts if contains(part[0], ring[0])), None)
            owner.append(ring) if owner else parts.append([ring])
    return {"type": "MultiPolygon", "coordinates": parts} if parts else None


def identified(base, layer, oid, rows):
    """Add the shapes that some layers leave out of their queries but show when a map is clicked."""
    known = {row["properties"][oid]: row for row in rows}
    ids, everywhere = sorted(known), "-59,-36,-52,-29"

    def block(start):
        part = ids[start:start + 250]
        query = urllib.parse.urlencode({
            "geometry": everywhere, "geometryType": "esriGeometryEnvelope", "sr": 4326, "layers": f"all:{layer}", "tolerance": 0, "mapExtent": everywhere, "imageDisplay": "800,800,96",
            "layerDefs": f"{layer}:{oid}>={part[0]} AND {oid}<={part[-1]}", "returnGeometry": "true", "returnFieldName": "true", "returnUnformattedValues": "true", "f": "json"})
        return get_json(f"{base.rstrip('/')}/identify?{query}")["results"]

    with ThreadPoolExecutor(2) as pool:
        for found in pool.map(block, range(0, len(ids), 250)):
            for row in found:
                shape = row["geometry"]
                if row["geometryType"] not in ("esriGeometryPolygon", "esriGeometryPoint"):
                    raise SourceError(f"{base}/{layer}: shapes of type {row['geometryType']} are not supported here")
                known[int(row["attributes"][oid])]["geometry"] = polygon(shape["rings"]) if "rings" in shape else {"type": "Point", "coordinates": [shape["x"], shape["y"]]}
    without = sum(not row.get("geometry") for row in rows)
    if without > 0.05 * len(rows):
        raise SourceError(f"{base}/{layer}: {without} of {len(rows)} records came without a shape")


def arcgis_file(rule, base):
    """Every record of a map server layer, in a stable order. `fields` and `geometry: false` ask for less."""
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
            "where": f"({where}) AND {oid}>={block[0]} AND {oid}<={block[-1]}", "outFields": rule.get("fields", "*"), "outSR": 4326, "returnGeometry": str(rule.get("geometry", True)).lower(),
            "f": "geojson", "resultRecordCount": size, "orderByFields": oid})
        rows = get_json(f"{layer}/query?{query}")["features"]
        if len(rows) != len(block):
            raise SourceError(f"{layer}: a page returned {len(rows)} of {len(block)} records")
        return rows

    with ThreadPoolExecutor(2) as pool:
        rows = [row for block in pool.map(page, range(0, len(ids), size)) for row in block]
    if rule.get("geometry", True) and meta.get("geometryType") and not any(row.get("geometry") for row in rows):
        identified(base, rule["layer"], oid, rows)
    return {"type": "FeatureCollection", "name": meta.get("name"), "features": rows}


def page_files(fetch):
    """Files linked from an official page. Their names carry a date, so each one is found by a pattern."""
    pages, files = {}, []
    for rule in fetch["files"]:
        if rule["page"] not in pages:
            try:
                with gate(rule["page"]), request(rule["page"]) as response:
                    pages[rule["page"]] = response.read().decode("utf-8", "replace")
            except BROKEN as error:
                raise SourceError(f"Incomplete answer from {rule['page']}: {error}") from error
        links = {urllib.parse.urljoin(rule["page"], html.unescape(link)) for link in re.findall(r"""href=["']([^"']+)""", pages[rule["page"]])}
        found = sorted(link for link in links if re.search(rule["link"], urllib.parse.unquote(urllib.parse.urlparse(link).path), re.I))
        # Some pages keep the earlier editions, whose names only differ in the year.
        if rule.get("newest"):
            found = found[-1:]
        if len(found) != 1:
            raise SourceError(f"{rule['page']}: {len(found)} links match {rule['key']}, expected one")
        files.append(File(rule["key"], urllib.parse.unquote(found[0].rsplit("/", 1)[-1]), found[0], extension({"url": found[0]}), version=mark(found[0])))
    return files


def mark(url):
    """Changes when the server replaces a file under the same name. Nothing when it does not say."""
    with gate(url), request(url, {"Range": "bytes=0-0"}) as probe:
        tag = probe.headers.get("ETag") or probe.headers.get("Last-Modified")
    return f"{url}|{tag}" if tag else ""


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
    elif kind == "page":
        files = page_files(fetch)
    else:
        files = [File(r["key"], r.get("name", r["key"]), r["url"], r.get("ext") or extension({"url": r["url"]})) for r in fetch["files"]]
    rules = {rule["key"]: rule for rule in fetch.get("resources") or fetch["files"]}
    for file in files:
        rule, before = rules[file.key], old.get(file.slot)
        if rule.get("reduce"):
            result.append(reduced(store, ident, file, rule, scratch / f"{file.slot.replace('/', '_')}{file.ext}"))
            continue
        if before and file.version and before.version == file.version and store.exists(before.raw):
            result.append(before)
            continue
        path = scratch / f"{file.slot.replace('/', '_')}{file.ext}"
        if rule.get("before"):
            # Some servers write the file only when its generator page is opened.
            with gate(rule["before"]), request(rule["before"]) as response:
                response.read()
        with_retry(file.url, path)
        result.append(settle(store, ident, file, path, old))
    return result


def reduced(store, source, file, rule, path):
    """Files of several gigabytes are summarized once, on download, and only the summary is kept.

    `reduce` is module:function@version. Raising the version downloads and summarizes everything again.
    """
    name, _, version = rule["reduce"].partition("@")
    memo = f"reduced/{source}/{hashlib.sha256(f'{file.version or file.url} {name}@{version}'.encode()).hexdigest()[:20]}.json"
    if (saved := read_json(store, memo)) and store.exists(saved["raw"]):
        return File(**saved)
    with_retry(file.url, path)
    module, _, function = name.partition(":")
    small = path.with_name(path.name + ".parquet")
    getattr(importlib.import_module(f"atlas_data.transforms.{module}"), function)(path, small)
    file.extra = {**file.extra, "original_sha256": digest(path), "original_bytes": path.stat().st_size, "reduced_by": rule["reduce"]}
    path.unlink()
    file.ext = ".parquet"
    file = archive(store, source, file, small)
    write_json(store, memo, asdict(file))
    return file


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
