"""Cadastre, addresses, streets and urban areas."""
import geopandas
import pandas
import shapely

from .. import geo, read
from ..fetch import SourceError, release_date
from .boundaries import frame as areas
from .common import indicator


def shapes(ctx):
    """Parcel outlines and the localities and rural sections of the cadastre."""
    def load(key):
        return read.geometry(next(p for p in ctx.unpack(ctx.path(key), r"\.(shp|shx|dbf|prj|cpg)$") if p.suffix == ".shp"))

    urban, rural, sections, localities = (load(key) for key in ("urban", "rural", "sections", "localities"))
    letters = {k: geo.department(v) for k, v in urban[["CODDEPTO", "NOMDEPTO"]].drop_duplicates().dropna().values}
    if len(letters) != 19 or None in letters.values():
        raise SourceError(f"The cadastre letters no longer map to the 19 departments: {letters}")
    names = urban[["CODDEPTO", "CODLOCCAT", "NOMLOCCAT"]].dropna(subset=["CODDEPTO", "CODLOCCAT"]).drop_duplicates(["CODDEPTO", "CODLOCCAT"])
    outlines = {(r.CODDEPTO, geo.normalize(r.LOCALIDAD)): r.geometry for r in localities.itertuples()}
    rows = []
    for r in names.itertuples():
        shape = outlines.get((r.CODDEPTO, geo.normalize(r.NOMLOCCAT)))
        ctx.report["localities_without_outline"] += shape is None
        rows.append({"place_type": "cadastral_locality", "place_id": f"{letters[r.CODDEPTO]}-{r.CODLOCCAT}", "name": str(r.NOMLOCCAT).title(), "department": letters[r.CODDEPTO],
                     "parent_id": letters[r.CODDEPTO], "geometry": shape})
    for r in sections.dissolve(["CODDEPTO", "NUMSECCAT"]).reset_index().itertuples():
        rows.append({"place_type": "cadastral_section", "place_id": f"{letters[r.CODDEPTO]}-{int(r.NUMSECCAT):02}", "name": f"Sección catastral {int(r.NUMSECCAT)}",
                     "department": letters[r.CODDEPTO], "parent_id": letters[r.CODDEPTO], "geometry": r.geometry})
    places = geopandas.GeoDataFrame(rows, geometry="geometry", crs=4326)
    with_shape = places.geometry.notna()
    places = pandas.concat([areas(places[with_shape].to_dict("records")), places[~with_shape].assign(lon=None, lat=None)], ignore_index=True)

    def parcels(data, extra):
        data = data[data.geometry.notna() & ~data.geometry.is_empty].reset_index(drop=True)
        # A point on the surface is always inside the parcel, unlike the centroid of a bent lot.
        points = shapely.point_on_surface(data.geometry.values)
        return geopandas.GeoDataFrame({"department": data["CODDEPTO"].map(letters), "parcel": pandas.to_numeric(data["PADRON"], errors="coerce").astype("Int64"), **extra(data),
                                       "lon": shapely.get_x(points).round(6), "lat": shapely.get_y(points).round(6)}, geometry=data.geometry.values, crs=4326)

    return {"places": places,
            "urban": parcels(urban, lambda d: {"locality": d["CODLOCCAT"], "regime": d["REGIMEN"], "land_m2": d["AREA"]}),
            "rural": parcels(rural, lambda d: {"section": pandas.to_numeric(d["SECCAT"], errors="coerce").astype("Int64"), "hectares": d["AREAHA"] + d["AREAMC"].fillna(0) / 10000, "value": d["VALCAT"]})}


