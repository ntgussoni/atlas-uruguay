"""OSE operational requests, main breaks and water quality."""
import re

import pandas

from .. import geo, read
from ..fetch import SourceError
from .common import indicator, need

# id: (label, condition over the columns of a request)
REQUESTS = {
    "water-requests": ("Water and sewer requests", "true"),
    "no-water": ("Requests that report no water", "no_water = 'AUSENCIA AGUA'"),
    "low-pressure": ("Requests that report low pressure", "low_pressure = 'BAJA PRESION'"),
    "leaks": ("Reported leaks", "kind LIKE '%Denuncia de P%rdida%'"),
    "sewer-requests": ("Sewer requests outside Montevideo", "kind LIKE '%Saneamiento del Interior%'"),
    "water-quality-requests": ("Requests about water quality", "kind LIKE '%Calidad del Agua%'"),
}


def departments(db, view, column):
    names = pandas.DataFrame({"raw": [r[0] for r in db.execute(f"SELECT DISTINCT {column} FROM {view}").fetchall()]})
    names["department"] = names["raw"].map(geo.department)
    return names


# Names that OSE writes in its own way.
SHORT = {"CDAD": "CIUDAD", "STA": "SANTA", "STO": "SANTO", "CTES": "CORRIENTES", "GRAL": "GENERAL", "CNEL": "CORONEL", "PTO": "PUERTO", "PTA": "PUNTA", "PBLO": "PUEBLO", "BRIO": "BARRIO", "STGO": "SANTIAGO"}
ALIAS = {("SJ", "SAN JOSE"): "SAN JOSE DE MAYO", ("CO", "COLONIA"): "COLONIA DEL SACRAMENTO", ("CA", "SUAREZ"): "JOAQUIN SUAREZ", ("CA", "SAUCE"): "SAUCE"}
SMALL = {"DE", "DEL", "LA", "LAS", "LOS", "EL", "Y"}


def words(name):
    return [SHORT.get(w, w) for w in re.findall(r"[A-Z]+|[0-9]+", re.sub(r"(?<=[A-Z])[0-9]$", "", geo.normalize(name))) if w not in SMALL]


def towns(ctx, pairs):
    """Census town of each (department, name) that OSE uses.

    OSE shortens names: P.DEL PLATA is PARQUE DEL PLATA. A short name counts only
    when a single town of the department fits it.
    """
    rows = ctx.db.execute(f"SELECT department, name, place_id FROM '{ctx.parent('census-areas', 'places')}' WHERE place_type = 'census_locality'").fetchall()
    exact = {(d, geo.normalize(n)): i for d, n, i in rows}
    split = {}
    for department, name, ident in rows:
        split.setdefault(department, []).append((words(name), ident))
    found = {}
    for department, name in pairs:
        ident = exact.get((department, ALIAS.get((department, geo.normalize(name)), geo.normalize(name))))
        parts = words(name)
        if ident is None and parts:
            for same in (lambda full: full == parts, lambda full: "." in name and len(full) == len(parts) and all(f.startswith(p) for f, p in zip(full, parts))):
                fits = {i for full, i in split.get(department, []) if same(full)}
                if len(fits) == 1:
                    ident = fits.pop()
                    break
                if fits:
                    break
        found[(department, name)] = ident
    return found


