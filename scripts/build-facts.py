"""Recalculate the public Hechos snapshots from checked-in aggregates."""
import argparse
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT / "scripts/hechos.json"


def validate_plan(plan):
    """Check the editorial requirements before looking at any coefficients."""
    seen = set()
    for item in plan:
        key = item["id"]
        scopes = {"cross"} if "securityMap" in item else {"cross", "monthly"}
        if not key or key in seen or set(item.get("hypothesis", {})) != scopes:
            raise ValueError(f"Identificador o alcance inválido en {key}")
        seen.add(key)
        for text in [item.get("question"), item.get("purpose"), item.get("note"), *item["hypothesis"].values()]:
            if not isinstance(text, str) or not text.strip():
                raise ValueError(f"Falta pregunta, hipótesis, propósito o límite en {key}")
        if len(item["layers"]) != 2 or item["layers"][0][0] == item["layers"][1][0]:
            raise ValueError(f"Se requieren dos indicadores distintos en {key}")


def rank(values):
    ranked = [0.0] * len(values)
    order = sorted(range(len(values)), key=values.__getitem__)
    i = 0
    while i < len(order):
        end = i + 1
        while end < len(order) and values[order[end]] == values[order[i]]:
            end += 1
        midpoint = (i + 1 + end) / 2
        for index in order[i:end]:
            ranked[index] = midpoint
        i = end
    return ranked


def spearman(pairs, minimum):
    if len(pairs) < minimum:
        return None
    a, b = map(rank, zip(*pairs))
    mean = (len(pairs) + 1) / 2
    a, b = [v - mean for v in a], [v - mean for v in b]
    scale = math.sqrt(sum(v * v for v in a) * sum(v * v for v in b))
    if not scale:
        return None
    return round(max(-1, min(1, sum(x * y for x, y in zip(a, b)) / scale)), 6)


def year_ago(period):
    return f"{int(period[:4]) - 1:04}{period[4:]}"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def consecutive(periods):
    indices = [int(period[:4]) * 12 + int(period[5:]) for period in periods]
    return bool(indices) and indices[-1] - indices[0] == len(indices) - 1


def spatial_comparison(periods, ids, population, values_a, values_b):
    counts = [
        [ident, population[ident], sum(values_a[m].get(ident, 0) for m in periods),
         sum(values_b[m].get(ident, 0) for m in periods)]
        for ident in ids
    ]
    return spatial_result(periods, counts)


def spatial_result(periods, counts):
    return {
        "periods": periods, "counts": counts,
        "rho": spearman([(x * 1000 / pop, y * 1000 / pop) for _, pop, x, y in counts], 20),
        "rawRho": spearman([(x, y) for _, _, x, y in counts], 20),
    }


def aggregate_comparisons(data, neighborhoods, population, security, plan):
    validate_plan(plan)
    layers = {layer["id"]: layer for layer in data["layers"]}
    ids = list(neighborhoods)
    result = []
    for definition in plan:
        key = definition["id"]
        (a, label_a), (b, label_b) = definition["layers"]
        # Fail on missing/redefined layers and absent month dictionaries.
        first, second = [layers[layer_id] for layer_id in (a, b)]
        if not (first["completeCoverage"] and second["completeCoverage"]):
            raise ValueError(f"Sparse zero assumptions changed for {key}")
        common = set(first["periods"]).intersection(second["periods"])
        monthly = sorted(p for p in common if year_ago(p) in common)[-36:]
        spatial = sorted(common)[-24:]
        recent = spatial[-12:]
        if len(recent) < 12 or ("securityMap" not in definition and not monthly):
            raise ValueError(f"Inadequate shared coverage for {key}")
        if not consecutive(recent):
            raise ValueError(f"Nonconsecutive spatial comparison window for {key}")
        values_a, values_b = data["values"][a], data["values"][b]
        cross = spatial_comparison(recent, ids, population, values_a, values_b)
        item = {
            **definition,
            "layers": [{"id": a, "label": label_a, "filters": first.get("filters", {}), "source": first["sourceId"]},
                       {"id": b, "label": label_b, "filters": second.get("filters", {}), "source": second["sourceId"]}],
            "cross": cross,
        }
        result.append(item)
        if "securityMap" in item:
            # The all-hours comparison is a reference for the same window, not a second finding.
            item["allHours"] = cross
            item["cross"] = night_comparison(item, security["mapas"][item["securityMap"]])
            item["layers"][1]["filters"] = {
                **second["filters"], "franja": "noche", "horario": "22:00–04:59", "zonaHoraria": "America/Montevideo",
            }
            continue
        if len(spatial) == 24 and consecutive(spatial):
            cross["previous"] = spatial_comparison(spatial[:12], ids, population, values_a, values_b)
        series = {}
        for ident in ["general", *ids]:
            area_ids = ids if ident == "general" else [ident]
            counts = [[sum(values[m].get(i, 0) for i in area_ids)
                       for values, m in ((values_a, p), (values_a, year_ago(p)), (values_b, p), (values_b, year_ago(p)))]
                      for p in monthly]
            series[ident] = {
                "rho": spearman([(x - x0, y - y0) for x, x0, y, y0 in counts], 12),
                "counts": counts,
            }
        item["monthly"] = {"periods": monthly, "series": series}
    return result


