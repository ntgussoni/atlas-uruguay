"""Places of interest from OpenStreetMap, as the Overpass API returns them."""
import json

import geopandas
import shapely

from .. import geo
from ..fetch import SourceError

KEYS = ("amenity", "shop", "healthcare", "leisure", "tourism", "emergency")
KEEP = ("opening_hours", "wheelchair", "cuisine", "sport", "operator:type")


def run(ctx):
    """One feature per element. Its kind is the main tag, such as shop-bakery."""
    data = json.loads(ctx.path("places").read_text(encoding="utf-8"))
    # A query that runs out of time still answers with status 200 and a remark.
    if data.get("remark"):
        raise SourceError(f"OpenStreetMap returned an incomplete answer: {data['remark'][:200]}")
    rows = []
    for element in data["elements"]:
        tags, point = element.get("tags") or {}, element.get("center") or element
        key = next((k for k in KEYS if tags.get(k)), None)
        if key is None or "lon" not in point or not geo.inside(point["lon"], point["lat"]):
            ctx.report["left_out"] += 1
            continue
        kept = {k: tags[k] for k in KEEP if k in tags}
        rows.append({"kind": f"{key}-{geo.slug(tags[key].split(';')[0])}", "id": f"{element['type']}/{element['id']}", "name": tags.get("name"),
                     "address": " ".join(filter(None, (tags.get("addr:street"), tags.get("addr:housenumber")))) or None, "locality": tags.get("addr:city"), "stated_department": None,
                     "lon": point["lon"], "lat": point["lat"], "geometry": shapely.Point(point["lon"], point["lat"]), "properties": json.dumps(kept, ensure_ascii=False, sort_keys=True)})
    if not rows:
        raise SourceError("OpenStreetMap returned no places")
    return {"features": geopandas.GeoDataFrame(rows, geometry="geometry", crs=4326)}