def requests(ctx):
    """Requests by department and month, and how long they took."""
    db, files = ctx.db, []
    for file in ctx.files("requests"):
        files += [str(p) for p in (ctx.unpack(file.path, r"\.csv$") if file.ext == ".zip" else [file.path])]
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({files}, header=true, delim=';', quote='\"', all_varchar=true)")
    columns = {r[0] for r in db.execute("DESCRIBE raw").fetchall()}
    if missing := {"departamento", "fecha_ingreso", "id_reclamo_operativo_m", "id_tipo_reclamo_operativo", "ausencia_agua", "baja_presion", "tiempo_resolucion_minutos"} - columns:
        raise SourceError(f"The requests file no longer has {', '.join(sorted(missing))}")
    names = departments(db, "raw", "departamento")
    ctx.register("names", names)
    db.execute("""CREATE TEMP TABLE requests AS SELECT DISTINCT ON (id_reclamo_operativo_m) department, regexp_replace(trim(id_tipo_reclamo_operativo), '\\s+', ' ', 'g') AS kind, ausencia_agua AS no_water, baja_presion AS low_pressure,
        replace(left(fecha_ingreso, 7), '/', '-') AS month, try_cast(tiempo_resolucion_minutos AS DOUBLE) AS minutes
        FROM raw LEFT JOIN names ON names.raw = departamento ORDER BY id_reclamo_operativo_m, fecha_resuelto_sistema DESC""")
    ctx.report["rows"] = db.execute("SELECT count(*) FROM raw").fetchone()[0]
    ctx.report["requests"] = db.execute("SELECT count(*) FROM requests").fetchone()[0]
    ctx.report["without_department"] = db.execute("SELECT count(*) FROM requests WHERE department IS NULL").fetchone()[0]
    # The files hold what was resolved each year, so months before the first file are not complete.
    db.execute("DELETE FROM requests WHERE month < '2019-01' OR month IS NULL")
    parts = []
    for place, group in (("department", "department"), ("country", "'UY'")):
        extra = "AND department IS NOT NULL" if place == "department" else ""
        for ident, (_, condition) in REQUESTS.items():
            parts.append(f"SELECT '{ident}' AS indicator, '{place}' AS place_type, {group} AS place_id, month AS period, count(*)::DOUBLE AS value FROM requests WHERE {condition} {extra} GROUP BY ALL")
        parts.append(f"SELECT 'no-water-hours', '{place}', {group}, month, round(median(minutes) / 60, 1) FROM requests WHERE no_water = 'AUSENCIA AGUA' AND minutes > 0 {extra} GROUP BY ALL HAVING count(*) >= 10")
    return {"observations": " UNION ALL ".join(parts), "indicators": pandas.DataFrame([indicator(i, label, "requests", None if i == "water-requests" else "water-requests") for i, (label, _) in REQUESTS.items()]
                                                                                      + [indicator("no-water-hours", "Hours to resolve a report of no water", "hours", None, "Median, in months with at least ten reports.")]),
            "kinds": "SELECT department, month, kind, count(*) AS requests, round(median(minutes) FILTER (minutes > 0) / 60, 1) AS median_hours FROM requests GROUP BY ALL"}


def breaks(ctx):
    """Water main breaks by town and month."""
    frame = pandas.concat([read.table(file.path) for file in ctx.files("breaks")], ignore_index=True)
    need(frame, {"ANIO", "MES", "DEPARTAMENTO", "LOCALIDAD", "NRO_ROTURAS_RED_AGUA"}, "The breaks file")
    data = pandas.DataFrame({"department": frame["DEPARTAMENTO"].map(geo.department), "locality": frame["LOCALIDAD"], "month": frame["ANIO"] + "-" + frame["MES"].str.zfill(2), "breaks": pandas.to_numeric(frame["NRO_ROTURAS_RED_AGUA"])})
    if data["department"].isna().any():
        raise SourceError("A department name is not recognized")
    data = data.groupby(["department", "locality", "month"], as_index=False)["breaks"].sum()
    places = towns(ctx, set(zip(data["department"], data["locality"])))
    data["place_id"] = [places[pair] for pair in zip(data["department"], data["locality"])]
    ctx.report["towns"], ctx.report["towns_not_on_the_map"] = len(places), sum(v is None for v in places.values())
    parts = [data.groupby(["place_id", "month"], as_index=False)["breaks"].sum().assign(place_type="census_locality"),
             data.groupby(["department", "month"], as_index=False)["breaks"].sum().rename(columns={"department": "place_id"}).assign(place_type="department"),
             data.groupby("month", as_index=False)["breaks"].sum().assign(place_type="country", place_id="UY")]
    rows = pandas.concat(parts, ignore_index=True).rename(columns={"month": "period", "breaks": "value"}).assign(indicator="water-main-breaks")
    return {"observations": rows[["indicator", "place_type", "place_id", "period", "value"]], "breaks": data, "indicators": pandas.DataFrame([indicator("water-main-breaks", "Water main breaks", "breaks")])}


