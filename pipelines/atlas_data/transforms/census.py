"""Census areas with their population, and totals from the anonymous 2023 records."""
import json
import re

import pandas

from .. import geo, read
from ..fetch import SourceError
from .boundaries import frame as outlines
from .common import COLUMNS, indicator


def code(value, width):
    return str(int(float(value))).zfill(width)


MEASURES = {"population": "POB_TOT_23", "men": "POB_TOT_HOM_23", "women": "POB_TOT_MUJ_23", "dwellings": "TOT_VIV_SP_23", "occupied-dwellings": "VIV_OCUP_SP_23"}


# INE writes some Montevideo neighborhoods differently from the city.
NAMES = {"CASTRO P CASTELLANOS": "CASTRO CASTELLANOS", "LA FIGURITA": "FIGURITA", "MERCADO MODELO BOLIVAR": "MERCADO MODELO Y BOLIVAR", "PQUE BATLLE V DOLORES": "PQUE BATLLE VILLA DOLORES",
         "PTA RIELES BELLA ITALIA": "PUNTA RIELES BELLA ITALIA", "TRES OMBUES VICTORIA": "TRES OMBUES PBLO VICTORIA", "VILLA GARCIA MANGA RUR": "VILLA GARCIA MANGA RURAL"}


def neighborhood(name):
    name = geo.normalize(name)
    return NAMES.get(name, name)


def areas(ctx):
    """Departments, sections, segments, towns and Montevideo neighborhoods of the 2023 census, with their totals."""
    found = {p.stem: p for p in ctx.unpack(ctx.path("areas"), r"\.gpkg$")}

    def load(name):
        if name not in found:
            raise SourceError(f"The census file no longer has {name}: {sorted(found)}")
        data = read.geometry(found[name])
        data["department"] = data["DEPTO"].map(geo.department_number)
        # The disputed border area repeats the total of Artigas.
        data = data[data["department"].notna() & ~data["NOMDEPTO"].str.contains("CONTESTADO")].copy()
        if (pandas.to_numeric(data[MEASURES["population"]]) != pandas.to_numeric(data[MEASURES["men"]]) + pandas.to_numeric(data[MEASURES["women"]])).any():
            raise SourceError(f"{name}: men and women do not add up to the population")
        return data

    neighborhoods = dict(ctx.db.execute(f"SELECT name, place_id FROM '{ctx.parent('montevideo-neighborhoods', 'places')}' WHERE place_type = 'neighborhood'").fetchall())
    neighborhoods = {geo.normalize(name): ident for name, ident in neighborhoods.items()}
    places, parts = [], []
    for name, kind, ident, title in (
            ("depto_23_pg", "department", lambda r: r.department, None),
            ("sc_23_pg", "census_section", lambda r: f"{r.department}-{code(r.SECC, 2)}", lambda r: f"Sección censal {int(r.SECC)}"),
            ("sg_23_pg", "census_segment", lambda r: f"{r.department}-{code(r.SECC, 2)}-{code(r.SEG, 3)}", lambda r: f"{str(r.NOMLOC).title()} · {code(r.SECC, 2)}-{code(r.SEG, 3)}"),
            ("loc_23_pg", "census_locality", lambda r: f"{r.department}-{str(r.CODLOC)[-3:]}", lambda r: str(r.NOMLOC).title()),
            ("barrios_mvd_23_pg", "neighborhood", lambda r: neighborhoods.get(neighborhood(r.NOMBARRIOINE)), None)):
        data = load(name)
        data["place_id"] = [ident(r) for r in data.itertuples()]
        ctx.report[f"{name}_unknown"] = int(data["place_id"].isna().sum())
        data = data[data["place_id"].notna()]
        if title:
            data["name"] = [title(r) for r in data.itertuples()]
            shapes = data.dissolve("place_id", as_index=False, aggfunc={"name": "first", "department": "first"})
            places += [{"place_type": kind, "place_id": r.place_id, "name": r.name, "department": r.department, "parent_id": r.place_id[:5] if kind == "census_segment" else r.department, "geometry": r.geometry}
                       for r in shapes.itertuples()]
        for measure, column in MEASURES.items():
            sums = pandas.to_numeric(data[column]).groupby(data["place_id"]).sum()
            parts.append(pandas.DataFrame({"indicator": measure, "place_type": kind, "place_id": sums.index, "period": "2023", "value": sums.values}))
            if kind == "department":
                parts.append(pandas.DataFrame([[measure, "country", "UY", "2023", float(sums.sum())]], columns=COLUMNS))
    return {"places": outlines(places), "observations": pandas.concat(parts, ignore_index=True), "indicators": pandas.DataFrame([
        indicator("population", "Population", "people"), indicator("men", "Men", "people", "population"), indicator("women", "Women", "people", "population"),
        indicator("dwellings", "Dwellings", "dwellings", None, "Occupied and empty."), indicator("occupied-dwellings", "Occupied dwellings", "dwellings", "dwellings")])}


