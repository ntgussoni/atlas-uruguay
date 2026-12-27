"""Montevideo's complaint system (SUR): monthly totals per neighborhood."""
import pandas
import shapely

from .. import read
from ..fetch import SourceError
from ..release import assign
from .common import indicator
from .safety import last_complete_month

# Area code: identifier, label, category. The identifiers are the ones the site already uses.
AREAS = {
    "1": ("waste", "Waste & containers", "Cleanliness"),
    "121": ("lighting", "Street lighting", "Street lighting"),
    "3": ("sur-area-3", "Drainage & sewage", "Drainage & sewage"),
    "101": ("sur-area-101", "Trees & green spaces", "Trees & green spaces"),
    "41": ("sur-area-41", "Roads & sidewalks", "Roads & sidewalks"),
    "161": ("sur-area-161", "Transport", "Transport reports"),
    "61": ("sur-area-61", "Sanitation services", "Septic services"),
    "221": ("sur-area-221", "Emergency response", "Emergency response"),
    "241": ("sur-area-241", "Environmental health", "Environmental health"),
    "141": ("sur-area-141", "Public spaces", "Public spaces"),
    "341": ("sur-area-341", "Water & environment", "Environment reports"),
    "321": ("sur-area-321", "Municipal operations", "Municipal operations"),
    "361": ("sur-area-361", "Social services", "Social service requests"),
}
# Problem type code: identifier and label. Other types become sur-<area>-<type>.
TYPES = {
    "1301": ("full-containers", "Full garbage containers"),
    "1321": ("waste-outside", "Waste outside containers"),
    "1421": ("broken-containers", "Broken containers"),
    "1422": ("container-obstructions", "Containers blocking access"),
    "1423": ("moved-containers", "Containers moved by residents"),
    "1424": ("container-relocation", "Container relocation requests"),
    "1425": ("more-containers", "Additional container requests"),
    "1342": ("dump-sites", "Large illegal dumps"),
    "1681": ("street-waste", "Waste in public streets"),
    "1323": ("street-sweeping", "Missed street sweeping"),
    "1322": ("avenue-sweeping", "Missed avenue sweeping"),
    "1346": ("missed-collection", "Missed manual waste collection"),
    "1402": ("bulky-waste", "Bulky waste removal requests"),
    "1381": ("garden-waste", "Garden waste removal requests"),
    "1401": ("rubble-removal", "Rubble removal requests"),
    "1343": ("dirty-beaches", "Beach cleaning complaints"),
    "1344": ("dirty-rambla", "Rambla cleaning complaints"),
    "1345": ("after-market-cleaning", "Post-market cleaning complaints"),
    "1361": ("overflowing-skips", "Overflowing private skips"),
    "401": ("potholes", "Potholes"),
    "441": ("blocked-drains", "Blocked storm drains"),
    "621": ("damaged-trees", "Damaged or dangerous trees"),
    "622": ("fallen-trees", "Fallen trees or branches"),
    "921": ("bus-service", "Late, missing or skipped buses"),
    "2681": ("dirty-waterways", "Dirty waterways"),
}
OPEN = ("39", "41")


