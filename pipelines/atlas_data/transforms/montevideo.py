"""Datasets that the city of Montevideo publishes in its own formats."""
import json
import re

import geopandas
import numpy
import pandas
import shapely

from .. import geo, read
from ..fetch import SourceError
from ..release import assign
from .common import indicator, need
from .places import as_places, collect, geocode, text


def neighborhoods(ctx):
    rows = ctx.db.execute(f"SELECT place_id, geometry FROM '{ctx.parent('montevideo-neighborhoods', 'places')}' ORDER BY place_id::INT").fetchall()
    return [r[0] for r in rows], shapely.from_wkb([bytes(r[1]) for r in rows])


def around(ctx, points):
    """Adds the neighborhood of each row, from its lon and lat."""
    idents, shapes = neighborhoods(ctx)
    lon, lat = (points[c].astype(float).to_numpy(copy=True) for c in ("lon", "lat"))
    usable = (lon > -57) & (lon < -55) & (lat > -36) & (lat < -34)
    lon[~usable], lat[~usable] = numpy.nan, numpy.nan
    return points.assign(neighborhood=pandas.array(assign(lon, lat, shapes, idents), dtype="string"))


def listed(ctx, key):
    return "[" + ", ".join(f"'{file.path}'" for file in ctx.files(key)) + "]"


def stations(rows, kind):
    """Points that measure something, as places."""
    frame = pandas.DataFrame(rows, columns=["name", "lon", "lat"]).astype({"lon": float, "lat": float})
    return geopandas.GeoDataFrame({"place_type": kind, "place_id": frame["name"].map(geo.slug), "name": frame["name"], "department": "MO", "parent_id": "MO", "lon": frame["lon"], "lat": frame["lat"]},
                                  geometry=[shapely.Point(x, y) if x == x else None for x, y in zip(frame["lon"], frame["lat"])], crs=4326)


def air(ctx):
    """Air quality per station. A day counts with 18 hours of data and a month with 20 of those days."""
    column, name, highest = (ctx.source["options"][k] for k in ("column", "indicator", "highest"))
    db = ctx.db
    paths = [str(read.utf8(file.path)) for file in ctx.files("readings")]
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({paths}, header=true, delim=',', quote='\"', all_varchar=true, union_by_name=true)")
    if missing := {"fecha", column, "estacion", "longitud", "latitud"} - {r[0] for r in db.execute("DESCRIBE raw").fetchall()}:
        raise SourceError(f"The air quality files no longer have {', '.join(sorted(missing))}")
    db.execute(f"CREATE TEMP TABLE readings AS SELECT try_cast(fecha AS TIMESTAMP) AS moment, trim(estacion) AS station, try_cast({column} AS DOUBLE) AS value FROM raw")
    ctx.report["rows"], ctx.report["without_value"], ctx.report["out_of_range"] = db.execute(f"SELECT count(*), count(*) FILTER (value IS NULL), count(*) FILTER (value < 0 OR value > {highest}) FROM readings").fetchone()
    db.execute(f"""CREATE TEMP TABLE daily AS SELECT station, moment::DATE AS day, avg(value) AS value, max(value) AS highest_hour, count(*) AS hours FROM (
        SELECT station, date_trunc('hour', moment) AS moment, avg(value) AS value FROM readings WHERE value BETWEEN 0 AND {highest} GROUP BY ALL) GROUP BY ALL""")
    db.execute("CREATE TEMP TABLE monthly AS SELECT station, strftime(day, '%Y-%m') AS month, avg(value) AS value FROM daily WHERE hours >= 18 GROUP BY ALL HAVING count(*) >= 20")
    slugs = pandas.DataFrame([(s, geo.slug(s)) for (s,) in db.execute("SELECT DISTINCT station FROM readings WHERE station IS NOT NULL").fetchall()], columns=["station", "place_id"])
    ctx.register("slugs", slugs)
    points = db.execute("SELECT trim(estacion), arg_max(try_cast(longitud AS DOUBLE), fecha), arg_max(try_cast(latitud AS DOUBLE), fecha) FROM raw WHERE estacion IS NOT NULL GROUP BY 1 ORDER BY 1").fetchall()
    return {"places": stations(points, "air_station"), "indicators": pandas.DataFrame([indicator(name[0], name[1], "µg/m³", None, "Monthly average of the daily averages.")]),
            "observations": f"SELECT '{name[0]}' AS indicator, 'air_station' AS place_type, place_id, month AS period, round(value, 1) AS value FROM monthly JOIN slugs USING (station)",
            "daily": "SELECT place_id AS station, day, round(value, 1) AS value, round(highest_hour, 1) AS highest_hour, hours FROM daily JOIN slugs USING (station)"}


