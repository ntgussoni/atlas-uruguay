"""Tables with what the map shows and no pipeline loads: the Montevideo layers and the results that the builders calculate.

They go into the database of each edition, so a query and the map always give the same number.
"""
import json
from itertools import accumulate

import pandas
import shapely

# Drawing instructions and repeated texts of the map files.
SKIP = {"color", "detail", "center", "marker", "icon"}
# Boundaries and places that the pipelines already load for the whole country keep only their own tables.
NATIONAL = "pais"
DAYS = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
CODES = ({0, 1, 2, 3, 4}, {1, 2, 3, 4}, {5}, {6}, {0})


def snake(name):
    return "".join(f"_{c.lower()}" if c.isupper() else c for c in name).replace("-", "_").lstrip("_")


def plain(value):
    return json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list)) else value


def add_site_tables(db, root, notes=()):
    """Write the tables, describe them in `source_tables` and list their sources in `sources`. Returns name -> rows."""
    catalog = {s["id"]: s for s in json.loads((root / "catalog.json").read_text(encoding="utf-8"))["sources"]}
    made = {}

    def read(name):
        return json.loads((root / name).read_text(encoding="utf-8"))

    def add(source, name, rows, description):
        frame = pandas.DataFrame(rows)
        if frame.empty:
            raise ValueError(f"mapa_{name} has no rows")
        db.register("frame", frame)
        db.execute(f"CREATE TABLE mapa_{name} AS SELECT * FROM frame")
        db.unregister("frame")
        columns = {row[0]: row[1] for row in db.execute(f"DESCRIBE mapa_{name}").fetchall()}
        entry = catalog[source]
        ident = f"mapa:{source}"
        if not db.execute("SELECT 1 FROM sources WHERE id = ?", [ident]).fetchone():
            db.execute("""INSERT INTO sources (id, title, publisher, theme, description, url, license, coverage, status, checked_at, latest_period)
                VALUES (?, ?, ?, 'mapa', ?, ?, ?, ?, 'ok', ?, ?)""",
                       [ident, entry["title"], entry.get("publisher"), entry.get("description"), entry.get("url"), entry.get("license"),
                        "Whole country" if source.startswith(("pais-", "sat-", "humedad-")) else "Montevideo", entry.get("fetchedAt"), entry.get("date")])
        db.execute("INSERT INTO source_tables VALUES (?, ?, ?, ?, ?, NULL, ?)", [ident, name, f"mapa_{name}", description, len(frame), json.dumps(columns)])
        made[f"mapa_{name}"] = len(frame)

    done = set()
    for source, entry in catalog.items():
        file = (entry.get("file") or "").removeprefix("/data/")
        if not file.endswith(".geojson") or file.startswith(NATIONAL) or source.startswith("calor-") or file in done:
            continue
        done.add(file)
        rows = []
        for feature in read(file)["features"]:
            row = {"id": feature.get("id")} | {snake(k): plain(v) for k, v in feature["properties"].items() if k not in SKIP}
            if row["id"] is None:
                del row["id"]
            shape = shapely.geometry.shape(feature["geometry"]) if feature["geometry"] else None
            if shape is None or shape.geom_type == "Point":
                row.update(lon=shape.x if shape else None, lat=shape.y if shape else None)
            else:
                point = shape.representative_point()
                row.update(lon=point.x, lat=point.y, geometry=shapely.to_wkb(shape))
            rows.append(row)
        if any("id" in row for row in rows):
            for row in rows:
                row["id"] = None if row.get("id") is None else str(row["id"])
        add(source, snake(source), rows, entry.get("description"))

    atlas = read("atlas.json")
    add("sur", "indicadores_mensuales", [{"indicador": x["id"], "nombre": x["label"], "nombre_original": x["subtitle"], "fuente": x["sourceId"], "padre": x.get("parentId"),
                                          "unidad": x["unit"], "desde": x["periods"][0], "hasta": x["periods"][-1]} for x in atlas["layers"]],
        "Indicadores de mapa_serie_mensual. Los que tienen padre son parte de ese total: no los sumes con él.")
    add("sur", "serie_mensual", [{"indicador": ident, "periodo": period, "barrio_id": area, "valor": value, "abiertos": atlas["openValues"].get(ident, {}).get(period, {}).get(area, 0) if ident in atlas["openValues"] else None}
                                 for ident, periods in atlas["values"].items() for period, areas in periods.items() for area, value in areas.items()],
        "Denuncias de delitos y reclamos por mes y barrio de Montevideo, como los muestra el mapa. Un mes sin fila no tuvo registros.")
    add("census-2023", "poblacion_barrios", [{"anio": int(year), "barrio_id": area, "residentes": value} for year, areas in read("population.json")["byYear"].items() for area, value in areas.items()],
        "Residentes de cada barrio de Montevideo en los censos de 2011 y 2023.")

    traffic = read("traffic.json")
    span = f"Períodos: {json.dumps(traffic['periodos'], ensure_ascii=False)}"
    for name, text in (("zonas", "Multas y siniestros con lesionados por cuadrado de 500 m."), ("barrios", "Fallecidos, multas por velocidad y siniestros por barrio."),
                       ("esquinas", "Esquinas con más siniestros con lesionados."), ("horas", "Siniestros y vehículos contados por día y hora. El día 0 es lunes.")):
        rows = [{snake(k): plain(v) for k, v in row.items() if k not in ("esquinas", "centro")} | ({"lon": row["centro"][0], "lat": row["centro"][1]} if "centro" in row else {}) for row in traffic[name]]
        add("hechos-transito", f"transito_{name}", rows, f"{text} {span}")

    security = read("security.json")["mapas"]
    rows = []
    for name, data in security.items():
        for row in data["filas"]:
            base = {"mapa": name, "zona_id": row["id"], "desde": data["desde"], "hasta": data["hasta"]}
            if name == "homicidios":
                low, high = row.get("rango") or (None, None)
                rows.append(base | {"indicador": name, "franja": "todo", "valor": row["valor"], "minimo": low, "maximo": high})
                continue
            for indicator, values in (row["denuncias"].items() if name == "microzonas" else [(name, row)]):
                rows += [base | {"indicador": indicator, "franja": slot, "valor": values[slot], "minimo": None, "maximo": None} for slot in ("todo", "noche")]
    add("calor-microzonas", "seguridad", rows, "Delitos en la calle de los últimos 12 meses por barrio o microzona, y homicidios por seccional. noche es de 22:00 a 04:59. Los homicidios de 1 a 4 víctimas solo tienen mínimo y máximo.")
    grid = read("alumbrado-100m.json")
    add("calor-alumbrado-100m", "alumbrado_100m", [{"id": r["id"], "barrio": r["nombre"], "reclamos": r["valor"], "meses_con_reclamos": r["mesesConReclamos"], "lon": sum(p[0] for p in r["esquinas"][:4]) / 4,
                                                    "lat": sum(p[1] for p in r["esquinas"][:4]) / 4} for r in grid["filas"]], f"Reclamos de alumbrado por cuadro de 100 m, de {grid['desde']} a {grid['hasta']}.")
    add("calor-suelo", "valor_suelo", [{"id": r["id"], "barrio": r["area"], "valor": r["value"], "padrones": r["count"], "lon": sum(p[0] for p in r["corners"][:4]) / 4, "lat": sum(p[1] for p in r["corners"][:4]) / 4}
                                       for r in read("land.json")["cells"]], "Valor fiscal del terreno por cuadro de 250 m, en pesos uruguayos por m².")
    access = read("access.json")
    places, kinds = access["places"], list(access["categories"])
    add("calor-servicios", "distancia_servicios", [{"id": cell["id"], "barrio": cell["area"], "servicio": kind, "metros": metres, "lugar": places[near]["name"], "lugar_fuente": places[near]["source"]}
                                                   for cell in access["cells"] for kind, metres, near in zip(kinds, cell["metres"], cell["nearest"]) if metres is not None],
        "Distancia en línea recta desde el centro de cada cuadro de 250 m hasta el lugar más cercano de cada tipo.")

    rows = []
    for path in sorted((root / "stm").glob("*.json")):
        if path.name == "index.json":
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        for variant in data["variants"]:
            offsets = [(0, *accumulate(profile)) for profile in variant["profiles"]]
            for _, code, start, first, profile in variant["trips"]:
                rows += [(data["line"], variant["id"], variant["destination"], code, stop, start + offset) for offset, stop in zip(offsets[profile], variant["stops"][first:])]
    frame = pandas.DataFrame(rows, columns=["linea", "variante", "destino", "codigo", "parada", "minuto"])
    frame["dias"] = frame.pop("codigo").map({i: ", ".join(DAYS[d] for d in sorted(days)) for i, days in enumerate(CODES)})
    frame["hora"] = frame["minuto"].map(lambda m: f"{m // 60 % 24:02}:{m % 60:02}")
    add("stm-horarios", "stm_pasadas", frame, "Hora prevista en que cada ómnibus urbano pasa por cada parada. dias dice qué días de la semana se repite esa pasada. No incluye feriados.")

    add("accion", "accion_casos", [{snake(k): plain(v) for k, v in case.items() if k != "coordinates"} | {"lon": case["coordinates"][0], "lat": case["coordinates"][1]} for case in read("action.json")["cases"]],
        "Reclamos que se repiten cerca de una parada de Montevideo.")
    add("hechos", "hechos", [{snake(k): plain(v) for k, v in item.items()} for item in read("facts.json")["comparisons"]], "Comparaciones de Hechos, con su hipótesis, su propósito y sus límites. Una relación no prueba una causa.")

    national, zones = read("pais/mapa.json"), read("pais/zonas.json")
    listed = {**national["areas"], "zona": zones["areas"]}
    add("pais-poblacion", "pais_indicadores", [{"indicador": i["id"], "nombre": i["etiqueta"], "unidad": i["unidad"], "por_habitantes": i["por"], "nota": i["nota"], "periodos": plain(i["periodos"])} for i in national["indicadores"]],
        "Indicadores de mapa_pais_valores.")
    add("pais-poblacion", "pais_lugares", [{"division": division, "id": a["id"], "nombre": a["nombre"], "departamento": a["departamento"], "km2": a["km2"], "poblacion": a.get("poblacion"),
                                          "explotaciones": a.get("explotaciones"), "hectareas_explotadas": a.get("hectareas")} for division, areas in listed.items() for a in areas],
        "Departamentos, seccionales, barrios, localidades y zonas censales, con su superficie y su población. La división agro son las áreas del Censo Agropecuario, con sus explotaciones en lugar de la población.")
    rows = []
    for item in [*national["indicadores"], *({"id": ident, "valores": {"zona": values}} for ident, values in zones["valores"].items())]:
        for division, periods in item["valores"].items():
            for period, values in periods.items():
                rows += [(item["id"], division, area["id"], period, value) for area, value in zip(listed[division], values) if value is not None]
    add("pais-poblacion", "pais_valores", pandas.DataFrame(rows, columns=["indicador", "division", "lugar_id", "periodo", "valor"]),
        "Valores del mapa del país por lugar y período. Une con mapa_pais_lugares por division e id. 12m son los últimos 12 meses.")

    # The first editions had no squares.
    if (root / "pais/cuadros.json").exists():
        grid = read("pais/cuadros.json")
        price, year = (grid["valores"][ident]["actual"] for ident in ("valor-terreno", "anio-construccion"))
        add("pais-cuadros", "pais_cuadros", [{"id": a["id"], "departamento": a["id"][:2], "lon": a["centro"][0], "lat": a["centro"][1], "padrones": a["padrones"], "valor_m2": value, "anio": built,
                                              **{name: a.get(name) for name in ("seccional", "barrio", "localidad", "zona")}} for a, value, built in zip(grid["areas"], price, year)],
            f"Mediana del valor catastral del terreno, en pesos por m², y del año de construcción en cuadrados de {grid['lado']} m con al menos {grid['minimo']} padrones urbanos. No incluye apartamentos ni terrenos rurales.")

    # The outline of each stand is in `planted_forests_stands`, which comes from the release.
    if (root / "pais/montes.json").exists():
        forests = read("pais/montes.json")
        add("pais-montes", "pais_montes", [{"departamento": place["id"], "tipo": kind, "hectareas": value, "anio": forests["anio"]} for place in forests["departamentos"] for kind, value in place["tipos"].items()],
            "Hectáreas de montes plantados por departamento y tipo, según la Cartografía Forestal Nacional. joven son los cosechados o recién plantados. Es lo que se vio desde el satélite y no lo que las explotaciones declararon al censo.")

    # The first editions had no satellite images.
    if (root / "satelite.json").exists():
        rows = [{"capa": layer["id"], "producto": layer["capa"], "desde": period["desde"], "hasta": period["hasta"], "cobertura": period.get("cobertura"), "en_curso": bool(period.get("abierto")),
                 "orden": order, "fecha": day, "oeste": box[0], "sur": box[1], "este": box[2], "norte": box[3]}
                for layer in read("satelite.json")["capas"] for period in layer["periodos"] for order, (day, box) in enumerate(period["imagenes"], 1)]
        add("sat-radar", "satelite_imagenes", rows, "Fechas de las imágenes satelitales del mapa por capa y período. Las de un mismo período se dibujan por orden, la última arriba. cobertura es el porcentaje del país con imagen.")

    if (root / "humedad-diaria.json").exists():
        daily, weekly = read("humedad-diaria.json"), read("humedad.json")
        add("humedad-suelo", "humedad_diaria", pandas.DataFrame([(area, day, value) for area, values in daily["valores"].items() for day, value in zip(daily["fechas"], values) if value is not None],
                                                                columns=["departamento", "fecha", "m3_m3"]),
            "Humedad media del primer metro de suelo de cada departamento por día, en m³ de agua por m³ de suelo. Estimación de la NASA (SMAP L4), leída de sus imágenes en pasos de 0,003.")
        add("humedad-suelo", "humedad_semana", [{"departamento": row["id"], "nombre": row["nombre"], "desde": weekly["semana"]["desde"], "hasta": weekly["semana"]["hasta"], "m3_m3": row["humedad"], "habitual_m3_m3": row["habitual"],
                                                 "diferencia_mm": row["diferenciaMm"], "clase": row["clase"], "anios_mas_humedos": row["masHumedos"], "anios_similares": row["similares"], "anios_mas_secos": row["masSecos"],
                                                 "cambio_4_semanas_mm": row["cambioMm"], "superficie_seca_porcentaje": row["superficieSecaPorcentaje"]} for row in weekly["departamentos"]],
            "La última semana de cada departamento comparada con las mismas fechas de los otros años de la serie. habitual es la mediana de esos años. No es una declaración de sequía.")

    for note in notes:
        db.execute("INSERT INTO source_files VALUES ('mapa', ?, ?, ?, ?, ?, ?)", [note[k] for k in ("file", "url", "sha256", "bytes", "downloaded_at", "original")])
    return made
