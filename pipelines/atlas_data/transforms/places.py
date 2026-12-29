"""Points, lines and areas from files that need only a column mapping.

options.layers is a list. Each entry names a file key and says which column holds each field:
  file, kind (fixed text) or kind_from (column), id (column or list), name, address (list), locality,
  department, lat, lon, crs, keep {output: column}, where {column: regex}, shape (Point, for a file that mixes places and routes), member (pattern inside an archive)
Everything not mapped is dropped, so contact details never reach a table by accident.
"""
import html
import json
import re
from pathlib import Path

import geopandas
import pandas
import shapely

from .. import geo, read
from ..fetch import SourceError

VECTOR = {".kml", ".kmz", ".gpkg", ".geojson", ".shp"}
EMPTY = {"", "none", "nan", "null", "s/d", "sin dato", "sin datos", "n/a", "<null>", "s.i.", "s.i", "-"}


# Mobile numbers and mailboxes that some offices write inside an address, with the name beside them in brackets.
PHONE = r"(?<!\d)(?:\+?598[ -]?|0)9\d(?:[ .-]?\d){6}(?!\d)"
MAIL = r"[\w.+-]+ ?@ ?(?:[\w-]+(?:\.[\w-]+)+|hot ?mail|gmail|yahoo)"
CONTACT = re.compile(rf"\([^()]*(?:{PHONE}|{MAIL})[^()]*\)|(?:\b(?:tel|cel|whatsapp)\w*[.: ]*)?(?:{PHONE})|{MAIL}", re.I)


def text(value):
    if value is None or value != value:
        return None
    value = str(value).replace("\xa0", " ")
    if "@" in value or "9" in value:
        value = CONTACT.sub(" ", value)
    value = " ".join(value.split())
    return None if value.lower() in EMPTY else value


def joined(row, names):
    parts = [text(row.get(name)) for name in ([names] if isinstance(names, str) else names or [])]
    return " ".join(part for part in parts if part) or None


def ident(value):
    value = text(value)
    return value[:-2] if value and value.endswith(".0") and value[:-2].isdigit() else value


def coordinate(value, low, high):
    """Degrees, including files that lost the decimal point (-342029254 is -34.2029254)."""
    result = geo.number(value) if "," in str(value) else _float(value)
    if result is None:
        return None
    if abs(result) > 180:
        digits = str(int(abs(result)))
        result = -float(f"{digits[:2]}.{digits[2:]}")
    return result if low <= result <= high else None


def _float(value):
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return None


def frames(ctx, rule):
    for file in ctx.files(rule["file"]):
        paths = [file.path]
        if file.ext in (".zip", ".rar"):
            wanted = rule.get("member", r"\.(shp|gpkg|geojson|kml)$")
            paths = [p for p in ctx.unpack(file.path) if re.search(wanted, p.name, re.I)]
            if not paths:
                raise SourceError(f"{ctx.id}: nothing in {file.name} matches {wanted}")
        for path in paths:
            if Path(path).suffix.lower() in VECTOR:
                frame = read.geometry(path, rule.get("layer"), rule.get("crs"))
                if rule.get("html"):
                    frame = popup(frame, rule["html"])
            elif Path(path).suffix.lower() in (".xlsx", ".xls"):
                frame = pandas.read_excel(path, dtype=str, keep_default_na=False)
                frame.columns = [str(c).strip() for c in frame.columns]
            else:
                frame = read.table(path)
            frame["file_name"] = file.name
            yield file, frame


def popup(frame, column):
    """Fields that a KML keeps only as an HTML table in its description."""
    def fields(value):
        pairs = re.findall(r"<tr[^>]*>\s*<t[dh][^>]*>([^<]*)</t[dh]>\s*<t[dh][^>]*>([^<]*)</t[dh]>\s*</tr>", str(value), re.I)
        return {html.unescape(name).strip(): html.unescape(content).strip() for name, content in pairs}

    extra = pandas.DataFrame([fields(v) for v in frame[column]], index=frame.index)
    return frame.join(extra[[c for c in extra.columns if c not in frame.columns]])


