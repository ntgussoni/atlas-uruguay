"""Which buses join each place with the others: intercity trips with their times, and suburban lines with their stops."""
import re

import numpy
import shapely

from . import geo
from .names import spanish

# Towns whose stop is outside their census outline, on the road that passes by. About 2 km.
NEAR = 0.02
SMALL = {"de", "del", "y", "la", "las", "los", "el", "a"}
SHORT = {"mdeo.": "Montevideo", "sgo.": "Santiago", "emp.": "Empalme", "pta.": "Punta", "pque.": "Parque", "pza.": "Plaza", "sta.": "Santa", "bo.": "Barrio", "bº.": "Barrio",
         "col.": "Colonia", "est.": "Estación"}


def split(text):
    """Lower-case words, with a space after each abbreviation. Notes in brackets are left out."""
    return re.sub(r"\.(?=\w)", ". ", re.sub(r"\([^)]*\)", " ", text or "").lower()).split()


def official(text, places):
    """The only place whose name fits the abbreviations: 'JOSE P. VARELA' is José Pedro Varela. None if no place fits, or more than one."""
    words = split(text)
    if not any(word.endswith(".") for word in words):
        return None
    pattern = re.compile("-".join(re.escape(geo.slug(word.rstrip("."))) + ("[^-]*" if word.endswith(".") else "") for word in words))
    fits = {geo.slug(p["name"]): p for p in places if pattern.fullmatch(geo.slug(p["name"]))}
    return next(iter(fits.values())) if len(fits) == 1 else None


def readable(text, places):
    """The official name when the abbreviations fit one place, also after a word such as 'Estación'. Otherwise the name of the source, where a single initial stays as it is."""
    first, *rest = split(text) or [""]
    if place := official(text, places):
        return spanish(place["name"])
    if first in SHORT and (place := official(" ".join(rest), places)):
        return f"{SHORT[first]} {spanish(place['name'])}"
    return tidy(text)


def tidy(text):
    """'EMP. 1 Y 3' is written 'Empalme 1 y 3'. Notes in brackets are left out."""
    words = split(text)
    return spanish(" ".join(SHORT.get(word) or (word if i and word in SMALL else "-".join(part[:1].upper() + part[1:] for part in word.split("-"))) for i, word in enumerate(words)))


def minutes(clock):
    hours, rest = clock.split(":")[:2]
    return int(hours) * 60 + int(rest)


def intercity(db, towns):
    """Every trip with its stops in order. `towns` are the census localities, to know which one each stop serves."""
    located = {ident: (lon, lat) for ident, lon, lat in db.execute("SELECT id, lon, lat FROM features WHERE source = 'intercity-stops' AND lon IS NOT NULL").fetchall()}
    named = {(t["department"], geo.slug(t["name"])): t for t in towns}
    inside = {}
    for t in towns:
        inside.setdefault(t["department"], []).append(t)
    tree = shapely.STRtree([t["shape"] for t in towns])
    stops, companies, trips = {}, {}, {}

    def stop(name, department):
        key = f"{department or 'UY'}-{geo.slug(name)}"
        if key not in stops:
            point, same = located.get(key), named.get((department, geo.slug(name))) or official(name, inside.get(department, []))
            town = same and same["id"]
            if point and not town and department != "MO":
                near = [i for i in tree.query_nearest(shapely.Point(point), max_distance=NEAR) if towns[i]["department"] == department]
                town = towns[near[0]]["id"] if near else None
            stops[key] = {"nombre": same["name"] if same else tidy(name), "departamento": department, **({"localidad": town} if town and department != "MO" else {}),
                          **({"punto": [round(c, 4) for c in point]} if point else {})}
        return list(stops).index(key)

    last = db.execute("SELECT max(valid_from) FROM intercity_buses_timetable").fetchone()[0]
    rows = db.execute("""SELECT trip, company, days, stop, stop_department, stop_time, departs FROM intercity_buses_timetable WHERE valid_until >= ?
        ORDER BY company, trip""", [last]).fetchall()
    for trip, company, days, name, department, clock, departs in rows:
        entry = trips.setdefault((company, trip), [companies.setdefault(company, len(companies)), days, []])
        entry[2].append(((minutes(clock) - minutes(departs)) % 1440, stop(name, department), minutes(clock)))
    period = db.execute("SELECT min(valid_from), max(valid_until) FROM intercity_buses_timetable WHERE valid_until >= ?", [last]).fetchone()
    # Some trips pass midnight, so the order comes from the minutes since the start.
    return {"desde": str(period[0])[:10], "hasta": str(period[1])[:10], "empresas": [tidy(c) if len(c) > 6 else c for c in companies],
            "paradas": list(stops.values()), "viajes": [[company, days, [[place, clock] for _, place, clock in sorted(calls)]] for company, days, calls in trips.values()]}