def night_comparison(item, data):
    key = item["id"]
    lighting, crime = item["layers"]
    reference = item["allHours"]
    periods = reference["periods"]
    if (data["indicador"] != crime["id"] or lighting["id"] != "lighting"
            or [data["desde"], data["hasta"]] != [periods[0], periods[-1]]):
        raise ValueError(f"Indicador o período de Seguridad distinto al de Hechos en {key}")
    rows = {row["id"]: row for row in data["filas"]}
    if len(rows) != len(data["filas"]) or set(rows) != {row[0] for row in reference["counts"]}:
        raise ValueError(f"Barrios incompletos o repetidos en {key}")
    counts = []
    for area, population, reports, total in reference["counts"]:
        row = rows[area]
        night = row["noche"]
        if row["todo"] != total or type(night) is not int or not 0 <= night <= total:
            raise ValueError(f"Conteo nocturno inconsistente en {key}, barrio {area}")
        counts.append([area, population, reports, night])
    return spatial_result(periods, counts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    args = parser.parse_args()
    paths = {name: args.data / name for name in ("atlas.json", "neighborhoods.geojson", "population.json", "security.json")}
    atlas, geography, census, security = (load(path) for path in paths.values())
    inputs = [{"file": name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()} for name, path in paths.items()]
    if not all(entry in security["inputs"] for entry in inputs[:2]):
        raise ValueError("Recalculá Seguridad con los mismos datos y límites de Atlas")
    neighborhoods = {f["properties"]["id"]: f["properties"]["name"] for f in geography["features"]}
    population = census["byYear"]["2023"]
    if len(neighborhoods) != 62 or set(neighborhoods) != set(population) or any(v <= 0 for v in population.values()):
        raise ValueError("El censo y la cartografía deben identificar los mismos 62 barrios")
    comparisons = aggregate_comparisons(atlas, neighborhoods, population, security, load(PLAN))
    result = {
        "methodVersion": 4,
        "dataUpdatedAt": max(atlas["generatedAt"], security["generatedAt"]),
        "inputs": inputs,
        "sources": {source["id"]: {k: source[k] for k in ("name", "url", "observedFrom", "observedThrough", "diagnostics")} for source in atlas["sources"]},
        "boundaries": atlas["boundaries"]["url"],
        "census": next(source["url"] for source in census["sources"] if source["year"] == 2023),
        "neighborhoods": neighborhoods,
        "comparisons": comparisons,
    }
    target = args.data / "facts.json"
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)
    for comparison in result["comparisons"]:
        print(comparison["id"], comparison["cross"]["rho"],
              comparison["monthly"]["series"]["general"]["rho"] if "monthly" in comparison else "Solo barrios")


if __name__ == "__main__":
    main()