def heat(ctx):
    """Surface temperature averaged over each neighborhood."""
    import rasterio
    from rasterio.features import rasterize

    idents, shapes = neighborhoods(ctx)
    rows = []
    for key, name in (("surface", "surface-temperature"), ("difference", "heat-island")):
        with rasterio.open(ctx.path(key)) as image:
            values, empty = image.read(1), image.nodata
            local = geopandas.GeoSeries(shapes, crs=4326).to_crs(image.crs)
            zones = rasterize(((shape, i + 1) for i, shape in enumerate(local)), out_shape=image.shape, transform=image.transform, fill=0, dtype="int32")
        good = (values != empty) & numpy.isfinite(values)
        for i, ident in enumerate(idents):
            inside = zones == i + 1
            if (good & inside).sum() < inside.sum() * 0.5 or not inside.any():
                ctx.report["neighborhoods_without_image"] += 1
                continue
            rows.append((name, "neighborhood", ident, "2022", round(float(values[good & inside].mean()), 2)))
    return {"observations": pandas.DataFrame(rows, columns=["indicator", "place_type", "place_id", "period", "value"]),
            "indicators": pandas.DataFrame([indicator("surface-temperature", "Surface temperature", "°C", None, "Temperature of the ground and roofs seen by satellite, not of the air."),
                                            indicator("heat-island", "Heat above the rural surroundings", "°C", "surface-temperature", "Difference with the rural surroundings.")])}


def beaches(ctx):
    """Water samples at the city beaches."""
    frame = read.table(ctx.path("samples"))
    need(frame, {"fecha_muestra", "desc_abreviada_punto", "desc_lugar_muestreo", "playa", "coliformes", "salinidad", "temperatura", "enterococos", "cianobacterias", "turbidez", "ph", "tipo"}, "The beach samples")
    samples = pandas.DataFrame({"point": frame["desc_abreviada_punto"], "beach": frame["playa"], "sampled_at": pandas.to_datetime(frame["fecha_muestra"], format="mixed"),
                                **{new: pandas.to_numeric(frame[old].str.lstrip("<>"), errors="coerce") for new, old in {"coliforms": "coliformes", "enterococci": "enterococos", "salinity": "salinidad", "temperature": "temperatura", "turbidity": "turbidez", "ph": "ph"}.items()},
                                "cyanobacteria": frame["cianobacterias"].map({"Ausencia": "none", "Presencia": "present", "Espuma": "foam"}), "dry_weather": frame["tipo"].eq("Representativo")})
    samples["season"] = [f"{d.year if d.month >= 7 else d.year - 1}" for d in samples["sampled_at"]]
    rows, names = [], frame.drop_duplicates("desc_abreviada_punto").set_index("desc_abreviada_punto")["desc_lugar_muestreo"]
    dry = samples[samples["dry_weather"]]
    for (point, season), group in dry.groupby(["point", "season"]):
        place = ("beach", geo.slug(point), season)
        for column in ("coliforms", "enterococci"):
            values = group[column].dropna()
            if len(values) >= 5:
                rows.append((f"beach-{column}", *place, round(float(numpy.exp(numpy.log(values.clip(lower=1)).mean())), 1)))
        seen = group["cyanobacteria"].dropna()
        if len(seen) >= 5:
            rows.append(("beach-cyanobacteria", *place, round(100 * seen.ne("none").mean(), 1)))
    # The samples have no coordinates. The city's map of public spaces has most beaches, under the same names.
    spaces = {geo.normalize(n): (x, y) for n, x, y in ctx.db.execute(f"SELECT name, lon, lat FROM '{ctx.parent('parks', 'features')}' WHERE name ILIKE 'playa %' AND stated_department = 'MO'").fetchall()}
    beach = frame.drop_duplicates("desc_abreviada_punto").set_index("desc_abreviada_punto")["playa"]
    where = {p: spaces.get(geo.normalize("Playa " + re.sub(r"\(.*", "", beach[p]))) for p in names.index}
    ctx.report["beaches_not_on_the_map"] = ", ".join(sorted(beach[p] for p, found in where.items() if not found))
    places = stations([(names[p], *(where[p] or (None, None))) for p in names.index], "beach").assign(place_id=[geo.slug(p) for p in names.index])
    return {"places": places, "samples": samples.drop(columns="season"), "observations": pandas.DataFrame(rows, columns=["indicator", "place_type", "place_id", "period", "value"]),
            "indicators": pandas.DataFrame([indicator("beach-coliforms", "Fecal coliforms at the beach", "CFU/100 ml", None, "Geometric mean of the samples of the season taken in dry weather. The period is the year in which the season starts."),
                                            indicator("beach-enterococci", "Enterococci at the beach", "CFU/100 ml", None, "Geometric mean of the samples of the season taken in dry weather."),
                                            indicator("beach-cyanobacteria", "Samples with cyanobacteria", "%", None, "Share of the samples of the season taken in dry weather.")])}


