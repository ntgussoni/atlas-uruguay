"""Ministry of the Interior: reports and homicides, published as totals only."""
import calendar

import pandas

from .. import geo, read
from ..fetch import SourceError
from .common import indicator

# Explicit source-name variants, reviewed against the official 62-neighborhood layer.
# No fuzzy matching: unclassified or unknown locations remain excluded and are counted.
NEIGHBORHOODS = {
    "PQUE BATLLE V DOLORES": "PQUE BATLLE VILLA DOLORES",
    "PTA RIELES BELLA ITALIA": "PUNTA RIELES BELLA ITALIA",
    "MERCADO MODELO BOLIVAR": "MERCADO MODELO Y BOLIVAR",
    "TRES OMBUES VICTORIA": "TRES OMBUES PBLO VICTORIA",
    "CASTRO P CASTELLANOS": "CASTRO CASTELLANOS",
    "LA FIGURITA": "FIGURITA",
}
OFFENSES = {"HURTO": ("theft", "Theft"), "RAPINA": ("robbery", "Robbery"), "LESIONES": ("injuries", "Injuries"),
            "VIOLENCIA DOMESTICA": ("domestic-violence", "Domestic violence reports"), "ABIGEATO": ("cattle-theft", "Cattle theft")}
VICTIMS = {"DE VEHICULO": "Vehicle theft", "EN INT DE VEHICULO": "Theft from vehicles", "A TRANSEUNTE ARREBATO": "Snatch theft from pedestrians",
           "COMERCIO": "Businesses", "CASA DE FAMILIA": "Homes", "TRANSEUNTE": "Pedestrians", "MOTOCICLISTA": "Motorcyclists",
           "AUTOMOVILISTA": "Motorists", "REPARTIDOR": "Delivery workers", "TAXIMETRISTA": "Taxi drivers", "MENOR": "Minors",
           "OMNIBUS": "Buses", "OTROS": "Other recorded types", "SIN DATO": "Not recorded", "SIN DATOS": "Not recorded"}


def lookup(ctx, name, values, function):
    """A small table with the reviewed meaning of each distinct value."""
    frame = pandas.DataFrame({"raw": list(values)})
    frame["value"] = pandas.array([function(v) for v in frame["raw"]], dtype="string")
    ctx.register(f"_{name}", frame)
    ctx.db.execute(f"CREATE TEMP TABLE {name} AS SELECT * FROM _{name}")


def last_complete_month(day):
    """The month of the last record, or the one before when it stops short of its end."""
    if day.day == calendar.monthrange(day.year, day.month)[1]:
        return f"{day.year:04}-{day.month:02}"
    return f"{day.year - (day.month == 1):04}-{(day.month - 2) % 12 + 1:02}"


def observations(db, relation, indicator, places, period="month"):
    """Count rows of a relation per place. Returns SQL."""
    return " UNION ALL ".join(
        f"SELECT {indicator} AS indicator, '{kind}' AS place_type, {column} AS place_id, {period} AS period, count(*)::DOUBLE AS value "
        f"FROM {relation} WHERE {column} IS NOT NULL {extra} GROUP BY ALL" for kind, column, extra in places)