def layer(ctx, rule):
    rows = []
    for file, frame in frames(ctx, rule):
        needed = {c for key in ("id", "name", "address", "locality", "department", "lat", "lon", "kind_from")
                  for c in ([rule[key]] if isinstance(rule.get(key), str) else rule.get(key) or [])}
        needed |= set((rule.get("keep") or {}).values()) | set(rule.get("where") or {})
        if missing := needed - set(frame.columns):
            raise SourceError(f"{ctx.id}: {file.name} no longer has {', '.join(sorted(missing))}. It has {', '.join(map(str, frame.columns))}")
        for column, pattern in (rule.get("where") or {}).items():
            frame = frame[frame[column].astype(str).str.contains(pattern, case=False, regex=True)]
        if rule.get("shape"):
            other = frame.geometry.geom_type != rule["shape"]
            ctx.report["other_shapes"] += int(other.sum())
            frame = frame[~other]
        shapes = None
        if isinstance(frame, geopandas.GeoDataFrame):
            shapes = frame.geometry
        elif "lat" in rule:
            if rule.get("projected"):
                from pyproj import Transformer
                x, y = (frame[rule[k]].map(geo.number).astype(float) for k in ("lon", "lat"))
                lon, lat = Transformer.from_crs(rule["projected"], 4326, always_xy=True).transform(x.to_numpy(), y.to_numpy())
                frame = frame.assign(**{"_lon": lon, "_lat": lat})
            else:
                frame = frame.assign(_lon=[coordinate(v, -180, 180) for v in frame[rule["lon"]]], _lat=[coordinate(v, -90, 90) for v in frame[rule["lat"]]])
        for index, row in enumerate(frame.to_dict("records")):
            shape = shapes.iloc[index] if shapes is not None else None
            if shape is not None and (shape.is_empty):
                shape = None
            if shape is None and row.get("_lon") is not None and row["_lon"] == row["_lon"] and row.get("_lat") == row.get("_lat") and row.get("_lat") is not None:
                shape = shapely.Point(row["_lon"], row["_lat"])
            if shape is not None:
                shape = shapely.make_valid(shape) if shape.geom_type not in ("Point",) else shape
                point = shape if shape.geom_type == "Point" else shape.representative_point()
                if not geo.inside(point.x, point.y):
                    ctx.report["outside_uruguay"] += 1
                    shape = None
            if shape is None:
                ctx.report["without_location"] += 1
            written = text(row.get(rule["department"])) if rule.get("department") else None
            if written and rule.get("department_split"):
                written = written.split(rule["department_split"])[0]
            town = text(row.get(rule["locality"])) if rule.get("locality") else None
            if town and rule.get("locality_split"):
                # "Colonia / Juan Lacaze" keeps the department first and the town second.
                town = text((town.split(rule["locality_split"]) + [None])[1])
            stated = geo.department(written) if rule.get("department") else rule.get("in_department")
            if rule.get("department") and stated is None and written:
                ctx.report["unknown_department"] += 1
            kept = {k: v for k, v in ((k, text(row.get(c))) for k, c in (rule.get("keep") or {}).items()) if v is not None}
            key = [ident(row.get(c)) for c in ([rule["id"]] if isinstance(rule.get("id"), str) else rule.get("id") or [])]
            rows.append({
                "kind": geo.slug(row.get(rule["kind_from"])) or rule["kind"] if rule.get("kind_from") else rule["kind"],
                "id": "-".join(k for k in key if k) or None,
                "name": joined(row, rule.get("name")) or rule.get("fixed_name"), "address": joined(row, rule.get("address")),
                "locality": town, "stated_department": stated,
                "lon": point.x if shape is not None else None, "lat": point.y if shape is not None else None,
                "geometry": shape, "properties": json.dumps(kept, ensure_ascii=False, sort_keys=True)})
    if not rows:
        raise SourceError(f"{ctx.id}: {rule['file']} produced no records")
    return rows


def collect(ctx, rules):
    """Records of every layer. Exact copies are removed; ids are completed so that each one is unique."""
    import hashlib

    result, seen, used = [], set(), {}
    for rule in rules:
        for row in layer(ctx, rule):
            content = json.dumps([row[k] for k in ("kind", "id", "name", "address", "properties")] + [row["geometry"].wkt if row["geometry"] else None], ensure_ascii=False)
            if content in seen:
                ctx.report["exact_copies"] += 1
                continue
            seen.add(content)
            if row["id"] is None:
                # No official identifier: use the content, which stays the same while the record does.
                row["id"] = hashlib.sha256(content.encode()).hexdigest()[:12]
            count = used[(row["kind"], row["id"])] = used.get((row["kind"], row["id"]), 0) + 1
            if count > 1:
                ctx.report["repeated_official_ids"] += 1
                row["id"] = f"{row['id']}-{count}"
            result.append(row)
    return geopandas.GeoDataFrame(result, geometry="geometry", crs=4326)