def column(frame, pattern, name):
    found = [c for c in frame.columns if re.match(pattern, geo.normalize(c))]
    if not found:
        raise SourceError(f"The {name} file no longer has a column like {pattern}. It has {', '.join(frame.columns)}")
    return frame[found[0]]


MONTHS = {name: number for number, name in enumerate("ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SETIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE".split(), 1)} | {"SEPTIEMBRE": 9}


def kitchens(ctx):
    """Community kitchens that the city supported each month."""
    parts = []
    for file in ctx.files("kitchens"):
        frame = read.table(file.path)
        month = column(frame, "MES", "kitchens").map(lambda v: MONTHS.get(geo.normalize(v)))
        year = column(frame, "ANO", "kitchens").str.extract(r"(20\d\d)")[0]
        parts.append(pandas.DataFrame({"name": column(frame, "NOMBRE", "kitchens").map(text), "address": column(frame, "DIRECCION", "kitchens").map(text), "activity": column(frame, "ACTIVIDAD", "kitchens").map(text),
                                       "municipality": column(frame, "MUNICIPIO", "kitchens").map(text), "month": [f"{y}-{int(m):02}" if y == y and m == m and m else None for y, m in zip(year, month)]}))
    data = pandas.concat(parts, ignore_index=True)
    ctx.report["rows"] = len(data)
    ctx.report["without_name_or_month"] = int(data[["name", "month"]].isna().any(axis=1).sum())
    data = data.dropna(subset=["name", "month"])
    data["id"] = [f"{geo.slug(m) or 'x'}-{geo.slug(n)}" for m, n in zip(data["municipality"], data["name"])]
    supported = data[["id", "month"]].drop_duplicates()
    span = supported.groupby("id")["month"].agg(["min", "max", "count"])
    last = data.sort_values("month").drop_duplicates("id", keep="last").sort_values("id")
    features = pandas.DataFrame({"kind": "community-kitchen", "id": last["id"], "name": last["name"], "address": last["address"], "locality": None, "stated_department": "MO", "lon": None, "lat": None, "geometry": None,
                                 "properties": [json.dumps({"activity": a, "municipality": m, "first_month": span["min"][i], "last_month": span["max"][i], "months": int(span["count"][i])}, ensure_ascii=False) for i, a, m in zip(last["id"], last["activity"], last["municipality"])]})
    count = supported.groupby("month").size()
    return {"features": geocode(ctx, features), "supported": supported.sort_values(["month", "id"]),
            "indicators": pandas.DataFrame([indicator("community-kitchens", "Community kitchens supported by the city", "kitchens")]),
            "observations": pandas.DataFrame({"indicator": "community-kitchens", "place_type": "department", "place_id": "MO", "period": count.index, "value": count.values.astype(float)})}


