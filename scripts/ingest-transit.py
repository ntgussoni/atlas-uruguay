"""Join official STM urban stop points to published line labels."""
import argparse
import json
import re
from collections import defaultdict
from urllib.parse import urlencode

from ingest import CACHE, PUBLIC, download

WFS = "https://montevideo.gub.uy/app/geoserver/ows"
SOURCE = "https://ckan.montevideo.gub.uy/dataset/transporte-colectivo-paradas-puntos-de-control-y-recorridos-de-omnibus"
COLOR = "#5946a0"


def get_features(layer, filename, offline, **options):
    query = urlencode({
        "service": "WFS", "version": "1.1.0", "request": "GetFeature",
        "typeName": layer, "srsName": "EPSG:4326", "outputFormat": "application/json",
        **options,
    })
    path = download(f"{WFS}?{query}", filename, offline)
    response = json.loads(path.read_text(encoding="utf-8"))
    features = response["features"]
    if not features or len(features) != response["numberMatched"]:
        raise ValueError(f"Respuesta incompleta para {layer}")
    return features, response["timeStamp"]


def line_sort(label):
    return tuple(int(part) if i % 2 else part for i, part in enumerate(re.split(r"(\d+)", label)))


def build_stops(inventory, memberships):
    lines_by_stop = defaultdict(set)
    for row in memberships:
        properties = row["properties"]
        line = properties["desc_linea"].strip()
        if line:
            lines_by_stop[properties["cod_ubic_parada"]].add(line)

    stops = []
    stop_ids = set()
    for row in sorted(inventory, key=lambda row: row["properties"]["cod_ubic_parada"]):
        properties = row["properties"]
        ident = properties["cod_ubic_parada"]
        title = " ".join(properties["desc_ubic_parada"].split()).title().replace(" Y ", " y ")
        geometry = row["geometry"]
        lng, lat = geometry["coordinates"]
        if ident in stop_ids or not title or geometry["type"] != "Point" or not (-57 < lng < -55 and -36 < lat < -34):
            raise ValueError(f"Ubicación STM inesperada en la parada {ident}")
        stop_ids.add(ident)
        stops.append({
            "type": "Feature", "id": ident,
            "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
            "properties": {
                "title": title, "detail": f"Parada STM {ident}", "color": COLOR,
                "stopId": str(ident), "lines": sorted(lines_by_stop[ident], key=line_sort),
            },
        })
    if sum(bool(stop["properties"]["lines"]) for stop in stops) < len(stops) * 0.95:
        raise ValueError("Más del 5 % de las paradas quedaron sin línea vinculada")
    return stops


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use cached WFS responses")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    inventory, observed = get_features(
        "imm:v_uptu_ubic_paradas_con_horarios_fid", "stm-stop-inventory.geojson", args.offline,
        sortBy="cod_ubic_parada",
    )
    memberships, memberships_date = get_features(
        "imm:v_uptu_paradas", "stm-stop-variants.geojson", args.offline,
        propertyName="cod_ubic_parada,desc_linea,cod_variante,ordinal", sortBy="cod_variante",
    )
    stops = build_stops(inventory, memberships)
    filename = "bus-stops.geojson"
    manifest_path = PUBLIC / "atlas.json"
    atlas = json.loads(manifest_path.read_text(encoding="utf-8"))
    overlay = {
        "id": "bus-stops", "label": "Paradas de ómnibus", "url": f"/data/{filename}",
        "count": len(stops), "color": COLOR, "sourceUrl": SOURCE,
        "description": "Paradas urbanas y líneas vinculadas por el STM. Elegí una parada para ver las líneas.",
        "observedAt": observed[:10], "fetchedAt": max(observed, memberships_date),
    }
    atlas["overlays"] = [item for item in atlas.get("overlays", []) if item["id"] != overlay["id"]] + [overlay]
    for path, data in (
        (PUBLIC / filename, {"type": "FeatureCollection", "features": stops}),
        (manifest_path, atlas),
    ):
        temporary = path.with_suffix(path.suffix + ".tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temporary.replace(path)
    print(f"Paradas de ómnibus: {len(stops)} · {len({line for stop in stops for line in stop['properties']['lines']})} líneas · {observed}")


if __name__ == "__main__":
    main()
