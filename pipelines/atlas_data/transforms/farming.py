"""The agricultural census: farms, land use and livestock."""
import re

import openpyxl
import pandas

from .. import geo, read
from ..fetch import SourceError
from .boundaries import frame
from .common import indicator, need, totals

# id -> label, unit, column in the file of areas, column with how many farms have it, table of the departments and its column there
LAND, MORE_LAND, CATTLE, SHEEP = "uso del suelo, según departamento (I)", "uso del suelo, según departamento (II)", "Número de explotaciones con vacunos, superficie explotada y existencias de vacunos, según departamento", "Explotaciones con ovinos"
MEASURES = {
    "farms": ("Farms", "farms", "Explotaciones", None, "Número de explotaciones por tamaño de la explotación, según departamento", "Total"),
    "farm-area": ("Farmed area", "hectares", "hectareas", None, LAND, "Total"),
    "planted-forest": ("Planted forest", "hectares", "ha_bosque_plantado", "EA_con_bosque_plantado", LAND, "Bosques artificiales"),
    "native-forest": ("Native forest", "hectares", "ha_bosque_nativo", "EA_con_bosque_nativo", LAND, "Bosques naturales"),
    "field-crops": ("Grain and industrial crops", "hectares", "ha_de_cerealeros_e_industriales", "EA_con_cerealeros_e_industriales", LAND, "Cultivos cerealeros e industriales"),
    "annual-forage": ("Annual forage crops", "hectares", "ha_de_forrajeros", "EA_con_forrajeros", MORE_LAND, "Cultivos forrajeros anuales"),
    "sown-pasture": ("Sown pasture", "hectares", "ha_de_praderas", "EA_con_praderas", MORE_LAND, "Praderas artificiales"),
    "oversown-grassland": ("Natural grassland, oversown", "hectares", "ha_CN_cobertura", "EA_con_CN_Cobertura", MORE_LAND, "Campo natural sembrado en cobertura"),
    "fertilized-grassland": ("Natural grassland, fertilized", "hectares", "ha_CN_fertilizado", "EA_con_CN_Fertilizado", MORE_LAND, "Campo natural fertilizado"),
    "natural-grassland": ("Natural grassland, untouched", "hectares", "ha_CampoNatural", "EA_con_campoNatural", MORE_LAND, "Campo natural"),
    "cattle": ("Cattle", "animals", "tot_vacunos", "EA_con_vacuno", CATTLE, "Cabezas"),
    "sheep": ("Sheep", "animals", "tot_ovinos", "EA_con_ovino", SHEEP, "Total"),
    "beef-farms": ("Farms that live mainly from beef cattle", "farms", "EA_ppl_ingreso_vacunos_carne", "EA_ppl_ingreso_vacunos_carne", None, None),
}
# The rows of an area and of the country may differ by rounding.
TOLERANCE = 0.001


def text(value):
    return " ".join(str(value if value is not None else "").split())


def number(value):
    """Cells are numbers. A dash is a zero in these tables."""
    if isinstance(value, (int, float)):
        return float(value)
    return 0.0 if text(value) in ("-", "–", "") else geo.number(value)


def sheets(path):
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        return {sheet.title: [list(row) for row in sheet.iter_rows(values_only=True)] for sheet in book}
    finally:
        book.close()


def by_department(rows, title):
    """One table of the report: department -> {column: value}, and the row of the whole country. The columns can have two lines of names."""
    starts = [i for i, row in enumerate(rows) if any(text(c).startswith("Cuadro") and title in text(c) for c in row)]
    if len(starts) != 1:
        raise SourceError(f"{len(starts)} tables are called '{title}', expected one")
    head, found, country = [], {}, None
    for row in rows[starts[0] + 1:]:
        cells = [text(c) for c in row]
        label = next((i for i, c in enumerate(cells) if c), None)
        if label is None:
            continue
        code = geo.department(cells[label])
        if code is None and geo.normalize(cells[label]) != "TOTAL":
            if found:
                break
            head.append(cells)
            continue
        if country is None and code is None and not any(isinstance(c, (int, float)) for c in row):
            head.append(cells)
            continue
        width = range(label + 1, len(row))
        # The lowest line with a name says what the column is. Many tables repeat a name, and the first one counts.
        names = {}
        for i in width:
            name = next((line[i] for line in reversed(head) if i < len(line) and line[i]), None)
            if name:
                names.setdefault(name, number(row[i]))
                for line in head:
                    if i < len(line) and line[i].startswith("Total"):
                        names.setdefault("Total", number(row[i]))
        if code is None:
            country = names
        else:
            found[code] = names
    if len(found) != 19 or country is None:
        raise SourceError(f"'{title}' has {len(found)} departments")
    return found, country