def history(ctx):
    """Population of towns since 1963, and of the 2011 census segments since 1996."""
    towns = ctx.db.execute(f"SELECT department, name, place_id FROM '{ctx.parent('census-areas', 'places')}' WHERE place_type = 'census_locality'").fetchall()
    known, parts = {(d, geo.normalize(n)): i for d, n, i in towns}, []
    for feature in json.loads(ctx.path("localities").read_text(encoding="utf-8"))["features"]:
        row = feature["properties"]
        place = known.get((geo.department(row["NOMBDEPTO"]), geo.normalize(row["NOMBLOC"])))
        ctx.report["towns_matched" if place else "towns_not_matched"] += 1
        if place:
            parts += [["past-population", "census_locality", place, year, float(row[f"Censo{year}"])] for year in ("1963", "1975", "1985", "1996", "2004", "2011") if row.get(f"Censo{year}") is not None]
    data = read.geometry(ctx.path("segments"))
    unnamed = data["SEGM"].fillna("").astype(str).str.strip().eq("") | data["SECC"].fillna("").astype(str).str.strip().eq("")
    ctx.report["segments_without_code"] = int(unnamed.sum())
    data = data[~unnamed & data["geometry"].notna()].copy()
    data["department"] = data["DPTO"].map(geo.department_number)
    data["place_id"] = [f"{d}-{code(s, 2)}-{code(g, 3)}" for d, s, g in zip(data["department"], data["SECC"], data["SEGM"])]
    counts = data.drop(columns="geometry").groupby("place_id")[["POB_96", "POB_04", "POB_11"]].sum(min_count=1)
    places = [{"place_type": "census_segment_2011", "place_id": r.place_id, "name": f"{str(r.NOMBLOC).title()} · {r.place_id[3:]}", "department": r.department, "parent_id": r.department, "geometry": r.geometry}
              for r in data.dissolve("place_id", as_index=False).itertuples()]
    for column, year in (("POB_96", "1996"), ("POB_04", "2004"), ("POB_11", "2011")):
        parts += [["past-population", "census_segment_2011", place, year, float(value)] for place, value in counts[column].dropna().items()]
    return {"places": outlines(places), "observations": pandas.DataFrame(parts, columns=COLUMNS).drop_duplicates(COLUMNS[:4]),
            "indicators": pandas.DataFrame([indicator("past-population", "Population in earlier censuses", "people")])}


# `age` is the first year of the five-year group.
# indicator: (label, unit, condition that counts, condition that answers). The share is counted over the answers.
PEOPLE = {
    "age-0-14": ("Aged 0 to 14", "age <= 10", "age IS NOT NULL"),
    "age-15-29": ("Aged 15 to 29", "age BETWEEN 15 AND 25", "age IS NOT NULL"),
    "age-65": ("Aged 65 or more", "age >= 65", "age IS NOT NULL"),
    "born-abroad": ("Born abroad", "EXTRANJERO = '2'", "EXTRANJERO IN ('1', '2')"),
    "employed": ("Working, aged 12 or more", "POBPCOAC = '2'", "POBPCOAC IN ('2', '3', '4', '5')"),
    "unemployed": ("Looking for work, among those working or looking", "POBPCOAC = '3'", "POBPCOAC IN ('2', '3')"),
    "university": ("Reached university, aged 25 or more", "NIVELEDU IN ('9', '10')", "NIVELEDU NOT IN ('0', '7777', '8888', '9898', '9999') AND age >= 25"),
}
HOMES = {
    "owner": ("Homes owned by their household", "HOGTE01 = '1'", "HOGTE01 IN ('1', '2', '3', '4')"),
    "renting": ("Homes that are rented", "HOGTE01 = '3'", "HOGTE01 IN ('1', '2', '3', '4')"),
    "sewer": ("Homes connected to the sewer", "HOGSH03 = '1'", "HOGSH03 IN ('1', '2', '3', '4')"),
    "internet": ("Homes with internet", "HOGCE11 = '1'", "HOGCE11 IN ('1', '2')"),
    "computer": ("Homes with a computer", "HOGCE28 = '1'", "HOGCE28 IN ('1', '2')"),
    "air-conditioning": ("Homes with air conditioning", "HOGCE17 = '1'", "HOGCE17 IN ('1', '2')"),
    "car": ("Homes with a car", "try_cast(HOGCE13 AS INT) BETWEEN 1 AND 50", "try_cast(HOGCE13 AS INT) BETWEEN 0 AND 50"),
    "dog": ("Homes with a dog", "HOGMA01_1 = '1'", "HOGMA01_1 IN ('1', '2')"),
}
DWELLINGS = {
    "occupied": ("Occupied dwellings", "VIVVO02 = '1'", "VIVVO02 IN ('1', '2')"),
    "seasonal": ("Dwellings used only part of the year", "VIVVO03 = '3'", "VIVVO02 IN ('1', '2')"),
    "apartment": ("Apartments", "VIVVO01 IN ('2', '3', '4')", "try_cast(VIVVO01 AS INT) BETWEEN 1 AND 8"),
    "water-network": ("Homes with network water", "VIVDV05 = '1'", "try_cast(VIVDV05 AS INT) BETWEEN 1 AND 7"),
    "flooded": ("Homes flooded in the last five years", "VIVDV11 IN ('1', '3')", "VIVDV11 IN ('1', '2', '3', '4')"),
}
# Shares over fewer answers than this would describe a handful of people.
SMALLEST = 100


