"""Build the public review queue independently of the private operator ledger."""
import argparse
import json
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path

from shapely.geometry import Point, shape

from monitor_sur import PUBLIC, load

ROOT = PUBLIC.parents[1]
CACHE = Path(os.environ.get("ATLAS_DATA_CACHE", ROOT / ".data-cache"))
# The original four templates were reviewed with Haiku 5.5. Lighting uses a local template.
CATEGORIES = {
    "401": ("División de Vialidad", "vialidad",
            "Una visita permitiría comprobar si hay pozos visibles y en qué sector de la cuadra se concentran."),
    "441": ("Operación y Mantenimiento de Saneamiento", "operacion-y-mantenimiento-de-saneamiento",
            "Una visita permitiría comprobar si hay residuos sobre las rejillas o agua acumulada junto al cordón."),
    "821": ("Unidad Técnica de Alumbrado Público", "unidad-tecnica-de-alumbrado-publico-utap",
            "El SUR agrupa varios problemas de alumbrado. Para verificar el caso, conviene identificar las luminarias de la cuadra y comprobar de noche cuáles funcionan."),
    "1421": ("División Limpieza y Gestión de Residuos", "division-limpieza-y-gestion-de-residuos",
             "Una visita permitiría revisar el estado de la tapa, las ruedas y la estructura de los contenedores."),
    "1422": ("División Limpieza y Gestión de Residuos", "division-limpieza-y-gestion-de-residuos",
             "Una visita permitiría medir el espacio libre en la vereda y verificar si algún contenedor dificulta el paso."),
}
STAGES = ["Detectado", "Verificado", "Reportado", "En curso", "Escalado", "Resuelto", "Descartado"]


def reviewed_events(events, detected, today):
    previous = detected
    result = []
    for event in events:
        when = event["date"]
        date.fromisoformat(when)
        if not previous <= when <= today or event["status"] not in STAGES or not event["text"].strip():
            raise ValueError("Revisá la fecha, el estado y la descripción de la actualización")
        previous = when
        row = {key: event[key] for key in ("date", "status", "text")}
        if "photo" in event:
            filename = event["photo"]
            if not (re.fullmatch(r"[a-z0-9-]+\.(?:jpg|webp|png)", filename)
                    and (PUBLIC.parent / "accion" / filename).is_file()
                    and event["alt"].strip() and event["credit"].strip()):
                raise ValueError("Foto sin archivo, texto alternativo o crédito de uso")
            row.update(photo="/accion/" + filename, alt=event["alt"], credit=event["credit"])
        if row not in result:
            result.append(row)
    return result


def index_cases(rows):
    indexed = {}
    for row in rows:
        key = f"{row['code']}-{row['stop']}"
        if key != row["id"] or key in indexed or not re.fullmatch(r"[0-9]+-[0-9]+", key):
            raise ValueError("Identificador de caso inválido o duplicado")
        indexed[key] = row
    return indexed


def assemble(old, scan, updates, stops, areas, today):
    if scan["through"] > today or scan["through"] < old.get("through", "") or scan["stopsDate"] < old.get("stopsDate", ""):
        raise ValueError("Corte futuro o anterior al publicado")
    previous = index_cases(old["cases"])
    cases = []
    for signal in index_cases(scan["signals"]).values():
        code = signal["code"]
        coord = stops[signal["stop"]]
        neighborhoods = [name for polygon, name in areas if polygon.covers(Point(coord))]
        prior = previous.pop(signal["id"], None)
        first = prior["detected"] if prior else today
        office, slug, note = CATEGORIES[code]
        label = scan["totals"][code]["label"]
        summary = (f"El SUR registró {signal['count']} reclamos por {label.lower()} en {signal['days']} días "
                   f"distintos cerca de esta parada. Figuran ingresados o en proceso. {note}")
        cases.append(dict(**signal, coordinates=coord, neighborhood=neighborhoods[0] if len(neighborhoods)==1 else None,
                          detected=first, active=True, start=scan["start"], through=scan["through"],
                          office=office, officeUrl="https://montevideo.gub.uy/institucional/dependencias/" + slug,
                          summary=summary, surHash=scan["surHash"], stopsHash=scan["stopsHash"], stopsDate=scan["stopsDate"]))
    for case in previous.values():
        cases.append(dict(case, active=False))
    if updates.keys() - {case["id"] for case in cases}:
        raise ValueError("Actualización para caso desconocido")
    for case in cases:
        events = reviewed_events(updates.get(case["id"], []), case["detected"], today)
        case["events"] = events
        case["status"] = events[-1]["status"] if events else "Detectado"
        if (events and case["last"] > events[-1]["date"]
                and case["status"] in {"Resuelto", "Descartado", "Verificado"}):
            case["status"] = "Detectado"
    metadata = {k: v for k, v in scan.items() if k != "signals"}
    return dict(version=1, **metadata, stages=STAGES, cases=cases, model="claude-haiku-5-5",
                method="SUR 39 y 41, al menos dos días de ingreso por tipo y parada STM más cercana hasta 40 m.",
                sources=["sur", "bus-stops", "boundaries"], coordinates="EPSG:4326 · longitud, latitud")


def changes(old, result):
    previous = index_cases(old["cases"])
    current = index_cases(result["cases"])
    if previous.keys() - current.keys():
        raise ValueError("Se perdieron casos del historial de Acción")
    groups = {"Nuevos": [], "Actualizados": [], "Volvieron al filtro": [], "Fuera del filtro": []}
    for key, case in current.items():
        prior = previous.get(key)
        if prior is None:
            groups["Nuevos"].append(key)
        elif prior["detected"] != case["detected"] or case["events"][:len(prior["events"])] != prior["events"]:
            raise ValueError(f"Se alteró el historial publicado de {key}")
        elif case["active"] != prior["active"]:
            groups["Volvieron al filtro" if case["active"] else "Fuera del filtro"].append(key)
        elif any(case[k] != prior[k] for k in ("reports", "status", "events", "coordinates", "name")):
            groups["Actualizados"].append(key)
    return groups


def build(archive):
    path = PUBLIC / "action.json"
    old = json.loads(path.read_bytes()) if path.exists() else {"cases": []}
    scan = load(archive)
    updates = json.loads(Path(__file__).with_name("action-updates.json").read_bytes())
    areas = [(shape(f["geometry"]), f["properties"]["name"])
             for f in json.loads((PUBLIC / "neighborhoods.geojson").read_bytes())["features"]]
    stops = {f["properties"]["stopId"]: f["geometry"]["coordinates"]
             for f in json.loads((PUBLIC / "bus-stops.geojson").read_bytes())["features"]}
    generated = datetime.now(timezone.utc).isoformat()
    result = assemble(old, scan, updates, stops, areas, generated[:10])
    groups = changes(old, result)
    lines = [f"### Atlas Acción · propuesta del {scan['start']} al {scan['through']}", ""]
    for name, ids in groups.items():
        links = ", ".join(f"[{key}](https://atlas-uruguay.vercel.app/accion?caso={key})" for key in ids[:20])
        lines.append(f"- {name} ({len(ids)}) {links}".rstrip() + (" …" if len(ids) > 20 else ""))
    summary = "\n".join(lines) + "\n"
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as out:
            out.write(summary)
    if result == {k:v for k,v in old.items() if k != "generatedAt"}:
        return
    result["generatedAt"] = generated
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, default=CACHE / "reclamos.zip")
    build(parser.parse_args().archive)
