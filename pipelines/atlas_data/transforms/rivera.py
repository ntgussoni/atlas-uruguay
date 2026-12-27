"""Files of the departmental government of Rivera."""
import csv

import geopandas
import pandas
import shapely

from .. import geo, read
from ..fetch import SourceError
from .common import indicator, need

MONTHS = {name: number for number, name in enumerate("ene feb mar abr may jun jul ago set oct nov dic".split(), 1)} | {"sep": 9}
KINDS = {"RecolDom-Kg": ("household-waste", "Household waste collected"), "Rec.Selec-Kg": ("sorted-waste", "Sorted waste collected"),
         "Mat. Recup-Kg": ("recovered-waste", "Material recovered"), "Descarte-Kg": ("discarded-sorted-waste", "Sorted waste thrown away")}


def waste(ctx):
    """Kilograms by collection zone and month, and the street containers."""
    frame, zones, containers = (read.table(ctx.path(key)) for key in ("collection", "zones", "containers"))
    need(frame, {"Mes", "Zona", *KINDS}, "The collection file")
    need(zones, {"ZONA", "BARRIOS", "DAMERO"}, "The zones file")
    need(containers, {"Zona", "Ubicacion", "Cantidad"}, "The containers file")
    parts = frame["Mes"].str.lower().str.extract(r"^([a-z]{3})\w*[-. ](\d\d)$")
    period = [f"20{y}-{MONTHS[m]:02}" if m in MONTHS else None for m, y in zip(parts[0], parts[1])]
    data = frame.assign(period=period).dropna(subset=["period"])
    ctx.report["rows"], ctx.report["without_month"] = len(frame), len(frame) - len(data)
    data = data[data["Zona"].isin(set(zones["ZONA"]))]
    rows = pandas.concat([pandas.DataFrame({"indicator": ident, "place_type": "rivera_waste_zone", "place_id": data["Zona"], "period": data["period"], "value": data[column].map(geo.number).astype(float)})
                          for column, (ident, _) in KINDS.items()], ignore_index=True).dropna(subset=["value"])
    return {"places": pandas.DataFrame({"place_type": "rivera_waste_zone", "place_id": zones["ZONA"], "name": zones["BARRIOS"], "department": "RV", "parent_id": "RV"}), "observations": rows,
            "indicators": pandas.DataFrame([indicator(i, label, "kg") for i, label in KINDS.values()]),
            "containers": pandas.DataFrame({"zone": containers["Zona"], "address": containers["Ubicacion"], "containers": pandas.to_numeric(containers["Cantidad"], errors="coerce")}),
            "zones": pandas.DataFrame({"zone": zones["ZONA"], "neighborhoods": zones["BARRIOS"], "streets": zones["DAMERO"]})}


def markers(ctx):
    """Markers of the border with Brazil."""
    path = ctx.path("markers")
    with open(path, encoding=read.encoding(path), newline="") as stream:
        rows = csv.reader(stream)
        head = next(rows)
        if head[0].strip() != "WKT" or not head[2].startswith("Descrip"):
            raise SourceError(f"The border markers file changed: {', '.join(head)}")
        # Some rows write other coordinates with thousands separators, which adds columns. The first three are safe.
        rows = [(shapely.from_wkt(row[0]), row[2].strip()) for row in rows if row and row[0].startswith("POINT")]
    return {"features": geopandas.GeoDataFrame([{"kind": "border-marker", "id": f"{name or 'unnumbered'}-{p.x:.5f}-{p.y:.5f}", "name": name or None, "stated_department": "RV", "lon": p.x, "lat": p.y, "geometry": p, "properties": "{}"} for p, name in rows],
                                               geometry="geometry", crs=4326)}
