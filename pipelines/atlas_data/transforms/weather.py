"""INUMET hourly observations, summarized by day and by month for each station."""
import pandas

from .. import geo, read
from ..fetch import SourceError
from .common import indicator


def run(ctx):
    options, db = ctx.source["options"], ctx.db
    column = options["column"]
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv('{read.utf8(ctx.path('hourly'))}', delim=';', header=true, all_varchar=true)")
    columns = {r[0] for r in db.execute("DESCRIBE raw").fetchall()}
    if not {"fecha", "estacion_id", column} <= columns:
        raise SourceError(f"The weather file changed: {sorted(columns)}")
    db.execute(f"""CREATE TEMP TABLE hourly AS SELECT estacion_id AS station, try_cast(fecha AS TIMESTAMP) AS moment,
        try_cast(replace({column}, ',', '.') AS DOUBLE) AS value FROM raw WHERE estacion_id IS NOT NULL""")
    low, high = options["range"]
    ctx.report["rows"] = db.execute("SELECT count(*) FROM hourly").fetchone()[0]
    ctx.report["without_value"] = db.execute("SELECT count(*) FROM hourly WHERE value IS NULL OR moment IS NULL").fetchone()[0]
    ctx.report["impossible_values"] = db.execute(f"SELECT count(*) FROM hourly WHERE value NOT BETWEEN {low} AND {high}").fetchone()[0]
    db.execute(f"""CREATE TEMP TABLE valid AS SELECT station, moment, avg(value) AS value FROM hourly
        WHERE moment IS NOT NULL AND value BETWEEN {low} AND {high} GROUP BY ALL""")
    ctx.report["repeated_hours"] = ctx.report["rows"] - ctx.report["without_value"] - ctx.report["impossible_values"] - db.execute("SELECT count(*) FROM valid").fetchone()[0]
    names = [r[0] for r in db.execute("SELECT DISTINCT station FROM valid ORDER BY 1").fetchall()]
    stations = pandas.DataFrame({"station": names, "place_id": [geo.slug(n) for n in names], "name": [n.removesuffix(" G3") for n in names]})
    ctx.register("stations", stations)
    parts, meaning = [], []
    for ident, (label, unit, sql) in options["measures"].items():
        meaning.append(indicator(ident, label, unit))
        # Months with fewer than 90% of their hours would give misleading totals.
        parts.append(f"""SELECT '{ident}' AS indicator, 'weather_station' AS place_type, place_id, strftime(moment, '%Y-%m') AS period, round({sql}, 2) AS value
            FROM valid JOIN stations USING (station) GROUP BY ALL HAVING count(*) >= 0.9 * 24 * day(last_day(any_value(moment)::DATE))""")
    return {"places": stations[["place_id", "name"]].assign(place_type="weather_station", parent_id="UY"),
            "indicators": pandas.DataFrame(meaning), "observations": " UNION ALL ".join(parts),
            "daily": """SELECT place_id AS station, moment::DATE AS day, count(*) AS hours, round(sum(value), 2) AS total, round(avg(value), 2) AS mean,
                min(value) AS lowest, max(value) AS highest FROM valid JOIN stations USING (station) GROUP BY ALL"""}