def suburban(db, towns, neighborhoods):
    """Each line once, with the trips of a working day that stop in every town and neighborhood."""
    rows = db.execute("SELECT id, neighborhood, department, lon, lat FROM features WHERE source = 'suburban-buses' AND lon IS NOT NULL ORDER BY id").fetchall()
    tree = shapely.STRtree([t["shape"] for t in towns])
    points = shapely.points([r[3] for r in rows], [r[4] for r in rows])
    town = numpy.full(len(rows), None)
    for i, j in zip(*tree.query(points, predicate="intersects")):
        town[i] = towns[j]["id"]
    # Montevideo is read by neighborhood.
    places = [(r[0], f"barrio.{r[1]}" if r[1] else f"localidad.{t}" if t and r[2] != "MO" else None, r[2]) for r, t in zip(rows, town)]
    db.execute("CREATE TEMP TABLE stop_places (stop VARCHAR, place VARCHAR)")
    db.executemany("INSERT INTO stop_places VALUES (?, ?)", [(ident, place) for ident, own, department in places for place in (own, department and f"departamento.{department}") if place])
    known, paths = [*towns, *neighborhoods], {}
    for ident, origin, end in db.execute("SELECT split_part(id, '-', 1), properties->>'origin', properties->>'destination' FROM features WHERE source = 'suburban-bus-routes' ORDER BY id").fetchall():
        paths.setdefault(ident, f"{readable(origin, known)} – {readable(end, known)}")
    lines = {}
    for company, code, route, work, saturday, sunday in db.execute("""SELECT r.company, r.code, r.route_id, count(DISTINCT trip_id) FILTER (wednesday),
            count(DISTINCT trip_id) FILTER (saturday), count(DISTINCT trip_id) FILTER (sunday)
            FROM suburban_buses_departures d JOIN suburban_buses_routes r USING (route_id) GROUP BY ALL ORDER BY 1, 2, 4 DESC, 3""").fetchall():
        line = lines.setdefault((company, code), {"codigo": code, "empresa": tidy(company) if len(company) > 6 else company, "nombre": paths.get(route), "viajes": [0, 0, 0], "lugares": {}})
        line["nombre"] = line["nombre"] or paths.get(route)
        line["viajes"] = [a + b for a, b in zip(line["viajes"], (work, saturday, sunday))]
    for company, code, place, count in db.execute("""SELECT r.company, r.code, p.place, count(DISTINCT trip_id) FROM suburban_buses_departures d
            JOIN suburban_buses_routes r USING (route_id) JOIN stop_places p ON p.stop = d.stop_id WHERE wednesday GROUP BY ALL ORDER BY ALL""").fetchall():
        lines[company, code]["lugares"][place] = count
    period = db.execute("SELECT min(valid_from), max(valid_until) FROM suburban_buses_departures").fetchone()
    return {"desde": day(period[0]), "hasta": day(period[1]), "lineas": [line for line in lines.values() if line["lugares"]]}


def day(value):
    return f"{value[:4]}-{value[4:6]}-{value[6:8]}"


def network(db, towns, neighborhoods):
    return {"interdepartamental": intercity(db, towns), "suburbano": suburban(db, towns, neighborhoods)}