def reports(ctx):
    db, path = ctx.db, read.utf8(ctx.path("reports"))
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv('{path}', delim=';', header=true, all_varchar=true, quote='\"')")
    columns = {row[0] for row in db.execute("DESCRIBE raw").fetchall()}
    if missing := {"DELITO", "VICT_RAP", "VICT_HUR", "TENTATIVA", "FECHA", "HORA", "DIA_SEMANA", "DEPTO", "JURISDICCION", "BARRIO_MONTEVIDEO"} - columns:
        raise SourceError(f"The crime file no longer has {', '.join(sorted(missing))}")
    distinct = lambda column: [r[0] for r in db.execute(f"SELECT DISTINCT {column} FROM raw").fetchall()]
    places = db.execute(f"SELECT name, place_id FROM '{ctx.parent('montevideo-neighborhoods', 'places')}'").fetchall()
    barrios = {geo.normalize(name): ident for name, ident in places}
    known = {r[0] for r in db.execute(f"SELECT place_id FROM '{ctx.parent('police-precincts', 'places')}' WHERE place_type='police_precinct'").fetchall()}

    def barrio(value):
        name = geo.normalize(value)
        return barrios.get(NEIGHBORHOODS.get(name, name))

    lookup(ctx, "offenses", distinct("DELITO"), lambda v: OFFENSES.get(geo.normalize(v), (None,))[0])
    lookup(ctx, "departments", distinct("DEPTO"), geo.department)
    lookup(ctx, "barrios", distinct("BARRIO_MONTEVIDEO"), barrio)
    lookup(ctx, "victims", {*distinct("VICT_HUR"), *distinct("VICT_RAP")}, geo.slug)
    db.execute("""CREATE TEMP TABLE reports AS SELECT o.value AS offense, d.value AS department, b.value AS neighborhood,
        d.value || '-' || lpad(regexp_extract(JURISDICCION, 'SECCIONAL\\s+(\\d+)', 1), 2, '0') AS precinct,
        CASE o.value WHEN 'theft' THEN 'theft-' || h.value WHEN 'robbery' THEN 'robbery-' || r.value END AS detail,
        try_strptime(FECHA, '%d.%m.%Y')::DATE AS day, JURISDICCION AS stated, TENTATIVA = 'SI' AS attempted,
        try_cast(HORA AS TINYINT) AS hour
        FROM raw LEFT JOIN offenses o ON o.raw IS NOT DISTINCT FROM DELITO LEFT JOIN departments d ON d.raw IS NOT DISTINCT FROM DEPTO
        LEFT JOIN barrios b ON b.raw IS NOT DISTINCT FROM BARRIO_MONTEVIDEO LEFT JOIN victims h ON h.raw IS NOT DISTINCT FROM VICT_HUR
        LEFT JOIN victims r ON r.raw IS NOT DISTINCT FROM VICT_RAP""")
    ctx.register("_known", pandas.DataFrame({"id": sorted(known)}))
    db.execute("UPDATE reports SET precinct = NULL WHERE precinct IS NULL OR length(precinct) < 5 OR precinct NOT IN (SELECT id FROM _known)")
    db.execute("UPDATE reports SET neighborhood = NULL WHERE department IS DISTINCT FROM 'MO'")
    for key, sql in {"rows": "true", "invalid_date": "day IS NULL", "before_2013": "day < DATE '2013-01-01'", "unknown_offense": "offense IS NULL",
                     "unknown_department": "department IS NULL", "without_precinct": "precinct IS NULL",
                     "montevideo_without_neighborhood": "department = 'MO' AND neighborhood IS NULL AND day >= DATE '2013-01-01'",
                     "montevideo_matched": "department = 'MO' AND neighborhood IS NOT NULL AND day >= DATE '2013-01-01'"}.items():
        ctx.report[key] = db.execute(f"SELECT count(*) FROM reports WHERE {sql}").fetchone()[0]
    first, last = db.execute("SELECT min(day), max(day) FROM reports WHERE day >= DATE '2013-01-01'").fetchone()
    final = last_complete_month(last)
    ctx.report["first_day"], ctx.report["last_day"] = str(first), str(last)
    db.execute(f"""CREATE TEMP TABLE counted AS SELECT *, strftime(day, '%Y-%m') AS month FROM reports
        WHERE day >= DATE '2013-01-01' AND strftime(day, '%Y-%m') <= '{final}' AND offense IS NOT NULL""")
    # Domestic violence is never broken down to police precincts, where counts are small.
    areas = [("department", "department", ""), ("police_precinct", "precinct", "AND offense <> 'domestic-violence'"), ("neighborhood", "neighborhood", "")]
    details = [(kind, column, extra + " AND detail IS NOT NULL") for kind, column, extra in areas]
    found = {r[0] for r in db.execute("SELECT DISTINCT detail FROM counted WHERE detail IS NOT NULL").fetchall()}
    names = {geo.slug(k): v for k, v in VICTIMS.items()}
    indicators = [{"indicator": i, "label": label, "unit": "reports", "parent": None, "description": key.title()} for key, (i, label) in OFFENSES.items()]
    for detail in sorted(found):
        parent, _, victim = detail.partition("-")
        indicators.append({"indicator": detail, "label": f"{parent.title()} · {names.get(victim, victim)}", "unit": "reports", "parent": parent, "description": None})
    db.execute(f"CREATE TEMP TABLE observations AS {observations(db, 'counted', 'offense', areas)} UNION ALL {observations(db, 'counted', 'detail', details)}")
    db.execute("""CREATE TEMP TABLE by_hour AS SELECT year(day) AS year, department, offense, isodow(day) AS weekday, hour, attempted, count(*) AS reports
        FROM counted WHERE offense <> 'domestic-violence' AND department IS NOT NULL GROUP BY ALL""")
    return {"observations": "SELECT * FROM observations", "indicators": pandas.DataFrame(indicators), "by_hour": "SELECT * FROM by_hour"}