def register(ctx):
    """The parcel register: one row per parcel, adding up its units."""
    db = ctx.db
    found = {geo.normalize(p.stem): read.utf8(p) for p in ctx.unpack(ctx.path("register"), r"\.csv$")}

    def view(name, file, columns):
        if file not in found:
            raise SourceError(f"The register no longer has the file {file}: {sorted(found)}")
        names = columns.split()
        db.execute(f"CREATE VIEW {name} AS SELECT * FROM read_csv('{found[file]}', header=false, all_varchar=true, delim=',', quote='\"', escape='\"', names={names}, null_padding=false)")
        width = len(db.execute(f"DESCRIBE {name}").fetchall())
        if width != len(names):
            raise SourceError(f"{file} has {width} columns, {len(names)} expected")

    view("departments", "DEPARTAMENTOS", "letter name")
    view("localities", "LOCALIDADES", "letter locality name")
    view("uses", "DESTINOS", "use name")
    view("urban", "PADRONES URBANOS", "regime letter locality parcel block floor unit land_m2 built_m2 land_value improvement_value total_value tax_value sworn sworn_until")
    view("rural", "PADRONES RURALES", "letter parcel section area_m2 total_value tax_value")
    view("buildings", "LINEAS DE CONSTRUCCION", "regime letter locality parcel block floor unit level use category state roof ceiling work area_m2 year remaining_year own_floor own_unit")
    letters = pandas.DataFrame([(a, geo.department(b)) for a, b in db.execute("SELECT letter, name FROM departments").fetchall()], columns=["letter", "department"])
    if len(letters) != 19 or letters["department"].isna().any():
        raise SourceError("The cadastre letters no longer map to the 19 departments")
    ctx.register("letters", letters)
    # In shared buildings every unit repeats the land of the whole lot, so land is not added up.
    db.execute("""CREATE TEMP TABLE units AS SELECT department, locality, parcel::INT AS parcel, any_value(regime) AS regime, count(*)::INT AS units, max(land_m2::BIGINT) AS land_m2,
        sum(built_m2::BIGINT)::BIGINT AS built_m2, sum(land_value::BIGINT)::BIGINT AS land_value, sum(improvement_value::BIGINT)::BIGINT AS improvement_value,
        sum(total_value::BIGINT)::BIGINT AS total_value, sum(tax_value::BIGINT)::BIGINT AS tax_value FROM urban JOIN letters USING (letter) GROUP BY department, locality, parcel""")
    db.execute("""CREATE TEMP TABLE built AS SELECT department, locality, parcel::INT AS parcel, min(year::INT) FILTER (year::INT BETWEEN 1700 AND 2100) AS oldest_year,
        max(year::INT) FILTER (year::INT BETWEEN 1700 AND 2100) AS newest_year, max(ceil(level::DOUBLE))::INT AS highest_floor,
        sum(area_m2::BIGINT) FILTER (use = '1')::BIGINT AS housing_m2, sum(area_m2::BIGINT) FILTER (use <> '1')::BIGINT AS other_m2
        FROM buildings JOIN letters USING (letter) GROUP BY department, locality, parcel""")
    db.execute("CREATE TEMP TABLE parcels AS SELECT * FROM units LEFT JOIN built USING (department, locality, parcel)")
    ctx.report["units"] = db.execute("SELECT count(*) FROM urban").fetchone()[0]
    ctx.report["building_lines"] = db.execute("SELECT count(*) FROM buildings").fetchone()[0]
    known = f"SELECT place_id FROM '{ctx.parent('cadastre-map', 'places')}' WHERE place_type = 'cadastral_locality'"
    release = ctx.files("register")[0].name
    month = release_date(release)
    if not month:
        raise SourceError(f"The register release has no date: {release}")
    measures = {"parcels": ("Urban parcels", "parcels", "count(*)"), "units": ("Property units", "units", "sum(units)"), "built-area": ("Built area", "m²", "sum(built_m2)"),
                "housing-area": ("Built housing area", "m²", "sum(housing_m2)"), "total-value": ("Cadastral value", "UYU", "sum(total_value)")}
    rows = " UNION ALL ".join(f"SELECT '{i}' AS indicator, '{kind}' AS place_type, {place} AS place_id, '{month}' AS period, ({sql})::DOUBLE AS value FROM parcels GROUP BY ALL HAVING ({sql}) IS NOT NULL"
                              for i, (_, _, sql) in measures.items() for kind, place in (("cadastral_locality", "department || '-' || locality"), ("department", "department")))
    return {"parcels": "SELECT * FROM parcels", "observations": rows, "indicators": pandas.DataFrame([indicator(i, label, unit) for i, (label, unit, _) in measures.items()]),
            "rural": "SELECT department, parcel::INT AS parcel, section::INT AS section, area_m2::BIGINT AS area_m2, total_value::BIGINT AS total_value, tax_value::BIGINT AS tax_value FROM rural JOIN letters USING (letter)",
            "building_uses": """SELECT department, locality, coalesce(uses.name, use) AS use, count(*) AS lines, sum(area_m2::BIGINT)::BIGINT AS area_m2,
                round(avg(year::INT) FILTER (year::INT BETWEEN 1700 AND 2100)) AS mean_year FROM buildings JOIN letters USING (letter) LEFT JOIN uses USING (use) GROUP BY ALL""",
            "places": f"""SELECT 'cadastral_locality' AS place_type, department || '-' || locality AS place_id, any_value(l.name) AS name, department, department AS parent_id
                FROM (SELECT DISTINCT department, locality FROM parcels) p JOIN letters USING (department) LEFT JOIN localities l USING (letter, locality)
                WHERE department || '-' || locality NOT IN ({known}) GROUP BY ALL"""}


