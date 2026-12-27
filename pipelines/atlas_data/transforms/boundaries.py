"""Areas that every other source is assigned to."""
import re

import geopandas
import pandas
import shapely

from .. import geo, read
from ..fetch import SourceError
from .places import popup


def frame(rows):
    data = geopandas.GeoDataFrame(rows, geometry="geometry", crs=4326)
    data["geometry"] = shapely.make_valid(data.geometry.values)
    points = data.geometry.representative_point()
    data["lon"], data["lat"] = points.x, points.y
    return data


def precincts(ctx):
    """Police precincts, and the departments they add up to."""
    source = popup(read.geometry(ctx.path("precincts")), "description")
    rows = []
    columns = {geo.normalize(c): c for c in source.columns}
    ctx.report["polygons"] = len(source)
    for row in source.to_dict("records"):
        code = geo.department(row[columns[ctx.source["options"]["department"]]])
        number = re.search(r"\d+", str(row[columns[ctx.source["options"]["number"]]] or ""))
        if not code or not number:
            ctx.report["without_name"] += 1
            continue
        rows.append({"place_type": "police_precinct", "place_id": f"{code}-{int(number[0]):02}", "name": f"Seccional {int(number[0])}",
                     "department": code, "parent_id": code, "geometry": row["geometry"]})
    if len({r["department"] for r in rows}) != 19:
        raise SourceError("The precinct map no longer covers the 19 departments")
    data = frame(rows)
    data = data.dissolve("place_id", as_index=False)
    whole = data.dissolve("department", as_index=False)
    whole = [{"place_type": "department", "place_id": r.department, "name": geo.DEPARTMENTS[r.department], "department": r.department,
              "parent_id": "UY", "geometry": shapely.buffer(shapely.buffer(r.geometry, 0.0002), -0.0002)} for r in whole.itertuples()]
    return {"places": pandas.concat([frame(whole), frame(data.drop(columns=["lon", "lat"]))], ignore_index=True)}


def simple(ctx):
    """One boundary layer: options give the type, the id and the name columns."""
    options = ctx.source["options"]
    rows = []
    for rule in options["layers"]:
        file = ctx.files(rule["file"])[0]
        path = file.path if file.ext not in (".zip", ".rar") else [p for p in ctx.unpack(file.path) if re.search(rule["member"], p.name, re.I)][0]
        for row in read.geometry(path, rule.get("layer"), rule.get("crs")).to_dict("records"):
            if row["geometry"] is None:
                ctx.report["without_shape"] += 1
                continue
            code = rule.get("in_department")
            if rule.get("department"):
                code = geo.department(row[rule["department"]]) or geo.department_number(row[rule["department"]])
            key = "-".join(str(row[c]).strip().removesuffix(".0") for c in ([rule["id"]] if isinstance(rule["id"], str) else rule["id"]))
            rows.append({"place_type": rule["type"], "place_id": rule.get("prefix", "") + key, "name": str(row[rule["name"]]).strip().title() if rule.get("title") else str(row[rule["name"]]).strip(),
                         "department": code, "parent_id": code, "geometry": row["geometry"]})
    return {"places": frame(rows)}