def beef(rows):
    """Farms with beef cattle as their main income. Each department has its own table."""
    found, code = {}, None
    for row in rows:
        cells = [text(c) for c in row if text(c)]
        if not cells:
            continue
        if cells[0].startswith("Cuadro"):
            title = re.match(r"Cuadro \d+\. ([^.]+)\. Número de explotaciones y superficie explotada por principal fuente de ingreso", cells[0])
            code = geo.department(title[1]) if title else None
        elif code and cells[0] == "Vacunos de carne":
            found[code] = number(cells[1])
    if len(found) != 19:
        raise SourceError(f"The main income has {len(found)} departments")
    return found


def census(ctx):
    detail = sheets(ctx.path("areas"))
    rows = max(detail.values(), key=lambda sheet: len(sheet[0]) if sheet else 0)
    areas = pandas.DataFrame(rows[1:], columns=[text(c) for c in rows[0]])
    need(areas, {"ccompae_a", "Dpto_code", *(c for m in MEASURES.values() for c in m[2:4] if c)}, "The file of areas")
    areas = areas[areas["ccompae_a"].notna()]
    code = areas["ccompae_a"].astype(int).astype(str).str.zfill(7)
    # What the ministry hides in the areas of a department goes together in a row without an area.
    hidden = areas[code == "0000000"].assign(department=lambda d: d["Dpto_code"].map(geo.department_number)).groupby("department").sum(numeric_only=True)
    areas = areas.assign(code=code, department=areas["Dpto_code"].map(geo.department_number))[code != "0000000"]
    if areas["department"].isna().any() or areas["department"].nunique() != 19:
        raise SourceError("The areas no longer map to the 19 departments")
    areas["place_id"] = areas["department"] + "-" + areas["code"]

    shapes = read.geometry(next(p for p in ctx.unpack(ctx.path("outlines"), r"\.(shp|shx|dbf|prj|cpg)$") if p.suffix == ".shp"))
    need(shapes, {"CCOMPAE_A"}, "The outlines")
    outline = dict(zip(shapes["CCOMPAE_A"].astype(str).str.zfill(7), shapes.geometry))
    if missing := set(areas["code"]) ^ set(outline):
        raise SourceError(f"{len(missing)} areas are not in both files: {', '.join(sorted(missing)[:5])}")
    places = frame([{"place_type": "agricultural_area", "place_id": r.place_id, "name": f"Área {r.code[:2]}-{r.code[2:4]}-{r.code[4:]}", "department": r.department,
                     "parent_id": r.department, "geometry": outline[r.code]} for r in areas.itertuples()])

    volume = sheets(ctx.path("departments"))
    report = max(volume.values(), key=len)
    year = next((m[1] for sheet in volume.values() for row in sheet[:5] for c in row if (m := re.search(r"Censo (?:General )?Agropecuario (20\d\d)", text(c)))), None)
    if not year:
        raise SourceError("The report no longer says the year of the census")
    income = beef(max(sheets(ctx.path("income")).values(), key=len))
    observations, tables = [], {}
    for ident, (_, _, column, holders, title, name) in MEASURES.items():
        if title:
            found, country = tables.setdefault(title, by_department(report, title))
            if any(name not in values for values in found.values()):
                raise SourceError(f"'{title}' no longer has the column {name}. It has {', '.join(country)}")
            whole = {place: values[name] for place, values in found.items()}
            if abs(sum(whole.values()) - country[name]) > TOLERANCE * country[name] + 20:
                raise SourceError(f"{ident}: the departments add up to {sum(whole.values()):.0f} and the country has {country[name]:.0f}")
        else:
            whole = income
        listed = areas[column].astype(float).sum() + hidden[column].sum()
        if abs(listed - sum(whole.values())) > TOLERANCE * listed + 20:
            raise SourceError(f"{ident}: the areas add up to {listed:.0f} and the departments to {sum(whole.values()):.0f}")
        observations += [(ident, "department", place, year, value) for place, value in whole.items()]
        for row, value in zip(areas.itertuples(), areas[column].astype(float)):
            # Where a department has hidden farms, a zero can be one of them. It stays without a value.
            if holders and value == 0 and hidden[holders].get(row.department, 0) > 0:
                ctx.report[f"{ident}_maybe_hidden"] += 1
                continue
            observations.append((ident, "agricultural_area", row.place_id, year, value))
    country = totals([row for row in observations if row[1] == "department"])
    observations = pandas.concat([country, pandas.DataFrame([row for row in observations if row[1] != "department"], columns=country.columns)], ignore_index=True)

    farms, _ = by_department(report, "Número de explotaciones por tamaño de la explotación, según departamento")
    hectares, _ = by_department(report, "Superficie explotada por tamaño de la explotación, según departamento")
    sizes = [{"year": year, "department": place, "size": size, "from_hectares": int(re.match(r"[\d.]+", size)[0].replace(".", "")), "farms": int(count), "hectares": hectares[place][size]}
             for place, values in farms.items() for size, count in values.items() if re.match(r"\d", size)]
    return {"places": places, "observations": observations, "sizes": pandas.DataFrame(sizes),
            "indicators": pandas.DataFrame([indicator(ident, label, unit, None, "Counted where each farm has its main buildings.") for ident, (label, unit, *_) in MEASURES.items()])}