def run(ctx):
    db, options = ctx.db, ctx.source["options"]
    found = ctx.unpack(ctx.path("complaints"), r"\.csv$")
    if len(found) != 1:
        raise SourceError(f"Expected exactly one complaints CSV, found {len(found)}")
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv('{read.utf8(found[0])}', header=true, all_varchar=true, quote='\"', escape='\"')")
    columns = {row[0] for row in db.execute("DESCRIBE raw").fetchall()}
    if missing := {"FECHA_INGRESO_RECLAMO", "CODIGO_ESTADO", "CODIGO_AREA", "DESC_AREA", "CODIGO_TIPOPROBLEMA", "DESC_TIPOPROBLEMA"} - columns:
        raise SourceError(f"The complaints file no longer has {', '.join(sorted(missing))}")
    if {"LATITUD", "LONGITUD"} <= columns:
        x, y, project = "LONGITUD", "LATITUD", None
    elif {"COORD_X", "COORD_Y"} <= columns:
        from pyproj import Transformer
        x, y, project = "COORD_X", "COORD_Y", Transformer.from_crs(32721, 4326, always_xy=True)
    else:
        raise SourceError("The complaints file no longer has coordinates")
    points = db.execute(f"SELECT DISTINCT {x} AS x, {y} AS y FROM raw").df()
    lon, lat = (pandas.to_numeric(points[c], errors="coerce").to_numpy(float, copy=True) for c in "xy")
    if project:
        lon, lat = project.transform(lon, lat)
    usable = (lon > -57) & (lon < -55) & (lat > -36) & (lat < -34)
    lon[~usable], lat[~usable] = float("nan"), float("nan")
    areas = db.execute(f"SELECT place_id, geometry FROM '{ctx.parent('montevideo-neighborhoods', 'places')}' ORDER BY place_id::INT").fetchall()
    points["neighborhood"] = pandas.array(assign(lon, lat, shapely.from_wkb([bytes(a[1]) for a in areas]), [a[0] for a in areas]), dtype="string")
    points["valid"] = usable
    ctx.register("points", points)
    db.execute(f"""CREATE TEMP TABLE complaints AS SELECT try_strptime(left(FECHA_INGRESO_RECLAMO, 10), '%Y-%m-%d')::DATE AS day,
        CODIGO_AREA AS area, trim(DESC_AREA) AS area_name, CODIGO_TIPOPROBLEMA AS type, trim(DESC_TIPOPROBLEMA) AS type_name,
        CODIGO_ESTADO IN {OPEN} AS open, neighborhood, coalesce(valid, false) AS valid
        FROM raw r LEFT JOIN points p ON p.x IS NOT DISTINCT FROM r.{x} AND p.y IS NOT DISTINCT FROM r.{y}""")
    start = options["from"]
    kept = f"day >= DATE '{start}'"
    for key, sql in {"rows": "true", "invalid_date": "day IS NULL", "invalid_coordinates": f"{kept} AND NOT valid",
                     "outside_neighborhoods": f"{kept} AND valid AND neighborhood IS NULL", "matched": f"{kept} AND neighborhood IS NOT NULL"}.items():
        ctx.report[key] = db.execute(f"SELECT count(*) FROM complaints WHERE {sql}").fetchone()[0]
    first, last = db.execute(f"SELECT min(day), max(day) FROM complaints WHERE {kept}").fetchone()
    ctx.report["first_day"], ctx.report["last_day"] = str(first), str(last)
    rows, meaning = {}, []
    for area, area_name, kind, kind_name in db.execute(f"SELECT area, min(area_name), type, min(type_name) FROM complaints WHERE {kept} GROUP BY area, type ORDER BY area, type").fetchall():
        parent, label, category = AREAS.get(area, (f"sur-area-{area}", f"{area_name} · all", area_name))
        rows.setdefault(parent, indicator(parent, label, description=f"{category}. {area_name}, all recorded requests."))
        ident, name = TYPES.get(kind, (f"sur-{area}-{kind}", kind_name))
        if (area, kind) == ("121", "821"):
            ident = parent
        else:
            rows.setdefault(ident, indicator(ident, name, parent=parent, description=kind_name))
        meaning.append((area, kind, parent, ident))
    ctx.register("meaning", pandas.DataFrame(meaning, columns=["area", "type", "parent", "ident"]))
    db.execute(f"""CREATE TEMP TABLE counted AS SELECT parent, ident, neighborhood, strftime(day, '%Y-%m') AS month, count(*) AS total, count(*) FILTER (open) AS open
        FROM complaints JOIN meaning ON complaints.area IS NOT DISTINCT FROM meaning.area AND complaints.type IS NOT DISTINCT FROM meaning.type
        WHERE {kept} AND neighborhood IS NOT NULL AND strftime(day, '%Y-%m') <= '{last_complete_month(last)}' GROUP BY ALL""")
    db.execute("""CREATE TEMP TABLE totals AS SELECT indicator, neighborhood, month, sum(total) AS total, sum(open) AS open FROM (
        SELECT parent AS indicator, neighborhood, month, total, open FROM counted UNION ALL
        SELECT ident, neighborhood, month, total, open FROM counted WHERE ident <> parent) GROUP BY ALL""")
    for ident in list(rows):
        rows[f"{ident}:open"] = indicator(f"{ident}:open", f"{rows[ident]['label']} · still open", parent=ident,
                                          description="Reports whose status in the file is still open. It does not show whether the problem was solved.")
    return {"indicators": pandas.DataFrame(rows.values()),
            "observations": """SELECT indicator, 'neighborhood' AS place_type, neighborhood AS place_id, month AS period, total::DOUBLE AS value FROM totals
                UNION ALL SELECT indicator || ':open', 'neighborhood', neighborhood, month, open::DOUBLE FROM totals WHERE open > 0"""}