def clinics(ctx):
    """City clinics, and the visits they offered, booked and attended."""
    features = collect(ctx, ctx.source["options"]["layers"])
    db = ctx.db
    paths = [str(read.utf8(file.path)) for file in ctx.files("visits")]
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({paths}, header=true, delim=',', quote='\"', all_varchar=true)")
    db.execute("""CREATE TEMP TABLE visits AS SELECT trim(ua) AS clinic, trim(especialidad) AS specialty, left(fecha_inicio, 7) AS month, sum(numeros::INT) AS offered, sum(asignados::INT) AS booked, sum(asistidos::INT) AS attended
        FROM (SELECT DISTINCT * EXCLUDE (fecha_datos) FROM raw) GROUP BY ALL""")
    known = {geo.normalize(n): i for n, i in zip(features["name"], features["id"])}
    alias = {geo.normalize(k): geo.normalize(v) for k, v in ctx.source["options"].get("names", {}).items()}
    names = [r[0] for r in db.execute("SELECT DISTINCT clinic FROM visits ORDER BY 1").fetchall()]
    pairs = pandas.DataFrame({"clinic": names, "id": [known.get(alias.get(geo.normalize(n), geo.normalize(n))) for n in names]})
    ctx.report["clinics_not_on_the_map"] = ", ".join(pairs.loc[pairs["id"].isna(), "clinic"])
    ctx.register("pairs", pairs)
    parts = [f"""SELECT 'clinic-visits-{c}' AS indicator, '{t}' AS place_type, {g} AS place_id, month AS period, sum({c})::DOUBLE AS value FROM visits LEFT JOIN pairs USING (clinic) WHERE {g} IS NOT NULL GROUP BY ALL"""
             for c in ("offered", "booked", "attended") for t, g in (("clinic", "id"), ("department", "'MO'"))]
    return {"features": features, "places": as_places(features, "clinic"), "observations": " UNION ALL ".join(parts), "visits": "SELECT id AS clinic_id, clinic, specialty, month, offered, booked, attended FROM visits LEFT JOIN pairs USING (clinic)",
            "indicators": pandas.DataFrame([indicator(f"clinic-visits-{c}", f"Clinic visits {c}", "visits", None if c == "offered" else "clinic-visits-offered") for c in ("offered", "booked", "attended")])}


def cleaning(ctx):
    """Requests that reach the city's operations center, by neighborhood and kind."""
    db = ctx.db
    db.execute(f"CREATE TEMP TABLE asked AS SELECT * FROM read_parquet({listed(ctx, 'requests')})")
    points = around(ctx, db.execute("SELECT DISTINCT lon, lat FROM asked").df())
    ctx.register("points", points)
    db.execute("CREATE TEMP TABLE located AS SELECT asked.*, neighborhood FROM asked LEFT JOIN points ON asked.lon IS NOT DISTINCT FROM points.lon AND asked.lat IS NOT DISTINCT FROM points.lat")
    ctx.report["requests"], ctx.report["outside_neighborhoods"] = db.execute("SELECT sum(records)::BIGINT, coalesce(sum(records) FILTER (neighborhood IS NULL), 0)::BIGINT FROM located").fetchone()
    kinds = pandas.DataFrame([(k, f"com-{geo.slug(k)}") for (k,) in db.execute("SELECT DISTINCT kind FROM located ORDER BY 1").fetchall()], columns=["kind", "indicator"])
    ctx.register("kinds", kinds)
    return {"observations": """SELECT 'com-requests' AS indicator, 'neighborhood' AS place_type, neighborhood AS place_id, month AS period, sum(records)::DOUBLE AS value FROM located WHERE neighborhood IS NOT NULL GROUP BY ALL
                UNION ALL SELECT indicator, 'neighborhood', neighborhood, month, sum(records)::DOUBLE FROM located JOIN kinds USING (kind) WHERE neighborhood IS NOT NULL GROUP BY ALL""",
            "indicators": pandas.DataFrame([indicator("com-requests", "Cleaning requests to the operations center", "requests")] + [indicator(r.indicator, r.kind, "requests", "com-requests") for r in kinds.drop_duplicates("indicator").itertuples()]),
            "requests": "SELECT month, kind, neighborhood, lon, lat, records, repeated, resolved, minutes FROM located"}


