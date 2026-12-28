"""Compare every monthly total of the new tables with the ones the live site serves."""
import json

import duckdb

from .store import ROOT, open_store, read_json, work_dir

PAIRS = {"crime": "crime-reports", "sur": "montevideo-complaints"}


def table(store, source, name):
    entry = read_json(store, f"state/{source}.json")["tables"][name]
    path = work_dir() / "tables" / entry["key"].replace("/", "_")
    if not path.exists():
        store.get(entry["key"], path)
    return path


def compare(only=None):
    """Differences by layer, month and neighborhood. Zero on the site and absent here are the same thing."""
    store, live, result = open_store(), json.loads((ROOT / "public/data/atlas.json").read_text(encoding="utf-8")), {}
    for name, source in PAIRS.items():
        if only and source != only:
            continue
        layers = [layer["id"] for layer in live["layers"] if layer["sourceId"] == name]
        periods = next(s["periods"] for s in live["sources"] if s["id"] == name)
        expected = {}
        for layer in layers:
            for key, values in ((layer, live["values"]), (f"{layer}:open", live["openValues"] if name == "sur" else {})):
                for month, places in (values.get(layer) or {}).items():
                    expected.update({(key, month, place): value for place, value in places.items() if value})
        rows = duckdb.execute(f"SELECT indicator, period, place_id, value FROM '{table(store, source, 'observations')}' "
                              "WHERE place_type = 'neighborhood' AND period BETWEEN ? AND ?", [periods[0], periods[-1]]).fetchall()
        actual = {(i, period, place): value for i, period, place, value in rows}
        different = {key: (expected.get(key, 0), actual.get(key, 0)) for key in expected.keys() | actual.keys() if expected.get(key, 0) != actual.get(key, 0)}
        result[source] = {"layers": len(layers), "months": len(periods), "site_cells": len(expected), "site_total": sum(expected.values()),
                          "new_cells": len(actual), "new_total": sum(actual.values()), "different_cells": len(different),
                          "absolute_difference": sum(abs(a - b) for a, b in different.values()),
                          "examples": [f"{' '.join(k)}: site {a}, new {b:g}" for k, (a, b) in sorted(different.items())[:8]]}
    return result