def monthly(ctx, frame, day, department, names, prefix=""):
    """Totals per month and department for a list of records, where `names` maps an indicator to a row mask."""
    codes, months = frame[department].map(geo.department), day.dt.strftime("%Y-%m")
    ctx.report["rows"] += len(frame)
    ctx.report["without_department"] += int(codes.isna().sum())
    ctx.report["invalid_date"] += int(day.isna().sum())
    parts = []
    for ident, mask in names.items():
        # The country total keeps the records whose department is not stated.
        data = pandas.DataFrame({"place_id": codes[mask], "period": months[mask]}).dropna(subset="period")
        parts.append(data.groupby(["place_id", "period"]).size().rename("value").reset_index().assign(indicator=ident, place_type="department"))
        parts.append(data.groupby("period").size().rename("value").reset_index().assign(indicator=ident, place_type="country", place_id="UY"))
    return pandas.concat(parts, ignore_index=True)[["indicator", "place_type", "place_id", "period", "value"]].astype({"value": float})


def homicides(ctx):
    frame = read.table(ctx.path("homicides"))
    day = pandas.to_datetime(frame["FECHA"], format="%d.%m.%Y", errors="coerce")
    everyone = pandas.Series(True, index=frame.index)
    # Weapon and motive are published for the country only: by department they could point to one case.
    result = monthly(ctx, frame, day, "DEPARTAMENTO", {"homicides": everyone})
    rows = [indicator("homicides", "Homicide victims", "victims")]
    years = day.dt.strftime("%Y")
    for column, parent, label in (("ARMAREC", "weapon", "Weapon"), ("MOTIVO_APARENTE", "motive", "Apparent motive")):
        counts = pandas.DataFrame({"raw": frame[column], "period": years}).dropna().groupby(["raw", "period"]).size()
        for (raw, period), value in counts.items():
            ident = f"{parent}-{geo.slug(raw)}"
            result.loc[len(result)] = [ident, "country", "UY", period, float(value)]
            if all(r["indicator"] != ident for r in rows):
                rows.append(indicator(ident, f"{label} · {raw.capitalize()}", "victims", "homicides"))
    result = result.groupby(["indicator", "place_type", "place_id", "period"], as_index=False)["value"].sum()
    return {"observations": result, "indicators": pandas.DataFrame(rows)}


def records(ctx, key):
    parts = []
    for file in ctx.files(key):
        frame = read.table(file.path) if file.ext == ".csv" else pandas.read_excel(file.path, dtype=str, keep_default_na=False)
        frame.columns = [geo.normalize(c) for c in frame.columns]
        if not len(frame):
            # The ministry publishes placeholders for years that it has not loaded.
            ctx.report["empty_files"] += 1
            continue
        parts.append(frame)
    if not parts:
        raise SourceError(f"{ctx.id}: every {key} file is empty")
    return pandas.concat(parts, ignore_index=True)


def gender_violence(ctx):
    events, victims = records(ctx, "events"), records(ctx, "victims")
    result, rows = [], []
    label = ctx.source["options"]["label"]
    split = ctx.source["options"].get("types", False)
    for frame, name, unit in ((events, "reports", "reports"), (victims, "victims", "victims")):
        day = pandas.to_datetime(frame["INGRESO" if name == "reports" else "FECHA DE INGRESO"].str[:10].str.replace("/", "-"), format="%Y-%m-%d", errors="coerce")
        masks = {name: pandas.Series(True, index=frame.index)}
        rows.append(indicator(name, f"{label} · {name}", unit))
        if split:
            for raw in sorted(frame["TITULO"].unique()):
                masks[f"{name}-{geo.slug(raw)}"] = frame["TITULO"] == raw
                rows.append(indicator(f"{name}-{geo.slug(raw)}", f"{raw.capitalize()} · {name}", unit, name))
        data = monthly(ctx, frame, day, "DEPARTAMENTO", masks)
        result.append(data)
    return {"observations": pandas.concat(result, ignore_index=True), "indicators": pandas.DataFrame(rows)}


def women(ctx):
    """Yearly totals for the country, and totals over all years by department. Never a cross of both."""
    result, rows = [], []
    for key, label in (("domestic", "Women killed in domestic homicides"), ("gender", "Women killed because of their gender")):
        frame = read.table(ctx.path(key))
        frame.columns = [geo.normalize(c) for c in frame.columns]
        years = sorted(frame["ANO"].unique())
        rows.append(indicator(key, label, "victims"))
        rows.append(indicator(f"{key}-all-years", f"{label} · all years", "victims", key, "Total of every year in the file, by department."))
        for year, value in frame.groupby("ANO").size().items():
            result.append([key, "country", "UY", year, float(value)])
        codes = frame["DEPARTAMENTO"].map(geo.department)
        ctx.report[f"{key}_without_department"] = int(codes.isna().sum())
        for code, value in codes.dropna().value_counts().items():
            result.append([f"{key}-all-years", "department", code, f"{years[0]}/{years[-1]}", float(value)])
    return {"observations": pandas.DataFrame(result, columns=["indicator", "place_type", "place_id", "period", "value"]), "indicators": pandas.DataFrame(rows)}
