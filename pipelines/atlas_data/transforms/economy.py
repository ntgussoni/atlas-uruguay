"""Prices, livestock and local government budgets."""

import pandas

from .. import geo, read
from ..fetch import SourceError
from .common import indicator, need, totals
from .places import collect


def prices(ctx):
    """Daily supermarket prices, summarized by month for each product and store."""
    db = ctx.db
    products = read.table(ctx.path("products"))
    need(products, {"id.producto", "producto", "marca", "especificacion"}, "The product file")
    stores = collect(ctx, ctx.source["options"]["layers"])
    products = pandas.DataFrame({"product_id": products["id.producto"].astype(int), "product": products["producto"], "brand": products["marca"], "size": products["especificacion"]})
    ctx.register("products", products)
    ctx.register("stores", pandas.DataFrame({"store_id": stores["id"], "department": stores["stated_department"]}))
    files = [str(read.utf8(file.path)) for file in ctx.files("prices")]
    db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({files}, header=true, delim=',', quote='\"', all_varchar=true, union_by_name=true, nullstr='\\N')")
    columns = {r[0] for r in db.execute("DESCRIBE raw").fetchall()}
    if missing := {"Fecha", "Oferta", "Precio", "Publico", "Establecimiento", "Presentacion_Producto"} - columns:
        raise SourceError(f"The price file no longer has {', '.join(sorted(missing))}")
    db.execute("""CREATE TEMP TABLE monthly AS SELECT left(Fecha, 7) AS month, try_cast(Presentacion_Producto AS INTEGER) AS product_id, Establecimiento AS store_id,
        round(avg(try_cast(Precio AS DOUBLE)), 2) AS mean_price, min(try_cast(Precio AS DOUBLE)) AS lowest_price, max(try_cast(Precio AS DOUBLE)) AS highest_price,
        count(*) AS declarations, count(*) FILTER (Oferta = '1') AS on_offer
        FROM raw WHERE Publico IS NULL AND Establecimiento IS NOT NULL AND try_cast(Precio AS DOUBLE) > 0 AND regexp_matches(Fecha, '^\\d{4}-\\d{2}-\\d{2}') GROUP BY ALL""")
    ctx.report["declarations_used"] = db.execute("SELECT sum(declarations)::BIGINT FROM monthly").fetchone()[0]
    ctx.report["unknown_product_rows"] = db.execute("SELECT count(*) FROM monthly ANTI JOIN products USING (product_id)").fetchone()[0]
    ctx.report["unknown_store_rows"] = db.execute("SELECT count(*) FROM monthly ANTI JOIN stores USING (store_id)").fetchone()[0]
    rows = db.execute("SELECT product_id, product, brand, size FROM products JOIN (SELECT DISTINCT product_id FROM monthly) USING (product_id)").fetchall()
    meaning = [indicator(f"price-{p}", " · ".join(x for x in (name, brand, size) if x), "UYU", None, "Median of the monthly mean price of each store.") for p, name, brand, size in rows]
    ctx.db.execute("CREATE TEMP TABLE known AS SELECT m.*, s.department FROM monthly m JOIN products USING (product_id) LEFT JOIN stores s USING (store_id)")
    # A median of fewer than three stores describes the stores, not the department.
    return {"features": stores, "products": products, "monthly": "SELECT * FROM monthly", "indicators": pandas.DataFrame(meaning), "observations":
            """SELECT 'price-' || product_id AS indicator, 'department' AS place_type, department AS place_id, month AS period, round(median(mean_price), 2) AS value
               FROM known WHERE department IS NOT NULL GROUP BY ALL HAVING count(*) >= 3
               UNION ALL SELECT 'price-' || product_id, 'country', 'UY', month, round(median(mean_price), 2) FROM known GROUP BY ALL HAVING count(*) >= 3"""}


