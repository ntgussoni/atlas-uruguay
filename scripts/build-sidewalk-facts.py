"""Count what the sidewalk survey, the Plan Veredas list and the complaints say, for the Veredas section of Hechos.

It reads only published files, so it runs offline. The approved questions are in hechos-veredas.json.
"""
import argparse
import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUTS = ("atlas.json", "plan-veredas.geojson", "veredas.geojson")
COMPLETE = ("inadecuada", "regular", "aceptable")
SERIES = (("raices", "sur-101-642", "Raíces, veredas y subterráneos"),
          ("reposiciones", "sur-41-2027", "Reposiciones defectuosas en vereda"))


def street_name(value):
    spec = spec_from_file_location("sidewalks", Path(__file__).with_name("build-sidewalks.py"))
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.street_name(value)


def plan_facts(plan, sidewalks):
    parcels = [feature["properties"] for feature in plan["features"]]
    located = [p for p in parcels if p["barrio"]]
    by_street = {}
    for row in sidewalks:
        by_street.setdefault(row["calle"], Counter())[row["estado"]] += 1
    avenues = []
    for avenue in plan["avenidas"]:
        states = sum((by_street.get(street_name(name), Counter()) for name in avenue["calles"]), Counter())
        avenues.append({"nombre": avenue["nombre"], "relevadas": sum(n for state, n in states.items() if state),
                        "faltan": states["sin-vereda"] + states["incompleta"], "inadecuadas": states["inadecuada"]})
    return {"listas": plan["listas"], "checkedAt": plan["checkedAt"], "calles": plan["calles"], "metrosFrente": plan["metrosFrente"],
            "padrones": len(parcels), "sinUbicar": len(parcels) - len(located),
            "enCalles": sum(p["calle"] is not None for p in located), "enOtras": sum(p["calle"] is None for p in located),
            "barrios": [[name, count] for name, count in Counter(p["barrio"] for p in located).most_common()], "avenidas": avenues}


def access_facts(data, sidewalks):
    complete = [row for row in sidewalks if row["estado"] in COMPLETE]
    good = [row for row in complete if row["estado"] == "aceptable" and row["ancho"] == "aceptable" and row["rampa"]
            and not row["problemas"] and row["riesgo"] is not None]
    hazards = Counter(problem for row in complete for problem in row["problemas"])
    count = len(complete)
    return {"desde": data["desde"], "hasta": data["hasta"], "relevadas": sum(row["estado"] is not None for row in sidewalks), "completas": count,
            "sinVeredaOIncompletas": sum(row["estado"] in ("sin-vereda", "incompleta") for row in sidewalks),
            "sinDato": sum(row["estado"] is None for row in sidewalks),
            "cumplen": len(good), "cumplenSinNingunAviso": sum(row["riesgo"] is False for row in good),
            "superficie": sum(row["estado"] == "aceptable" for row in complete), "ancho": sum(row["ancho"] == "aceptable" for row in complete),
            "rampa": sum(row["rampa"] is True for row in complete), "sinPeligro": sum(not row["problemas"] and row["riesgo"] is not None for row in complete),
            "conPeligro": sum(bool(row["problemas"]) for row in complete),
            "peligroSinDetalle": sum(row["riesgo"] is True and not row["problemas"] for row in complete), "peligros": hazards.most_common()}


def complaint_facts(atlas):
    layers = {layer["id"]: layer for layer in atlas["layers"]}
    last = min(layers[ident]["periods"][-1] for _, ident, _ in SERIES)
    series = []
    for key, ident, title in SERIES:
        published = set(layers[ident]["periods"])
        windows, end = [], int(last[:4]) * 12 + int(last[5:]) - 1
        # Twelve-month windows, so that every bar covers a whole year.
        while True:
            window = [f"{n // 12}-{n % 12 + 1:02d}" for n in range(end - 11, end + 1)]
            if not published.issuperset(window):
                break
            windows.insert(0, [window[-1], sum(sum(atlas["values"][ident].get(month, {}).values()) for month in window)])
            end -= 12
        series.append({"id": key, "indicador": ident, "titulo": title, "periodos": windows})
    return {"hasta": last, "series": series}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    args = parser.parse_args()
    bodies = {name: (args.data / name).read_bytes() for name in INPUTS}
    atlas, plan, survey = (json.loads(bodies[name]) for name in INPUTS)
    sidewalks = [feature["properties"] for feature in survey["features"]]
    data = {"version": 1, "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "inputs": [{"file": name, "sha256": hashlib.sha256(body).hexdigest()} for name, body in bodies.items()],
            "preguntas": json.loads(Path(__file__).with_name("hechos-veredas.json").read_text(encoding="utf-8")),
            "plan": plan_facts(plan, sidewalks), "accesibilidad": access_facts(survey, sidewalks), "reclamos": complaint_facts(atlas)}
    (args.data / "hechos-veredas.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("Hechos de veredas: " + ", ".join(question["id"] for question in data["preguntas"]))


if __name__ == "__main__":
    main()