def people(ctx):
    """Shares by town, department and country. No individual record leaves the originals."""
    db, parts, meaning, base = ctx.db, [], [], []
    for key, measures, unit in (("people", PEOPLE, "people"), ("homes", HOMES, "homes"), ("dwellings", DWELLINGS, "dwellings")):
        path = ctx.unpack(ctx.path(key), r"\.csv$")
        if len(path) != 1:
            raise SourceError(f"The {key} archive has {len(path)} files, one expected")
        extra = ", try_cast(regexp_extract(PERNA01_TRAMO, '\\d+') AS INT) AS age" if key == "people" else ""
        db.execute(f"CREATE TEMP TABLE {key}_raw AS SELECT lpad(DEPARTAMENTO, 2, '0') AS d, lpad(LOCALIDAD, 3, '0') AS l{extra}, "
                   + ", ".join(sorted({w for m in measures.values() for w in re.findall(r"\b(?:[A-Z]{4,}[0-9_]*|NIVELEDU)\b", m[1] + m[2]) if w not in ("BETWEEN", "NULL")}))
                   + f" FROM read_csv('{path[0]}', header=true, all_varchar=true, delim=',', quote='\"', nullstr='NA')")
        path[0].unlink()
        ctx.report[key] = db.execute(f"SELECT count(*) FROM {key}_raw").fetchone()[0]
        for place, group in (("department", "d"), ("census_locality", "d, l"), ("country", None)):
            columns = ", ".join(f"count(*) FILTER (({yes}) AND ({asked})) AS \"{i}|n\", count(*) FILTER ({asked}) AS \"{i}|of\"" for i, (_, yes, asked) in measures.items())
            data = db.execute(f"SELECT {group + ',' if group else ''} {columns} FROM {key}_raw {'GROUP BY ' + group if group else ''}").df()
            for row in data.to_dict("records"):
                d = geo.department_number(row["d"]) if group else "UY"
                place_id = d if place != "census_locality" else f"{d}-{row['l']}"
                for ident in measures:
                    n, of = int(row[f"{ident}|n"]), int(row[f"{ident}|of"])
                    if of >= SMALLEST:
                        parts.append([ident, place, place_id, "2023", round(100 * n / of, 1)])
                        base.append([ident, place, place_id, n if n >= 5 else None, of])
        meaning += [indicator(i, label, "%", None, f"Share of the {unit} with an answer in the 2023 census.") for i, (label, _, _) in measures.items()]
    known = {r[0] for r in db.execute(f"SELECT place_id FROM '{ctx.parent('census-areas', 'places')}' WHERE place_type = 'census_locality'").fetchall()}
    data = pandas.DataFrame(parts, columns=COLUMNS)
    # Towns under 100 inhabitants and rural areas are grouped under codes that are not a place on the map.
    grouped = (data["place_type"] == "census_locality") & ~data["place_id"].isin(known)
    ctx.report["grouped_codes"] = int(data.loc[grouped, "place_id"].nunique())
    base = pandas.DataFrame(base, columns=["indicator", "place_type", "place_id", "count", "answers"])
    base["count"] = base["count"].astype("Int64")
    return {"observations": data[~grouped], "indicators": pandas.DataFrame(meaning), "answers": base}