def livestock(ctx):
    """Sworn livestock declarations by department."""
    def load(key):
        frame = read.table(ctx.path(key))
        frame.columns = [c.removeprefix("ns1:") for c in frame.columns]
        return frame

    departments = dict(load("departments")[["DepartamentoCodigo", "DepartamentoDescripcion"]].values)
    rows, meaning, detail = [], [], []
    for key, codes, column, name, values in (
            ("animals", "species", "EspecieCodigo", "EspecieDescripcion", {"AnimalesPorEspeciePD_PF": ("animals", "Animals", "animals")}),
            ("uses", "use_names", "UsoCodigo", "UsoDescripcion", {"Hectareas": ("land-use", "Land use", "hectares")}),
            ("tenure", "tenure_names", "TenenciaCodigo", "TenenciaDescripcion", {"Hectareas": ("tenure", "Land tenure", "hectares")}),
            ("milk", "milk_names", "TipoProduccionCodigo", "TipoProduccionDescripcion", {"Litros": ("milk", "Milk", "litres")})):
        frame, names = load(key), load(codes)
        need(frame, {"Ejercicio", "DepartamentoCodigo", "SeccionalPolicialCodigo", column, *values}, f"The {key} file")
        names = dict(names[[column, name]].values)
        for value, (parent, label, unit) in values.items():
            data = pandas.DataFrame({"year": frame["Ejercicio"], "department": frame["DepartamentoCodigo"].map(departments).map(geo.department),
                                     "police_section": pandas.to_numeric(frame["SeccionalPolicialCodigo"], errors="coerce"), "measure": parent,
                                     "category": frame[column].map(names), "value": frame[value].map(geo.number), "unit": unit})
            ctx.report[f"{key}_unknown_category"] = int(data["category"].isna().sum())
            ctx.report[f"{key}_without_department"] = int(data["department"].isna().sum())
            data = data.dropna(subset=["category", "department"]).groupby(["year", "department", "police_section", "measure", "category", "unit"], as_index=False)["value"].sum()
            detail.append(data)
            for (category, year, code), amount in data.groupby(["category", "year", "department"])["value"].sum().items():
                rows.append([f"{parent}-{geo.slug(category)}", "department", code, year, float(amount)])
            meaning += [indicator(f"{parent}-{geo.slug(c)}", f"{label} · {c.strip(': ').capitalize()}", unit) for c in sorted(data["category"].unique())]
    return {"observations": totals(rows), "indicators": pandas.DataFrame(meaning), "declared": pandas.concat(detail, ignore_index=True)}


def budgets(ctx):
    """Income and spending of departmental and municipal governments, in current pesos."""
    income, spending, local = (read.table(ctx.path(key)) for key in ("income", "spending", "municipal"))
    income = pandas.DataFrame({"year": income["AÑO"], "department": income["DEPARTAMENTO"].map(geo.department), "origin": income["ORIGEN"], "nature": income["NATURALEZA"],
                               "object": income["OBJETO"], "item": income["RUBRO"], "sub_item": income["SUBRUBRO"], "collected": income["RECAUDADO"].map(geo.number)})
    shape = lambda f, level: pandas.DataFrame({"year": f["AÑO"], "department": f["DEPARTAMENTO"].map(geo.department), "level": level, "program_code": f["CODPROG"], "program": f["NOMPROG"],
                                               "spending_group": f["GRUPO"], "paid": f["GASTO PAGADO"].map(geo.number), "executed": f["GASTO EJECUTADO"].map(geo.number)})
    spending = pandas.concat([shape(spending, "department"), shape(local, "municipality")], ignore_index=True)
    rows = []
    for ident, frame, column in (("income", income, "collected"), ("spending", spending[spending["level"] == "department"], "executed"), ("municipal-spending", spending[spending["level"] == "municipality"], "executed")):
        ctx.report[f"{ident}_without_amount"] = int(frame[column].isna().sum())
        for (year, code), value in frame.groupby(["year", "department"])[column].sum(min_count=1).dropna().items():
            rows.append([ident, "department", code, year, round(float(value), 2)])
    return {"observations": totals(rows), "income": income, "spending": spending, "indicators": pandas.DataFrame([
        indicator("income", "Departmental government income", "UYU", None, "Current pesos, without adjusting for inflation."),
        indicator("spending", "Departmental government spending", "UYU", None, "Current pesos, without adjusting for inflation."),
        indicator("municipal-spending", "Municipal government spending", "UYU", "spending", "Current pesos, without adjusting for inflation.")])}