def quality(ctx):
    """Drinking water tests by town and quarter."""
    frame = pandas.concat([read.table(ctx.path(key)) for key in ("bacteria", "chemistry")], ignore_index=True)
    need(frame, {"ANIO", "TRIMESTRE", "DEPARTAMENTO", "LOCALIDAD", "PARAMETRO", "ID_MUESTRA_M", "VALOR"}, "The quality file")
    value = frame["VALOR"].str.strip()
    word = value.map(geo.normalize)
    kinds = {"COLIFORMES TOTALES": "coliforms", "ESCHERICHIA COLI": "e-coli", "PH": "ph", "TURBIDEZ": "turbidity", "COLOR VERDADERO": "color", "OLOR": "odor"}
    data = pandas.DataFrame({"quarter": frame["ANIO"] + "-Q" + frame["TRIMESTRE"].str.extract(r"(\d)")[0], "department": frame["DEPARTAMENTO"].map(geo.department), "locality": frame["LOCALIDAD"],
                             "test": frame["PARAMETRO"].map(lambda v: kinds.get(geo.normalize(v))), "number": value.str.lstrip("<>").map(geo.number)})
    ctx.report["unknown_tests"], ctx.report["without_department"] = int(data["test"].isna().sum()), int(data["department"].isna().sum())
    bacteria = data["test"].isin(["coliforms", "e-coli"])
    absent = word.eq("AUSENCIA") | value.str.startswith("<") | data["number"].eq(0)
    data["found"] = pandas.Series(pandas.NA, index=data.index, dtype="boolean")
    data.loc[bacteria, "found"] = ~absent[bacteria]
    data.loc[data["test"].eq("odor"), "found"] = word.str.startswith("NO CARACTER")[data["test"].eq("odor")]
    data = data.dropna(subset=["test", "department", "quarter"])
    data = data.dropna(subset=["locality"])
    places = towns(ctx, set(zip(data["department"], data["locality"])))
    data["place_id"] = [places[pair] for pair in zip(data["department"], data["locality"])]
    ctx.report["towns"], ctx.report["towns_not_on_the_map"] = len(places), sum(v is None for v in places.values())
    ctx.register("tests", data)
    ctx.db.execute("CREATE TEMP TABLE results AS SELECT * FROM tests")
    measures = {"e-coli": ("Tests that found E. coli", "%", "100 * avg(found::INT)"), "coliforms": ("Tests that found coliforms", "%", "100 * avg(found::INT)"),
                "odor": ("Tests with an unusual smell", "%", "100 * avg(found::INT)"), "turbidity": ("Turbidity", "NTU", "median(number)"), "ph": ("pH", "pH", "median(number)")}
    # A share over a handful of tests says little.
    parts = [f"SELECT '{i}' AS indicator, '{place}' AS place_type, {group} AS place_id, quarter AS period, round({sql}, 2) AS value FROM results WHERE test = '{i}' AND {group} IS NOT NULL GROUP BY ALL HAVING count(*) >= 5 AND ({sql}) IS NOT NULL"
             for i, (_, _, sql) in measures.items() for place, group in (("census_locality", "place_id"), ("department", "department"), ("country", "'UY'"))]
    return {"observations": " UNION ALL ".join(parts), "indicators": pandas.DataFrame([indicator(i, label, unit, None, "Quarters with at least five tests.") for i, (label, unit, _) in measures.items()]),
            "tests": "SELECT department, locality, any_value(place_id) AS place_id, quarter, test, count(*) AS tests, count(*) FILTER (found) AS found, median(number) AS median FROM results GROUP BY ALL"}
