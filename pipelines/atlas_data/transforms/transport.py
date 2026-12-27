"""Buses and road deaths."""
import json

import geopandas
import pandas
import shapely
from pyproj import Transformer

from .. import geo, read
from .common import indicator, need, totals


def gtfs(ctx):
    """Stops and planned departures of a GTFS feed. Expired feeds stay marked by their dates."""
    found = {p.name: p for p in ctx.unpack(ctx.path("gtfs"), r"\.txt$")}
    stops, routes, trips, days, times, agency = (read.table(found[f"{n}.txt"]) for n in ("stops", "routes", "trips", "calendar", "stop_times", "agency"))
    lon, lat = stops["stop_lon"].map(geo.number).astype(float), stops["stop_lat"].map(geo.number).astype(float)
    good = [geo.inside(x, y) for x, y in zip(lon, lat)]
    ctx.report["stops_without_location"] = good.count(False)
    served = trips.merge(days, on="service_id", validate="many_to_one")
    ctx.report["valid_from"], ctx.report["valid_until"] = min(days["start_date"]), max(days["end_date"])
    work = set(served.loc[served["wednesday"] == "1", "trip_id"])
    weekday = times[times["trip_id"].isin(work)].groupby("stop_id").size()
    features = geopandas.GeoDataFrame({
        "kind": "bus-stop", "id": stops["stop_id"], "name": stops["stop_name"], "address": stops["stop_desc"], "locality": None, "stated_department": None,
        "lon": lon.where(good), "lat": lat.where(good), "properties": [json.dumps({"weekday_departures": int(weekday.get(s, 0))}) for s in stops["stop_id"]]},
        geometry=[shapely.Point(x, y) if g else None for x, y, g in zip(lon, lat, good)], crs=4326)
    names = dict(agency[["agency_id", "agency_name"]].values)
    lines = pandas.DataFrame({"route_id": routes["route_id"], "company": routes["agency_id"].map(names), "code": routes["route_short_name"], "name": routes["route_long_name"]})
    ctx.register("times", times[["trip_id", "stop_id", "stop_sequence", "departure_time"]])
    ctx.register("trips", served[["trip_id", "route_id", "service_id", "start_date", "end_date", *("monday tuesday wednesday thursday friday saturday sunday".split())]])
    return {"features": features, "routes": lines, "departures": """SELECT route_id, t.trip_id, stop_id, stop_sequence::INT AS stop_order, departure_time,
        monday = '1' AS monday, tuesday = '1' AS tuesday, wednesday = '1' AS wednesday, thursday = '1' AS thursday, friday = '1' AS friday, saturday = '1' AS saturday, sunday = '1' AS sunday,
        start_date AS valid_from, end_date AS valid_until FROM times t JOIN trips USING (trip_id)"""}


def intercity(ctx):
    frame = read.table(ctx.path("timetable"))
    need(frame, {"Empresa", "Origen", "Destino", "H.Salida", "H.Llegada", "Dias", "Lugar", "Depto.Lugar", "Hora", "F.Inicio", "F.Fin", "Id.Turno"}, "The timetable")
    return {"timetable": pandas.DataFrame({
        "trip": frame["Id.Turno"], "company": frame["Empresa"], "origin": frame["Origen"], "origin_department": frame["Depto.Origen"].map(geo.department),
        "destination": frame["Destino"], "destination_department": frame["Depto.Destino"].map(geo.department), "departs": frame["H.Salida"], "arrives": frame["H.Llegada"],
        "roads": frame["Recorrido"], "days": frame["Dias"], "stop": frame["Lugar"], "stop_department": frame["Depto.Lugar"].map(geo.department), "stop_time": frame["Hora"],
        "valid_from": frame["F.Inicio"], "valid_until": frame["F.Fin"]})}


def paysandu(ctx):
    frame = read.table(ctx.path("timetable"))
    need(frame, {"linea", "partida", "dias", "hora", "minuto", "recorrido_text"}, "The timetable")
    return {"timetable": pandas.DataFrame({"line": frame["linea"], "departs_from": frame["partida"], "days": frame["dias"],
                                           "time": frame["hora"].str.zfill(2) + ":" + frame["minuto"].str.zfill(2), "route": frame["recorrido_text"], "notes": frame["observaciones"]})}


