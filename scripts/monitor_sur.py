"""Find repeat reports near public STM stops. Emit only aggregated evidence."""
import calendar
import csv
import hashlib
import io
import json
import math
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

PUBLIC = Path(__file__).resolve().parents[1] / "public" / "data"
TYPES = {"401": "Baches", "441": "Bocas de tormenta obstruidas",
         "821": "Alumbrado público",
         "1421": "Contenedores rotos", "1422": "Contenedores que obstruyen el paso"}
OPEN = {"39": "En Proceso", "41": "Ingresado"}


def distance(a, b):
    lon, lat = map(math.radians, a)
    x, y = map(math.radians, b)
    h = math.sin((lat-y)/2)**2 + math.cos(lat)*math.cos(y)*math.sin((lon-x)/2)**2
    return 12742000 * math.asin(math.sqrt(h))


def cell(point):
    # A 0.001° cell is wider than 40 m throughout Montevideo.
    return tuple(math.floor(n * 1000) for n in point)


def analyze(records, stops, through):
    # Walk back two calendar months from the coverage month.
    start = (through.replace(day=1) - timedelta(days=1)).replace(day=1)
    start = (start - timedelta(days=1)).replace(day=1)
    grid = defaultdict(list)
    for stop in stops:
        grid[cell(stop["geometry"]["coordinates"])].append(stop)
    groups = defaultdict(list)
    totals = {k: dict(label=v, total=0, open=0, nearby=0, stops=0) for k,v in TYPES.items()}
    seen = {}
    for number, day, status, code, lat, lon in records:
        if not start.isoformat() <= day <= through.isoformat():
            continue
        if not number or status not in {"38", "39", "40", "41"}:
            raise ValueError("Revisá los identificadores y estados del SUR")
        record = day, status, code, lat, lon
        if number in seen:
            if seen[number] != record:
                raise ValueError("El SUR contiene versiones incompatibles del mismo reclamo")
            continue
        seen[number] = record
        total = totals[code]
        total["total"] += 1
        if status not in OPEN:
            continue
        total["open"] += 1
        point = float(lon), float(lat)
        if not (-57 < point[0] < -55 and -36 < point[1] < -34):
            raise ValueError("Coordenadas SUR fuera de rango")
        x,y = cell(point)
        candidates = (s for i in range(x-1,x+2) for j in range(y-1,y+2) for s in grid[i,j])
        best = min(((distance(point,s["geometry"]["coordinates"]), s["properties"]["stopId"],
                     s["properties"]["title"]) for s in candidates), default=None)
        if best and best[0] <= 40:
            total["nearby"] += 1
            groups[code,best[1],best[2]].append((day, status))
    signals = []
    for (code, stop, name), entries in groups.items():
        totals[code]["stops"] += 1
        days = sorted({day for day, _ in entries})
        if len(days) >= 2:
            counts = Counter(entries)
            signals.append(dict(id=f"{code}-{stop}", code=code, stop=stop, name=name,
                                count=len(entries), days=len(days), first=days[0], last=days[-1],
                                reports=[dict(date=d, received=counts[d, "41"], processing=counts[d, "39"])
                                         for d in days]))
    signals.sort(key=lambda s: (-s["days"], -s["count"], s["id"]))
    return dict(start=str(start), through=str(through), totals=totals, signals=signals)


def load(archive):
    records = []
    latest = ""
    with zipfile.ZipFile(archive) as z:
        [name] = [n for n in z.namelist() if n.lower().endswith(".csv")]
        with z.open(name) as f:
            reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig", newline=""))
            fields = next(reader)
            area = fields.index("CODIGO_AREA")
            num, entered, status, label, kind, lat, lon = map(fields.index, (
                "NUMERO_RECLAMO", "FECHA_INGRESO_RECLAMO", "CODIGO_ESTADO", "DESC_ESTADO",
                "CODIGO_TIPOPROBLEMA", "LATITUD", "LONGITUD"))
            for row in reader:
                day = row[entered][:10]
                latest = max(latest, day)
                if row[kind] in TYPES:
                    if row[kind] == "821" and row[area] != "121":
                        raise ValueError("Revisá el área de los reclamos de alumbrado")
                    if row[status] in OPEN and row[label].strip().lower() != OPEN[row[status]].lower():
                        raise ValueError("Cambió el significado de un estado SUR")
                    records.append((row[num],day,row[status],row[kind],row[lat],row[lon]))
    end = date.fromisoformat(latest)
    if end > date.today():
        raise ValueError("El SUR incluye fechas de ingreso futuras")
    if end.day != calendar.monthrange(end.year,end.month)[1]:
        end = end.replace(day=1) - timedelta(days=1)
    stops = (PUBLIC / "bus-stops.geojson").read_bytes()
    info = next(x for x in json.loads((PUBLIC / "atlas.json").read_bytes())["overlays"] if x["id"]=="bus-stops")
    features = json.loads(stops)["features"]
    ids = {f["properties"]["stopId"] for f in features}
    if not features or len(features) != info["count"] or len(ids) != len(features):
        raise ValueError("Inventario de paradas incompleto")
    result = analyze(records, features, end)
    if any(not t["total"] for t in result["totals"].values()):
        raise ValueError("Falta cobertura de algún tipo de reclamo")
    result.update(surHash=hashlib.sha256(archive.read_bytes()).hexdigest(),
                  stopsHash=hashlib.sha256(stops).hexdigest(), stopsDate=info["observedAt"])
    return result


if __name__ == "__main__":
    print(json.dumps(load(Path(sys.argv[1])), ensure_ascii=False))
