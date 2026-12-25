"""Reject coverage regressions and record how the public comparisons changed."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "public/data"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def compare(previous_path, previous_facts_path):
    previous, current = load(previous_path), load(ROOT / "atlas.json")
    results = []
    old_sources = {source["id"]: source for source in previous["sources"]}
    for source in current["sources"]:
        old = old_sources[source["id"]]
        if source["observedThrough"] < old["observedThrough"] or source["observedFrom"] > old["observedFrom"]:
            raise ValueError(f"La cobertura retrocedió en {source['name']}")
        for field in ("rowsRead", "matchedRecords"):
            if source["diagnostics"][field] < old["diagnostics"][field] * 0.95:
                raise ValueError(f"Caída de más de 5% en {field} de {source['name']}")
        results.append(f"- {source['name']}: {source['observedThrough']}")
    if {source["id"] for source in current["sources"]} != set(old_sources):
        raise ValueError("El conjunto de fuentes cambió")

    overlays = {item["id"]: item for item in current["overlays"]}
    previous_overlays = {item["id"]: item for item in previous["overlays"]}
    if not previous_overlays.keys() <= overlays.keys():
        raise ValueError("Faltan capas de contexto")
    for ident, new in overlays.items():
        old = previous_overlays.get(ident, new)
        features = load(ROOT / f"{new['id']}.geojson")["features"]
        if len(features) != new["count"] or len(features) < old["count"] * 0.65:
            raise ValueError(f"Caída inesperada en {new['id']}")
        if new["observedAt"] < old["observedAt"]:
            raise ValueError(f"La fecha retrocedió en {new['id']}")
        results.append(f"- {new['label']}: {new['observedAt']} ({new['count']} puntos)")

    facts = load(ROOT / "facts.json")
    for name in ("facts.json", "catalog.json", "graph.json", "profiles.json", "security.json", "alumbrado.json", "hechos-veredas.json"):
        artifact = facts if name == "facts.json" else load(ROOT / name)
        for entry in artifact["inputs"]:
            if hashlib.sha256((ROOT / entry["file"]).read_bytes()).hexdigest() != entry["sha256"]:
                raise ValueError(f"{name} se calculó con una versión distinta de sus insumos")
    previous_facts = load(previous_facts_path)
    old_comparisons = {c["id"]: c for c in previous_facts["comparisons"]}
    results.extend(["", "| Comparación | Tasas entre barrios anterior → nueva | Tasas de los 12 meses previos | Montevideo anterior → nueva |", "| --- | ---: | ---: | ---: |"])
    for item in facts["comparisons"]:
        spatial = display(item["cross"]["rho"])
        time = monthly_result(item)
        old = old_comparisons.get(item["id"])
        if old is not None:
            spatial = f"{display(old['cross']['rho'])} → {spatial}"
            if "monthly" in item or "monthly" in old:
                time = f"{monthly_result(old)} → {time}"
        previous_window = display(item["cross"].get("previous", {}).get("rho"))
        results.append(f"| {item['question']} | {spatial} | {previous_window} | {time} |")
    return "\n".join(results) + "\n"


def monthly_result(item):
    return display(item["monthly"]["series"]["general"]["rho"]) if "monthly" in item else "Solo barrios"


def display(value):
    return "Sin cálculo" if value is None else f"{value:.3f}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("previous_facts", type=Path)
    args = parser.parse_args()
    print(compare(args.previous, args.previous_facts), end="")