def run(ctx):
    return {"features": collect(ctx, ctx.source["options"]["layers"])}


def as_places(features, kind):
    """The same points as places, so that totals can refer to them."""
    return features.assign(place_type=kind, place_id=features["id"], department=features["stated_department"], parent_id=features["stated_department"])[
        ["place_type", "place_id", "name", "department", "parent_id", "lon", "lat", "geometry"]]


def with_places(ctx):
    tables = run(ctx)
    return {**tables, "places": as_places(tables["features"], ctx.source["options"]["place_type"])}


def with_table(ctx):
    """Places plus one companion table, without its contact columns."""
    rule = ctx.source["options"]["table"]
    data = read.table(ctx.path(rule["file"]))
    return {**run(ctx), rule["name"]: data.drop(columns=[c for c in rule["drop"] if c in data.columns])}


def with_flags(ctx):
    """Places plus a list of the yes/no columns that say yes."""
    rule = ctx.source["options"]["flags"]
    data = read.table(ctx.path(rule["file"]))
    yes = data.melt(id_vars=rule["id"], var_name="service", value_name="answer")
    yes = yes[yes["answer"] == rule["value"]]
    return {**run(ctx), rule["name"]: pandas.DataFrame({"id": yes[rule["id"]], "service": yes["service"]})}


# Titles and road types that one office writes and another leaves out.
NOISE = set("AV AVDA AVENIDA BV BVAR BULEVAR BULEVARD BR BRIG CALLE CNO CAMINO RBLA RAMBLA DR DRA DOCTOR GRAL GENERAL ING INGENIERO PROF PROFESOR PBRO "
            "CNEL CORONEL CAP CAPITAN TTE ALFEREZ PTE PRESIDENTE JUAN JOSE DE DEL LA LAS LOS EL Y".split())
NEAREST = 40


def street_key(value):
    words = geo.normalize(value).split()
    return frozenset(w for w in words if w not in NOISE) or frozenset(words)


def geocode(ctx, frame):
    """Coordinates for records that only have an address, from the official address points.

    The street must match inside the same department and town, and the door number must be the same or within 40.
    Anything doubtful stays without a location.
    """
    places = {}
    wanted = {d for d in frame["stated_department"].dropna().unique()}
    path = ctx.parent("addresses", "addresses")
    ctx.register("wanted", pandas.DataFrame({"department": sorted(wanted)}))
    rows = ctx.db.execute(f"""SELECT department, locality, street, list(struct_pack(n := try_cast(number AS INT), lon := lon, lat := lat)) AS doors
        FROM '{path}' SEMI JOIN wanted USING (department) WHERE street IS NOT NULL AND try_cast(number AS INT) > 0 GROUP BY ALL""").fetchall()
    for department, locality, street, doors in rows:
        towns = [(department, geo.normalize(locality))] + ([(department, None)] if department == "MO" else [])
        for town in towns:
            places.setdefault(town, {}).setdefault(street_key(street), []).extend(doors)
    lons, lats = [], []
    for row in frame.to_dict("records"):
        found = None
        match = re.match(r"\s*(.*?\D)[\s,NnºO°.]*\b(\d{1,5})\b", str(row.get("address") or ""))
        town = places.get((row["stated_department"], geo.normalize(row.get("locality")) or None))
        if row["lon"] is None or row["lon"] != row["lon"]:
            if match and town:
                key, number = street_key(match[1]), int(match[2])
                doors = town.get(key)
                if doors is None and key:
                    near = [k for k in town if key < k]
                    doors = town[near[0]] if len(near) == 1 else None
                door = min(doors, key=lambda d: abs(d["n"] - number), default=None) if doors else None
                if door and abs(door["n"] - number) <= NEAREST:
                    found = door
            ctx.report["located_by_address" if found else "address_not_found"] += 1
        lons.append(found["lon"] if found else row["lon"])
        lats.append(found["lat"] if found else row["lat"])
    ctx.report["without_location"] = 0
    points = [shapely.Point(x, y) if x is not None and x == x else None for x, y in zip(lons, lats)]
    return geopandas.GeoDataFrame(frame.drop(columns="geometry").assign(lon=lons, lat=lats), geometry=points, crs=4326)


def geocoded(ctx):
    return {"features": geocode(ctx, collect(ctx, ctx.source["options"]["layers"]))}