def addresses(ctx):
    """Official address points. Building names are left out because some are names of people."""
    db = ctx.db
    files = [str(read.utf8(file.path)) for file in ctx.files("addresses")]
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({files}, header=true, delim=',', quote='\"', all_varchar=true, union_by_name=true, nullstr='N/A')")
    names = pandas.DataFrame({"raw": [r[0] for r in db.execute("SELECT DISTINCT departamento FROM raw").fetchall()]})
    names["department"] = names["raw"].map(geo.department)
    ctx.register("names", names)
    west, south, east, north = geo.BOUNDS
    db.execute("""CREATE TEMP TABLE addresses AS SELECT department, localidad AS locality, codigo_localidad AS locality_code, nombre_via AS street, codigo_via AS street_code, num_puerta AS number,
        letra_puerta AS letter, km, manzana AS block, solar AS lot, codigo_postal AS postcode, round(longitud::DOUBLE, 6) AS lon, round(latitud::DOUBLE, 6) AS lat
        FROM raw LEFT JOIN names ON names.raw IS NOT DISTINCT FROM raw.departamento""")
    ctx.report["rows"] = db.execute("SELECT count(*) FROM addresses").fetchone()[0]
    ctx.report["outside_uruguay"] = db.execute(f"SELECT count(*) FROM addresses WHERE NOT (lon BETWEEN {west} AND {east} AND lat BETWEEN {south} AND {north})").fetchone()[0]
    return {"addresses": f"SELECT DISTINCT * FROM addresses WHERE lon BETWEEN {west} AND {east} AND lat BETWEEN {south} AND {north}"}


def streets(ctx):
    data = read.geometry(ctx.path("streets"))
    data = data[data.geometry.notna()].reset_index(drop=True)
    metres = data.to_crs(32721).length
    return {"streets": geopandas.GeoDataFrame({
        "segment": data["tramo_id"].astype("Int64"), "street_code": data["via_id"].astype("Int64"), "name": data["via_nombre"], "type": data["via_tipo"], "route": data["ruta_numero"].astype("Int64"),
        "origin": data["fuente_via"], "department": data["departamento"].map(geo.department), "locality": data["localidad"], "metres": metres.round(1)}, geometry=data.geometry.values, crs=4326)}


def urban_areas(ctx):
    data = read.geometry(ctx.path("areas"))
    return {"places": areas([{"place_type": "urban_area", "place_id": str(r.id), "name": (r.nam or "").title() or None, "department": geo.department(r.departamen), "parent_id": geo.department(r.departamen),
                              "geometry": r.geometry} for r in data.itertuples()])}