def road_deaths(ctx):
    """Deaths within 30 days of a crash. Age and sex are published as country totals only."""
    parts = []
    for file in ctx.files("deaths"):
        frame = read.table(file.path)
        frame.columns = [geo.normalize(c).replace(" ", "") for c in frame.columns]
        need(frame, {"FECHAYHORA", "DEPARTAMENTO", "TIPODESINIESTRO", "VEHICULO", "ROL", "X", "Y"}, file.name)
        parts.append(frame)
    data = pandas.concat(parts, ignore_index=True)
    raw = data["FECHAYHORA"].str.strip()
    day = pandas.to_datetime(raw.str[:10], format="%d/%m/%Y", errors="coerce").fillna(pandas.to_datetime(raw.str[:10], format="%Y-%m-%d", errors="coerce"))
    codes, year, month = data["DEPARTAMENTO"].map(geo.department), day.dt.strftime("%Y"), day.dt.strftime("%Y-%m")
    ctx.report.update({"rows": len(data), "invalid_date": int(day.isna().sum()), "without_department": int(codes.isna().sum())})
    lon, lat = Transformer.from_crs(32721, 4326, always_xy=True).transform(data["X"].map(geo.number).astype(float).to_numpy(), data["Y"].map(geo.number).astype(float).to_numpy())
    good = [geo.inside(x, y) for x, y in zip(lon, lat)]
    ctx.report["without_location"] = good.count(False)
    points = pandas.DataFrame({"year": year, "lon": [round(x, 5) if g else None for x, g in zip(lon, good)], "lat": [round(y, 5) if g else None for y, g in zip(lat, good)],
                               "crash_type": data["TIPODESINIESTRO"].str.capitalize(), "department": codes})
    # One point per place and year. Nothing that describes the person goes with it.
    spots = points.dropna(subset=["lon", "year"]).groupby(["year", "lon", "lat", "crash_type"], as_index=False).agg(deaths=("lon", "size"), department=("department", "first"))
    features = geopandas.GeoDataFrame({
        "kind": "fatal-crash", "id": [f"{r.year}-{r.lon:.5f}-{r.lat:.5f}-{geo.slug(r.crash_type)}" for r in spots.itertuples()], "name": spots["crash_type"], "address": None, "locality": None,
        "stated_department": spots["department"], "lon": spots["lon"], "lat": spots["lat"],
        "properties": [json.dumps({"year": r.year, "deaths": int(r.deaths)}) for r in spots.itertuples()]}, geometry=shapely.points(spots["lon"], spots["lat"]), crs=4326)
    rows = [["road-deaths", "department", code, period, float(n)] for (code, period), n in data.groupby([codes, month]).size().items()]
    meaning = [indicator("road-deaths", "Road deaths", "deaths")]
    result = [totals(rows)]
    for column, parent in (("VEHICULO", "vehicle"), ("ROL", "role")):
        counts = data[data[column] != ""].groupby([data[column].map(geo.normalize), year]).size()
        names = sorted({name for name, _ in counts.index if name})
        meaning += [indicator(f"{parent}-{geo.slug(n)}", f"Road deaths · {n.capitalize()}", "deaths", "road-deaths") for n in names]
        result.append(pandas.DataFrame([[f"{parent}-{geo.slug(n)}", "country", "UY", y, float(v)] for (n, y), v in counts.items() if n], columns=result[0].columns))
    return {"features": features, "observations": pandas.concat(result, ignore_index=True), "indicators": pandas.DataFrame(meaning)}


def traffic(ctx):
    """Average daily vehicles on national roads. The map shows the latest year."""
    frames = []
    for file in ctx._files:
        frame = read.geometry(ctx.path(file.key))
        frame["year"] = int(file.key[1:])
        frames.append(frame.rename(columns={"asignacion": "asigna"}))
    data = pandas.concat(frames, ignore_index=True)
    need(data, {"tramo", "ruta", "tpda", "auto", "bus", "cam_total", "asigna", "pro_ini_an", "pro_fin_an", "descrip"}, "The traffic map")
    counts = geopandas.GeoDataFrame({"year": data["year"], "stretch": data["tramo"].map(int), "road": data["ruta"].astype(str), "from_km": data["pro_ini_an"], "to_km": data["pro_fin_an"], "vehicles": data["tpda"], "cars": data["auto"],
                                     "buses": data["bus"], "trucks": data["cam_total"], "method": data["asigna"], "name": data["descrip"]}, geometry=data.geometry.values, crs=4326)
    last = counts[counts["year"] == counts["year"].max()].reset_index(drop=True)
    keep = ["year", "road", "from_km", "to_km", "vehicles", "cars", "buses", "trucks", "method"]
    features = geopandas.GeoDataFrame({"kind": "traffic-count", "id": [f"{r.stretch}-{i}" for i, r in enumerate(last.itertuples())], "name": last["name"],
                                       "lon": shapely.get_x(shapely.point_on_surface(last.geometry.values)), "lat": shapely.get_y(shapely.point_on_surface(last.geometry.values)),
                                       "properties": [json.dumps({k: r[k] for k in keep if r[k] == r[k] and r[k] is not None}, ensure_ascii=False, sort_keys=True, default=str) for r in last[keep].to_dict("records")]}, geometry=last.geometry.values, crs=4326)
    return {"features": features, "counts": counts}


def intercity_stops(ctx):
    """Towns and stops of intercity buses, with their weekly services."""
    data = pandas.concat([read.geometry(ctx.path(key)) for key in ("to_montevideo", "from_montevideo", "others")], ignore_index=True)
    need(data, {"Lugar", "Depto_Luga", "Empresa", "Id_Turno", "Origen", "Destino", "Hora", "Dias_Seman"}, "The intercity stops")
    data["id"] = [f"{geo.department(d) or 'UY'}-{geo.slug(n)}" for d, n in zip(data["Depto_Luga"], data["Lugar"])]
    calls = pandas.DataFrame({"stop": data["id"], "service": data["Id_Turno"], "company": data["Empresa"], "origin": data["Origen"], "destination": data["Destino"], "time": data["Hora"].astype(str).str[:5], "days_a_week": data["Dias_Seman"]}).drop_duplicates()
    weekly = calls.groupby("stop")["days_a_week"].sum()
    first = data[data.geometry.notna()].drop_duplicates("id").set_index("id")
    rows = []
    for ident, group in data.groupby("id"):
        shape = first.geometry.get(ident)
        rows.append({"kind": "intercity-stop", "id": ident, "name": group["Lugar"].iloc[0].title(), "stated_department": geo.department(group["Depto_Luga"].iloc[0]), "lon": shape.x if shape else None, "lat": shape.y if shape else None,
                     "geometry": shape, "properties": json.dumps({"weekly_services": int(weekly[ident]), "companies": sorted(set(group["Empresa"]))}, ensure_ascii=False)})
    return {"features": geopandas.GeoDataFrame(rows, geometry="geometry", crs=4326), "calls": calls}