def cleared(ctx):
    """Waste taken from the areas that the city cleared of dumps."""
    frame = read.table(ctx.path("cleared"))
    need(frame, {"id", "fecha", "kg", "levante", "cuenca", "latitud", "longitud"}, "The cleared areas")
    data = pandas.DataFrame({"site": frame["id"], "day": pandas.to_datetime(frame["fecha"]), "kg": frame["kg"].map(geo.number).astype(float), "method": frame["levante"].map(text), "basin": frame["cuenca"].map(text),
                             "lon": pandas.to_numeric(frame["longitud"], errors="coerce"), "lat": pandas.to_numeric(frame["latitud"], errors="coerce")})
    data = around(ctx, data)
    ctx.report["outside_neighborhoods"] = int(data["neighborhood"].isna().sum())
    data["month"] = data["day"].dt.strftime("%Y-%m")
    total = data.dropna(subset=["neighborhood"]).groupby(["neighborhood", "month"], as_index=False)["kg"].sum()
    return {"observations": pandas.DataFrame({"indicator": "dump-waste-removed", "place_type": "neighborhood", "place_id": total["neighborhood"], "period": total["month"], "value": total["kg"]}),
            "indicators": pandas.DataFrame([indicator("dump-waste-removed", "Waste taken from cleared dumps", "kg")]), "removals": data.drop(columns="month")}


def bus_trips(ctx):
    """Boardings of the city buses by stop, line, kind of day and hour, for each month."""
    db = ctx.db
    db.execute(f"CREATE TEMP TABLE trips AS SELECT * FROM read_parquet({listed(ctx, 'trips')})")
    stops = db.execute(f"SELECT id::INT AS stop, lon, lat FROM '{ctx.parent('montevideo-bus-stops', 'features')}'").df()
    ctx.register("stops", around(ctx, stops))
    db.execute("CREATE TEMP TABLE located AS SELECT trips.*, neighborhood, stops.stop IS NOT NULL AS known FROM trips LEFT JOIN stops USING (stop)")
    ctx.report["boardings"], ctx.report["at_stops_not_on_the_map"], ctx.report["months"] = db.execute("SELECT sum(passengers)::BIGINT, coalesce(sum(passengers) FILTER (NOT known), 0)::BIGINT, count(DISTINCT month) FROM located").fetchone()
    # A file can hold a few trips of the month before or after its own.
    db.execute("DELETE FROM located WHERE month IN (SELECT month FROM located GROUP BY month HAVING max(days) < 5)")
    parts = [f"SELECT '{i}' AS indicator, '{t}' AS place_type, {g} AS place_id, month AS period, sum({v})::DOUBLE AS value FROM located WHERE {g} IS NOT NULL GROUP BY ALL"
             for i, v in (("bus-boardings", "passengers"), ("bus-transfers", "coalesce(transfers, 0)")) for t, g in (("bus_stop", "CASE WHEN known THEN stop::VARCHAR END"), ("neighborhood", "neighborhood"), ("department", "'MO'"))]
    return {"observations": " UNION ALL ".join(parts), "trips": "SELECT month, stop, line, day_type, hour, sum(records)::BIGINT AS records, sum(passengers)::BIGINT AS passengers, coalesce(sum(transfers), 0)::BIGINT AS transfers, max(days) AS days FROM located GROUP BY ALL",
            "indicators": pandas.DataFrame([indicator("bus-boardings", "Bus boardings", "boardings"), indicator("bus-transfers", "Bus boardings that are transfers", "boardings", "bus-boardings")])}


