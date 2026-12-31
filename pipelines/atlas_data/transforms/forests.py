"""The official map of planted forests."""
import re
import tempfile
from pathlib import Path

import pandas
import shapely

from .. import geo, read
from ..fetch import SourceError
from .common import indicator, need, totals

# Metres. The outlines follow the 10 m pixels of the satellite, and this takes away their steps.
TOLERANCE = 8
BATCH = 40000
KINDS = {"eucalyptus": "Eucalyptus", "pine": "Pine", "other": "Willow, poplar and mixed species", "young": "Harvested or planted less than three years before", "shelter": "Shelter belts"}


def kind(category):
    name = geo.normalize(category)
    for found, pattern in (("shelter", "ABRIGO"), ("young", r"COSECHAD|REFORESTACI|NUEVA PLANTACI"), ("eucalyptus", "EUCALYPTUS"), ("pine", "PINUS"), ("other", "MEZCLA|SALIX|POPULUS")):
        if re.search(pattern, name):
            return found
    raise SourceError(f"The forest map has a new category: {category}")


def shrink(path, out):
    """Several hundred megabytes of steps of 10 m become a small table with the same stands."""
    import pyogrio

    with tempfile.TemporaryDirectory(dir=Path(path).parent) as folder:
        shapes = [p for p in read.members(path, folder, r"\.(shp|shx|dbf|prj|cpg)$") if p.suffix == ".shp"]
        if len(shapes) != 1:
            raise SourceError(f"The forest map has {len(shapes)} layers, expected one")
        year = re.search(r"20\d\d", shapes[0].name)
        if not year:
            raise SourceError(f"{shapes[0].name} no longer says its year")
        info, frames = pyogrio.read_info(shapes[0]), []
        if not {"Clasificac", "Area_Has", "Departamen", "Rango_Edad"} <= set(info["fields"]):
            raise SourceError(f"The forest map has the columns {', '.join(info['fields'])}")
        for start in range(0, info["features"], BATCH):
            frame = pyogrio.read_dataframe(shapes[0], skip_features=start, max_features=BATCH, force_2d=True, columns=["Clasificac", "Area_Has", "Departamen", "Rango_Edad"])
            if frame.crs is None or not frame.crs.is_projected:
                raise SourceError("The forest map is no longer in metres")
            frame["geometry"] = shapely.make_valid(shapely.simplify(frame.geometry.values, TOLERANCE))
            frame = frame.to_crs(4326)
            frames.append(pandas.DataFrame({"category": frame["Clasificac"], "age": frame["Rango_Edad"], "department": frame["Departamen"], "hectares": frame["Area_Has"],
                                            "geometry": shapely.to_wkb(shapely.set_precision(frame.geometry.values, 1e-6))}))
        pandas.concat(frames, ignore_index=True).assign(year=year[0]).to_parquet(out, compression="zstd", index=False)


def stands(ctx):
    data = pandas.read_parquet(ctx.path("stands"))
    need(data, {"category", "age", "department", "hectares", "geometry", "year"}, "The forest map")
    data["category"] = data["category"].map(lambda v: " ".join(str(v or "").split()))
    names = {name: geo.department(name) for name in data["department"].unique()}
    if None in names.values() or len(set(names.values())) != 19:
        raise SourceError(f"The forest map has other departments: {', '.join(map(str, names))}")
    data["department"] = data["department"].map(names)
    data["kind"] = data["category"].map({name: kind(name) for name in data["category"].unique()})
    data["age"] = data["age"].map(lambda v: " ".join(str(v or "").lower().split()) or None)
    data.insert(0, "stand", range(1, len(data) + 1))
    sums = data.pivot_table(index="department", columns="kind", values="hectares", aggfunc="sum", fill_value=0).reindex(columns=list(KINDS), fill_value=0)
    year = data["year"].iloc[0]
    rows = [(f"forest-map-{name}", "department", place, year, round(float(value), 2)) for name in KINDS for place, value in sums[name].items()]
    return {"stands": data[["stand", "kind", "category", "age", "department", "hectares", "year", "geometry"]], "observations": totals(rows),
            "indicators": pandas.DataFrame([indicator(f"forest-map-{name}", f"Forest map: {label.lower() if name != 'eucalyptus' else label}", "hectares", None, "Area on the official forest map, whoever owns it.") for name, label in KINDS.items()])}
