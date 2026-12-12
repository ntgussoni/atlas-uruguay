"""Publish public-space and ASSE location inventories with a minimal field set."""

import argparse
import hashlib
import json
import re
from urllib.parse import urlencode, urlparse

from shapely.geometry import shape

from ingest import CACHE, PUBLIC, download


SPACE_SOURCE = "https://catalogodatos.gub.uy/dataset/intendencia-montevideo-espacios-publicos-de-montevideo"
SPACE_WFS = "https://montevideo.gub.uy/app/geoserver/ows?" + urlencode({
    "service": "WFS", "version": "1.1.0", "request": "GetFeature",
    "typeName": "mapstore-base:cb_v_sig_espacios_publicos", "outputFormat": "application/json", "srsName": "EPSG:4326",
})
SPACE_TYPES = {1: "Plaza", 2: "Plazoleta", 3: "Espacio libre", 5: "Playa"}
ASSE_SOURCE = "https://catalogodatos.gub.uy/dataset/unidades-asistenciales-de-asse"
ASSE_ID = "221eb86a-e895-4eec-8e88-b01e36ca7c13"
ASSE_RESOURCE = "56ef20ed-7c9d-4df5-9210-18a3405b1361"
ASSE_API = f"https://catalogodatos.gub.uy/api/3/action/package_show?id={ASSE_ID}"


def get(url, filename, offline):
    return json.loads(download(url, filename, offline).read_bytes())


def write(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def point(ident, x, y, title, detail, color, kind):
    if not (-57 < x < -55 and -36 < y < -34):
        raise ValueError(f"Coordenadas fuera de Montevideo en {ident}")
    return {"type": "Feature", "id": ident,
            "geometry": {"type": "Point", "coordinates": [round(x, 6), round(y, 6)]},
            "properties": {"assetId": ident, "title": title, "detail": detail, "color": color, "kind": kind}}


def public_spaces(offline):
    data = get(SPACE_WFS, "profiles-spaces-raw.geojson", offline)
    if len(data["features"]) != data["numberMatched"]:
        raise ValueError("La Intendencia devolvió un inventario incompleto de espacios públicos")
    rows = []
    for feature in data["features"]:
        fields = feature["properties"]
        kind = SPACE_TYPES.get(fields["tipo_espacio_sig"])
        if not kind or not feature["geometry"]:
            continue
        geometry = shape(feature["geometry"])
        if geometry.geom_type not in ("Polygon", "MultiPolygon") or geometry.is_empty:
            raise ValueError("Geometría inesperada en el inventario de espacios públicos")
        marker = geometry.representative_point()
        title = next((name.strip() for name in (fields["nom_parque"], fields["nombre_espacio"]) if name and name.strip()), kind)
        rows.append(point(str(fields["gid"]), marker.x, marker.y, title, kind, "#497650", kind))
    return rows, data["timeStamp"]


def asse_inventory(offline):
    dataset = get(ASSE_API, "profiles-asse-catalog.json", offline)["result"]
    if (dataset["id"] != ASSE_ID or dataset["organization"]["name"] != "asse"
            or dataset["license_id"] != "odc-uy" or dataset["private"] is not False or dataset["state"] != "active"):
        raise ValueError("El conjunto de ASSE requiere un catálogo público y licencia de datos abiertos")
    resource, = [item for item in dataset["resources"] if item["id"] == ASSE_RESOURCE and item["state"] == "active"]
    url = urlparse(resource["url"])
    prefix = f"/dataset/{ASSE_ID}/resource/{ASSE_RESOURCE}/download/"
    if url.scheme != "https" or url.netloc != "catalogodatos.gub.uy" or not url.path.startswith(prefix):
        raise ValueError("El archivo de ASSE no corresponde al recurso oficial")
    release = re.fullmatch(r"unidades_asistenciales_(\d{4}-\d{2}-\d{2})\.geojson", url.path.removeprefix(prefix))
    if not release:
        raise ValueError("Nombre de archivo inesperado en el recurso de ASSE")
    data = get(resource["url"], f"profiles-asse-{release[1]}.geojson", offline)
    rows = []
    for feature in data["features"]:
        fields = feature["properties"]
        if fields["Departamento"].casefold() != "montevideo" or not feature["geometry"]:
            continue
        if feature["geometry"]["type"] != "Point":
            raise ValueError("Geometría inesperada en el inventario de ASSE")
        x, y = feature["geometry"]["coordinates"][:2]
        kind = fields["Categoria"].strip()
        detail = f"{kind} · {fields['Nivel'].strip()}"
        title = fields["Nombre"].strip()
        ident = str(fields["OID"] or "").strip()
        if not ident:
            key = json.dumps([title, x, y], ensure_ascii=False).encode()
            ident = "asse-" + hashlib.sha256(key).hexdigest()[:16]
        rows.append(point(ident, x, y, title, detail, "#547394", kind))
    return rows, resource["last_modified"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use cached public sources")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    manifest = PUBLIC / "atlas.json"
    atlas = json.loads(manifest.read_bytes())
    groups = [
        ("public-spaces", "Espacios públicos", SPACE_SOURCE, "Puntos representativos de plazas, plazoletas, espacios libres y playas registrados por la Intendencia.", public_spaces, 1100),
        ("health-centers", "Unidades asistenciales de ASSE", ASSE_SOURCE, "Unidades asistenciales georreferenciadas del departamento. Inventario de ASSE.", asse_inventory, 120),
    ]
    for ident, label, source, description, fetch, minimum in groups:
        features, date = fetch(args.offline)
        if len(features) < minimum or len({feature["id"] for feature in features}) != len(features):
            raise ValueError(f"Cobertura inesperada en {label}")
        features.sort(key=lambda feature: feature["id"])
        rel = f"{ident}.geojson"
        write(PUBLIC / rel, {"type": "FeatureCollection", "features": features})
        atlas["overlays"] = [overlay for overlay in atlas["overlays"] if overlay["id"] != ident] + [{
            "id": ident, "label": label, "url": f"/data/{rel}", "count": len(features),
            "description": description, "sourceUrl": source, "observedAt": date[:10], "fetchedAt": date,
            "color": features[0]["properties"]["color"],
        }]
        print(f"{label}: {len(features)} registros · {date[:10]}")
    write(manifest, atlas)


if __name__ == "__main__":
    main()
