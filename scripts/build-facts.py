"""Recalculate the public Hechos snapshots from checked-in aggregates."""
import argparse
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Pairs declared by subject, before calculating their coefficients. Each layer
# measures distinct records. Publish weak and inconsistent results as well.
COMPARISONS = [
    ("residuos", "Residuos", "¿Coinciden los reclamos por contenedores llenos y por residuos afuera?",
     "full-containers", "Contenedores llenos", "waste-outside", "Residuos fuera del contenedor",
     "Dos tipos de reclamo del SUR. El uso del canal de reclamos puede aumentar ambos conteos."),
    ("hurtos-rapinas", "Delitos", "¿Los hurtos y las rapiñas siguen el mismo patrón?",
     "theft", "Hurtos", "robbery", "Rapiñas",
     "Denuncias registradas, incluidas las tentativas. La actividad comercial y la afluencia de visitantes también influyen en los registros por barrio."),
    ("calles-drenaje", "Calles", "¿Coinciden los reclamos por baches y por desagües obstruidos?",
     "potholes", "Baches", "blocked-drains", "Bocas de tormenta obstruidas",
     "Los reclamos registran problemas señalados a la Intendencia. Un cambio en la forma de reportar puede afectar ambos indicadores."),
    ("transporte-calles", "Movilidad", "¿Coinciden los reclamos de transporte y los reclamos por baches?",
     "sur-area-161", "Reclamos de transporte", "potholes", "Baches",
     "Los reclamos de transporte incluyen distintos motivos. La comparación puede reflejar actividad y uso de calles, entre otros factores."),
    ("residuos-hurtos", "Limpieza y delitos", "¿Coinciden los reclamos por residuos afuera y los hurtos denunciados?",
     "waste-outside", "Residuos fuera del contenedor", "theft", "Hurtos",
     "Cruza dos sistemas de registro. Las diferencias de población, actividad, visitantes y acceso a los canales de denuncia pueden afectar la comparación."),
    ("alumbrado-rapinas", "Alumbrado y seguridad", "¿Coinciden los problemas de alumbrado reportados y las rapiñas a transeúntes?",
     "lighting", "Reclamos de alumbrado", "robbery-transeunte", "Rapiñas a transeúntes",
     "El SUR agrupa varios problemas de alumbrado en un solo tipo. Para medir cuánta luz había cuando ocurrió cada rapiña harían falta datos de funcionamiento y horarios."),
    ("mobiliario-rapinas", "Espacio público y seguridad", "¿Coinciden los reclamos por mobiliario deteriorado y las rapiñas a transeúntes?",
     "sur-141-841", "Reclamos por mobiliario deteriorado o roto", "robbery-transeunte", "Rapiñas a transeúntes",
     "La categoría del SUR cuenta avisos de equipamiento urbano deteriorado o roto. Los barrios pueden tener distinto equipamiento y distinta propensión a reportar problemas."),
    ("basurales-hurtos", "Limpieza y seguridad", "¿Coinciden los reclamos por basurales y los hurtos denunciados?",
     "dump-sites", "Reclamos por basurales grandes", "theft", "Hurtos",
     "El SUR cuenta reclamos por basurales de grandes dimensiones. Un mismo basural puede generar varios reclamos. La movilidad y la actividad comercial también influyen en las denuncias de hurto."),
    ("omnibus-rapinas", "Movilidad y seguridad", "¿Coinciden los reclamos por el servicio de ómnibus y las rapiñas a transeúntes?",
     "bus-service", "Reclamos por el servicio de ómnibus", "robbery-transeunte", "Rapiñas a transeúntes",
     "El SUR incluye demoras, servicios faltantes, ómnibus que no paran y desvíos. El tránsito de personas y la cantidad de servicios pueden influir en los dos registros."),
]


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
    return {
        "periods": periods, "counts": counts,
        "rho": spearman([(x * 1000 / pop, y * 1000 / pop) for _, pop, x, y in counts], 20),
        "rawRho": spearman([(x, y) for _, _, x, y in counts], 20),
    }


def aggregate_comparisons(data, neighborhoods, population):
    layers = {layer["id"]: layer for layer in data["layers"]}
    ids = list(neighborhoods)
    result = []
    for key, category, question, a, label_a, b, label_b, note in COMPARISONS:
        # Fail on missing/redefined layers and absent month dictionaries.
        first, second = [layers[layer_id] for layer_id in (a, b)]
        if not (first["completeCoverage"] and second["completeCoverage"]):
            raise ValueError(f"Sparse zero assumptions changed for {key}")
        common = set(first["periods"]).intersection(second["periods"])
        monthly = sorted(p for p in common if year_ago(p) in common)[-36:]
        spatial = sorted(common)[-24:]
        recent = spatial[-12:]
        if not monthly or len(recent) < 12:
            raise ValueError(f"Inadequate shared coverage for {key}")
        if not consecutive(recent):
            raise ValueError(f"Nonconsecutive spatial comparison window for {key}")
        values_a, values_b = data["values"][a], data["values"][b]
        cross = spatial_comparison(recent, ids, population, values_a, values_b)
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
        result.append({
            "id": key, "category": category, "question": question, "note": note,
            "layers": [{"id": a, "label": label_a, "filters": first.get("filters", {}), "source": first["sourceId"]},
                       {"id": b, "label": label_b, "filters": second.get("filters", {}), "source": second["sourceId"]}],
            "cross": cross,
            "monthly": {"periods": monthly, "series": series},
        })
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    args = parser.parse_args()
    paths = {name: args.data / name for name in ("atlas.json", "neighborhoods.geojson", "population.json")}
    atlas, geography, census = (load(path) for path in paths.values())
    neighborhoods = {f["properties"]["id"]: f["properties"]["name"] for f in geography["features"]}
    population = census["byYear"]["2023"]
    if len(neighborhoods) != 62 or set(neighborhoods) != set(population) or any(v <= 0 for v in population.values()):
        raise ValueError("El censo y la cartografía deben identificar los mismos 62 barrios")
    result = {
        "methodVersion": 2,
        "dataUpdatedAt": atlas["generatedAt"],
        "inputs": [{"file": name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()} for name, path in paths.items()],
        "sources": {source["id"]: {k: source[k] for k in ("name", "url", "observedFrom", "observedThrough", "diagnostics")} for source in atlas["sources"]},
        "boundaries": atlas["boundaries"]["url"],
        "census": next(source["url"] for source in census["sources"] if source["year"] == 2023),
        "neighborhoods": neighborhoods,
        "comparisons": aggregate_comparisons(atlas, neighborhoods, population),
    }
    target = args.data / "facts.json"
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)
    for comparison in result["comparisons"]:
        print(comparison["id"], comparison["cross"]["rho"], comparison["monthly"]["series"]["general"]["rho"])


if __name__ == "__main__":
    main()