def traffic_speed(ctx):
    """Average speed on the main avenues, by detector, kind of day and hour."""
    db = ctx.db
    db.execute(f"CREATE TEMP TABLE speeds AS SELECT * FROM read_parquet({listed(ctx, 'speed')})")
    # A broken detector can report averages above 200 km/h. Its whole month is left out.
    broken = "SELECT month, detector FROM speeds GROUP BY ALL HAVING sum(speed_sum) / nullif(sum(readings), 0) > 100"
    ctx.report["broken_detector_months"] = db.execute(f"SELECT count(*) FROM ({broken})").fetchone()[0]
    db.execute(f"DELETE FROM speeds WHERE (month, detector) IN ({broken})")
    db.execute("CREATE TEMP TABLE sites AS SELECT street, before, after, round(lon, 5) AS lon, round(lat, 5) AS lat, count(DISTINCT detector) AS lanes, max(month) AS last_month FROM speeds WHERE lon IS NOT NULL GROUP BY ALL")
    sites = db.execute("SELECT * FROM sites ORDER BY street, before, after, last_month DESC, lon, lat").df().drop_duplicates(["street", "before", "after"])
    sites["place_id"] = [geo.slug(f"{r.street} {r.before} {r.after}") for r in sites.itertuples()]
    sites = sites.drop_duplicates("place_id")
    ctx.register("ids", sites[["street", "before", "after", "place_id"]])
    db.execute("CREATE TEMP TABLE hours AS SELECT place_id AS site, month, day_type, hour, sum(records)::BIGINT AS records, sum(readings)::BIGINT AS readings, sum(speed_sum) AS total FROM speeds JOIN ids USING (street, before, after) GROUP BY ALL")
    places = stations([(f"{r.street}, {r.before} to {r.after}".title().replace(" To ", " to "), r.lon, r.lat) for r in sites.itertuples()], "traffic_detector").assign(place_id=sites["place_id"].to_list())
    rush = "day_type = 'weekday' AND hour IN (7, 8, 17, 18)"
    return {"places": places, "hourly": "SELECT site, month, day_type, hour, records, readings, round(total / nullif(readings, 0), 1) AS speed FROM hours",
            "observations": f"""SELECT 'traffic-speed' AS indicator, 'traffic_detector' AS place_type, site AS place_id, month AS period, round(sum(total) / sum(readings), 1) AS value FROM hours GROUP BY ALL HAVING sum(readings) >= 500
                UNION ALL SELECT 'rush-hour-speed', 'traffic_detector', site, month, round(sum(total) / sum(readings), 1) FROM hours WHERE {rush} GROUP BY ALL HAVING sum(readings) >= 100""",
            "indicators": pandas.DataFrame([indicator("traffic-speed", "Average traffic speed", "km/h"), indicator("rush-hour-speed", "Traffic speed at rush hour", "km/h", "traffic-speed", "Working days from 7 to 9 and from 17 to 19.")])}


def furniture(ctx):
    """Benches, bins, toilets and other city equipment. The city's files hold UTF-8 text marked as another encoding."""
    data = collect(ctx, ctx.source["options"]["layers"])

    def fixed(value):
        try:
            return value.encode("latin-1").decode("utf-8") if isinstance(value, str) else value
        except (UnicodeEncodeError, UnicodeDecodeError):
            return value

    for name in ("name", "address"):
        data[name] = data[name].map(fixed)
    data["properties"] = [json.dumps({k: fixed(v) for k, v in json.loads(p).items()}, ensure_ascii=False, sort_keys=True) for p in data["properties"]]
    return {"features": data}
